BEGIN;

-- Diagnostic only over deployed migration 73. This read gathers the durable
-- prerequisites without extending the historical deadline or recording PREPARED.
CREATE FUNCTION ctp_paper.postexecution_preparation_facts(p jsonb) RETURNS jsonb
 LANGUAGE plpgsql SET search_path=pg_catalog SET timezone='UTC' AS $$
DECLARE origin jsonb:=p->'source'; binding jsonb:=origin #> '{admission,binding}';
 t uuid; a uuid; basis jsonb; target jsonb; receipt jsonb; owner jsonb; runtime jsonb;
 b ctp_portfolio.book%ROWTYPE; r public.risk_reservation%ROWTYPE;
 rules jsonb; platform jsonb; usr jsonb; ts bigint; expiry bigint;
BEGIN
 IF ctp_paper.valid_admission_runtime() IS NOT TRUE THEN RAISE EXCEPTION 'PAPER_ADMISSION_ROLE_UNSAFE'; END IF;
 IF NOT coalesce(ctp_market.snapshot_keys(p,ARRAY['kind','key','source','target']),false)
  OR p->>'kind' IS DISTINCT FROM 'PAPER_POSTEXECUTION_PREPARATION_FACTS_READ'
  OR octet_length(p::text)>24576
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_INPUT'; END IF;
 t:=ctp_paper.execution_start_auth((origin-'executionKey')||jsonb_build_object('kind','PAPER_EXECUTION_START'));
 a:=(binding->>'accountId')::uuid;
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
 ts:=floor(extract(epoch FROM clock_timestamp())*1000)::bigint;
 expiry:=floor(extract(epoch FROM r."expiresAt")*1000)::bigint;
 IF expiry<=ts OR coalesce((rules->>'expiresAt')::bigint,0)<=ts THEN RAISE EXCEPTION 'PAPER_ADMISSION_EXPIRED'; END IF;
 RETURN jsonb_build_object('kind','PAPER_POSTEXECUTION_PREPARATION_FACTS','basis',basis,'capturedAt',ts,
  'order',(target-'owner'-'dbInstrumentId'-'dbRuleId'-'command'-'createdAt'),
  'rule',rules,'book',jsonb_build_object('id',b.id,'revision',b.revision::text,'stateHash',encode(b.state_hash,'hex')),
  'reservation',jsonb_build_object('id',r.id,'decisionId',r."decisionId",'status',r.status,'revision','1','expiresAt',expiry),
  'policies',jsonb_build_array(platform,usr),'runtime',runtime);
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
