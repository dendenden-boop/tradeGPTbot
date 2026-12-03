BEGIN;

-- Committing a request fences the selected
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

REVOKE ALL ON FUNCTION ctp_paper.postexecution_start_request_call(jsonb,boolean),ctp_paper.guard_postexecution_start_request()
 FROM PUBLIC,ctp_paper_risk_admission;

-- An explicit recovery operation can close a missing handoff while holding
-- the same tenant lock as START. The request alone never closes the handoff.
CREATE TABLE ctp_paper.postexecution_start_ambiguity (
 tenant_id uuid NOT NULL, start_key text NOT NULL,
 unknown_key text NOT NULL CHECK(unknown_key ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'),
 attempt_id uuid NOT NULL, reservation_id uuid NOT NULL,
 event_id uuid NOT NULL CHECK(event_id<>attempt_id),
 observed_ms bigint NOT NULL CHECK(observed_ms BETWEEN 0 AND 8640000000000000),
 request jsonb NOT NULL CHECK(octet_length(request::text)<=24576),
 request_hash bytea NOT NULL CHECK(octet_length(request_hash)=32),
 state jsonb NOT NULL CHECK(octet_length(state::text)<=16384),
 record_hash bytea NOT NULL CHECK(record_hash=sha256(convert_to(jsonb_build_object(
  'request',request,'requestHash',encode(request_hash,'hex'),'state',state)::text,'UTF8'))),
 PRIMARY KEY(tenant_id,unknown_key), UNIQUE(tenant_id,start_key), UNIQUE(tenant_id,attempt_id),
 UNIQUE(tenant_id,reservation_id), UNIQUE(tenant_id,event_id),
 FOREIGN KEY(tenant_id,start_key) REFERENCES ctp_paper.postexecution_start_request(tenant_id,start_key)
);
ALTER TABLE ctp_paper.postexecution_start_ambiguity ENABLE ROW LEVEL SECURITY;
ALTER TABLE ctp_paper.postexecution_start_ambiguity FORCE ROW LEVEL SECURITY;
CREATE POLICY postexecution_start_ambiguity_tenant ON ctp_paper.postexecution_start_ambiguity
 USING(tenant_id=NULLIF(current_setting('app.tenant_id',true),'')::uuid)
 WITH CHECK(tenant_id=NULLIF(current_setting('app.tenant_id',true),'')::uuid);
CREATE TRIGGER postexecution_start_ambiguity_immutable BEFORE UPDATE OR DELETE ON ctp_paper.postexecution_start_ambiguity
 FOR EACH ROW EXECUTE FUNCTION public.ctp_immutable_row();
CREATE TRIGGER postexecution_start_ambiguity_no_truncate BEFORE TRUNCATE ON ctp_paper.postexecution_start_ambiguity
 FOR EACH STATEMENT EXECUTE FUNCTION public.ctp_immutable_row();
CREATE CONSTRAINT TRIGGER postexecution_start_ambiguity_cause AFTER INSERT ON ctp_paper.postexecution_start_ambiguity
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ctp_paper.check_postexecution_unknown_cause();
REVOKE ALL ON ctp_paper.postexecution_start_ambiguity FROM PUBLIC,ctp_paper_risk_admission;

CREATE FUNCTION ctp_paper.start_ambiguity_state(prior jsonb,event uuid,observed bigint) RETURNS jsonb
 LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT prior||jsonb_build_object('phase','UNKNOWN','revision','2','lastEvent',jsonb_build_object(
  'id',event,'kind','UNKNOWN','expectedRevision','1','at',observed,'reason','AMBIGUOUS_START_COMMIT'))
$$;

CREATE FUNCTION ctp_paper.derive_postexecution_start_ambiguity(
 s ctp_paper.postexecution_commitment,j ctp_paper.postexecution_start_ambiguity,previous_state text
) RETURNS jsonb LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE q ctp_paper.postexecution_start_request%ROWTYPE;
 prep ctp_paper.postexecution_preparation_journal%ROWTYPE; prepared jsonb; cause jsonb;
BEGIN
 SELECT * INTO q FROM ctp_paper.postexecution_start_request WHERE tenant_id=s.tenant_id AND start_key=j.start_key;
 IF NOT FOUND OR (q.tenant_id,q.reservation_id,q.attempt_id,q.request,q.record_hash) IS DISTINCT FROM
  (j.tenant_id,s.reservation_id,j.attempt_id,j.request-'unknownKey',j.request_hash)
  OR j.reservation_id IS DISTINCT FROM s.reservation_id OR j.observed_ms<q.requested_ms
  OR q.request_xid=pg_current_xact_id_if_assigned()
  OR EXISTS(SELECT 1 FROM ctp_paper.postexecution_start_journal WHERE tenant_id=s.tenant_id AND attempt_id=j.attempt_id)
  OR EXISTS(SELECT 1 FROM ctp_paper.postexecution_not_sent_journal WHERE tenant_id=s.tenant_id AND attempt_id=j.attempt_id)
  OR EXISTS(SELECT 1 FROM ctp_paper.postexecution_unknown_journal WHERE tenant_id=s.tenant_id
   AND (unknown_key=j.unknown_key OR attempt_id=j.attempt_id))
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 SELECT * INTO prep FROM ctp_paper.postexecution_preparation_journal WHERE tenant_id=s.tenant_id AND attempt_id=j.attempt_id;
 IF NOT FOUND OR (prep.intent_id,prep.reservation_id,prep.request) IS DISTINCT FROM
  (s.intent_id,s.reservation_id,q.request-'startKey')
  OR j.request->>'unknownKey' IS DISTINCT FROM j.unknown_key
  OR j.request->>'startKey' IS DISTINCT FROM q.start_key
  OR j.state IS DISTINCT FROM ctp_paper.start_ambiguity_state(prep.state,j.event_id,j.observed_ms)
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 prepared:=jsonb_build_object('kind','REPLAYED','key',prep.preparation_key,'attempt',prep.state,'proof',prep.proof);
 IF q.preparation_hash IS DISTINCT FROM sha256(convert_to(ctp_admission.canonical(prepared),'UTF8'))
  OR (q.requested_ms>=(prep.state #>> '{request,preparedAt}')::bigint
   AND q.requested_ms<least((prep.proof->>'validUntil')::bigint,(prep.state #>> '{request,admission,expiresAt}')::bigint)) IS NOT TRUE
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 cause:=jsonb_build_object('kind','PAPER_POSTEXECUTION_START_AMBIGUITY_CAUSE','reservationId',s.reservation_id,
  'eventId',j.event_id,'attemptId',j.attempt_id,'startKey',q.start_key,'requestHash',encode(q.record_hash,'hex'));
 RETURN ctp_paper.derive_successor_unknown_collateral(s,j.event_id,j.observed_ms,previous_state,cause);
END $$;

CREATE FUNCTION ctp_paper.postexecution_start_ambiguity_call(p jsonb,read_only boolean) RETURNS jsonb
 LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE k text:=p->>'unknownKey'; t uuid; sem jsonb; receipt jsonb; state jsonb; token bytea;
 event uuid; observed bigint; fresh boolean;
 q ctp_paper.postexecution_start_request%ROWTYPE; j ctp_paper.postexecution_start_ambiguity%ROWTYPE;
 s ctp_paper.postexecution_commitment%ROWTYPE; b ctp_portfolio.book%ROWTYPE;
BEGIN
 IF ctp_paper.valid_admission_runtime() IS NOT TRUE THEN RAISE EXCEPTION 'PAPER_ADMISSION_ROLE_UNSAFE'; END IF;
 IF NOT coalesce(ctp_market.snapshot_keys(p,ARRAY['kind','key','preparationKey','source','target','startKey','unknownKey']),false)
  OR p->>'kind' IS DISTINCT FROM (CASE WHEN read_only THEN 'PAPER_POSTEXECUTION_START_AMBIGUITY_READ' ELSE 'PAPER_POSTEXECUTION_START_AMBIGUITY' END)
  OR octet_length(p::text)>24576 OR jsonb_typeof(p->'unknownKey') IS DISTINCT FROM 'string'
  OR k !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$' OR current_setting('transaction_isolation')<>'read committed'
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_INPUT'; END IF;
 receipt:=ctp_paper.postexecution_start_request_call((p-'unknownKey')
  ||jsonb_build_object('kind','PAPER_POSTEXECUTION_START_REQUEST_READ'),true);
 t:=NULLIF(current_setting('app.tenant_id',true),'')::uuid;
 sem:=(p-'kind')||jsonb_build_object('source',(p->'source')-'authorization');
 SELECT * INTO j FROM ctp_paper.postexecution_start_ambiguity WHERE tenant_id=t AND unknown_key=k;
 fresh:=NOT FOUND;
 IF NOT fresh AND j.request IS DISTINCT FROM sem THEN RAISE EXCEPTION 'PAPER_ADMISSION_CONFLICT'; END IF;
 IF EXISTS(SELECT 1 FROM ctp_paper.postexecution_unknown_journal WHERE tenant_id=t AND unknown_key=k)
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_CONFLICT'; END IF;
 IF receipt->>'kind'='MISSING' THEN
  IF NOT fresh THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
  IF read_only THEN RETURN jsonb_build_object('kind','MISSING','key',k); END IF;
  RAISE EXCEPTION 'PAPER_ADMISSION_MISSING';
 END IF;
 IF receipt->>'kind' IS DISTINCT FROM 'REPLAYED' THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 IF receipt #>> '{start,kind}' IS DISTINCT FROM 'MISSING' THEN RAISE EXCEPTION 'PAPER_ADMISSION_CONFLICT'; END IF;
 SELECT * INTO q FROM ctp_paper.postexecution_start_request WHERE tenant_id=t AND start_key=p->>'startKey';
 IF NOT FOUND THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 IF q.request_xid=pg_current_xact_id_if_assigned() OR (fresh AND EXISTS(
  SELECT 1 FROM ctp_paper.postexecution_start_ambiguity WHERE tenant_id=t AND attempt_id=q.attempt_id))
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_CONFLICT'; END IF;
 IF fresh AND read_only THEN RETURN jsonb_build_object('kind','MISSING','key',k); END IF;
 SELECT * INTO s FROM ctp_paper.postexecution_commitment WHERE tenant_id=t AND reservation_id=q.reservation_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 IF fresh THEN
  PERFORM 1 FROM public.exchange_account WHERE "tenantId"=t AND id=s.account_id FOR UPDATE;
  SELECT * INTO b FROM ctp_portfolio.book WHERE "tenantId"=t AND id=s.book_id AND "accountId"=s.account_id AND mode='PAPER' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 END IF;
 observed:=CASE WHEN fresh THEN floor(extract(epoch FROM clock_timestamp())*1000)::bigint ELSE j.observed_ms END;
 event:=CASE WHEN fresh THEN gen_random_uuid() ELSE j.event_id END;
 state:=ctp_paper.start_ambiguity_state(receipt #> '{prepared,attempt}',event,observed);
 token:=sha256(convert_to(jsonb_build_object('request',sem,'requestHash',encode(q.record_hash,'hex'),'state',state)::text,'UTF8'));
 IF NOT fresh THEN
  IF (j.start_key,j.attempt_id,j.reservation_id,j.request_hash,j.state,j.record_hash) IS DISTINCT FROM
   (q.start_key,q.attempt_id,q.reservation_id,q.record_hash,state,token)
  THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
  PERFORM ctp_paper.validate_committed_execution(t,p #>> '{source,executionKey}');
 ELSE
  -- The deferred cause trigger validates the full execution chain before
  -- this RPC returns. It must see the newly written book and hold together.
  INSERT INTO ctp_paper.postexecution_start_ambiguity
   VALUES(t,q.start_key,k,q.attempt_id,q.reservation_id,event,observed,sem,q.record_hash,state,token) RETURNING * INTO j;
  PERFORM ctp_paper.apply_successor_unknown_collateral(s,event,observed,ctp_paper.derive_postexecution_start_ambiguity(s,j,b.state));
 END IF;
 RETURN jsonb_build_object('kind',CASE WHEN fresh THEN 'UNKNOWN' ELSE 'REPLAYED' END,'key',k,'request',receipt,'state',state);
END $$;

CREATE FUNCTION ctp_paper.guard_postexecution_start_ambiguity() RETURNS trigger
 LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 IF TG_TABLE_NAME='postexecution_start_journal' THEN
  IF EXISTS(SELECT 1 FROM ctp_paper.postexecution_start_ambiguity WHERE tenant_id=NEW.tenant_id AND attempt_id=NEW.attempt_id)
  THEN RAISE EXCEPTION 'PAPER_ADMISSION_CONFLICT'; END IF;
 ELSIF EXISTS(SELECT 1 FROM ctp_paper.postexecution_start_ambiguity WHERE tenant_id=NEW.tenant_id
  AND (unknown_key=NEW.unknown_key OR attempt_id=NEW.attempt_id))
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_CONFLICT'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER postexecution_start_excludes_ambiguity BEFORE INSERT ON ctp_paper.postexecution_start_journal
 FOR EACH ROW EXECUTE FUNCTION ctp_paper.guard_postexecution_start_ambiguity();
CREATE TRIGGER postexecution_unknown_excludes_ambiguity BEFORE INSERT ON ctp_paper.postexecution_unknown_journal
 FOR EACH ROW EXECUTE FUNCTION ctp_paper.guard_postexecution_start_ambiguity();

-- The two causes authenticate different evidence. They share the same
-- collateral projection and writer, including the optimistic book checks.
CREATE FUNCTION ctp_paper.derive_successor_unknown_collateral(
 s ctp_paper.postexecution_commitment,event_id uuid,observed_ms bigint,previous_state text,cause jsonb
) RETURNS jsonb LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE d ctp_paper.reservation_debit%ROWTYPE; prior jsonb:=previous_state::jsonb;
 old_hold jsonb; hold jsonb; event jsonb; after_text text; after_hash bytea;
BEGIN
 IF observed_ms<=s.applied_ms OR s.revision>=9007199254740991
  OR s.state_hash IS DISTINCT FROM sha256(convert_to(previous_state,'UTF8'))
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 SELECT * INTO d FROM ctp_paper.reservation_debit
  WHERE tenant_id=s.tenant_id AND reservation_id=s.reservation_id AND ordinal=1;
 IF NOT FOUND THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 old_hold:=jsonb_build_object('id',d.hold_id,'asset',d.asset,'amount',trim_scale(d.amount)::text,'status','RESERVED','reflected',false);
 IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(prior->'holds') h WHERE h=old_hold)
  OR (SELECT count(*) FROM jsonb_array_elements(prior->'holds') h WHERE h->>'id'=d.hold_id::text)<>1
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 hold:=old_hold||jsonb_build_object('status','UNKNOWN');
 event:=jsonb_build_object('id',event_id,'type','COMMITMENT','timestamp',observed_ms,'hold',hold);
 after_text:=ctp_admission.canonical(jsonb_set(prior,'{holds}',(SELECT jsonb_agg(
  CASE WHEN v=old_hold THEN hold ELSE v END ORDER BY ordinality) FROM jsonb_array_elements(prior->'holds') WITH ORDINALITY AS h(v,ordinality))));
 after_hash:=sha256(convert_to(after_text,'UTF8'));
 RETURN jsonb_build_object('kind','PAPER_POSTEXECUTION_UNKNOWN_COLLATERAL','request',cause,
  'portfolio',jsonb_build_object('previousRevision',s.revision::text,'previousHash',encode(s.state_hash,'hex'),
   'revision',(s.revision+1)::text,'afterText',after_text,'afterHash',encode(after_hash,'hex'),'event',event,
   'previousFingerprint',encode(sha256(convert_to(ctp_admission.canonical(jsonb_build_object('type','COMMITMENT','hold',old_hold)),'UTF8')),'hex'),
   'fingerprint',encode(sha256(convert_to(ctp_admission.canonical(jsonb_build_object('type','COMMITMENT','hold',hold)),'UTF8')),'hex')));
END $$;

CREATE OR REPLACE FUNCTION ctp_paper.derive_postexecution_unknown(
 s ctp_paper.postexecution_commitment,j ctp_paper.postexecution_unknown_journal,previous_state text
) RETURNS jsonb LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE a ctp_paper.postexecution_start_journal%ROWTYPE;
 p ctp_paper.postexecution_preparation_journal%ROWTYPE; prepared jsonb; started jsonb;
 cause jsonb;
BEGIN
 IF ROW(j.tenant_id,j.reservation_id) IS DISTINCT FROM ROW(s.tenant_id,s.reservation_id)
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 SELECT * INTO a FROM ctp_paper.postexecution_start_journal
  WHERE tenant_id=s.tenant_id AND attempt_id=j.attempt_id;
 IF NOT FOUND OR (a.reservation_id,a.event_id,a.request) IS DISTINCT FROM
  (s.reservation_id,j.start_event_id,j.request-'unknownKey') OR j.observed_ms<a.started_ms
  OR j.state IS DISTINCT FROM a.state||jsonb_build_object('phase','UNKNOWN','revision','3','lastEvent',jsonb_build_object(
   'id',j.event_id,'kind','UNKNOWN','expectedRevision','2','at',j.observed_ms,'reason','AFTER_START'))
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 SELECT * INTO p FROM ctp_paper.postexecution_preparation_journal
  WHERE tenant_id=s.tenant_id AND attempt_id=j.attempt_id;
 IF NOT FOUND OR (p.intent_id,p.reservation_id,p.request) IS DISTINCT FROM (s.intent_id,s.reservation_id,a.request-'startKey')
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 prepared:=jsonb_build_object('kind','REPLAYED','key',p.preparation_key,'attempt',p.state,'proof',p.proof);
 started:=jsonb_build_object('kind','REPLAYED','key',a.start_key,'prepared',prepared,'state',a.state,'proof',a.proof);
 IF j.start_hash IS DISTINCT FROM sha256(convert_to(ctp_admission.canonical(started),'UTF8'))
  OR a.preparation_hash IS DISTINCT FROM sha256(convert_to(ctp_admission.canonical(prepared),'UTF8'))
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 -- A different request kind keeps the pristine UNKNOWN RPC from replaying or
 -- adopting this cause. That kernel requires exact request equality.
 cause:=jsonb_build_object('kind','PAPER_POSTEXECUTION_UNKNOWN_CAUSE','reservationId',s.reservation_id,
  'eventId',j.event_id,'attemptId',j.attempt_id,'startEventId',j.start_event_id);
 RETURN ctp_paper.derive_successor_unknown_collateral(s,j.event_id,j.observed_ms,previous_state,cause);
END $$;

CREATE FUNCTION ctp_paper.apply_successor_unknown_collateral(
 s ctp_paper.postexecution_commitment,cause_event uuid,observation bigint,response jsonb
) RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE
 p jsonb:=response->'portfolio'; event_text text:=ctp_admission.canonical(p->'event');
 after_hash bytea:=decode(p->>'afterHash','hex'); new_revision bigint:=s.revision+1;
BEGIN
 SET CONSTRAINTS ctp_paper.paper_admission_state_consistent,ctp_portfolio.paper_admission_book_consistent,
  ctp_portfolio.paper_admission_watermark_consistent,ctp_paper.paper_admission_head_consistent DEFERRED;
 PERFORM ctp_paper.append_reservation_state(s.tenant_id,s.reservation_id,cause_event,1,'UNKNOWN',observation);
 UPDATE ctp_portfolio.hold_watermark SET timestamp=observation,unknown=true,fingerprint=decode(p->>'fingerprint','hex')
  WHERE "tenantId"=s.tenant_id AND book=s.book_id AND "accountId"=s.account_id AND mode='PAPER'
   AND "holdId"=p #>> '{event,hold,id}' AND timestamp=s.applied_ms AND NOT released AND NOT unknown
   AND fingerprint=decode(p->>'previousFingerprint','hex');
 IF NOT FOUND THEN RAISE EXCEPTION 'PAPER_ADMISSION_CONFLICT'; END IF;
 INSERT INTO ctp_portfolio.evidence("tenantId",book,"accountId",mode,id,fingerprint,payload,ledger)
  VALUES(s.tenant_id,s.book_id,s.account_id,'PAPER',cause_event::text,sha256(convert_to(event_text,'UTF8')),event_text,NULL);
 INSERT INTO ctp_paper.admission_book_event(tenant_id,account_id,book_id,revision,cause_id,kind,previous_revision,previous_hash,state_text,state_hash)
  VALUES(s.tenant_id,s.account_id,s.book_id,new_revision,cause_event,'UNKNOWN',s.revision,s.state_hash,p->>'afterText',after_hash);
 INSERT INTO ctp_paper.admission_unknown_event(tenant_id,event_id,reservation_id,intent_id,account_id,book_id,observed_ms,book_revision,book_hash,request,response,response_hash)
  VALUES(s.tenant_id,cause_event,s.reservation_id,s.intent_id,s.account_id,s.book_id,observation,new_revision,after_hash,
   response->'request',response,sha256(convert_to(response::text,'UTF8')));
 UPDATE ctp_portfolio.book SET revision=new_revision,state=p->>'afterText',state_hash=after_hash
  WHERE "tenantId"=s.tenant_id AND id=s.book_id AND revision=s.revision AND state_hash=s.state_hash;
 IF NOT FOUND THEN RAISE EXCEPTION 'PAPER_ADMISSION_CONFLICT'; END IF;
 UPDATE ctp_paper.admission_book_head SET revision=new_revision,state_hash=after_hash
  WHERE tenant_id=s.tenant_id AND book_id=s.book_id AND revision=s.revision AND state_hash=s.state_hash;
 IF NOT FOUND THEN RAISE EXCEPTION 'PAPER_ADMISSION_CONFLICT'; END IF;
 INSERT INTO ctp_portfolio.outbox("tenantId",book,"accountId",mode,revision,type,"eventId")
  VALUES(s.tenant_id,s.book_id,s.account_id,'PAPER',new_revision,'COMMITMENT',cause_event::text);
 SET CONSTRAINTS ALL IMMEDIATE;
END $$;

CREATE OR REPLACE FUNCTION ctp_paper.apply_postexecution_unknown(
 s ctp_paper.postexecution_commitment,j ctp_paper.postexecution_unknown_journal,previous_state text
) RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog AS $$ BEGIN
 PERFORM ctp_paper.apply_successor_unknown_collateral(s,j.event_id,j.observed_ms,ctp_paper.derive_postexecution_unknown(s,j,previous_state));
END $$;


CREATE FUNCTION ctp_paper.check_successor_unknown_collateral(
 s ctp_paper.postexecution_commitment,cause_event uuid,observation bigint,expected_response jsonb
) RETURNS jsonb LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE p jsonb; event_text text; after_hash bytea;
BEGIN
 p:=expected_response->'portfolio'; event_text:=ctp_admission.canonical(p->'event'); after_hash:=decode(p->>'afterHash','hex');
 IF NOT EXISTS(SELECT 1 FROM ctp_paper.reservation_state_event r WHERE r.tenant_id=s.tenant_id AND r.reservation_id=s.reservation_id
  AND r.revision=2 AND r.status='UNKNOWN' AND r.observed_ms=observation AND r.event_id=cause_event)
  OR NOT EXISTS(SELECT 1 FROM ctp_paper.admission_unknown_event u WHERE u.tenant_id=s.tenant_id AND u.reservation_id=s.reservation_id
   AND u.event_id=cause_event AND u.intent_id=s.intent_id AND u.account_id=s.account_id AND u.book_id=s.book_id AND u.observed_ms=observation
   AND u.book_revision=s.revision+1 AND u.book_hash=after_hash AND u.request=expected_response->'request' AND u.response=expected_response)
  OR NOT EXISTS(SELECT 1 FROM ctp_paper.admission_book_event e WHERE e.tenant_id=s.tenant_id AND e.book_id=s.book_id AND e.account_id=s.account_id
   AND e.revision=s.revision+1 AND e.cause_id=cause_event AND e.kind='UNKNOWN' AND e.previous_revision=s.revision
   AND e.previous_hash=s.state_hash AND e.state_hash=after_hash AND e.state_text=p->>'afterText')
  OR NOT EXISTS(SELECT 1 FROM ctp_portfolio.hold_watermark w WHERE w."tenantId"=s.tenant_id AND w.book=s.book_id
   AND w."accountId"=s.account_id AND w.mode='PAPER' AND w."holdId"=p #>> '{event,hold,id}' AND w.timestamp=observation
   AND w.unknown AND NOT w.released AND w.fingerprint=decode(p->>'fingerprint','hex'))
  OR NOT EXISTS(SELECT 1 FROM ctp_portfolio.evidence v WHERE v."tenantId"=s.tenant_id AND v.book=s.book_id AND v."accountId"=s.account_id
   AND v.mode='PAPER' AND v.id=cause_event::text AND v.payload=event_text AND v.fingerprint=sha256(convert_to(event_text,'UTF8')) AND v.ledger IS NULL)
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 RETURN p;
END $$;

CREATE OR REPLACE FUNCTION ctp_paper.validate_postexecution_unknown(s ctp_paper.postexecution_commitment,previous_state text) RETURNS jsonb
 LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE known ctp_paper.postexecution_unknown_journal%ROWTYPE; ambiguous ctp_paper.postexecution_start_ambiguity%ROWTYPE;
BEGIN
 SELECT * INTO known FROM ctp_paper.postexecution_unknown_journal WHERE tenant_id=s.tenant_id AND reservation_id=s.reservation_id;
 SELECT * INTO ambiguous FROM ctp_paper.postexecution_start_ambiguity WHERE tenant_id=s.tenant_id AND reservation_id=s.reservation_id;
 IF known.event_id IS NOT NULL THEN
  IF ambiguous.event_id IS NOT NULL THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
  RETURN ctp_paper.check_successor_unknown_collateral(s,known.event_id,known.observed_ms,ctp_paper.derive_postexecution_unknown(s,known,previous_state));
 END IF;
 IF ambiguous.event_id IS NULL THEN RETURN NULL; END IF;
 RETURN ctp_paper.check_successor_unknown_collateral(s,ambiguous.event_id,ambiguous.observed_ms,ctp_paper.derive_postexecution_start_ambiguity(s,ambiguous,previous_state));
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
 tick numeric; lot numeric; fee numeric; principal_atoms numeric; debit_atoms numeric; has_unknown boolean;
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
 SELECT cmd.command::jsonb INTO target_command FROM ctp_execution.command cmd
  JOIN public."order" o ON o."tenantId"=cmd."tenantId" AND o.id=cmd."orderId" AND o."intentId"=cmd."intentId"
  WHERE cmd."tenantId"=s.tenant_id AND cmd."orderId"=i.order_id AND cmd."intentId"=s.intent_id
   AND cmd.operation='PLACE' AND encode(cmd."commandHash",'hex')=i.request->>'commandHash'
   AND o."accountId"=s.account_id AND o.mode='PAPER' AND o.status='CREATED' AND o.version=0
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
  AND (NOT has_unknown OR revision=1) ORDER BY revision DESC LIMIT 1;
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
 IF NOT has_unknown THEN
  SELECT * INTO w FROM ctp_portfolio.hold_watermark WHERE "tenantId"=s.tenant_id AND book=s.book_id AND "holdId"=d.hold_id::text;
  IF NOT FOUND OR w.timestamp<>s.applied_ms OR w.released OR w.unknown
   OR w.fingerprint<>sha256(convert_to(ctp_admission.canonical(jsonb_build_object('type','COMMITMENT','hold',hold)),'UTF8'))
  THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 END IF;
 RETURN after_text;
END $$;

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
    OR q.request_xid=pg_current_xact_id_if_assigned()
    OR EXISTS(SELECT 1 FROM ctp_paper.postexecution_start_ambiguity u WHERE u.tenant_id=t AND u.attempt_id=q.attempt_id)))
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_CONFLICT'; END IF;
 RETURN ctp_paper.postexecution_start_journal_call(p,false);
END $$;

CREATE OR REPLACE FUNCTION ctp_paper.evaluate_and_reserve(p jsonb) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$ BEGIN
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
REVOKE ALL ON FUNCTION ctp_paper.derive_successor_unknown_collateral(ctp_paper.postexecution_commitment,uuid,bigint,text,jsonb),
 ctp_paper.apply_successor_unknown_collateral(ctp_paper.postexecution_commitment,uuid,bigint,jsonb),
 ctp_paper.check_successor_unknown_collateral(ctp_paper.postexecution_commitment,uuid,bigint,jsonb),
 ctp_paper.derive_postexecution_start_ambiguity(ctp_paper.postexecution_commitment,ctp_paper.postexecution_start_ambiguity,text),
 ctp_paper.start_ambiguity_state(jsonb,uuid,bigint),ctp_paper.postexecution_start_ambiguity_call(jsonb,boolean),
 ctp_paper.guard_postexecution_start_ambiguity() FROM PUBLIC,ctp_paper_risk_admission;

COMMIT;
