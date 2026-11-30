BEGIN;

-- Record START for an existing PREPARED PAPER successor. The new journal
-- starts empty and preserves the existing RPC owners, grants and routing.
-- START stores the server clock without dispatch or financial effects.
CREATE TABLE ctp_paper.postexecution_start_journal (
 tenant_id uuid NOT NULL, start_key text NOT NULL CHECK(start_key ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'),
 attempt_id uuid NOT NULL, reservation_id uuid NOT NULL, event_id uuid NOT NULL,
 started_ms bigint NOT NULL CHECK(started_ms BETWEEN 0 AND 8640000000000000),
 request jsonb NOT NULL CHECK(octet_length(request::text)<=24576),
 preparation_hash bytea NOT NULL CHECK(octet_length(preparation_hash)=32),
 state jsonb NOT NULL CHECK(octet_length(state::text)<=16384),
 proof jsonb NOT NULL CHECK(octet_length(proof::text)<=8192),
 record_hash bytea NOT NULL CHECK(record_hash=sha256(convert_to(jsonb_build_object('request',request,
  'preparationHash',encode(preparation_hash,'hex'),'state',state,'proof',proof)::text,'UTF8'))),
 PRIMARY KEY(tenant_id,start_key), UNIQUE(tenant_id,attempt_id), UNIQUE(tenant_id,reservation_id), UNIQUE(tenant_id,event_id)
);
ALTER TABLE ctp_paper.postexecution_start_journal ENABLE ROW LEVEL SECURITY;
ALTER TABLE ctp_paper.postexecution_start_journal FORCE ROW LEVEL SECURITY;
CREATE POLICY postexecution_start_tenant ON ctp_paper.postexecution_start_journal
 USING(tenant_id=NULLIF(current_setting('app.tenant_id',true),'')::uuid)
 WITH CHECK(tenant_id=NULLIF(current_setting('app.tenant_id',true),'')::uuid);
CREATE TRIGGER postexecution_start_immutable BEFORE UPDATE OR DELETE ON ctp_paper.postexecution_start_journal
 FOR EACH ROW EXECUTE FUNCTION public.ctp_immutable_row();
CREATE TRIGGER postexecution_start_no_truncate BEFORE TRUNCATE ON ctp_paper.postexecution_start_journal
 FOR EACH STATEMENT EXECUTE FUNCTION public.ctp_immutable_row();
REVOKE ALL ON ctp_paper.postexecution_start_journal FROM PUBLIC,ctp_paper_risk_admission;

CREATE FUNCTION ctp_paper.postexecution_start_journal_call(p jsonb,read_only boolean) RETURNS jsonb
 LANGUAGE plpgsql SET search_path=pg_catalog SET timezone='UTC' AS $$
DECLARE origin jsonb:=p->'source'; binding jsonb:=origin #> '{admission,binding}';
 k text:=p->>'startKey'; prep_request jsonb; sem jsonb; prep jsonb; prior jsonb; a jsonb;
 facts jsonb; proof jsonb; result jsonb; started bigint; expiry bigint; event uuid;
 t uuid; attempt uuid; reservation uuid; preparation_hash bytea; seal bytea; fresh boolean;
 j ctp_paper.postexecution_start_journal%ROWTYPE; prepared ctp_paper.postexecution_preparation_journal%ROWTYPE;
BEGIN
 IF ctp_paper.valid_admission_runtime() IS NOT TRUE THEN RAISE EXCEPTION 'PAPER_ADMISSION_ROLE_UNSAFE'; END IF;
 IF NOT coalesce(ctp_market.snapshot_keys(p,ARRAY['kind','key','preparationKey','source','target','startKey']),false)
  OR p->>'kind' IS DISTINCT FROM (CASE WHEN read_only THEN 'PAPER_POSTEXECUTION_STARTED_READ' ELSE 'PAPER_POSTEXECUTION_START' END)
  OR octet_length(p::text)>24576 OR jsonb_typeof(p->'startKey') IS DISTINCT FROM 'string' OR k !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'
  OR jsonb_typeof(p->'key') IS DISTINCT FROM 'string' OR p->>'key' !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'
  OR jsonb_typeof(p->'preparationKey') IS DISTINCT FROM 'string' OR p->>'preparationKey' !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'
  OR NOT coalesce(ctp_market.snapshot_keys(origin,ARRAY['kind','executionKey','preparationKey','startKey','admission','authorization']),false)
  OR origin->>'kind' IS DISTINCT FROM 'PAPER_CURRENT_RISK_CERTIFY'
  OR NOT coalesce(ctp_market.snapshot_keys(p->'target',ARRAY['orderId','intentId','commandHash']),false)
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_INPUT'; END IF;
 t:=ctp_paper.execution_start_auth((origin-'executionKey')||jsonb_build_object('kind','PAPER_EXECUTION_START'));
 PERFORM ctp_paper.admission_lock((p->'target')||jsonb_build_object('binding',binding,'operation','PLACE'));
 prep_request:=(p-'startKey')||jsonb_build_object('kind','PAPER_POSTEXECUTION_PREPARED_READ');
 sem:=(p-'kind')||jsonb_build_object('source',origin-'authorization');
 SELECT * INTO j FROM ctp_paper.postexecution_start_journal WHERE tenant_id=t AND start_key=k;
 fresh:=NOT FOUND;
 IF NOT fresh AND j.request IS DISTINCT FROM sem THEN RAISE EXCEPTION 'PAPER_ADMISSION_CONFLICT'; END IF;
 SELECT * INTO prepared FROM ctp_paper.postexecution_preparation_journal WHERE tenant_id=t AND preparation_key=p->>'preparationKey';
 IF NOT FOUND THEN
  PERFORM ctp_paper.postexecution_preparation_journal_call(prep_request,true);
  IF read_only AND fresh THEN
   RETURN jsonb_build_object('kind','MISSING','key',k);
  END IF;
  RAISE EXCEPTION 'PAPER_ADMISSION_MISSING';
 END IF;
 IF prepared.request IS DISTINCT FROM sem-'startKey' THEN RAISE EXCEPTION 'PAPER_ADMISSION_CONFLICT'; END IF;
 IF fresh AND EXISTS(SELECT 1 FROM ctp_paper.postexecution_start_journal
   WHERE tenant_id=t AND attempt_id=prepared.attempt_id) THEN RAISE EXCEPTION 'PAPER_ADMISSION_CONFLICT'; END IF;
 IF fresh AND NOT read_only THEN
  -- Maintain the market-before-account row lock order from preparation.
  facts:=ctp_paper.postexecution_preparation_facts((p-'startKey'-'preparationKey')
   ||jsonb_build_object('kind','PAPER_POSTEXECUTION_PREPARATION_FACTS_READ'));
  proof:=ctp_paper.postexecution_preparation_proof(facts);
 END IF;
 prep:=ctp_paper.postexecution_preparation_journal_call(prep_request,true);
 IF prep->>'kind' IS DISTINCT FROM 'REPLAYED' THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 IF fresh AND read_only THEN RETURN jsonb_build_object('kind','MISSING','key',k); END IF;
 prior:=prep->'attempt'; a:=prior #> '{request,admission}';
 attempt:=(prior #>> '{request,attemptId}')::uuid; reservation:=(a->>'reservationId')::uuid;
 preparation_hash:=sha256(convert_to(ctp_admission.canonical(prep),'UTF8'));
 IF fresh THEN
  started:=floor(extract(epoch FROM clock_timestamp())*1000)::bigint; event:=gen_random_uuid();
 ELSE
  started:=j.started_ms; event:=j.event_id; proof:=j.proof;
 END IF;
 expiry:=least((prep #>> '{proof,validUntil}')::bigint,(proof->>'validUntil')::bigint,(a->>'expiresAt')::bigint);
 IF (proof->>'capturedAt')::bigint<(prior #>> '{request,preparedAt}')::bigint
  OR (proof->>'capturedAt')::bigint>started
  OR proof->'orderId' IS DISTINCT FROM a->'orderId' OR proof->'intentId' IS DISTINCT FROM a->'intentId'
  OR proof->'reservationId' IS DISTINCT FROM a->'reservationId' OR proof->'decisionId' IS DISTINCT FROM a->'decisionId'
  OR proof->'commandHash' IS DISTINCT FROM a->'commandHash'
  OR proof->'book' IS DISTINCT FROM prep #> '{proof,book}' OR proof->'debit' IS DISTINCT FROM prep #> '{proof,debit}'
  OR proof->'notional' IS DISTINCT FROM prep #> '{proof,notional}' OR event=attempt
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 IF expiry IS NULL OR started>=expiry THEN RAISE EXCEPTION 'PAPER_ADMISSION_EXPIRED'; END IF;
 result:=prior||jsonb_build_object('phase','STARTED','revision','2','startedAt',started,'lastEvent',
  jsonb_build_object('id',event,'kind','START','expectedRevision','1','at',started));
 seal:=sha256(convert_to(jsonb_build_object('request',sem,'preparationHash',encode(preparation_hash,'hex'),
  'state',result,'proof',proof)::text,'UTF8'));
 IF NOT fresh THEN
  IF j.record_hash IS DISTINCT FROM seal OR j.state IS DISTINCT FROM result OR j.preparation_hash IS DISTINCT FROM preparation_hash
   OR j.attempt_id<>attempt OR j.reservation_id<>reservation THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
  RETURN jsonb_build_object('kind','REPLAYED','key',k,'prepared',prep,'state',result,'proof',proof);
 END IF;
 INSERT INTO ctp_paper.postexecution_start_journal VALUES(t,k,attempt,reservation,event,started,sem,preparation_hash,result,proof,seal);
 IF floor(extract(epoch FROM clock_timestamp())*1000)::bigint>=expiry THEN RAISE EXCEPTION 'PAPER_ADMISSION_EXPIRED'; END IF;
 RETURN jsonb_build_object('kind','STARTED','key',k,'prepared',prep,'state',result,'proof',proof,'facts',facts);
EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE';
END $$;

CREATE OR REPLACE FUNCTION ctp_paper.evaluate_and_reserve(p jsonb) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$ BEGIN
 IF p->>'kind'='PAPER_POSTEXECUTION_START' THEN RETURN ctp_paper.postexecution_start_journal_call(p,false); END IF;
 IF p->>'kind'='PAPER_POSTEXECUTION_PREPARE' THEN RETURN ctp_paper.postexecution_preparation_journal_call(p,false); END IF;
 IF p->>'kind'='PAPER_POSTEXECUTION_RESERVE' THEN RETURN ctp_paper.postexecution_reserve(p,false); END IF;
 RETURN ctp_paper.evaluate_and_reserve_before_postexecution(p);
END $$;

CREATE OR REPLACE FUNCTION ctp_paper.reconcile_admission(p jsonb) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$ BEGIN
 IF p->>'kind'='PAPER_POSTEXECUTION_STARTED_READ' THEN RETURN ctp_paper.postexecution_start_journal_call(p,true); END IF;
 IF p->>'kind'='PAPER_POSTEXECUTION_PREPARATION_FACTS_READ' THEN RETURN ctp_paper.postexecution_preparation_facts(p); END IF;
 IF p->>'kind'='PAPER_POSTEXECUTION_PREPARATION_CHECK' THEN RETURN ctp_paper.postexecution_preparation_check(p); END IF;
 IF p->>'kind'='PAPER_POSTEXECUTION_PREPARED_READ' THEN RETURN ctp_paper.postexecution_preparation_journal_call(p,true); END IF;
 IF p->>'kind'='PAPER_POSTEXECUTION_BASIS_READ' THEN RETURN ctp_paper.postexecution_basis(p); END IF;
 IF p->>'kind'='PAPER_POSTEXECUTION_READ' THEN RETURN ctp_paper.postexecution_reserve(p,true); END IF;
 RETURN ctp_paper.reconcile_admission_before_postexecution(p);
END $$;
REVOKE ALL ON FUNCTION ctp_paper.postexecution_start_journal_call(jsonb,boolean) FROM PUBLIC,ctp_paper_risk_admission;

COMMIT;
