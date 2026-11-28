BEGIN;

-- Extend only the sealed checkpoint for this reservation. New marks are folded
-- in memory under the caller's existing tenant and market locks.
CREATE FUNCTION ctp_paper.postexecution_preparation_loss(p jsonb,basis jsonb,k jsonb,m jsonb,ts bigint,age integer)
 RETURNS jsonb LANGUAGE plpgsql SET search_path=pg_catalog SET timezone='UTC' AS $$
DECLARE t uuid:=NULLIF(current_setting('app.tenant_id',true),'')::uuid; day bigint:=ts/86400000*86400000;
 c ctp_paper.current_risk_certificate%ROWTYPE; checkpoint ctp_paper.current_loss_checkpoint%ROWTYPE;
 x ctp_paper.execution_commit%ROWTYPE; e ctp_market.snapshot_event%ROWTYPE;
 previous jsonb; saved jsonb; economics jsonb; snapshot jsonb; trade jsonb; event jsonb;
 points jsonb:='[]'; native_prices jsonb:='{}'; input jsonb; projection jsonb; committed_source jsonb;
 at_ms bigint; source_at bigint; native_at text; mark_price numeric; processed integer:=0;
BEGIN
 SELECT * INTO c FROM ctp_paper.current_risk_certificate
 WHERE tenant_id=t AND id=(basis #>> '{receipt,certificateId}')::uuid;
 IF NOT FOUND OR c.loss_day_start_ms<>day OR ts>=c.expires_ms THEN RAISE EXCEPTION 'PAPER_ADMISSION_EXPIRED'; END IF;
 SELECT cp.* INTO checkpoint FROM ctp_paper.current_loss_head h JOIN ctp_paper.current_loss_checkpoint cp
 USING(tenant_id,execution_id,day_start_ms,revision,id,document_hash)
 WHERE h.tenant_id=t AND h.execution_id=c.execution_id AND h.day_start_ms=day;
 IF NOT FOUND OR ROW(checkpoint.id,checkpoint.revision,checkpoint.document_hash) IS DISTINCT FROM ROW(c.loss_id,c.loss_revision,c.loss_hash)
  OR checkpoint.document_hash<>sha256(convert_to(checkpoint.document_text,'UTF8'))
  OR checkpoint.input_hash<>sha256(convert_to(checkpoint.input_text,'UTF8'))
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 previous:=checkpoint.document_text::jsonb;saved:=checkpoint.input_text::jsonb;
 committed_source:=c.document_text::jsonb->'source';
 IF previous->'complete' IS DISTINCT FROM 'true'::jsonb
  OR previous->'coveredThrough' IS DISTINCT FROM previous->'asOf'
  OR (previous->>'asOf')::bigint>ts
  OR checkpoint.document_text IS DISTINCT FROM committed_source #>> '{loss,text}'
  OR checkpoint.native_closed_revision NOT BETWEEN 1 AND (m #>> '{snapshot,revision}')::bigint
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 SELECT * INTO x FROM ctp_paper.execution_commit WHERE tenant_id=t AND execution_id=c.execution_id;
 IF NOT FOUND OR EXISTS(SELECT 1 FROM public.ledger_transaction l WHERE l."tenantId"=t AND l.mode='PAPER'
  AND NOT(l.id=ANY(x.ledger_ids)) AND NOT EXISTS(SELECT 1 FROM ctp_paper.initial_funding f
    WHERE f.tenant_id=t AND f.account_id=l."accountId" AND f.ledger_id=l.id))
  OR EXISTS(SELECT 1 FROM public.fill f WHERE f."tenantId"=t AND f.mode='PAPER' AND NOT(f.id=ANY(x.fill_ids)))
  OR EXISTS(SELECT 1 FROM public.fee f WHERE f."tenantId"=t AND f.mode='PAPER' AND NOT(f."fillId"=ANY(x.fill_ids)))
  OR EXISTS(SELECT 1 FROM public.funding_payment WHERE "tenantId"=t AND mode='PAPER')
  OR EXISTS(SELECT 1 FROM public.position WHERE "tenantId"=t AND mode='PAPER')
  OR EXISTS(SELECT 1 FROM public.trade WHERE "tenantId"=t AND mode='PAPER')
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 economics:=ctp_paper.current_loss_economics(jsonb_build_object('kind','PAPER_CURRENT_RISK_FACTS',
  'request',p->'source','executionId',x.execution_id,'asOf',ts,'market',m,'inventory',committed_source->'inventory'));
 IF economics->'flows' IS DISTINCT FROM saved->'flows' OR economics->'realized' IS DISTINCT FROM saved->'realized'
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;

 FOR e IN SELECT ev.* FROM ctp_market.snapshot_event ev WHERE ev.key=k AND ev.revision>=checkpoint.native_closed_revision
  AND (ev.payload::jsonb->>'timestamp')::bigint>=(previous #>> '{baseline,at}')::bigint
  AND NOT EXISTS(SELECT 1 FROM ctp_paper.current_loss_seen s WHERE s.tenant_id=t AND s.execution_id=x.execution_id
   AND s.day_start_ms=day AND s.event_id=ev.id AND s.native_revision=ev.revision AND s.source_hash=ev.hash)
  ORDER BY ev.revision,ev.id LIMIT 129 LOOP
  processed:=processed+1;
  IF processed>128 THEN RAISE EXCEPTION 'PAPER_ADMISSION_LIMIT'; END IF;
  event:=e.payload::jsonb;at_ms:=(event->>'timestamp')::bigint;
  IF at_ms>ts OR e.revision>(m #>> '{snapshot,revision}')::bigint OR e.status NOT IN('APPLIED','DUPLICATE')
   OR event->>'id' IS DISTINCT FROM e.id::text OR (event->'key')-'dbRuleId' IS DISTINCT FROM k
   OR e.hash<>sha256(convert_to(e.payload,'UTF8'))
   OR EXISTS(SELECT 1 FROM ctp_paper.current_loss_seen s WHERE s.tenant_id=t AND s.execution_id=x.execution_id
    AND s.day_start_ms=day AND s.event_id=e.id)
  THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
  mark_price:=ctp_paper.current_loss_mark(event,at_ms,age);
  native_at:=event #>> '{ticker,exchangeTime}';
  IF (native_prices ? native_at AND (native_prices->>native_at)::numeric<>mark_price)
   OR EXISTS(SELECT 1 FROM ctp_paper.current_loss_native_clock w WHERE w.tenant_id=t AND w.execution_id=x.execution_id
    AND w.native_ms=native_at::bigint AND w.price<>mark_price)
  THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
  native_prices:=native_prices||jsonb_build_object(native_at,mark_price);
  points:=points||jsonb_build_array(jsonb_build_object('id',e.id,'sourceHash',encode(e.hash,'hex'),'at',at_ms,
   'equity',trim_scale(ctp_paper.current_mark_equity(economics,at_ms,mark_price,false))::text,'revision',e.revision::text,'status',e.status));
 END LOOP;
 snapshot:=(m #>> '{snapshot,text}')::jsonb;trade:=(m #>> '{trade,text}')::jsonb;
 source_at:=least((snapshot->>'timestamp')::bigint,(snapshot #>> '{ticker,exchangeTime}')::bigint,
  (snapshot #>> '{ticker,receivedAt}')::bigint,(snapshot #>> '{book,exchangeTime}')::bigint,(snapshot #>> '{book,receivedAt}')::bigint,
  (trade->>'timestamp')::bigint,(trade #>> '{trade,exchangeTime}')::bigint,(trade #>> '{trade,receivedAt}')::bigint);
 IF source_at+age+1<=ts THEN RAISE EXCEPTION 'PAPER_ADMISSION_EXPIRED'; END IF;
 input:=jsonb_build_object('scope',economics->'scope','executionId',x.execution_id,'capturedAt',ts,
  'validUntil',least(c.expires_ms,day+86400000,source_at+age+1),'maxEvidenceAgeMs',age,
  'baseline',previous->'baseline','flows',economics->'flows','realized',economics->'realized','points',points,'previous',previous,
  'current',jsonb_build_object('id',snapshot->'id','sourceHash',basis #> '{book,stateHash}','at',ts,'sourceAt',source_at,
   'equity',trim_scale(ctp_paper.current_mark_equity(economics,ts,(snapshot #>> '{ticker,last,value}')::numeric,false))::text),
  'coverage',jsonb_build_object('id',snapshot->'id','sourceHash',encode(sha256(convert_to(ctp_admission.canonical(jsonb_build_object(
   'bookHash',basis #> '{book,stateHash}','snapshotHash',m #> '{snapshot,hash}','tradeHash',m #> '{trade,hash}',
   'checkpointHash',encode(checkpoint.document_hash,'hex'))),'UTF8')),'hex'),
   'from',previous #> '{baseline,at}','through',ts,'complete',true,'previousHash',previous->'hash'));
 projection:=ctp_paper.current_loss_project(input);
 RETURN jsonb_build_object('predecessor',committed_source->'lossReference','input',input,'projection',projection);
END $$;

-- Authenticate the closed tenant inventory against the accepted execution and
-- saved successor before reusing the historical position and reservation IDs.
CREATE FUNCTION ctp_paper.postexecution_preparation_inventory(basis jsonb,runtime jsonb,ts bigint) RETURNS jsonb
 LANGUAGE plpgsql SET search_path=pg_catalog SET timezone='UTC' AS $$
DECLARE t uuid:=NULLIF(current_setting('app.tenant_id',true),'')::uuid;
 c jsonb:=(basis #>> '{evidence,result,certificate,text}')::jsonb;
 saved jsonb:=(c #>> '{source,inventory,text}')::jsonb; receipt jsonb:=basis->'receipt';
 target jsonb:=basis #> '{evidence,result,target}'; owner jsonb:=target->'owner';
 a uuid:=(owner->>'accountId')::uuid; ids jsonb; catalog jsonb; account_id uuid; account_book jsonb;
 current_book jsonb; balance jsonb; cash jsonb:='[]'; quote text; prior ctp_paper.execution_commit%ROWTYPE;
 issued ctp_paper.admission_issuance%ROWTYPE; cap public.capability_snapshot%ROWTYPE;
 old_cap jsonb:=c #> '{source,capability}'; features jsonb; frequency integer;
BEGIN
 SELECT * INTO prior FROM ctp_paper.execution_commit WHERE tenant_id=t
  AND execution_key=c #>> '{source,request,executionKey}';
 IF NOT FOUND OR prior.account_id<>a THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 SELECT * INTO issued FROM ctp_paper.admission_issuance WHERE tenant_id=t
  AND reservation_id=(receipt->>'reservationId')::uuid;
 IF NOT FOUND OR issued.intent_id<>(target->>'intentId')::uuid OR issued.account_id<>a
  OR issued.notional<=0 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;

 SELECT jsonb_agg(id ORDER BY id),jsonb_agg(jsonb_build_object('accountId',id,
   'permissionEpoch',"permissionEpoch"::text,'reconciliationEpoch',"reconciliationEpoch"::text,
   'clientIdHighWatermark',"clientIdHighWatermark"::text,'version',version) ORDER BY id)
 INTO ids,catalog FROM public.exchange_account WHERE "tenantId"=t AND mode='PAPER' AND status='ACTIVE';
 IF ids IS DISTINCT FROM saved->'accountIds' OR catalog IS DISTINCT FROM saved->'catalog'
  OR EXISTS(SELECT 1 FROM public.exchange_account WHERE "tenantId"=t AND mode='PAPER' AND status<>'ACTIVE')
  OR (SELECT count(*) FROM ctp_portfolio.book WHERE "tenantId"=t AND mode='PAPER')<>jsonb_array_length(ids)
  OR EXISTS(SELECT 1 FROM public."order" WHERE "tenantId"=t AND "accountId"=a AND mode='PAPER'
   AND id NOT IN(prior.order_id,issued.order_id))
  OR EXISTS(SELECT 1 FROM public.order_intent WHERE "tenantId"=t AND "accountId"=a AND mode='PAPER'
   AND id NOT IN(prior.intent_id,issued.intent_id))
  OR EXISTS(SELECT 1 FROM public.risk_reservation WHERE "tenantId"=t AND mode='PAPER'
   AND id NOT IN(prior.reservation_id,issued.reservation_id))
  OR EXISTS(SELECT 1 FROM ctp_paper.attempt_start WHERE tenant_id=t AND attempt_id<>prior.attempt_id)
  OR EXISTS(SELECT 1 FROM ctp_paper.attempt_preparation WHERE tenant_id=t AND attempt_id<>prior.attempt_id)
  OR EXISTS(SELECT 1 FROM ctp_paper.execution_commit WHERE tenant_id=t AND execution_id<>prior.execution_id)
  OR EXISTS(SELECT 1 FROM public.algo_order WHERE "tenantId"=t AND mode='PAPER')
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;

 quote:=issued.quote;
 FOR account_id IN SELECT value::uuid FROM jsonb_array_elements_text(ids) LOOP
  IF account_id=a THEN
   current_book:=(basis #>> '{book,state}')::jsonb;
  ELSE
   SELECT value->'book' INTO STRICT account_book FROM jsonb_array_elements(saved->'books')
    WHERE value->>'accountId'=account_id::text;
   current_book:=ctp_paper.risk_portfolio_book(owner||jsonb_build_object('accountId',account_id),ts);
   IF current_book-'asOf' IS DISTINCT FROM account_book-'asOf' THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
   current_book:=((current_book #>> '{origin,receiptText}')::jsonb->>'stateText')::jsonb;
  END IF;
  SELECT value INTO STRICT balance FROM jsonb_array_elements(current_book->'balances') WHERE value->>'asset'=quote;
  IF ctp_admission.money(balance->'available') IS NOT TRUE THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
  cash:=cash||jsonb_build_array(jsonb_build_object('accountId',account_id,'available',balance->'available'));
 END LOOP;
 SELECT count(*) INTO frequency FROM public.order_intent WHERE "tenantId"=t AND mode='PAPER'
  AND "createdAt">=to_timestamp((ts-60000)::double precision/1000);

 SELECT * INTO cap FROM public.capability_snapshot WHERE id=issued.capability_id FOR SHARE;
 features:=cap.capabilities->'features';
 IF NOT FOUND OR cap.mode<>'PAPER' OR cap."accountMode"<>'SIMULATED' OR cap.market<>'SPOT'
  OR cap.exchange::text IS DISTINCT FROM issued.request #>> '{binding,profile,exchange}'
  OR cap.region IS DISTINCT FROM issued.request #>> '{binding,profile,region}'
  OR cap."profileVersion" IS DISTINCT FROM issued.request #>> '{binding,profile,profileVersion}'
  OR cap.capabilities->'adapterVersion' IS DISTINCT FROM old_cap->'adapterVersion'
  OR old_cap->>'modelHash' IS DISTINCT FROM encode(sha256(convert_to(ctp_admission.canonical(
    ((runtime #>> '{configuration,receiptText}')::jsonb) #> '{configuration,model}'),'UTF8')),'hex')
  OR cap."evidenceHash" IS DISTINCT FROM sha256(convert_to(features::text,'UTF8'))
  OR floor(extract(epoch FROM cap."verifiedAt")*1000)::bigint IS DISTINCT FROM (old_cap->>'checkedAt')::bigint
  OR floor(extract(epoch FROM cap."expiresAt")*1000)::bigint IS DISTINCT FROM (c->>'expiresAt')::bigint
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 RETURN jsonb_build_object('inventory',jsonb_build_object('accounts',cash,'notional',trim_scale(issued.notional)::text,
  'ordersInLastMinute',frequency),'capability',cap.capabilities);
EXCEPTION WHEN no_data_found OR too_many_rows OR invalid_text_representation OR numeric_value_out_of_range
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE';
END $$;

-- Diagnostic only over deployed migration 73. This read gathers the durable
-- prerequisites without extending the historical deadline or recording PREPARED.
CREATE FUNCTION ctp_paper.postexecution_preparation_facts(p jsonb) RETURNS jsonb
 LANGUAGE plpgsql SET search_path=pg_catalog SET timezone='UTC' AS $$
DECLARE origin jsonb:=p->'source'; binding jsonb:=origin #> '{admission,binding}';
 t uuid; a uuid; basis jsonb; target jsonb; receipt jsonb; owner jsonb; runtime jsonb;
 b ctp_portfolio.book%ROWTYPE; r public.risk_reservation%ROWTYPE;
 rules jsonb; platform jsonb; usr jsonb; ts bigint; expiry bigint; age integer;
 market_key jsonb; snapshot jsonb; trade jsonb; latest_ticker bigint; market jsonb; loss jsonb;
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
 IF (SELECT count(*) FROM (SELECT id FROM public.exchange_account WHERE "tenantId"=t AND mode='PAPER' LIMIT 101) q)>100
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_LIMIT'; END IF;
 PERFORM 1 FROM public.exchange_account WHERE "tenantId"=t AND mode='PAPER' ORDER BY id FOR UPDATE;
 IF NOT EXISTS(SELECT 1 FROM public.exchange_account WHERE "tenantId"=t AND id=a
  AND "permissionEpoch"=(origin #>> '{authorization,permissionEpoch}')::bigint AND status='ACTIVE' AND mode='PAPER')
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_SCOPE'; END IF;
 PERFORM 1 FROM ctp_portfolio.book WHERE "tenantId"=t AND mode='PAPER' ORDER BY "accountId",id FOR UPDATE;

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
 market:=jsonb_build_object('latestTickerAt',latest_ticker,
   'snapshot',jsonb_build_object('id',se.id,'revision',se.revision::text,'text',se.payload,'hash',encode(se.hash,'hex')),
   'trade',jsonb_build_object('id',te.id,'revision',te.revision::text,'text',te.payload,'hash',encode(te.hash,'hex')));
 loss:=ctp_paper.postexecution_preparation_loss(p,basis,market_key,market,ts,age);
 RETURN jsonb_build_object('kind','PAPER_POSTEXECUTION_PREPARATION_FACTS','basis',basis,'capturedAt',ts,
  'order',(target-'owner'-'dbInstrumentId'-'dbRuleId'-'command'-'createdAt'),
  'rule',rules,'book',jsonb_build_object('id',b.id,'revision',b.revision::text,'stateHash',encode(b.state_hash,'hex')),
  'reservation',jsonb_build_object('id',r.id,'decisionId',r."decisionId",'status',r.status,'revision','1','expiresAt',expiry),
  'policies',jsonb_build_array(platform,usr),'runtime',runtime,
  'market',market,'loss',loss)||ctp_paper.postexecution_preparation_inventory(basis,runtime,ts);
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
REVOKE ALL ON FUNCTION ctp_paper.postexecution_preparation_loss(jsonb,jsonb,jsonb,jsonb,bigint,integer) FROM PUBLIC,ctp_paper_risk_admission;
REVOKE ALL ON FUNCTION ctp_paper.postexecution_preparation_inventory(jsonb,jsonb,bigint) FROM PUBLIC,ctp_paper_risk_admission;

COMMIT;
