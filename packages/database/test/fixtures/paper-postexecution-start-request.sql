BEGIN;

-- Diagnostic over migration 77. Committing a request fences the selected
-- START key before the START operation is attempted.
CREATE TABLE ctp_paper.postexecution_start_request (
 tenant_id uuid NOT NULL,
 start_key text NOT NULL CHECK(start_key ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'),
 attempt_id uuid NOT NULL, reservation_id uuid NOT NULL,
 requested_ms bigint NOT NULL CHECK(requested_ms BETWEEN 0 AND 8640000000000000),
 request_xid xid8 NOT NULL,
 request jsonb NOT NULL CHECK(octet_length(request::text)<=24576),
 preparation_hash bytea NOT NULL CHECK(octet_length(preparation_hash)=32),
 record_hash bytea NOT NULL CHECK(record_hash=sha256(convert_to(jsonb_build_object(
  'request',request,'attemptId',attempt_id,'reservationId',reservation_id,'requestedAt',requested_ms,'requestXid',request_xid::text,
  'preparationHash',encode(preparation_hash,'hex'))::text,'UTF8'))),
 PRIMARY KEY(tenant_id,start_key), UNIQUE(tenant_id,attempt_id), UNIQUE(tenant_id,reservation_id)
);
ALTER TABLE ctp_paper.postexecution_start_request ENABLE ROW LEVEL SECURITY;
ALTER TABLE ctp_paper.postexecution_start_request FORCE ROW LEVEL SECURITY;
CREATE POLICY postexecution_start_request_tenant ON ctp_paper.postexecution_start_request
 USING(tenant_id=NULLIF(current_setting('app.tenant_id',true),'')::uuid)
 WITH CHECK(tenant_id=NULLIF(current_setting('app.tenant_id',true),'')::uuid);
CREATE TRIGGER postexecution_start_request_immutable BEFORE UPDATE OR DELETE ON ctp_paper.postexecution_start_request
 FOR EACH ROW EXECUTE FUNCTION public.ctp_immutable_row();
CREATE TRIGGER postexecution_start_request_no_truncate BEFORE TRUNCATE ON ctp_paper.postexecution_start_request
 FOR EACH STATEMENT EXECUTE FUNCTION public.ctp_immutable_row();
REVOKE ALL ON ctp_paper.postexecution_start_request FROM PUBLIC,ctp_paper_risk_admission;

CREATE FUNCTION ctp_paper.postexecution_start_request_call(p jsonb,read_only boolean) RETURNS jsonb
 LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE t uuid; k text:=p->>'startKey'; sem jsonb; prep jsonb; prior jsonb; receipt jsonb; started jsonb; wanted_at bigint; expiry bigint;
 attempt uuid; reservation uuid; written_xid xid8; preparation_hash bytea; seal bytea; fresh boolean;
 j ctp_paper.postexecution_start_request%ROWTYPE;
BEGIN
 IF ctp_paper.valid_admission_runtime() IS NOT TRUE THEN RAISE EXCEPTION 'PAPER_ADMISSION_ROLE_UNSAFE'; END IF;
 IF NOT coalesce(ctp_market.snapshot_keys(p,ARRAY['kind','key','preparationKey','source','target','startKey']),false)
  OR p->>'kind' IS DISTINCT FROM (CASE WHEN read_only THEN 'PAPER_POSTEXECUTION_START_REQUEST_READ' ELSE 'PAPER_POSTEXECUTION_START_REQUEST' END)
  OR octet_length(p::text)>24576 OR jsonb_typeof(p->'startKey') IS DISTINCT FROM 'string'
  OR k !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'
  OR current_setting('transaction_isolation')<>'read committed'
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_INPUT'; END IF;
 -- This historical read checks both authority scopes and takes the same
 -- tenant lock retained by START and NOT_SENT through their COMMIT.
 prep:=ctp_paper.postexecution_preparation_journal_call((p-'startKey')
  ||jsonb_build_object('kind','PAPER_POSTEXECUTION_PREPARED_READ'),true);
 t:=NULLIF(current_setting('app.tenant_id',true),'')::uuid;
 sem:=(p-'kind')||jsonb_build_object('source',(p->'source')-'authorization');
 SELECT * INTO j FROM ctp_paper.postexecution_start_request WHERE tenant_id=t AND start_key=k;
 fresh:=NOT FOUND;
 IF NOT fresh AND j.request IS DISTINCT FROM sem THEN RAISE EXCEPTION 'PAPER_ADMISSION_CONFLICT'; END IF;
 IF prep->>'kind'='MISSING' THEN
  IF NOT fresh THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
  IF read_only THEN RETURN jsonb_build_object('kind','MISSING','key',k); END IF;
  RAISE EXCEPTION 'PAPER_ADMISSION_MISSING';
 END IF;
 IF prep->>'kind' IS DISTINCT FROM 'REPLAYED' THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 prior:=prep->'attempt';
 attempt:=(prior #>> '{request,attemptId}')::uuid;
 reservation:=(prior #>> '{request,admission,reservationId}')::uuid;
 IF fresh AND EXISTS(SELECT 1 FROM ctp_paper.postexecution_start_request WHERE tenant_id=t AND attempt_id=attempt)
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_CONFLICT'; END IF;
 IF fresh AND read_only THEN RETURN jsonb_build_object('kind','MISSING','key',k); END IF;
 IF fresh AND (EXISTS(SELECT 1 FROM ctp_paper.postexecution_start_journal WHERE tenant_id=t AND (attempt_id=attempt OR start_key=k))
  OR EXISTS(SELECT 1 FROM ctp_paper.postexecution_not_sent_journal WHERE tenant_id=t AND attempt_id=attempt))
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_CONFLICT'; END IF;

 preparation_hash:=sha256(convert_to(ctp_admission.canonical(prep),'UTF8'));
 wanted_at:=CASE WHEN fresh THEN floor(extract(epoch FROM clock_timestamp())*1000)::bigint ELSE j.requested_ms END;
 written_xid:=CASE WHEN fresh THEN pg_current_xact_id() ELSE j.request_xid END;
 expiry:=least((prep #>> '{proof,validUntil}')::bigint,(prior #>> '{request,admission,expiresAt}')::bigint);
 IF wanted_at<(prior #>> '{request,preparedAt}')::bigint THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 IF expiry IS NULL OR wanted_at>=expiry THEN RAISE EXCEPTION 'PAPER_ADMISSION_EXPIRED'; END IF;
 seal:=sha256(convert_to(jsonb_build_object('request',sem,'attemptId',attempt,'reservationId',reservation,
  'requestedAt',wanted_at,'requestXid',written_xid::text,'preparationHash',encode(preparation_hash,'hex'))::text,'UTF8'));
 IF NOT fresh THEN
  IF j.record_hash IS DISTINCT FROM seal OR j.preparation_hash IS DISTINCT FROM preparation_hash
   OR (j.attempt_id,j.reservation_id) IS DISTINCT FROM (attempt,reservation)
  THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 ELSE
  INSERT INTO ctp_paper.postexecution_start_request VALUES(t,k,attempt,reservation,wanted_at,written_xid,sem,preparation_hash,seal);
 END IF;
 receipt:=jsonb_build_object('kind',CASE WHEN fresh THEN 'RECORDED' ELSE 'REPLAYED' END,'key',k,
  'requestedAt',wanted_at,'prepared',prep);
 IF read_only THEN
  -- Read the exact durable START while still holding the tenant lock. A
  -- missing START alongside an existing request must not imply NOT_SENT.
  started:=ctp_paper.postexecution_start_journal_call(p||jsonb_build_object('kind','PAPER_POSTEXECUTION_STARTED_READ'),true);
  RETURN receipt||jsonb_build_object('start',started);
 END IF;
 RETURN receipt;
EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE';
END $$;

CREATE FUNCTION ctp_paper.guard_postexecution_start_request() RETURNS trigger
 LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 -- The migration-76 guards already restrict fresh START/NOT_SENT to READ COMMITTED.
 IF TG_TABLE_NAME='postexecution_start_journal' THEN
  IF EXISTS(SELECT 1 FROM ctp_paper.postexecution_start_request q WHERE q.tenant_id=NEW.tenant_id
   AND (q.attempt_id=NEW.attempt_id OR q.start_key=NEW.start_key)
   AND ((q.attempt_id,q.start_key,q.reservation_id,q.request) IS DISTINCT FROM
    (NEW.attempt_id,NEW.start_key,NEW.reservation_id,NEW.request) OR NEW.started_ms<q.requested_ms
    OR q.request_xid=pg_current_xact_id_if_assigned()))
  THEN RAISE EXCEPTION 'PAPER_ADMISSION_CONFLICT'; END IF;
 ELSIF EXISTS(SELECT 1 FROM ctp_paper.postexecution_start_request q
  WHERE q.tenant_id=NEW.tenant_id AND q.attempt_id=NEW.attempt_id)
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_CONFLICT'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER postexecution_start_matches_request BEFORE INSERT ON ctp_paper.postexecution_start_journal
 FOR EACH ROW EXECUTE FUNCTION ctp_paper.guard_postexecution_start_request();
CREATE TRIGGER postexecution_not_sent_excludes_request BEFORE INSERT ON ctp_paper.postexecution_not_sent_journal
 FOR EACH ROW EXECUTE FUNCTION ctp_paper.guard_postexecution_start_request();

CREATE OR REPLACE FUNCTION ctp_paper.postexecution_start_after_stop_check(p jsonb) RETURNS jsonb
 LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE origin jsonb:=p->'source'; t uuid; sem jsonb;
BEGIN
 IF ctp_paper.valid_admission_runtime() IS NOT TRUE THEN RAISE EXCEPTION 'PAPER_ADMISSION_ROLE_UNSAFE'; END IF;
 IF NOT coalesce(ctp_market.snapshot_keys(p,ARRAY['kind','key','preparationKey','source','target','startKey']),false)
  OR octet_length(p::text)>24576 OR jsonb_typeof(p->'startKey') IS DISTINCT FROM 'string'
  OR p->>'startKey' !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'
  OR NOT coalesce(ctp_market.snapshot_keys(p->'target',ARRAY['orderId','intentId','commandHash']),false)
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_INPUT'; END IF;
 t:=ctp_paper.execution_start_auth((origin-'executionKey')||jsonb_build_object('kind','PAPER_EXECUTION_START'));
 PERFORM ctp_paper.admission_lock((p->'target')||jsonb_build_object('binding',origin #> '{admission,binding}','operation','PLACE'));
 sem:=(p-'kind')||jsonb_build_object('source',origin-'authorization');
 IF EXISTS(SELECT 1 FROM ctp_paper.postexecution_preparation_journal prep
  JOIN ctp_paper.postexecution_not_sent_journal stop USING(tenant_id,attempt_id)
  WHERE prep.tenant_id=t AND prep.preparation_key=p->>'preparationKey' AND prep.request=sem-'startKey')
 OR EXISTS(SELECT 1 FROM ctp_paper.postexecution_preparation_journal prep
  JOIN ctp_paper.postexecution_start_request q ON q.tenant_id=prep.tenant_id
   AND (q.attempt_id=prep.attempt_id OR q.start_key=p->>'startKey')
  WHERE prep.tenant_id=t AND prep.preparation_key=p->>'preparationKey' AND prep.request=sem-'startKey'
   AND (q.attempt_id IS DISTINCT FROM prep.attempt_id OR q.request IS DISTINCT FROM sem
    OR q.request_xid=pg_current_xact_id_if_assigned()))
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_CONFLICT'; END IF;
 RETURN ctp_paper.postexecution_start_journal_call(p,false);
END $$;

CREATE OR REPLACE FUNCTION ctp_paper.evaluate_and_reserve(p jsonb) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$ BEGIN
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
REVOKE ALL ON FUNCTION ctp_paper.postexecution_start_request_call(jsonb,boolean),ctp_paper.guard_postexecution_start_request()
 FROM PUBLIC,ctp_paper_risk_admission;

COMMIT;
