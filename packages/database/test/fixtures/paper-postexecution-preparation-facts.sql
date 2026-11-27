BEGIN;

-- Diagnostic only over deployed migration 73. This read gathers the durable
-- prerequisites without extending the historical deadline or recording PREPARED.
CREATE FUNCTION ctp_paper.postexecution_preparation_facts(p jsonb) RETURNS jsonb
 LANGUAGE plpgsql SET search_path=pg_catalog SET timezone='UTC' AS $$
DECLARE origin jsonb:=p->'source'; binding jsonb:=origin #> '{admission,binding}';
 t uuid; a uuid; basis jsonb; target jsonb; receipt jsonb; owner jsonb; runtime jsonb;
 b ctp_portfolio.book%ROWTYPE; r public.risk_reservation%ROWTYPE;
 rules jsonb; platform jsonb; usr jsonb; ts bigint; expiry bigint; age integer;
 market_key jsonb; snapshot jsonb; trade jsonb; latest_ticker bigint;
 sh ctp_market.snapshot_head%ROWTYPE; se ctp_market.snapshot_event%ROWTYPE;
 th ctp_market.trade_head%ROWTYPE; te ctp_market.trade_event%ROWTYPE;
BEGIN
 IF ctp_paper.valid_admission_runtime() IS NOT TRUE THEN RAISE EXCEPTION 'PAPER_ADMISSION_ROLE_UNSAFE'; END IF;
 IF NOT coalesce(ctp_market.snapshot_keys(p,ARRAY['kind','key','source','target']),false)
  OR p->>'kind' IS DISTINCT FROM 'PAPER_POSTEXECUTION_PREPARATION_FACTS_READ'
  OR octet_length(p::text)>24576
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_INPUT'; END IF;
 t:=ctp_paper.execution_start_auth((origin-'executionKey')||jsonb_build_object('kind','PAPER_EXECUTION_START'));
 a:=(binding->>'accountId')::uuid;
 -- Lock the stored execution's public partition before catalog rows. The
 -- supported successor uses this same instrument and source scope.
 SELECT jsonb_build_object('scope',(binding->'profile')-'accountMode'-'endpointProfileId'-'profileVersion',
  'instrumentId',x.input #>> '{attempt,request,admission,command,instrumentId}',
  'dbInstrumentId',x.input #>> '{attempt,request,admission,dbInstrumentId}',
  'dbRuleId',x.input #>> '{attempt,request,admission,dbRuleId}') INTO market_key
 FROM ctp_paper.execution_commit x WHERE x.tenant_id=t AND x.account_id=a AND x.execution_key=origin->>'executionKey';
 IF NOT FOUND THEN RAISE EXCEPTION 'PAPER_ADMISSION_MISSING'; END IF;
 IF ctp_market.snapshot_key(market_key) IS NOT TRUE THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 market_key:=market_key-'dbRuleId';
 PERFORM pg_advisory_xact_lock_shared(hashtextextended('ctp:market:snapshot:'||market_key::text,0));
 PERFORM pg_advisory_xact_lock_shared(hashtextextended('ctp:market:trade:'||market_key::text,0));
 PERFORM 1 FROM public.exchange_account WHERE "tenantId"=t AND id=a AND "permissionEpoch"=(origin #>> '{authorization,permissionEpoch}')::bigint
  AND status='ACTIVE' AND mode='PAPER' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'PAPER_ADMISSION_SCOPE'; END IF;
 PERFORM 1 FROM ctp_portfolio.book WHERE "tenantId"=t AND "accountId"=a AND mode='PAPER' ORDER BY id FOR SHARE;

 -- Under the same GLOBAL -> tenant -> account/book locks this also checks the
 -- complete original execution, current exact successor head and unspent hold.
 basis:=ctp_paper.postexecution_basis(p||jsonb_build_object('kind','PAPER_POSTEXECUTION_BASIS_READ'));
 IF basis->>'kind'='MISSING' THEN RETURN basis; END IF;
 IF basis->>'kind' IS DISTINCT FROM 'PAPER_POSTEXECUTION_BASIS' THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 target:=basis #> '{evidence,result,target}';receipt:=basis->'receipt';owner:=target->'owner';
 IF target->>'dbInstrumentId' IS DISTINCT FROM market_key->>'dbInstrumentId'
  OR target #>> '{command,instrumentId}' IS DISTINCT FROM market_key->>'instrumentId'
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 PERFORM 1 FROM public."order" WHERE "tenantId"=t AND "accountId"=a AND id=(target->>'orderId')::uuid
  AND "intentId"=(target->>'intentId')::uuid AND mode='PAPER' AND status='CREATED' AND version=0 FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 SELECT * INTO b FROM ctp_portfolio.book WHERE "tenantId"=t AND "accountId"=a AND id=(receipt->>'bookId')::uuid AND mode='PAPER';
 IF NOT FOUND OR b.revision::text IS DISTINCT FROM receipt->>'revision'
  OR encode(b.state_hash,'hex') IS DISTINCT FROM basis #>> '{book,stateHash}'
  OR b.state IS DISTINCT FROM basis #>> '{book,state}' THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 SELECT * INTO r FROM public.risk_reservation WHERE "tenantId"=t AND "accountId"=a AND mode='PAPER'
  AND id=(receipt->>'reservationId')::uuid AND "decisionId"=(receipt->>'decisionId')::uuid
  AND "intentId"=(target->>'intentId')::uuid AND status='ACTIVE' AND version=0 FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;

 SELECT v.rules INTO rules FROM public.instrument_rule_version v JOIN public.instrument i ON i.id=v."instrumentId"
  WHERE i.id=(target->>'dbInstrumentId')::uuid AND v.id=(target->>'dbRuleId')::uuid AND v."isCurrent"
  AND v."effectiveAt"<=clock_timestamp() AND i.active AND i.market='SPOT'
  AND i.exchange::text=binding #>> '{profile,exchange}' AND i.mode::text=binding #>> '{profile,environment}' FOR SHARE OF i,v;
 IF NOT FOUND OR rules->>'version' IS DISTINCT FROM target #>> '{command,ruleVersion}'
  THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;

 -- Both policy publishers use the admission advisory locks above.
 SELECT ctp_risk.policy_json(v) INTO platform FROM ctp_risk.policy_head h JOIN ctp_risk.policy_revision v USING(scope,target,mode,version,id)
  WHERE h.scope='PLATFORM' AND h.target='00000000-0000-0000-0000-000000000000' AND h.mode='PAPER';
 SELECT ctp_risk.policy_json(v) INTO usr FROM ctp_risk.policy_head h JOIN ctp_risk.policy_revision v USING(scope,target,mode,version,id)
  WHERE h.scope='USER' AND h.target=t AND h.mode='PAPER';
 IF platform IS NULL OR usr IS NULL THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 IF NOT EXISTS(SELECT 1 FROM ctp_risk.global_head WHERE kind='KILL_SWITCH' AND key='kill' AND state='RUNNING')
  OR EXISTS(SELECT 1 FROM ctp_risk.tenant_head WHERE "tenantId"=t AND kind='KILL_SWITCH' AND state<>'RUNNING')
  OR EXISTS(SELECT 1 FROM ctp_risk.global_head WHERE kind='CIRCUIT' AND state<>'CLOSED')
  OR EXISTS(SELECT 1 FROM ctp_risk.tenant_head WHERE "tenantId"=t AND kind='CIRCUIT' AND state<>'CLOSED')
  OR EXISTS(SELECT 1 FROM public.trading_pause WHERE "tenantId"=t AND "resumedAt" IS NULL)
  OR EXISTS(SELECT 1 FROM public.circuit_state WHERE "tenantId"=t AND status<>'CLOSED')
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_LIMIT'; END IF;
 runtime:=ctp_paper.context_runtime_capture(owner);
 age:=least(5000,(((runtime #>> '{configuration,receiptText}')::jsonb) #>> '{configuration,model,maxEvidenceAgeMs}')::integer,
  (platform #>> '{limits,maxEvidenceAgeMs}')::integer,(usr #>> '{limits,maxEvidenceAgeMs}')::integer);

 SELECT * INTO sh FROM ctp_market.snapshot_head WHERE key=market_key;
 IF NOT FOUND OR sh.gap OR sh.native IS NULL OR sh.native<>sh.event THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 SELECT * INTO se FROM ctp_market.snapshot_event WHERE id=sh.native;
 IF NOT FOUND OR se.key<>market_key OR se.revision<>sh.revision OR se.status<>'APPLIED'
  OR se.hash<>sha256(convert_to(se.payload,'UTF8')) THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 snapshot:=se.payload::jsonb;
 IF snapshot->>'kind' IS DISTINCT FROM 'SNAPSHOT' OR snapshot->>'id' IS DISTINCT FROM se.id::text
  OR snapshot->'key' IS DISTINCT FROM market_key||jsonb_build_object('dbRuleId',target->>'dbRuleId')
  OR snapshot #> '{record,rules}' IS DISTINCT FROM rules
  OR ctp_market.snapshot_valid(snapshot) IS NOT TRUE OR ctp_market.snapshot_metadata(snapshot) IS NOT TRUE
  OR snapshot #>> '{ticker,last,state}' IS DISTINCT FROM 'AVAILABLE'
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 IF ctp_market.trade_checked_head(market_key)->'gap' IS DISTINCT FROM 'false'::jsonb
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 SELECT * INTO th FROM ctp_market.trade_head WHERE key=market_key;
 IF NOT FOUND OR th.native IS NULL THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 trade:=ctp_market.trade_proof(th.native);
 SELECT * INTO te FROM ctp_market.trade_event WHERE id=th.native;
 IF NOT FOUND OR te.status<>'APPLIED' OR te.revision<>th.revision
  OR trade->>'kind' IS DISTINCT FROM 'TRADE' OR trade->'key' IS DISTINCT FROM snapshot->'key'
  OR trade->'record' IS DISTINCT FROM snapshot->'record' OR ctp_market.snapshot_metadata(trade) IS NOT TRUE
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 IF ctp_market.snapshot_fresh(snapshot,age) IS NOT TRUE OR ctp_market.trade_fresh(trade,age) IS NOT TRUE
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EXPIRED'; END IF;

 -- Indexed lookup across APPLIED and DUPLICATE ticker observations. The
 -- shared key lock keeps the entire latest native time interval stable.
 SELECT (e.payload::jsonb->'ticker'->>'exchangeTime')::bigint INTO latest_ticker
 FROM ctp_market.snapshot_event e WHERE e.key=market_key AND e.status IN('APPLIED','DUPLICATE')
  AND e.payload::jsonb->>'kind'='SNAPSHOT'
 ORDER BY (e.payload::jsonb->'ticker'->>'exchangeTime')::bigint DESC,e.revision DESC,e.id LIMIT 1;
 IF latest_ticker IS NULL OR snapshot #>> '{ticker,exchangeTime}' IS NULL
  OR latest_ticker<(snapshot #>> '{ticker,exchangeTime}')::bigint
  OR EXISTS(SELECT 1 FROM ctp_market.snapshot_event e WHERE e.key=market_key AND e.status IN('APPLIED','DUPLICATE')
   AND e.payload::jsonb->>'kind'='SNAPSHOT' AND (e.payload::jsonb->'ticker'->>'exchangeTime')::bigint=latest_ticker
   AND ((e.payload::jsonb->'ticker')-'receivedAt'-'exchangeTime')
     IS DISTINCT FROM ((snapshot->'ticker')-'receivedAt'-'exchangeTime'))
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 ts:=floor(extract(epoch FROM clock_timestamp())*1000)::bigint;
 IF latest_ticker>ts THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 expiry:=floor(extract(epoch FROM r."expiresAt")*1000)::bigint;
 IF expiry<=ts OR coalesce((rules->>'expiresAt')::bigint,0)<=ts THEN RAISE EXCEPTION 'PAPER_ADMISSION_EXPIRED'; END IF;
 RETURN jsonb_build_object('kind','PAPER_POSTEXECUTION_PREPARATION_FACTS','basis',basis,'capturedAt',ts,
  'order',(target-'owner'-'dbInstrumentId'-'dbRuleId'-'command'-'createdAt'),
  'rule',rules,'book',jsonb_build_object('id',b.id,'revision',b.revision::text,'stateHash',encode(b.state_hash,'hex')),
  'reservation',jsonb_build_object('id',r.id,'decisionId',r."decisionId",'status',r.status,'revision','1','expiresAt',expiry),
  'policies',jsonb_build_array(platform,usr),'runtime',runtime,
  'market',jsonb_build_object('latestTickerAt',latest_ticker,
   'snapshot',jsonb_build_object('id',se.id,'revision',se.revision::text,'text',se.payload,'hash',encode(se.hash,'hex')),
   'trade',jsonb_build_object('id',te.id,'revision',te.revision::text,'text',te.payload,'hash',encode(te.hash,'hex'))));
EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE';
END $$;

CREATE OR REPLACE FUNCTION ctp_paper.reconcile_admission(p jsonb) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$ BEGIN
 IF p->>'kind'='PAPER_POSTEXECUTION_PREPARATION_FACTS_READ' THEN RETURN ctp_paper.postexecution_preparation_facts(p); END IF;
 IF p->>'kind'='PAPER_POSTEXECUTION_BASIS_READ' THEN RETURN ctp_paper.postexecution_basis(p); END IF;
 IF p->>'kind'='PAPER_POSTEXECUTION_READ' THEN RETURN ctp_paper.postexecution_reserve(p,true); END IF;
 RETURN ctp_paper.reconcile_admission_before_postexecution(p);
END $$;
REVOKE ALL ON FUNCTION ctp_paper.postexecution_preparation_facts(jsonb) FROM PUBLIC,ctp_paper_risk_admission;

COMMIT;
