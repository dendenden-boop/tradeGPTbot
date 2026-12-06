BEGIN;

-- Native diagnostic installed by the isolated database owner on top of 78.
-- The preview neither allocates the trade nor records execution effects.
CREATE TABLE ctp_paper.postexecution_start_origin (
 tenant_id uuid NOT NULL, event_id uuid NOT NULL, transaction_id xid8 NOT NULL,
 PRIMARY KEY(tenant_id,event_id),
 FOREIGN KEY(tenant_id,event_id) REFERENCES ctp_paper.postexecution_start_journal(tenant_id,event_id)
);
ALTER TABLE ctp_paper.postexecution_start_origin ENABLE ROW LEVEL SECURITY;
ALTER TABLE ctp_paper.postexecution_start_origin FORCE ROW LEVEL SECURITY;
CREATE POLICY postexecution_start_origin_tenant ON ctp_paper.postexecution_start_origin
 USING(tenant_id=NULLIF(current_setting('app.tenant_id',true),'')::uuid)
 WITH CHECK(tenant_id=NULLIF(current_setting('app.tenant_id',true),'')::uuid);
CREATE TRIGGER postexecution_start_origin_immutable BEFORE UPDATE OR DELETE ON ctp_paper.postexecution_start_origin
 FOR EACH ROW EXECUTE FUNCTION public.ctp_immutable_row();
CREATE TRIGGER postexecution_start_origin_no_truncate BEFORE TRUNCATE ON ctp_paper.postexecution_start_origin
 FOR EACH STATEMENT EXECUTE FUNCTION public.ctp_immutable_row();
REVOKE ALL ON ctp_paper.postexecution_start_origin FROM PUBLIC,ctp_paper_risk_admission;

CREATE FUNCTION ctp_paper.record_postexecution_start_origin() RETURNS trigger
 LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 -- Store the top-level xid even when START runs inside a savepoint.
 INSERT INTO ctp_paper.postexecution_start_origin(tenant_id,event_id,transaction_id)
 VALUES(NEW.tenant_id,NEW.event_id,pg_current_xact_id());
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION ctp_paper.record_postexecution_start_origin() FROM PUBLIC,ctp_paper_risk_admission;
CREATE TRIGGER record_postexecution_start_origin AFTER INSERT ON ctp_paper.postexecution_start_journal
 FOR EACH ROW EXECUTE FUNCTION ctp_paper.record_postexecution_start_origin();

-- Pure derivation for one direct Spot BUY successor. Inputs must come from
-- the authenticated execution source before any effects can be persisted.
CREATE FUNCTION ctp_paper.derive_successor_execution_effects(p jsonb) RETURNS jsonb
 LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog AS $$
DECLARE
 predecessor jsonb := p->'predecessor'; portfolio jsonb := p->'portfolio';
 old_frame jsonb := predecessor->'frame'; frame jsonb := p->'frame';
 old_book jsonb := old_frame->'book'; book jsonb := frame->'book';
 old_trade jsonb := old_frame->'trade'; trade jsonb := frame->'trade';
 old_admission jsonb := predecessor #> '{attempt,request,admission}';
 admission jsonb := p #> '{attempt,request,admission}';
 debit jsonb := p #> '{reservation,debits,0}';
 instrument jsonb := frame #> '{record,instrument}';
 base text := instrument->>'baseAsset'; quote text := instrument->>'quoteAsset';
 prior jsonb; prior_state jsonb; hold jsonb; shadow jsonb; effects jsonb; delta jsonb; state jsonb;
 prior_position jsonb; position jsonb; pending jsonb; key text; fees numeric; cash numeric;
BEGIN
 IF p IS NULL OR octet_length(p::text)>16777216
  OR NOT coalesce(ctp_market.snapshot_keys(p,ARRAY['now','attempt','frame','portfolio','original','reservation','predecessor']),false)
 THEN RAISE EXCEPTION 'PAPER_SUCCESSOR_EFFECTS_INPUT'; END IF;

 prior:=ctp_paper.derive_pristine_effects(predecessor);
 prior_state:=prior->'state';
 hold:=jsonb_build_object('id',debit->'holdId','asset',debit->'asset','amount',debit->'amount','status','RESERVED','reflected',false);
 SELECT (v->>'available')::numeric INTO cash FROM jsonb_array_elements(prior_state->'balances') v WHERE v->>'asset'=quote;
 IF prior #>> '{order,status}' NOT IN ('FILLED','EXPIRED')
  OR prior #>> '{reservation,status}' IS DISTINCT FROM 'RELEASED'
  OR prior_state->'holds' IS DISTINCT FROM '[]'::jsonb
  OR ctp_paper.execution_math_time(p #> '{original,now}')<=ctp_paper.execution_math_time(predecessor->'now')
  OR p #> '{reservation,watermarks,0,timestamp}' IS DISTINCT FROM p #> '{original,now}'
  OR debit->'holdId' IS NOT DISTINCT FROM prior #> '{reservation,debits,0,holdId}'
  OR debit->>'asset' IS DISTINCT FROM quote OR cash IS NULL
  OR cash<ctp_paper.execution_math_number(debit->'amount',true)
  OR portfolio IS DISTINCT FROM (prior_state||jsonb_build_object('holds',jsonb_build_array(hold)))
 THEN RAISE EXCEPTION 'PAPER_SUCCESSOR_EFFECTS_HISTORY'; END IF;

 IF admission->'binding' IS DISTINCT FROM old_admission->'binding'
  OR admission->'dbInstrumentId' IS DISTINCT FROM old_admission->'dbInstrumentId'
  OR p #> '{attempt,request,attemptId}' IS NOT DISTINCT FROM predecessor #> '{attempt,request,attemptId}'
  OR p #> '{attempt,lastEvent,id}' IS NOT DISTINCT FROM predecessor #> '{attempt,lastEvent,id}'
  OR admission #> '{command,clientOrderId}' IS NOT DISTINCT FROM old_admission #> '{command,clientOrderId}'
  OR frame->'model' IS DISTINCT FROM old_frame->'model'
 THEN RAISE EXCEPTION 'PAPER_SUCCESSOR_EFFECTS_SCOPE'; END IF;
 FOREACH key IN ARRAY ARRAY['orderId','intentId','decisionId','reservationId'] LOOP
  IF admission->key IS NOT DISTINCT FROM old_admission->key THEN RAISE EXCEPTION 'PAPER_SUCCESSOR_EFFECTS_SCOPE'; END IF;
 END LOOP;
 FOREACH key IN ARRAY ARRAY['id','baseAsset','quoteAsset'] LOOP
  IF instrument->key IS DISTINCT FROM old_frame #> ARRAY['record','instrument',key] THEN RAISE EXCEPTION 'PAPER_SUCCESSOR_EFFECTS_SCOPE'; END IF;
 END LOOP;

 -- Derive the increment with the published first-fill arithmetic. It checks
 -- the exact START, command, original debit, fill and hold watermark shape.
 -- The shadow state omits inventory and accumulated history only.
 shadow:=portfolio||jsonb_build_object('positions','[]'::jsonb,'pending','[]'::jsonb,'lastEconomicAt',NULL,'balances',
  coalesce((SELECT jsonb_agg(v ORDER BY n) FROM jsonb_array_elements(portfolio->'balances') WITH ORDINALITY t(v,n) WHERE v->>'asset'<>base),'[]'::jsonb));
 effects:=ctp_paper.derive_pristine_effects((p-'predecessor')||jsonb_build_object('portfolio',shadow));

 -- Source sequences have already been validated as integer strings. Numeric
 -- comparison preserves their full precision even beyond JavaScript's limit.
 IF (book->>'sourceSequence' IS NULL)<>(old_book->>'sourceSequence' IS NULL)
  OR (CASE WHEN book->>'sourceSequence' IS NULL THEN
    NOT coalesce((book->>'exchangeTime')::bigint>(old_book->>'exchangeTime')::bigint,false)
   ELSE (book->>'sourceSequence')::numeric<=(old_book->>'sourceSequence')::numeric
    OR coalesce((book->>'exchangeTime')::bigint<(old_book->>'exchangeTime')::bigint,false) END)
  OR (book->>'receivedAt')::bigint<=(old_book->>'receivedAt')::bigint
  OR trade->'tradeId' IS NOT DISTINCT FROM old_trade->'tradeId'
  OR trade->'identityScope' IS DISTINCT FROM old_trade->'identityScope'
  OR (trade->>'sourceSequence' IS NULL)<>(old_trade->>'sourceSequence' IS NULL)
  OR (trade->>'sourceSequence')::numeric<=(old_trade->>'sourceSequence')::numeric
  OR (trade->>'exchangeTime')::bigint<=(old_trade->>'exchangeTime')::bigint
  OR (trade->>'receivedAt')::bigint<=(old_trade->>'receivedAt')::bigint
 THEN RAISE EXCEPTION 'PAPER_SUCCESSOR_EFFECTS_LIQUIDITY'; END IF;

 delta:=effects->'state';
 state:=portfolio||jsonb_build_object('holds',delta->'holds');
 IF jsonb_array_length(effects->'fills')=0 THEN RETURN effects||jsonb_build_object('state',state); END IF;

 prior_position:=prior_state #> '{positions,0}';
 position:=delta #> '{positions,0}';
 IF coalesce((SELECT (v->>'total')::numeric FROM jsonb_array_elements(portfolio->'balances') v WHERE v->>'asset'=base),0)
  <>coalesce((prior_position->>'quantity')::numeric,0)
  OR EXISTS(SELECT 1 FROM jsonb_array_elements_text(delta->'pending') f(id) WHERE (portfolio->'pending') ? f.id)
 THEN RAISE EXCEPTION 'PAPER_SUCCESSOR_EFFECTS_HISTORY'; END IF;

 state:=ctp_paper.execution_math_cash(state,base,(position->>'quantity')::numeric);
 state:=ctp_paper.execution_math_cash(state,quote,-(effects #>> '{reservation,debits,0,spent}')::numeric);
 IF prior_position IS NOT NULL THEN
  fees:=(prior_position->>'feesQuote')::numeric+(position->>'feesQuote')::numeric;
  position:=prior_position||jsonb_build_object(
   'quantity',ctp_paper.execution_math_aggregate((prior_position->>'quantity')::numeric+(position->>'quantity')::numeric),
   'basis',ctp_paper.execution_math_aggregate((prior_position->>'basis')::numeric+(position->>'basis')::numeric),
   'feesQuote',ctp_paper.execution_math_aggregate(fees),
   'fees',CASE WHEN fees=0 THEN '{}'::jsonb ELSE jsonb_build_object(quote,ctp_paper.execution_math_aggregate(fees)) END);
 END IF;
 pending:=(state->'pending')||(delta->'pending');
 state:=state||jsonb_build_object('positions',jsonb_build_array(position),'pending',pending,'lastEconomicAt',delta->'lastEconomicAt');
 IF octet_length(ctp_admission.canonical(state))>1048576 THEN RAISE EXCEPTION 'PAPER_SUCCESSOR_EFFECTS_INPUT'; END IF;
 RETURN effects||jsonb_build_object('state',state);
END $$;

REVOKE ALL ON FUNCTION ctp_paper.derive_successor_execution_effects(jsonb) FROM PUBLIC,ctp_paper_risk_admission;

CREATE FUNCTION ctp_paper.successor_execution_source(p jsonb) RETURNS jsonb
 LANGUAGE plpgsql SET search_path=pg_catalog SET timezone='UTC' AS $$
DECLARE
 origin jsonb := p->'source'; binding jsonb := origin #> '{admission,binding}';
 t uuid; attempt uuid; request_key text := p->>'startKey'; semantic_request jsonb;
 saved ctp_paper.postexecution_start_journal%ROWTYPE;
 predecessor ctp_paper.execution_commit%ROWTYPE;
 facts jsonb; proof jsonb; basis jsonb; receipt jsonb; history jsonb;
 configuration jsonb; original jsonb; original_snapshot jsonb; original_trade jsonb;
 snapshot jsonb; trade jsonb; frame jsonb; portfolio jsonb; watermark jsonb; input jsonb; effects jsonb;
 native bytea; evaluated_at bigint; valid_until bigint; start_xid xid8;
BEGIN
 IF ctp_paper.valid_admission_runtime() IS NOT TRUE THEN RAISE EXCEPTION 'PAPER_ADMISSION_ROLE_UNSAFE'; END IF;
 IF NOT coalesce(ctp_market.snapshot_keys(p,ARRAY['kind','key','preparationKey','source','target','startKey']),false)
  OR p->>'kind' IS DISTINCT FROM 'PAPER_SUCCESSOR_EXECUTION_SOURCE_READ'
  OR octet_length(p::text)>24576 OR current_setting('transaction_isolation')<>'read committed'
  OR jsonb_typeof(p->'startKey') IS DISTINCT FROM 'string' OR request_key !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'
  OR jsonb_typeof(p->'preparationKey') IS DISTINCT FROM 'string' OR p->>'preparationKey' !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'
  OR jsonb_typeof(p->'key') IS DISTINCT FROM 'string' OR p->>'key' !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'
  OR NOT coalesce(ctp_market.snapshot_keys(origin,ARRAY['kind','executionKey','preparationKey','startKey','admission','authorization']),false)
  OR origin->>'kind' IS DISTINCT FROM 'PAPER_CURRENT_RISK_CERTIFY'
  OR NOT coalesce(ctp_market.snapshot_keys(p->'target',ARRAY['orderId','intentId','commandHash']),false)
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_INPUT'; END IF;
 t:=ctp_paper.execution_start_auth((origin-'executionKey')||jsonb_build_object('kind','PAPER_EXECUTION_START'));
 PERFORM ctp_paper.admission_lock((p->'target')||jsonb_build_object('binding',binding,'operation','PLACE'));
 semantic_request:=(p-'kind')||jsonb_build_object('source',origin-'authorization');

 SELECT prep.attempt_id INTO attempt FROM ctp_paper.postexecution_preparation_journal prep
  WHERE prep.tenant_id=t AND prep.preparation_key=p->>'preparationKey' AND prep.request=semantic_request-'startKey';
 IF attempt IS NULL THEN RAISE EXCEPTION 'PAPER_SUCCESSOR_EXECUTION_START_REQUIRED'; END IF;
 IF EXISTS(SELECT 1 FROM ctp_paper.postexecution_unknown_journal WHERE tenant_id=t AND attempt_id=attempt)
  OR EXISTS(SELECT 1 FROM ctp_paper.postexecution_start_ambiguity WHERE tenant_id=t AND attempt_id=attempt)
  OR EXISTS(SELECT 1 FROM ctp_paper.postexecution_not_sent_journal WHERE tenant_id=t AND attempt_id=attempt)
 THEN RAISE EXCEPTION 'PAPER_SUCCESSOR_EXECUTION_BLOCKED'; END IF;
 SELECT * INTO saved FROM ctp_paper.postexecution_start_journal WHERE tenant_id=t AND attempt_id=attempt;
 IF NOT FOUND OR saved.start_key IS DISTINCT FROM request_key OR saved.request IS DISTINCT FROM semantic_request
  OR NOT EXISTS(SELECT 1 FROM ctp_paper.postexecution_start_request q WHERE q.tenant_id=t AND q.start_key=request_key
   AND q.attempt_id=attempt AND q.request=semantic_request AND q.request_xid IS DISTINCT FROM pg_current_xact_id_if_assigned())
 THEN RAISE EXCEPTION 'PAPER_SUCCESSOR_EXECUTION_START_REQUIRED'; END IF;

 SELECT transaction_id INTO start_xid FROM ctp_paper.postexecution_start_origin
  WHERE tenant_id=t AND event_id=saved.event_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'PAPER_SUCCESSOR_EXECUTION_START_ORIGIN_REQUIRED'; END IF;
 IF start_xid=pg_current_xact_id_if_assigned() THEN RAISE EXCEPTION 'PAPER_SUCCESSOR_EXECUTION_START_UNCOMMITTED'; END IF;

 -- The existing capture locks market and account/book rows in the accepted
 -- order. Recompute Risk with the current evidence while those locks are held.
 facts:=ctp_paper.postexecution_preparation_facts((p-'startKey'-'preparationKey')
  ||jsonb_build_object('kind','PAPER_POSTEXECUTION_PREPARATION_FACTS_READ'));
 proof:=ctp_paper.postexecution_preparation_proof(facts);
 history:=ctp_paper.postexecution_start_request_call(p||jsonb_build_object('kind','PAPER_POSTEXECUTION_START_REQUEST_READ'),true);
 IF history->>'kind' IS DISTINCT FROM 'REPLAYED' OR history #>> '{start,kind}' IS DISTINCT FROM 'REPLAYED'
  OR history #> '{start,state}' IS DISTINCT FROM saved.state
  OR (history->>'requestedAt')::bigint>saved.started_ms
  OR (facts->>'capturedAt')::bigint<saved.started_ms
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;

 basis:=facts->'basis'; receipt:=basis->'receipt'; portfolio:=(basis #>> '{book,state}')::jsonb;
 SELECT x.* INTO STRICT predecessor FROM ctp_paper.postexecution_commitment s
  JOIN ctp_paper.execution_commit x ON x.tenant_id=s.tenant_id AND x.execution_id=s.execution_id
  WHERE s.tenant_id=t AND s.idempotency_key=p->>'key' AND s.reservation_id=saved.reservation_id;
 IF coalesce(predecessor.effects #>> '{order,status}','') NOT IN ('FILLED','EXPIRED')
  OR predecessor.effects #>> '{reservation,status}' IS DISTINCT FROM 'RELEASED'
  OR proof->'book' IS DISTINCT FROM saved.proof->'book'
  OR proof->'debit' IS DISTINCT FROM saved.proof->'debit'
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 SELECT jsonb_build_object('holdId',w."holdId",'timestamp',w.timestamp,'fingerprint',encode(w.fingerprint,'hex'),
   'released',w.released,'unknown',w.unknown) INTO STRICT watermark
 FROM ctp_portfolio.hold_watermark w
 WHERE w."tenantId"=t AND w.book=predecessor.book_id AND w."accountId"=predecessor.account_id AND w.mode='PAPER'
  AND w."holdId"=receipt #>> '{debits,0,holdId}' AND NOT w.released AND NOT w.unknown;
 IF watermark-'holdId' IS DISTINCT FROM basis->'watermark'
  OR (watermark->>'timestamp')::bigint<=predecessor.evaluated_ms
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;

 configuration:=(facts #>> '{runtime,configuration,receiptText}')::jsonb->'configuration';
 original:=(basis #>> '{evidence,result,certificate,text}')::jsonb;
 original_snapshot:=(original #>> '{source,market,snapshot,text}')::jsonb;
 original_trade:=(original #>> '{source,market,trade,text}')::jsonb->'trade';
 snapshot:=(facts #>> '{market,snapshot,text}')::jsonb;
 trade:=(facts #>> '{market,trade,text}')::jsonb->'trade';
 IF original_snapshot->'record' IS DISTINCT FROM snapshot->'record'
  OR (original #>> '{source,runtime,configuration,receiptText}')::jsonb->'configuration' IS DISTINCT FROM configuration
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 native:=sha256(convert_to(ctp_admission.canonical(jsonb_build_object('scope',trade->'scope',
  'instrumentId',trade->'instrumentId','identityScope',trade->'identityScope','tradeId',trade->'tradeId')),'UTF8'));
 IF EXISTS(SELECT 1 FROM ctp_paper.execution_liquidity l WHERE l.tenant_id=t AND l.account_id=predecessor.account_id
  AND l.configuration_id=(configuration->>'id')::uuid AND l.native_identity=native)
 THEN RAISE EXCEPTION 'PAPER_SUCCESSOR_EXECUTION_LIQUIDITY_USED'; END IF;
 frame:=jsonb_build_object('model',configuration->'model','record',snapshot->'record','book',snapshot->'book','trade',trade,
  'volumeUsed','0','asksUsed',(SELECT jsonb_agg('0'::text ORDER BY ordinality) FROM jsonb_array_elements(snapshot #> '{book,asks}') WITH ORDINALITY),
  'bidsUsed',(SELECT jsonb_agg('0'::text ORDER BY ordinality) FROM jsonb_array_elements(snapshot #> '{book,bids}') WITH ORDINALITY));
 evaluated_at:=floor(extract(epoch FROM clock_timestamp())*1000)::bigint;
 valid_until:=(proof->>'validUntil')::bigint;
 IF valid_until IS NULL OR evaluated_at>=valid_until THEN RAISE EXCEPTION 'PAPER_ADMISSION_EXPIRED'; END IF;
 input:=jsonb_build_object('now',evaluated_at,'attempt',saved.state,'frame',frame,'portfolio',portfolio,'predecessor',predecessor.input,
  'original',jsonb_build_object('now',watermark->'timestamp','model',configuration->'model','record',original_snapshot->'record',
   'book',original_snapshot->'book','trade',original_trade),
  'reservation',jsonb_build_object('id',receipt->'reservationId','decisionId',receipt->'decisionId','orderId',receipt->'orderId',
   'intentId',receipt->'intentId','revision','1','status','ACTIVE','debits',receipt->'debits','watermarks',jsonb_build_array(watermark)));
 effects:=ctp_paper.derive_successor_execution_effects(input);
 IF floor(extract(epoch FROM clock_timestamp())*1000)::bigint>=valid_until THEN RAISE EXCEPTION 'PAPER_ADMISSION_EXPIRED'; END IF;
 RETURN jsonb_build_object('kind','PAPER_SUCCESSOR_EXECUTION_SOURCE','requestedAt',history->'requestedAt',
  'input',input,'proof',proof,'configurationId',configuration->'id','nativeIdentity',encode(native,'hex'),'effects',effects);
EXCEPTION WHEN no_data_found OR too_many_rows OR invalid_text_representation OR numeric_value_out_of_range
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE';
END $$;

REVOKE ALL ON FUNCTION ctp_paper.successor_execution_source(jsonb) FROM PUBLIC,ctp_paper_risk_admission;

CREATE OR REPLACE FUNCTION ctp_paper.reconcile_admission(p jsonb) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$ BEGIN
 IF p->>'kind'='PAPER_SUCCESSOR_EXECUTION_SOURCE_READ' THEN RETURN ctp_paper.successor_execution_source(p); END IF;
 IF p->>'kind'='PAPER_POSTEXECUTION_START_AMBIGUITY_READ' THEN RETURN ctp_paper.postexecution_start_ambiguity_call(p,true); END IF;
 IF p->>'kind'='PAPER_POSTEXECUTION_START_REQUEST_READ' THEN RETURN ctp_paper.postexecution_start_request_call(p,true); END IF;
 IF p->>'kind'='PAPER_POSTEXECUTION_UNKNOWN_READ' THEN RETURN ctp_paper.postexecution_unknown_call(p,true); END IF;
 IF p->>'kind'='PAPER_POSTEXECUTION_NOT_SENT_READ' THEN RETURN ctp_paper.postexecution_not_sent_call(p,true); END IF;
 IF p->>'kind'='PAPER_POSTEXECUTION_STARTED_READ' THEN RETURN ctp_paper.postexecution_start_journal_call(p,true); END IF;
 IF p->>'kind'='PAPER_POSTEXECUTION_PREPARATION_FACTS_READ' THEN RETURN ctp_paper.postexecution_preparation_facts(p); END IF;
 IF p->>'kind'='PAPER_POSTEXECUTION_PREPARATION_CHECK' THEN RETURN ctp_paper.postexecution_preparation_check(p); END IF;
 IF p->>'kind'='PAPER_POSTEXECUTION_PREPARED_READ' THEN RETURN ctp_paper.postexecution_preparation_journal_call(p,true); END IF;
 IF p->>'kind'='PAPER_POSTEXECUTION_BASIS_READ' THEN RETURN ctp_paper.postexecution_basis(p); END IF;
 IF p->>'kind'='PAPER_POSTEXECUTION_READ' THEN RETURN ctp_paper.postexecution_reserve(p,true); END IF;
 RETURN ctp_paper.reconcile_admission_before_postexecution(p);
END $$;

COMMIT;
