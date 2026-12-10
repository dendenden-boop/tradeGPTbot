BEGIN;

-- Server-owned activation. The migration grants no activation and seeds no rows.
CREATE TABLE ctp_paper.successor_execution_enabled (
 tenant_id uuid NOT NULL,
 account_id uuid NOT NULL,
 PRIMARY KEY(tenant_id,account_id)
);
ALTER TABLE ctp_paper.successor_execution_enabled ENABLE ROW LEVEL SECURITY;
ALTER TABLE ctp_paper.successor_execution_enabled FORCE ROW LEVEL SECURITY;
CREATE POLICY successor_execution_enabled_tenant ON ctp_paper.successor_execution_enabled
 USING(tenant_id=NULLIF(current_setting('app.tenant_id',true),'')::uuid)
 WITH CHECK(tenant_id=NULLIF(current_setting('app.tenant_id',true),'')::uuid);
REVOKE ALL ON ctp_paper.successor_execution_enabled FROM PUBLIC,ctp_paper_risk_admission;

-- The private claim is a one-use authorization for this exact attempt and trade.
-- It cannot commit until the accounting writer has adopted the same effects.
CREATE TABLE ctp_paper.successor_execution_stage (
 tenant_id uuid NOT NULL,
 execution_key text NOT NULL CHECK(execution_key ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'),
 execution_id uuid NOT NULL,
 attempt_id uuid NOT NULL,
 reservation_id uuid NOT NULL,
 account_id uuid NOT NULL,
 book_id uuid NOT NULL,
 previous_revision bigint NOT NULL,
 previous_hash bytea NOT NULL CHECK(octet_length(previous_hash)=32),
 state_hash bytea NOT NULL CHECK(octet_length(state_hash)=32),
 configuration_id uuid NOT NULL,
 native_identity bytea NOT NULL CHECK(octet_length(native_identity)=32),
 request jsonb NOT NULL CHECK(octet_length(request::text)<=24576),
 source jsonb NOT NULL CHECK(octet_length(source::text)<=16777216),
 PRIMARY KEY(tenant_id,execution_key),
 UNIQUE(tenant_id,execution_id),
 UNIQUE(tenant_id,attempt_id),
 UNIQUE(tenant_id,reservation_id),
 UNIQUE(tenant_id,account_id,configuration_id,native_identity),
 FOREIGN KEY(tenant_id,attempt_id) REFERENCES ctp_paper.postexecution_start_journal(tenant_id,attempt_id),
 FOREIGN KEY(tenant_id,reservation_id) REFERENCES ctp_paper.postexecution_commitment(tenant_id,reservation_id),
 FOREIGN KEY(tenant_id,book_id,previous_revision,previous_hash)
  REFERENCES ctp_paper.admission_book_event(tenant_id,book_id,revision,state_hash)
);
ALTER TABLE ctp_paper.successor_execution_stage ENABLE ROW LEVEL SECURITY;
ALTER TABLE ctp_paper.successor_execution_stage FORCE ROW LEVEL SECURITY;
CREATE POLICY successor_execution_stage_tenant ON ctp_paper.successor_execution_stage
 USING(tenant_id=NULLIF(current_setting('app.tenant_id',true),'')::uuid)
 WITH CHECK(tenant_id=NULLIF(current_setting('app.tenant_id',true),'')::uuid);
CREATE TRIGGER successor_execution_stage_immutable BEFORE UPDATE OR DELETE ON ctp_paper.successor_execution_stage
 FOR EACH ROW EXECUTE FUNCTION public.ctp_immutable_row();
CREATE TRIGGER successor_execution_stage_no_truncate BEFORE TRUNCATE ON ctp_paper.successor_execution_stage
 FOR EACH STATEMENT EXECUTE FUNCTION public.ctp_immutable_row();
REVOKE ALL ON ctp_paper.successor_execution_stage FROM PUBLIC,ctp_paper_risk_admission;

CREATE FUNCTION ctp_paper.check_successor_execution_complete() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
 committed ctp_paper.execution_commit%ROWTYPE;
 allocation ctp_paper.execution_liquidity%ROWTYPE;
BEGIN
 IF NEW.tenant_id IS DISTINCT FROM NULLIF(current_setting('app.tenant_id',true),'')::uuid
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_SCOPE' USING ERRCODE='23514'; END IF;
 SELECT * INTO committed FROM ctp_paper.execution_commit
  WHERE tenant_id=NEW.tenant_id AND execution_id=NEW.execution_id;
 IF NOT FOUND OR ROW(committed.execution_key,committed.attempt_id,committed.reservation_id,
  committed.account_id,committed.book_id,committed.previous_revision,committed.previous_hash,
  committed.revision,committed.state_hash,committed.input,committed.effects,
  committed.evaluated_ms,committed.valid_until_ms)
 IS DISTINCT FROM ROW(NEW.execution_key,NEW.attempt_id,NEW.reservation_id,
  NEW.account_id,NEW.book_id,NEW.previous_revision,NEW.previous_hash,
  NEW.previous_revision+1,NEW.state_hash,NEW.source->'input',NEW.source->'effects',
  (NEW.source #>> '{input,now}')::bigint,(NEW.source #>> '{proof,validUntil}')::bigint)
 THEN RAISE EXCEPTION 'PAPER_SUCCESSOR_EXECUTION_INCOMPLETE' USING ERRCODE='23514'; END IF;
 SELECT * INTO allocation FROM ctp_paper.execution_liquidity
  WHERE tenant_id=NEW.tenant_id AND execution_id=NEW.execution_id;
 IF NOT FOUND OR ROW(allocation.account_id,allocation.configuration_id,allocation.native_identity,
  allocation.frame_before,allocation.frame_after)
 IS DISTINCT FROM ROW(NEW.account_id,NEW.configuration_id,NEW.native_identity,
  NEW.source #> '{input,frame}',NEW.source #> '{effects,execution,frame}')
 THEN RAISE EXCEPTION 'PAPER_SUCCESSOR_EXECUTION_INCOMPLETE' USING ERRCODE='23514'; END IF;
 PERFORM ctp_paper.validate_committed_execution(NEW.tenant_id,NEW.execution_key);
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER paper_successor_execution_complete AFTER INSERT ON ctp_paper.successor_execution_stage
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ctp_paper.check_successor_execution_complete();

CREATE FUNCTION ctp_paper.stage_successor_execution(p jsonb) RETURNS jsonb
 LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE
 tenant uuid := NULLIF(current_setting('app.tenant_id',true),'')::uuid;
 origin jsonb := p->'source';
 captured jsonb;
 execution_input jsonb;
 effects jsonb;
 admission jsonb;
 saved ctp_paper.successor_execution_stage%ROWTYPE;
BEGIN
 IF ctp_paper.valid_admission_runtime() IS NOT TRUE THEN RAISE EXCEPTION 'PAPER_ADMISSION_ROLE_UNSAFE'; END IF;
 IF NOT coalesce(ctp_market.snapshot_keys(p,ARRAY['kind','key','preparationKey','startKey','source','target','executionKey']),false)
  OR p->>'kind' IS DISTINCT FROM 'PAPER_SUCCESSOR_EXECUTION_STAGE' OR octet_length(p::text)>24576
  OR jsonb_typeof(p->'executionKey') IS DISTINCT FROM 'string'
  OR p->>'executionKey' !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_INPUT'; END IF;
 -- An authenticated conflict remains a conflict after the offer expires.
 -- Uniqueness on insert still protects requests that raced the lookup.
 IF EXISTS(SELECT 1 FROM ctp_paper.successor_execution_stage s WHERE s.tenant_id=tenant
  AND (s.execution_key=p->>'executionKey' OR (s.account_id::text=origin #>> '{admission,binding,accountId}'
   AND s.attempt_id=(SELECT j.attempt_id FROM ctp_paper.postexecution_start_journal j
    WHERE j.tenant_id=tenant AND j.start_key=p->>'startKey'))))
  OR EXISTS(SELECT 1 FROM ctp_paper.execution_commit x WHERE x.tenant_id=tenant AND x.execution_key=p->>'executionKey')
 THEN
  PERFORM ctp_paper.execution_start_auth((origin-'executionKey')||jsonb_build_object('kind','PAPER_EXECUTION_START'));
  PERFORM ctp_paper.admission_lock((p->'target')||jsonb_build_object('binding',origin #> '{admission,binding}','operation','PLACE'));
  RAISE EXCEPTION 'PAPER_SUCCESSOR_EXECUTION_CONFLICT' USING ERRCODE='23505';
 END IF;
 captured:=ctp_paper.successor_execution_source((p-'executionKey')||jsonb_build_object('kind','PAPER_SUCCESSOR_EXECUTION_SOURCE_READ'));
 execution_input:=captured->'input';
 effects:=captured->'effects';
 IF effects #>> '{execution,status}'='WAITING' THEN RETURN jsonb_build_object('kind','WAITING'); END IF;
 admission:=execution_input #> '{attempt,request,admission}';
 -- The source now holds the tenant lock. Recheck the other journal's key
 -- after waiting for any in-flight execution on a different account.
 IF EXISTS(SELECT 1 FROM ctp_paper.execution_commit x WHERE x.tenant_id=tenant AND x.execution_key=p->>'executionKey')
 THEN RAISE EXCEPTION 'PAPER_SUCCESSOR_EXECUTION_CONFLICT' USING ERRCODE='23505'; END IF;
 INSERT INTO ctp_paper.successor_execution_stage(
  tenant_id,execution_key,execution_id,attempt_id,reservation_id,account_id,book_id,
  previous_revision,previous_hash,state_hash,configuration_id,native_identity,request,source)
 VALUES ((admission #>> '{binding,tenantId}')::uuid,p->>'executionKey',gen_random_uuid(),
  (execution_input #>> '{attempt,request,attemptId}')::uuid,(admission->>'reservationId')::uuid,
  (admission #>> '{binding,accountId}')::uuid,(captured #>> '{proof,book,id}')::uuid,
  (captured #>> '{proof,book,revision}')::bigint,decode(captured #>> '{proof,book,stateHash}','hex'),
  sha256(convert_to(ctp_admission.canonical(effects->'state'),'UTF8')),
  (captured->>'configurationId')::uuid,decode(captured->>'nativeIdentity','hex'),
  p-'kind',captured)
 ON CONFLICT DO NOTHING RETURNING * INTO saved;
 IF NOT FOUND THEN RAISE EXCEPTION 'PAPER_SUCCESSOR_EXECUTION_CONFLICT' USING ERRCODE='23505'; END IF;
 RETURN jsonb_build_object('kind','STAGED','executionKey',saved.execution_key,
  'executionId',saved.execution_id,'order',effects->'order','nativeIdentity',captured->'nativeIdentity');
END $$;
REVOKE ALL ON FUNCTION ctp_paper.check_successor_execution_complete(),ctp_paper.stage_successor_execution(jsonb)
 FROM PUBLIC,ctp_paper_risk_admission;

ALTER TABLE ctp_paper.execution_commit DROP CONSTRAINT execution_commit_tenant_id_book_id_key;
CREATE UNIQUE INDEX execution_commit_pristine_book ON ctp_paper.execution_commit(tenant_id,book_id)
 WHERE NOT (input ? 'predecessor');
CREATE UNIQUE INDEX execution_commit_successor_book ON ctp_paper.execution_commit(tenant_id,book_id)
 WHERE (input ? 'predecessor');

CREATE FUNCTION ctp_paper.execution_commit_receipt(x ctp_paper.execution_commit, receipt_version text) RETURNS jsonb
 LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('kind','PAPER_EXECUTION_COMMIT_RECEIPT','version',receipt_version,
  'executionKey',x.execution_key,'executionId',x.execution_id::text,'attemptId',x.attempt_id::text,'orderId',x.order_id::text,
  'intentId',x.intent_id::text,'reservationId',x.reservation_id::text,'order',(x.effects->'order')-'orderId'-'intentId',
  'reservation',(x.effects->'reservation')-'id'-'decisionId'-'debits','fillIds',to_jsonb(x.fill_ids),'ledgerTransactionIds',to_jsonb(x.ledger_ids))
$$;

CREATE FUNCTION ctp_paper.derive_successor_execution_commit(x ctp_paper.execution_commit) RETURNS ctp_paper.execution_commit
 LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE saved ctp_paper.successor_execution_stage%ROWTYPE; admission jsonb; n integer;
BEGIN
 SELECT * INTO saved FROM ctp_paper.successor_execution_stage WHERE tenant_id=x.tenant_id AND execution_key=x.execution_key;
 IF NOT FOUND OR x.request IS DISTINCT FROM jsonb_build_object('successor',saved.request #- '{source,authorization}')
  OR x.authorization_epochs IS DISTINCT FROM saved.request #> '{source,authorization}'
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 x.input:=saved.source->'input';x.effects:=saved.source->'effects';
 x.source:=saved.source||jsonb_build_object('started',jsonb_build_object('capture',jsonb_build_object('configurationId',saved.configuration_id)));
 admission:=x.input #> '{attempt,request,admission}';
 x.execution_id:=saved.execution_id;x.attempt_id:=saved.attempt_id;x.reservation_id:=saved.reservation_id;
 x.intent_id:=(admission->>'intentId')::uuid;x.order_id:=(admission->>'orderId')::uuid;
 x.account_id:=saved.account_id;x.book_id:=saved.book_id;
 x.previous_revision:=saved.previous_revision;x.previous_hash:=saved.previous_hash;
 x.revision:=saved.previous_revision+1;x.state_hash:=saved.state_hash;
 x.evaluated_ms:=(x.input->>'now')::bigint;x.valid_until_ms:=(saved.source #>> '{proof,validUntil}')::bigint;
 IF floor(extract(epoch FROM clock_timestamp())*1000)::bigint>=x.valid_until_ms
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EXPIRED'; END IF;
 n:=jsonb_array_length(x.effects->'fills');
 SELECT coalesce(array_agg(gen_random_uuid() ORDER BY v),'{}'::uuid[]) INTO x.fill_ids FROM generate_series(1,n) v;
 SELECT coalesce(array_agg(gen_random_uuid() ORDER BY v),'{}'::uuid[]) INTO x.ledger_ids FROM generate_series(1,n) v;
 x.receipt:=ctp_paper.execution_commit_receipt(x,'paper-direct-successor-execution-v1');
 x.seal:=ctp_paper.execution_commit_seal(x);
 RETURN x;
END $$;

CREATE OR REPLACE FUNCTION ctp_paper.derive_execution_commit() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog SET timezone='UTC' AS $$
DECLARE p jsonb; validated jsonb; captured jsonb; candidate jsonb; market jsonb; frame jsonb; wm jsonb;
 i ctp_paper.admission_issuance%ROWTYPE; n integer; until_ms bigint;
BEGIN
 IF NEW.tenant_id IS DISTINCT FROM NULLIF(current_setting('app.tenant_id',true),'')::uuid
  OR NOT coalesce(ctp_market.snapshot_keys(NEW.request,ARRAY['executionKey','preparationKey','startKey','admission'])
   OR ctp_market.snapshot_keys(NEW.request,ARRAY['successor']),false)
  OR coalesce(NEW.request->>'executionKey',NEW.request #>> '{successor,executionKey}') IS DISTINCT FROM NEW.execution_key
  OR (to_jsonb(NEW)-ARRAY['tenant_id','execution_key','request','authorization_epochs']) IS DISTINCT FROM
    jsonb_build_object('execution_id',NULL,'attempt_id',NULL,'reservation_id',NULL,'intent_id',NULL,'order_id',NULL,
     'account_id',NULL,'book_id',NULL,'previous_revision',NULL,'previous_hash',NULL,'revision',NULL,'state_hash',NULL,
     'evaluated_ms',NULL,'valid_until_ms',NULL,'source',NULL,'input',NULL,'effects',NULL,'receipt',NULL,'fill_ids',NULL,'ledger_ids',NULL,'seal',NULL)
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 IF NEW.request ? 'successor' THEN RETURN ctp_paper.derive_successor_execution_commit(NEW); END IF;
 p:=(NEW.request-'executionKey')||jsonb_build_object('kind','PAPER_EXECUTION_START','authorization',NEW.authorization_epochs);
 validated:=ctp_paper.validate_execution_commit(p);NEW.source:=validated->'source';
 captured:=NEW.source->'started'->'capture';candidate:=captured->'candidates'->0;market:=captured->'market';
 SELECT * INTO i FROM ctp_paper.admission_issuance WHERE tenant_id=NEW.tenant_id AND intent_id=(candidate->>'intentId')::uuid;
 -- Deliberately narrow first financial transition. Historical/continued books
 -- and multiple contenders must use a future independently certified writer.
 IF NOT FOUND OR (SELECT count(*) FROM ctp_paper.admission_issuance WHERE tenant_id=NEW.tenant_id AND book_id=i.book_id)<>1
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_UNSUPPORTED'; END IF;
 SELECT jsonb_build_object('holdId',"holdId",'timestamp',timestamp,'fingerprint',encode(fingerprint,'hex'),'released',released,'unknown',unknown)
 INTO wm FROM ctp_portfolio.hold_watermark WHERE "tenantId"=NEW.tenant_id AND book=i.book_id AND "holdId"=i.response->'debits'->0->>'holdId';
 IF NOT FOUND THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 NEW.evaluated_ms:=floor(extract(epoch FROM clock_timestamp())*1000)::bigint;
 until_ms:=(validated->'validation'->>'validUntil')::bigint;
 NEW.valid_until_ms:=until_ms;
 IF NEW.evaluated_ms>=until_ms THEN RAISE EXCEPTION 'PAPER_ADMISSION_EXPIRED'; END IF;
 frame:=jsonb_build_object('model',captured->'model','record',market->'record','book',market->'book','trade',market->'trade',
  'volumeUsed','0','asksUsed',(SELECT jsonb_agg('0'::text ORDER BY ordinality) FROM jsonb_array_elements(market->'book'->'asks') WITH ORDINALITY),
  'bidsUsed',(SELECT jsonb_agg('0'::text ORDER BY ordinality) FROM jsonb_array_elements(market->'book'->'bids') WITH ORDINALITY));
 NEW.input:=jsonb_build_object('now',NEW.evaluated_ms,'attempt',NEW.source->'started'->'journal'->'state','frame',frame,
  'portfolio',(captured->'portfolio'->>'stateText')::jsonb,
  'original',jsonb_build_object('now',i.created_ms,'model',i.response->'budget'->'model','record',i.response->'budget'->'record',
   'book',i.response->'budget'->'book','trade',i.response->'budget'->'trade'),
  'reservation',jsonb_build_object('id',i.reservation_id::text,'decisionId',i.decision_id::text,'orderId',i.order_id::text,
   'intentId',i.intent_id::text,'revision','1','status','ACTIVE','debits',i.response->'debits','watermarks',jsonb_build_array(wm)));
 NEW.effects:=ctp_paper.derive_pristine_effects(NEW.input);
 IF NEW.effects->'execution'->>'status'='WAITING' THEN RAISE EXCEPTION 'PAPER_ADMISSION_LIMIT'; END IF;
 NEW.execution_id:=gen_random_uuid();NEW.attempt_id:=(NEW.input->'attempt'->'request'->>'attemptId')::uuid;
 NEW.intent_id:=i.intent_id;NEW.order_id:=i.order_id;NEW.reservation_id:=i.reservation_id;NEW.account_id:=i.account_id;NEW.book_id:=i.book_id;
 NEW.previous_revision:=(captured->'portfolio'->>'revision')::bigint;NEW.previous_hash:=decode(captured->'portfolio'->>'hash','hex');
 NEW.revision:=NEW.previous_revision+1;NEW.state_hash:=sha256(convert_to(ctp_admission.canonical(NEW.effects->'state'),'UTF8'));
 n:=jsonb_array_length(NEW.effects->'fills');
 SELECT coalesce(array_agg(gen_random_uuid() ORDER BY v),'{}'::uuid[]) INTO NEW.fill_ids FROM generate_series(1,n) v;
 SELECT coalesce(array_agg(gen_random_uuid() ORDER BY v),'{}'::uuid[]) INTO NEW.ledger_ids FROM generate_series(1,n) v;
 NEW.receipt:=ctp_paper.execution_commit_receipt(NEW,'paper-pristine-execution-v1');
 NEW.seal:=ctp_paper.execution_commit_seal(NEW);
 RETURN NEW;
EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range OR division_by_zero THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE';
END $$;

CREATE FUNCTION ctp_paper.validate_execution_effect_rows(
 x ctp_paper.execution_commit,i ctp_paper.admission_issuance,watermark_count integer,
 account_fill_ids uuid[],account_ledger_ids uuid[],receipt_version text
) RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE t uuid:=x.tenant_id; o public."order"%ROWTYPE; r public.risk_reservation%ROWTYPE;
 j ctp_paper.reservation_state_event%ROWTYPE; wm ctp_portfolio.hold_watermark%ROWTYPE;
 f public.fill%ROWTYPE; l public.ledger_transaction%ROWTYPE; fee public.fee%ROWTYPE;
 item jsonb; event jsonb; change jsonb; event_payload text; n integer:=0; notional numeric:=0; native bytea;
BEGIN
 SELECT * INTO r FROM public.risk_reservation WHERE "tenantId"=t AND id=x.reservation_id;
 IF NOT FOUND OR ROW(r."intentId",r."accountId",r."decisionId",r.mode,r.status,r.version,r."consumedAmount",r."vectorSize",r."paperLegacy")
  IS DISTINCT FROM ROW(x.intent_id,x.account_id,i.decision_id,'PAPER'::public."TradingMode",'ACTIVE'::public."ReservationStatus",0,0::numeric,1,false)
  OR r.asset IS NOT NULL OR r.amount IS NOT NULL OR r."budgetId" IS NOT NULL OR r."releasedAt" IS NOT NULL
  OR (SELECT count(*) FROM ctp_paper.reservation_state_event WHERE tenant_id=t AND reservation_id=x.reservation_id)<>2
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 SELECT * INTO j FROM ctp_paper.reservation_state_event WHERE tenant_id=t AND reservation_id=x.reservation_id AND revision=2;
 IF NOT FOUND OR ROW(j.intent_id,j.account_id,j.event_id,j.status,j.observed_ms)
  IS DISTINCT FROM ROW(x.intent_id,x.account_id,x.execution_id,x.effects->'reservation'->>'status',x.evaluated_ms)
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 change:=x.effects->'holdChanges'->0;
 SELECT * INTO wm FROM ctp_portfolio.hold_watermark WHERE "tenantId"=t AND book=x.book_id AND "holdId"=i.response->'debits'->0->>'holdId';
 IF NOT FOUND OR jsonb_build_object('timestamp',wm.timestamp,'fingerprint',encode(wm.fingerprint,'hex'),'released',wm.released,'unknown',wm.unknown)
  IS DISTINCT FROM change->'watermark' OR (SELECT count(*) FROM ctp_portfolio.hold_watermark WHERE "tenantId"=t AND book=x.book_id)<>watermark_count
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 event:=change->'event';event_payload:=ctp_admission.canonical(event);
 IF NOT EXISTS(SELECT 1 FROM ctp_portfolio.evidence v WHERE v."tenantId"=t AND v.book=x.book_id AND v.id=event->>'id'
  AND v.payload=event_payload AND v.fingerprint=sha256(convert_to(v.payload,'UTF8')) AND v.ledger IS NULL)
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(x.effects->'fills') WITH ORDINALITY ORDER BY ordinality LOOP
  n:=n+1;event:=item->'event';notional:=notional+(event->>'quantity')::numeric*(event->>'price')::numeric;
  SELECT * INTO f FROM public.fill WHERE "tenantId"=t AND id=x.fill_ids[n];
  IF NOT FOUND OR ROW(f."orderId",f."accountId",f.mode,f."instrumentId",f."ruleVersionId",f."tradeId",f.market,f."executionIdentity",f."exchangeTradeId",f.side,f."liquidityRole",f."baseAsset",f."quoteAsset",f.quantity,f.price,f."quoteAmount",f.timestamp,f."receivedAt",f."evidenceHash")
   IS DISTINCT FROM ROW(x.order_id,x.account_id,'PAPER'::public."TradingMode",(x.input->'attempt'->'request'->'admission'->>'dbInstrumentId')::uuid,
    i.rule_id,NULL::uuid,'SPOT'::public."MarketType",'paper-fill:'||(item->>'fillId'),NULL::varchar,'BUY'::public."OrderSide",'TAKER'::public."LiquidityRole",
    i.base::varchar,i.quote::varchar,(event->>'quantity')::numeric,(event->>'price')::numeric,(event->>'quantity')::numeric*(event->>'price')::numeric,
    to_timestamp(x.evaluated_ms::double precision/1000),to_timestamp(x.evaluated_ms::double precision/1000),sha256(convert_to(ctp_admission.canonical(event),'UTF8')))
  THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
  SELECT * INTO l FROM public.ledger_transaction WHERE "tenantId"=t AND id=x.ledger_ids[n];
  IF NOT FOUND OR ROW(l."accountId",l.mode,l.cause,l."causeIdentity",l."fillId",l."fundingPaymentId",l."correctionOfId",l."effectiveAt",l."descriptionCode")
   IS DISTINCT FROM ROW(x.account_id,'PAPER'::public."TradingMode",'FILL'::public."LedgerCause",'paper-fill:'||(item->>'fillId'),f.id,NULL::uuid,NULL::uuid,
    to_timestamp(x.evaluated_ms::double precision/1000),'PAPER_SPOT_BUY_EXECUTION'::varchar)
   OR NOT EXISTS(SELECT 1 FROM ctp_internal.ledger_seal WHERE "tenantId"=t AND "transactionId"=l.id)
   OR (SELECT jsonb_agg(jsonb_build_object('asset',asset,'bucket',bucket::text,'amount',trim_scale(amount)::text) ORDER BY "entryIndex")
       FROM public.ledger_entry WHERE "tenantId"=t AND "transactionId"=l.id) IS DISTINCT FROM item->'postings'
  THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
  IF jsonb_array_length(event->'fees')=0 THEN
   IF EXISTS(SELECT 1 FROM public.fee WHERE "tenantId"=t AND "fillId"=f.id) THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
  ELSE
   SELECT * INTO fee FROM public.fee WHERE "tenantId"=t AND "fillId"=f.id;
   IF NOT FOUND OR (SELECT count(*) FROM public.fee WHERE "tenantId"=t AND "fillId"=f.id)<>1
    OR ROW(fee."accountId",fee.mode,fee."ledgerTransactionId",fee."feeIdentity",fee.asset,fee.kind,fee.amount,fee.rate,fee.timestamp)
    IS DISTINCT FROM ROW(x.account_id,'PAPER'::public."TradingMode",l.id,'paper-fee:'||(item->>'fillId'),i.quote::varchar,'CHARGE'::public."FeeKind",
     (event->'fees'->0->>'amount')::numeric,(x.input->'frame'->'model'->>'takerFeeRate')::numeric,to_timestamp(x.evaluated_ms::double precision/1000))
   THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
  END IF;
  event_payload:=ctp_admission.canonical(event);
  IF NOT EXISTS(SELECT 1 FROM ctp_portfolio.evidence v WHERE v."tenantId"=t AND v.book=x.book_id AND v.id=event->>'id'
   AND v.payload=event_payload AND v.fingerprint=sha256(convert_to(v.payload,'UTF8')) AND v.ledger=l.id)
  THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 END LOOP;
 IF (SELECT count(*) FROM public.fill WHERE "tenantId"=t AND "accountId"=x.account_id AND mode='PAPER')<>cardinality(account_fill_ids)
  OR (SELECT count(*) FROM public.ledger_transaction WHERE "tenantId"=t AND "fillId"=ANY(x.fill_ids))<>n
  OR EXISTS(SELECT 1 FROM public.ledger_transaction v WHERE v."tenantId"=t AND v."accountId"=x.account_id AND v.mode='PAPER'
   AND NOT(v.id=ANY(account_ledger_ids)) AND NOT EXISTS(SELECT 1 FROM ctp_paper.initial_funding seed_funding WHERE seed_funding.tenant_id=t AND seed_funding.account_id=x.account_id AND seed_funding.ledger_id=v.id))
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 SELECT * INTO o FROM public."order" WHERE "tenantId"=t AND id=x.order_id;
 IF NOT FOUND OR ROW(o."accountId",o.mode,o."intentId",o.status,o."reconciliationState",o.version,o."filledQuantity",o."averageFillPrice",o."exchangeOrderId",o."lastExchangeAt",o."terminalAt")
  IS DISTINCT FROM ROW(x.account_id,'PAPER'::public."TradingMode",x.intent_id,(x.effects->'order'->>'status')::public."OrderStatus",'CONSISTENT'::public."ReconciliationState",1,
   (x.effects->'order'->>'executedQuantity')::numeric,ctp_paper.execution_average(notional,(x.effects->'order'->>'executedQuantity')::numeric),NULL::varchar,NULL::timestamptz,
   CASE WHEN x.effects->'order'->>'status' IN('FILLED','EXPIRED') THEN to_timestamp(x.evaluated_ms::double precision/1000) ELSE NULL END)
  OR NOT EXISTS(SELECT 1 FROM public.order_event WHERE "tenantId"=t AND "orderId"=x.order_id AND version=1 AND "previousStatus"='CREATED'
   AND status=o.status AND source='PAPER_EXECUTION' AND "sourceIdentity"=x.execution_id::text AND "evidenceHash"=x.seal AND "attemptId" IS NULL
   AND "occurredAt"=to_timestamp(x.evaluated_ms::double precision/1000))
  OR (SELECT count(*) FROM public.order_event WHERE "tenantId"=t AND "orderId"=x.order_id)<>2
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 native:=sha256(convert_to(ctp_admission.canonical(jsonb_build_object('scope',x.input->'frame'->'trade'->'scope',
  'instrumentId',x.input->'frame'->'trade'->'instrumentId','identityScope',x.input->'frame'->'trade'->'identityScope','tradeId',x.input->'frame'->'trade'->'tradeId')),'UTF8'));
 IF NOT EXISTS(SELECT 1 FROM ctp_paper.execution_liquidity WHERE tenant_id=t AND account_id=x.account_id AND execution_id=x.execution_id
  AND configuration_id=(x.source->'started'->'capture'->>'configurationId')::uuid AND native_identity=native
  AND frame_before=x.input->'frame' AND frame_after=x.effects->'execution'->'frame')
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 IF x.receipt IS DISTINCT FROM ctp_paper.execution_commit_receipt(x,receipt_version)
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
END $$;

CREATE OR REPLACE FUNCTION ctp_paper.validate_postexecution_commitment(
 x ctp_paper.execution_commit,s ctp_paper.postexecution_commitment
) RETURNS text LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE i ctp_paper.admission_issuance%ROWTYPE; r public.risk_reservation%ROWTYPE;
 j ctp_paper.reservation_state_event%ROWTYPE; d ctp_paper.reservation_debit%ROWTYPE;
 w ctp_portfolio.hold_watermark%ROWTYPE; e ctp_paper.admission_book_event%ROWTYPE;
 c ctp_paper.current_risk_certificate%ROWTYPE;
 hold jsonb; event jsonb; event_text text; before_state jsonb; after_text text;
 cert_source jsonb; captured_execution jsonb; market jsonb; cash numeric; held numeric;
 target_command jsonb; rules jsonb; model jsonb; quantity numeric; price numeric;
 tick numeric; lot numeric; fee numeric; principal_atoms numeric; debit_atoms numeric; has_unknown boolean; has_execution boolean;
BEGIN
 IF s.tenant_id IS DISTINCT FROM NULLIF(current_setting('app.tenant_id',true),'')::uuid
  OR ROW(s.tenant_id,s.execution_id,s.account_id,s.book_id,s.previous_revision,s.previous_hash)
   IS DISTINCT FROM ROW(x.tenant_id,x.execution_id,x.account_id,x.book_id,x.revision,x.state_hash)
  OR s.intent_id=x.intent_id OR s.reservation_id=x.reservation_id OR s.applied_ms<x.evaluated_ms
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 SELECT * INTO i FROM ctp_paper.admission_issuance WHERE tenant_id=s.tenant_id AND intent_id=s.intent_id;
 IF NOT FOUND OR ROW(i.reservation_id,i.certificate_id,i.account_id,i.book_id,i.created_ms)
  IS DISTINCT FROM ROW(s.reservation_id,s.certificate_id,s.account_id,s.book_id,s.applied_ms)
  OR i.order_id=x.order_id OR i.request->>'operation' IS DISTINCT FROM 'PLACE'
  OR i.request->>'orderId' IS DISTINCT FROM i.order_id::text OR i.request->>'intentId' IS DISTINCT FROM s.intent_id::text
  OR i.request->'binding' IS DISTINCT FROM x.request #> '{admission,binding}'
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 has_execution:=EXISTS(SELECT 1 FROM ctp_paper.execution_commit observed WHERE observed.tenant_id=s.tenant_id
  AND observed.reservation_id=s.reservation_id AND observed.input ? 'predecessor');
 SELECT cmd.command::jsonb INTO target_command FROM ctp_execution.command cmd
  JOIN public."order" o ON o."tenantId"=cmd."tenantId" AND o.id=cmd."orderId" AND o."intentId"=cmd."intentId"
  WHERE cmd."tenantId"=s.tenant_id AND cmd."orderId"=i.order_id AND cmd."intentId"=s.intent_id
   AND cmd.operation='PLACE' AND encode(cmd."commandHash",'hex')=i.request->>'commandHash'
   AND o."accountId"=s.account_id AND o.mode='PAPER' AND ((NOT has_execution AND o.status='CREATED' AND o.version=0) OR (has_execution AND o.version=1))
   AND o."connectionId" IS NULL AND o."ruleVersionId"=i.rule_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 SELECT * INTO c FROM ctp_paper.current_risk_certificate WHERE tenant_id=s.tenant_id AND id=s.certificate_id;
 IF NOT FOUND OR c.execution_id<>x.execution_id OR s.applied_ms NOT BETWEEN c.created_ms AND c.expires_ms-1
  OR i.source IS DISTINCT FROM c.document_text::jsonb
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 cert_source:=c.document_text::jsonb->'source';
 captured_execution:=(cert_source #>> '{inventory,text}')::jsonb #> '{executed,execution}';
 market:=(cert_source #>> '{market,snapshot,text}')::jsonb;
 IF captured_execution->'receipt' IS DISTINCT FROM x.receipt
  OR captured_execution #> '{effects,state}' IS DISTINCT FROM x.effects->'state'
  OR market #>> '{key,dbRuleId}' IS DISTINCT FROM i.rule_id::text
  OR market #>> '{record,instrument,baseAsset}' IS DISTINCT FROM i.base
  OR market #>> '{record,instrument,quoteAsset}' IS DISTINCT FROM i.quote
  OR market #>> '{record,instrument,id}' IS DISTINCT FROM i.instrument
  OR NOT EXISTS(SELECT 1 FROM public.risk_decision v WHERE v."tenantId"=s.tenant_id
   AND v.id=i.decision_id AND v.verdict='APPROVE' AND v."ruleVersionId"=i.rule_id
   AND encode(v."commandHash",'hex')=i.request->>'commandHash')
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 SELECT * INTO r FROM public.risk_reservation WHERE "tenantId"=s.tenant_id AND id=s.reservation_id;
 IF NOT FOUND OR ROW(r."decisionId",r."intentId",r."accountId",r.mode,r.status,r.version,r."consumedAmount",r."vectorSize",r."paperLegacy")
  IS DISTINCT FROM ROW(i.decision_id,s.intent_id,s.account_id,'PAPER'::public."TradingMode",'ACTIVE'::public."ReservationStatus",0,0::numeric,1,false)
  OR r.asset IS NOT NULL OR r.amount IS NOT NULL OR r."budgetId" IS NOT NULL OR r."releasedAt" IS NOT NULL
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 has_unknown:=EXISTS(SELECT 1 FROM ctp_paper.postexecution_unknown_journal
  WHERE tenant_id=s.tenant_id AND reservation_id=s.reservation_id)
  OR EXISTS(SELECT 1 FROM ctp_paper.postexecution_start_ambiguity
   WHERE tenant_id=s.tenant_id AND reservation_id=s.reservation_id);
 SELECT * INTO j FROM ctp_paper.reservation_state_event WHERE tenant_id=s.tenant_id AND reservation_id=s.reservation_id
  AND (NOT (has_unknown OR has_execution) OR revision=1) ORDER BY revision DESC LIMIT 1;
 IF NOT FOUND OR ROW(j.revision,j.status,j.observed_ms) IS DISTINCT FROM ROW(1::smallint,'ACTIVE'::text,s.applied_ms)
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 SELECT * INTO d FROM ctp_paper.reservation_debit WHERE tenant_id=s.tenant_id AND reservation_id=s.reservation_id AND ordinal=1;
 IF NOT FOUND OR d.asset<>i.quote OR d.amount<=0
  OR i.response->'debits' IS DISTINCT FROM jsonb_build_array(jsonb_build_object(
   'asset',d.asset,'amount',trim_scale(d.amount)::text,'holdId',d.hold_id::text))
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 before_state:=x.effects->'state';
 IF before_state->>'status' IS DISTINCT FROM 'RECONCILED' OR jsonb_array_length(before_state->'holds')>=1000
  OR EXISTS(SELECT 1 FROM jsonb_array_elements(before_state->'holds') h WHERE h->>'id'=d.hold_id::text OR h->>'status'='UNKNOWN')
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 SELECT max((b->>'available')::numeric) INTO cash FROM jsonb_array_elements(before_state->'balances') b
  WHERE b->>'asset'=d.asset HAVING count(*)=1;
 SELECT coalesce(sum((h->>'amount')::numeric),0) INTO held FROM jsonb_array_elements(before_state->'holds') h
  WHERE h->>'asset'=d.asset AND h->'reflected'='false'::jsonb;
 IF cash IS NULL OR cash-held<d.amount THEN RAISE EXCEPTION 'PAPER_ADMISSION_LIMIT'; END IF;
 -- Recompute exact notional and reserve from the retained command, rules and model.
 rules:=market #> '{record,rules}';
 model:=(captured_execution #>> '{source,started,context,configuration,receiptText}')::jsonb #> '{configuration,model}';
 IF target_command->>'side' IS DISTINCT FROM 'BUY'
  OR target_command->>'instrumentId' IS DISTINCT FROM i.instrument
  OR target_command->>'ruleVersion' IS DISTINCT FROM rules->>'version'
  OR target_command #>> '{size,kind}' IS DISTINCT FROM 'BASE_QUANTITY'
  OR target_command #>> '{size,asset}' IS DISTINCT FROM i.base
  OR target_command->'reduceOnly' IS DISTINCT FROM 'false'::jsonb
  OR target_command->'trigger' IS DISTINCT FROM 'null'::jsonb
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 quantity:=(target_command #>> '{size,value}')::numeric;
 tick:=(rules->>'tickSize')::numeric;lot:=(rules->>'stepSize')::numeric;fee:=(model->>'takerFeeRate')::numeric;
 price:=CASE target_command->>'type' WHEN 'LIMIT' THEN (target_command->>'limitPrice')::numeric
  WHEN 'MARKET' THEN (rules->>'maxPrice')::numeric END;
 IF (quantity>0 AND tick>0 AND lot>0 AND fee>=0 AND price>=tick
  AND mod(quantity,nullif(lot,0))=0) IS NOT TRUE THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 price:=div(price,tick)*tick;
 principal_atoms:=ceil(quantity*price*1e18::numeric);
 debit_atoms:=principal_atoms+div(quantity,lot)*ceil(lot*price*fee*1e18::numeric);
 IF i.notional IS DISTINCT FROM principal_atoms*1e-18::numeric
  OR d.amount IS DISTINCT FROM debit_atoms*1e-18::numeric
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 hold:=jsonb_build_object('id',d.hold_id::text,'asset',d.asset,'amount',trim_scale(d.amount)::text,'status','RESERVED','reflected',false);
 event:=jsonb_build_object('id',s.event_id::text,'type','COMMITMENT','timestamp',s.applied_ms,'hold',hold);
 event_text:=ctp_admission.canonical(event);
 after_text:=ctp_admission.canonical(jsonb_set(before_state,'{holds}',(before_state->'holds')||jsonb_build_array(hold)));
 SELECT * INTO e FROM ctp_paper.admission_book_event WHERE tenant_id=s.tenant_id AND book_id=s.book_id AND revision=s.revision;
 IF NOT FOUND OR ROW(e.account_id,e.cause_id,e.kind,e.previous_revision,e.previous_hash,e.state_hash,e.state_text)
  IS DISTINCT FROM ROW(s.account_id,s.reservation_id,'RESERVE'::text,s.previous_revision,s.previous_hash,s.state_hash,after_text)
  OR s.state_hash<>sha256(convert_to(after_text,'UTF8'))
  OR NOT EXISTS(SELECT 1 FROM ctp_portfolio.evidence v WHERE v."tenantId"=s.tenant_id AND v.book=s.book_id
   AND v."accountId"=s.account_id AND v.mode='PAPER' AND v.id=s.event_id::text AND v.payload=event_text
   AND v.fingerprint=sha256(convert_to(event_text,'UTF8')) AND v.ledger IS NULL)
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 IF NOT (has_unknown OR has_execution) THEN
  SELECT * INTO w FROM ctp_portfolio.hold_watermark WHERE "tenantId"=s.tenant_id AND book=s.book_id AND "holdId"=d.hold_id::text;
  IF NOT FOUND OR w.timestamp<>s.applied_ms OR w.released OR w.unknown
   OR w.fingerprint<>sha256(convert_to(ctp_admission.canonical(jsonb_build_object('type','COMMITMENT','hold',hold)),'UTF8'))
  THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 END IF;
 RETURN after_text;
END $$;

CREATE FUNCTION ctp_paper.validate_successor_execution_record(
 prior ctp_paper.execution_commit,reserved ctp_paper.postexecution_commitment,
 successor ctp_paper.execution_commit,reserved_state text
) RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE t uuid:=prior.tenant_id; claim ctp_paper.successor_execution_stage%ROWTYPE;
 issuance ctp_paper.admission_issuance%ROWTYPE; event ctp_paper.admission_book_event%ROWTYPE;
 started ctp_paper.postexecution_start_journal%ROWTYPE;
BEGIN
 SELECT * INTO claim FROM ctp_paper.successor_execution_stage WHERE tenant_id=t AND execution_id=successor.execution_id;
 IF NOT FOUND OR ROW(successor.execution_key,successor.attempt_id,successor.reservation_id,successor.account_id,
   successor.book_id,successor.previous_revision,successor.previous_hash,successor.state_hash,successor.input,successor.effects)
  IS DISTINCT FROM ROW(claim.execution_key,claim.attempt_id,claim.reservation_id,claim.account_id,
   claim.book_id,claim.previous_revision,claim.previous_hash,claim.state_hash,claim.source->'input',claim.source->'effects')
  OR claim.request #>> '{source,executionKey}' IS DISTINCT FROM prior.execution_key
  OR successor.request IS DISTINCT FROM jsonb_build_object('successor',claim.request #- '{source,authorization}')
  OR successor.authorization_epochs IS DISTINCT FROM claim.request #> '{source,authorization}'
  OR successor.seal IS DISTINCT FROM ctp_paper.execution_commit_seal(successor)
  -- The immutable stage already derives the effects from the exact same input.
  OR successor.input->'predecessor' IS DISTINCT FROM prior.input
  OR successor.input->'portfolio' IS DISTINCT FROM reserved_state::jsonb
  OR (successor.account_id,successor.book_id,successor.reservation_id,successor.intent_id,successor.previous_revision,successor.previous_hash)
   IS DISTINCT FROM (reserved.account_id,reserved.book_id,reserved.reservation_id,reserved.intent_id,reserved.revision,reserved.state_hash)
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 SELECT * INTO STRICT started FROM ctp_paper.postexecution_start_journal WHERE tenant_id=t AND attempt_id=successor.attempt_id;
 IF started.state IS DISTINCT FROM successor.input->'attempt' OR started.reservation_id<>successor.reservation_id
  OR started.started_ms>successor.evaluated_ms
  OR EXISTS(SELECT 1 FROM ctp_paper.postexecution_not_sent_journal WHERE tenant_id=t AND attempt_id=successor.attempt_id)
  OR EXISTS(SELECT 1 FROM ctp_paper.postexecution_unknown_journal WHERE tenant_id=t AND attempt_id=successor.attempt_id)
  OR EXISTS(SELECT 1 FROM ctp_paper.postexecution_start_ambiguity WHERE tenant_id=t AND attempt_id=successor.attempt_id)
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 SELECT * INTO STRICT issuance FROM ctp_paper.admission_issuance WHERE tenant_id=t AND reservation_id=successor.reservation_id;
 IF (issuance.order_id,issuance.intent_id,issuance.account_id,issuance.book_id)
  IS DISTINCT FROM (successor.order_id,successor.intent_id,successor.account_id,successor.book_id)
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 SELECT * INTO event FROM ctp_paper.admission_book_event WHERE tenant_id=t AND book_id=successor.book_id AND revision=successor.revision;
 IF NOT FOUND OR ROW(event.account_id,event.cause_id,event.kind,event.previous_revision,event.previous_hash,event.state_hash,event.state_text)
  IS DISTINCT FROM ROW(successor.account_id,successor.execution_id,'EXECUTE'::text,successor.previous_revision,
   successor.previous_hash,successor.state_hash,ctp_admission.canonical(successor.effects->'state'))
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 PERFORM ctp_paper.validate_execution_effect_rows(successor,issuance,2,
  prior.fill_ids||successor.fill_ids,prior.ledger_ids||successor.ledger_ids,'paper-direct-successor-execution-v1');
END $$;

CREATE OR REPLACE FUNCTION ctp_paper.validate_committed_execution(t uuid,k text) RETURNS void
 LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE x ctp_paper.execution_commit%ROWTYPE; i ctp_paper.admission_issuance%ROWTYPE; s ctp_paper.attempt_start%ROWTYPE;
 b ctp_portfolio.book%ROWTYPE; previous ctp_paper.admission_book_event%ROWTYPE; e ctp_paper.admission_book_event%ROWTYPE;
 next_execution ctp_paper.execution_commit%ROWTYPE; claim ctp_paper.successor_execution_stage%ROWTYPE;
 account_fills uuid[]; account_ledgers uuid[];
 successor ctp_paper.postexecution_commitment%ROWTYPE; expected_revision bigint;
 expected_hash bytea; expected_state text; companion_count integer:=0; unknown_head jsonb;
BEGIN
 IF t IS DISTINCT FROM NULLIF(current_setting('app.tenant_id',true),'')::uuid THEN RAISE EXCEPTION 'PAPER_ADMISSION_SCOPE'; END IF;
 SELECT * INTO x FROM ctp_paper.execution_commit WHERE tenant_id=t AND execution_key=k;
 IF NOT FOUND THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 IF x.input ? 'predecessor' THEN
  SELECT * INTO STRICT claim FROM ctp_paper.successor_execution_stage WHERE tenant_id=t AND execution_id=x.execution_id;
  SELECT * INTO x FROM ctp_paper.execution_commit WHERE tenant_id=t
   AND execution_key=claim.request #>> '{source,executionKey}' AND book_id=claim.book_id
   AND NOT(input ? 'predecessor');
  IF NOT FOUND THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 END IF;
 IF x.seal IS DISTINCT FROM ctp_paper.execution_commit_seal(x)
  OR x.effects IS DISTINCT FROM ctp_paper.derive_pristine_effects(x.input)
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 SELECT * INTO successor FROM ctp_paper.postexecution_commitment WHERE tenant_id=t AND execution_id=x.execution_id;
 IF FOUND THEN companion_count:=1; END IF;
 SELECT * INTO i FROM ctp_paper.admission_issuance WHERE tenant_id=t AND reservation_id=x.reservation_id;
 IF NOT FOUND OR ROW(i.order_id,i.intent_id,i.account_id,i.book_id) IS DISTINCT FROM ROW(x.order_id,x.intent_id,x.account_id,x.book_id)
  OR i.request IS DISTINCT FROM x.request->'admission' OR i.response_hash<>sha256(convert_to(i.response::text,'UTF8'))
  OR i.source_hash<>sha256(convert_to(i.source::text,'UTF8'))
  OR (SELECT count(*) FROM ctp_paper.admission_issuance WHERE tenant_id=t AND book_id=x.book_id)<>1+companion_count
  OR EXISTS(SELECT 1 FROM ctp_paper.admission_unknown_event WHERE tenant_id=t AND reservation_id=x.reservation_id)
  OR EXISTS(SELECT 1 FROM ctp_paper.withdrawal_barrier WHERE tenant_id=t AND reservation_id=x.reservation_id)
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 SELECT * INTO s FROM ctp_paper.attempt_start WHERE tenant_id=t AND attempt_id=x.attempt_id;
 IF NOT FOUND OR s.request IS DISTINCT FROM x.request-'executionKey' OR s.state IS DISTINCT FROM x.input->'attempt'
  OR s.state_hash<>sha256(convert_to(s.state::text,'UTF8')) OR s.response_hash<>sha256(convert_to(s.response::text,'UTF8'))
  OR s.reservation_id<>x.reservation_id OR s.intent_id<>x.intent_id OR s.started_ms>x.evaluated_ms
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 SELECT * INTO previous FROM ctp_paper.admission_book_event WHERE tenant_id=t AND book_id=x.book_id AND revision=x.previous_revision;
 IF NOT FOUND OR previous.state_hash<>x.previous_hash OR previous.state_text IS DISTINCT FROM i.response->'portfolio'->>'afterText'
  OR previous.state_text::jsonb IS DISTINCT FROM x.input->'portfolio'
  OR x.input->'original' IS DISTINCT FROM jsonb_build_object('now',i.created_ms,'model',i.response->'budget'->'model',
   'record',i.response->'budget'->'record','book',i.response->'budget'->'book','trade',i.response->'budget'->'trade')
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 SELECT * INTO e FROM ctp_paper.admission_book_event WHERE tenant_id=t AND book_id=x.book_id AND revision=x.revision;
 IF NOT FOUND OR ROW(e.account_id,e.cause_id,e.kind,e.previous_revision,e.previous_hash,e.state_hash,e.state_text)
  IS DISTINCT FROM ROW(x.account_id,x.execution_id,'EXECUTE'::text,x.previous_revision,x.previous_hash,x.state_hash,ctp_admission.canonical(x.effects->'state'))
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 account_fills:=x.fill_ids;account_ledgers:=x.ledger_ids;
 expected_revision:=x.revision;expected_hash:=x.state_hash;expected_state:=e.state_text;
 IF companion_count=1 THEN
  expected_state:=ctp_paper.validate_postexecution_commitment(x,successor);
  expected_revision:=successor.revision;expected_hash:=successor.state_hash;
  unknown_head:=ctp_paper.validate_postexecution_unknown(successor,expected_state);
  SELECT * INTO next_execution FROM ctp_paper.execution_commit WHERE tenant_id=t AND reservation_id=successor.reservation_id;
  IF claim.execution_id IS NOT NULL AND claim.execution_id IS DISTINCT FROM next_execution.execution_id
  THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
  IF FOUND THEN
   IF unknown_head IS NOT NULL THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
   PERFORM ctp_paper.validate_successor_execution_record(x,successor,next_execution,expected_state);
   expected_revision:=next_execution.revision;expected_hash:=next_execution.state_hash;
   expected_state:=ctp_admission.canonical(next_execution.effects->'state');
   account_fills:=account_fills||next_execution.fill_ids;account_ledgers:=account_ledgers||next_execution.ledger_ids;
  ELSIF unknown_head IS NOT NULL THEN
   expected_revision:=(unknown_head->>'revision')::bigint;
   expected_hash:=decode(unknown_head->>'afterHash','hex');
   expected_state:=unknown_head->>'afterText';
  END IF;
 END IF;
 IF claim.execution_id IS NOT NULL AND companion_count<>1 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 SELECT * INTO b FROM ctp_portfolio.book WHERE "tenantId"=t AND id=x.book_id;
 IF NOT FOUND OR ROW(b."accountId",b.mode,b.revision,b.state_hash,b.state) IS DISTINCT FROM ROW(x.account_id,'PAPER'::public."TradingMode",expected_revision,expected_hash,expected_state)
  OR NOT EXISTS(SELECT 1 FROM ctp_paper.admission_book_head WHERE tenant_id=t AND book_id=x.book_id AND revision=expected_revision AND state_hash=expected_hash)
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 PERFORM ctp_paper.validate_execution_effect_rows(x,i,1+companion_count,account_fills,account_ledgers,'paper-pristine-execution-v1');
END $$;

CREATE FUNCTION ctp_paper.successor_execution_commit(p jsonb,read_only boolean) RETURNS jsonb
 LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE origin jsonb:=p->'source'; t uuid; claimed jsonb; existing ctp_paper.execution_commit%ROWTYPE;
 semantic jsonb:=jsonb_build_object('successor',(p-'kind') #- '{source,authorization}');
BEGIN
 IF ctp_paper.valid_admission_runtime() IS NOT TRUE THEN RAISE EXCEPTION 'PAPER_ADMISSION_ROLE_UNSAFE'; END IF;
 IF NOT coalesce(ctp_market.snapshot_keys(p,ARRAY['kind','key','preparationKey','startKey','source','target','executionKey']),false)
  OR p->>'kind' IS DISTINCT FROM 'PAPER_SUCCESSOR_EXECUTION_COMMIT' OR octet_length(p::text)>24576
  OR jsonb_typeof(p->'executionKey') IS DISTINCT FROM 'string'
  OR p->>'executionKey' !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'
  OR current_setting('transaction_isolation')<>'read committed'
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_INPUT'; END IF;
 t:=ctp_paper.execution_start_auth((origin-'executionKey')||jsonb_build_object('kind','PAPER_EXECUTION_START'));
 PERFORM ctp_paper.admission_lock((p->'target')||jsonb_build_object('binding',origin #> '{admission,binding}','operation','PLACE'));
 SELECT * INTO existing FROM ctp_paper.execution_commit WHERE tenant_id=t AND execution_key=p->>'executionKey';
 IF FOUND THEN
  IF existing.request IS DISTINCT FROM semantic THEN RAISE EXCEPTION 'PAPER_SUCCESSOR_EXECUTION_CONFLICT'; END IF;
  -- Replay needs current authority even when activation or its original
  -- market lease has ended. A replay never takes the fresh execution path.
  PERFORM 1 FROM public.exchange_account
   WHERE "tenantId"=t AND id=existing.account_id AND mode='PAPER' AND status='ACTIVE'
    AND "permissionEpoch"=(origin #>> '{authorization,permissionEpoch}')::bigint
   FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'PAPER_ADMISSION_SCOPE'; END IF;
 ELSE
  IF read_only THEN RETURN jsonb_build_object('kind','MISSING','selector',semantic->'successor'); END IF;
  -- Keep activation fixed until COMMIT. The source checks the current Risk,
  -- START, permission and ambiguity fences before adopting the private claim.
  PERFORM 1 FROM ctp_paper.successor_execution_enabled
   WHERE tenant_id=t AND account_id=(origin #>> '{admission,binding,accountId}')::uuid
   FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'PAPER_ADMISSION_UNSUPPORTED'; END IF;
  claimed:=ctp_paper.stage_successor_execution(p||jsonb_build_object('kind','PAPER_SUCCESSOR_EXECUTION_STAGE'));
  IF claimed->>'kind'='WAITING' THEN RETURN claimed||jsonb_build_object('selector',semantic->'successor'); END IF;
  INSERT INTO ctp_paper.execution_commit(tenant_id,execution_key,request,authorization_epochs)
  VALUES(t,p->>'executionKey',semantic,origin->'authorization') RETURNING * INTO existing;
 END IF;
 IF claimed IS NULL THEN
  PERFORM ctp_paper.validate_committed_execution(t,existing.execution_key);
 ELSE
  -- The existing deferred execution constraints and the stage barrier both
  -- validate the new accounting rows before the RPC can return a receipt.
  SET CONSTRAINTS ALL IMMEDIATE;
 END IF;
 RETURN jsonb_build_object('kind','COMMITTED','selector',existing.request->'successor',
  'input',existing.input,'effects',existing.effects,'receipt',existing.receipt);
END $$;

CREATE OR REPLACE FUNCTION ctp_paper.evaluate_and_reserve(p jsonb) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$ BEGIN
 IF p->>'kind'='PAPER_SUCCESSOR_EXECUTION_COMMIT' THEN RETURN ctp_paper.successor_execution_commit(p,false); END IF;
 IF p->>'kind'='PAPER_POSTEXECUTION_START_AMBIGUITY' THEN RETURN ctp_paper.postexecution_start_ambiguity_call(p,false); END IF;
 IF p->>'kind'='PAPER_POSTEXECUTION_START_REQUEST' THEN RETURN ctp_paper.postexecution_start_request_call(p,false); END IF;
 IF p->>'kind'='PAPER_POSTEXECUTION_UNKNOWN' THEN RETURN ctp_paper.postexecution_unknown_call(p,false); END IF;
 IF p->>'kind'='PAPER_POSTEXECUTION_NOT_SENT' THEN RETURN ctp_paper.postexecution_not_sent_call(p,false); END IF;
 IF p->>'kind'='PAPER_POSTEXECUTION_START' THEN RETURN ctp_paper.postexecution_start_after_stop_check(p); END IF;
 IF p->>'kind'='PAPER_POSTEXECUTION_PREPARE' THEN RETURN ctp_paper.postexecution_preparation_journal_call(p,false); END IF;
 IF p->>'kind'='PAPER_POSTEXECUTION_RESERVE' THEN RETURN ctp_paper.postexecution_reserve(p,false); END IF;
 RETURN ctp_paper.evaluate_and_reserve_before_postexecution(p);
END $$;

CREATE OR REPLACE FUNCTION ctp_paper.reconcile_admission(p jsonb) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$ BEGIN
 IF p->>'kind'='PAPER_SUCCESSOR_EXECUTION_COMMIT' THEN RETURN ctp_paper.successor_execution_commit(p,true); END IF;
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

REVOKE ALL ON FUNCTION ctp_paper.execution_commit_receipt(ctp_paper.execution_commit,text),
 ctp_paper.derive_successor_execution_commit(ctp_paper.execution_commit),
 ctp_paper.validate_execution_effect_rows(ctp_paper.execution_commit,ctp_paper.admission_issuance,integer,uuid[],uuid[],text),
 ctp_paper.validate_successor_execution_record(ctp_paper.execution_commit,ctp_paper.postexecution_commitment,ctp_paper.execution_commit,text),
 ctp_paper.successor_execution_commit(jsonb,boolean) FROM PUBLIC,ctp_paper_risk_admission;

COMMIT;
