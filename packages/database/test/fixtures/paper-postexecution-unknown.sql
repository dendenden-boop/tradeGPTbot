BEGIN;

-- Opt-in diagnostic over migration 76. Only a durable START can precede
-- AFTER_START UNKNOWN. The successor's full collateral stays reserved.
CREATE TABLE ctp_paper.postexecution_unknown_journal (
 tenant_id uuid NOT NULL, unknown_key text NOT NULL CHECK(unknown_key ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'),
 attempt_id uuid NOT NULL, reservation_id uuid NOT NULL, start_event_id uuid NOT NULL,
 event_id uuid NOT NULL CHECK(event_id<>attempt_id AND event_id<>start_event_id),
 observed_ms bigint NOT NULL CHECK(observed_ms BETWEEN 0 AND 8640000000000000),
 request jsonb NOT NULL CHECK(octet_length(request::text)<=24576),
 start_hash bytea NOT NULL CHECK(octet_length(start_hash)=32),
 state jsonb NOT NULL CHECK(octet_length(state::text)<=16384),
 record_hash bytea NOT NULL CHECK(record_hash=sha256(convert_to(jsonb_build_object('request',request,
  'startHash',encode(start_hash,'hex'),'state',state)::text,'UTF8'))),
 PRIMARY KEY(tenant_id,unknown_key), UNIQUE(tenant_id,attempt_id), UNIQUE(tenant_id,reservation_id),
 UNIQUE(tenant_id,start_event_id), UNIQUE(tenant_id,event_id)
);
ALTER TABLE ctp_paper.postexecution_unknown_journal ENABLE ROW LEVEL SECURITY;
ALTER TABLE ctp_paper.postexecution_unknown_journal FORCE ROW LEVEL SECURITY;
CREATE POLICY postexecution_unknown_tenant ON ctp_paper.postexecution_unknown_journal
 USING(tenant_id=NULLIF(current_setting('app.tenant_id',true),'')::uuid)
 WITH CHECK(tenant_id=NULLIF(current_setting('app.tenant_id',true),'')::uuid);
CREATE TRIGGER postexecution_unknown_immutable BEFORE UPDATE OR DELETE ON ctp_paper.postexecution_unknown_journal
 FOR EACH ROW EXECUTE FUNCTION public.ctp_immutable_row();
CREATE TRIGGER postexecution_unknown_no_truncate BEFORE TRUNCATE ON ctp_paper.postexecution_unknown_journal
 FOR EACH STATEMENT EXECUTE FUNCTION public.ctp_immutable_row();
REVOKE ALL ON ctp_paper.postexecution_unknown_journal FROM PUBLIC,ctp_paper_risk_admission;

CREATE FUNCTION ctp_paper.postexecution_unknown_call(p jsonb,read_only boolean) RETURNS jsonb
 LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE origin jsonb:=p->'source'; k text:=p->>'unknownKey'; t uuid; sem jsonb;
 started jsonb; prior jsonb; result jsonb; observed bigint; event uuid;
 attempt uuid; reservation uuid; start_event uuid; start_hash bytea; seal bytea; fresh boolean;
 j ctp_paper.postexecution_unknown_journal%ROWTYPE;
BEGIN
 IF ctp_paper.valid_admission_runtime() IS NOT TRUE THEN RAISE EXCEPTION 'PAPER_ADMISSION_ROLE_UNSAFE'; END IF;
 IF NOT coalesce(ctp_market.snapshot_keys(p,ARRAY['kind','key','preparationKey','source','target','startKey','unknownKey']),false)
  OR p->>'kind' IS DISTINCT FROM (CASE WHEN read_only THEN 'PAPER_POSTEXECUTION_UNKNOWN_READ' ELSE 'PAPER_POSTEXECUTION_UNKNOWN' END)
  OR octet_length(p::text)>24576 OR jsonb_typeof(p->'unknownKey') IS DISTINCT FROM 'string'
  OR k !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'
  OR (NOT read_only AND current_setting('transaction_isolation')<>'read committed')
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_INPUT'; END IF;
 -- The historical START read authorizes the exact target and acquires the
 -- same tenant lock as START and NOT_SENT before any UNKNOWN lookup.
 started:=ctp_paper.postexecution_start_journal_call((p-'unknownKey')
  ||jsonb_build_object('kind','PAPER_POSTEXECUTION_STARTED_READ'),true);
 t:=NULLIF(current_setting('app.tenant_id',true),'')::uuid;
 sem:=(p-'kind')||jsonb_build_object('source',origin-'authorization');
 SELECT * INTO j FROM ctp_paper.postexecution_unknown_journal WHERE tenant_id=t AND unknown_key=k;
 fresh:=NOT FOUND;
 IF NOT fresh AND j.request IS DISTINCT FROM sem THEN RAISE EXCEPTION 'PAPER_ADMISSION_CONFLICT'; END IF;
 IF started->>'kind'='MISSING' THEN
  IF NOT fresh THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
  IF read_only THEN RETURN jsonb_build_object('kind','MISSING','key',k); END IF;
  IF EXISTS(SELECT 1 FROM ctp_paper.postexecution_preparation_journal prep
   JOIN ctp_paper.postexecution_not_sent_journal stop USING(tenant_id,attempt_id)
   WHERE prep.tenant_id=t AND prep.preparation_key=p->>'preparationKey')
  THEN RAISE EXCEPTION 'PAPER_ADMISSION_CONFLICT'; END IF;
  RAISE EXCEPTION 'PAPER_ADMISSION_MISSING';
 END IF;
 prior:=started->'state';
 IF started->>'kind' IS DISTINCT FROM 'REPLAYED' OR prior->>'phase' IS DISTINCT FROM 'STARTED'
  OR prior->>'revision' IS DISTINCT FROM '2' THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 attempt:=(prior #>> '{request,attemptId}')::uuid;
 reservation:=(prior #>> '{request,admission,reservationId}')::uuid;
 start_event:=(prior #>> '{lastEvent,id}')::uuid;
 IF fresh AND EXISTS(SELECT 1 FROM ctp_paper.postexecution_unknown_journal
  WHERE tenant_id=t AND attempt_id=attempt) THEN RAISE EXCEPTION 'PAPER_ADMISSION_CONFLICT'; END IF;
 IF fresh AND read_only THEN RETURN jsonb_build_object('kind','MISSING','key',k); END IF;

 start_hash:=sha256(convert_to(ctp_admission.canonical(started),'UTF8'));
 IF fresh THEN
  observed:=floor(extract(epoch FROM clock_timestamp())*1000)::bigint; event:=gen_random_uuid();
 ELSE
  observed:=j.observed_ms; event:=j.event_id;
 END IF;
 IF observed<(prior->>'startedAt')::bigint OR event IN(attempt,start_event)
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 result:=prior||jsonb_build_object('phase','UNKNOWN','revision','3','lastEvent',jsonb_build_object(
  'id',event,'kind','UNKNOWN','expectedRevision','2','at',observed,'reason','AFTER_START'));
 seal:=sha256(convert_to(jsonb_build_object('request',sem,'startHash',encode(start_hash,'hex'),
  'state',result)::text,'UTF8'));
 IF NOT fresh THEN
  IF j.record_hash IS DISTINCT FROM seal OR j.state IS DISTINCT FROM result OR j.start_hash IS DISTINCT FROM start_hash
   OR (j.attempt_id,j.reservation_id,j.start_event_id) IS DISTINCT FROM (attempt,reservation,start_event)
  THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 ELSE
  INSERT INTO ctp_paper.postexecution_unknown_journal
  VALUES(t,k,attempt,reservation,start_event,event,observed,sem,start_hash,result,seal);
 END IF;
 RETURN jsonb_build_object('kind',CASE WHEN fresh THEN 'UNKNOWN' ELSE 'REPLAYED' END,'key',k,'started',started,'state',result);
EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE';
END $$;

CREATE OR REPLACE FUNCTION ctp_paper.evaluate_and_reserve(p jsonb) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$ BEGIN
 IF p->>'kind'='PAPER_POSTEXECUTION_UNKNOWN' THEN RETURN ctp_paper.postexecution_unknown_call(p,false); END IF;
 IF p->>'kind'='PAPER_POSTEXECUTION_NOT_SENT' THEN RETURN ctp_paper.postexecution_not_sent_call(p,false); END IF;
 IF p->>'kind'='PAPER_POSTEXECUTION_START' THEN RETURN ctp_paper.postexecution_start_after_stop_check(p); END IF;
 IF p->>'kind'='PAPER_POSTEXECUTION_PREPARE' THEN RETURN ctp_paper.postexecution_preparation_journal_call(p,false); END IF;
 IF p->>'kind'='PAPER_POSTEXECUTION_RESERVE' THEN RETURN ctp_paper.postexecution_reserve(p,false); END IF;
 RETURN ctp_paper.evaluate_and_reserve_before_postexecution(p);
END $$;

CREATE OR REPLACE FUNCTION ctp_paper.reconcile_admission(p jsonb) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$ BEGIN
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
REVOKE ALL ON FUNCTION ctp_paper.postexecution_unknown_call(jsonb,boolean) FROM PUBLIC,ctp_paper_risk_admission;

COMMIT;
