BEGIN;

-- Test installation only. A claim can exist inside the writer transaction,
-- but cannot commit until the accounting writer has adopted the same effects.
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

CREATE OR REPLACE FUNCTION ctp_paper.evaluate_and_reserve(p jsonb) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$ BEGIN
 IF p->>'kind'='PAPER_SUCCESSOR_EXECUTION_STAGE' THEN RETURN ctp_paper.stage_successor_execution(p); END IF;
 IF p->>'kind'='PAPER_POSTEXECUTION_START_AMBIGUITY' THEN RETURN ctp_paper.postexecution_start_ambiguity_call(p,false); END IF;
 IF p->>'kind'='PAPER_POSTEXECUTION_START_REQUEST' THEN RETURN ctp_paper.postexecution_start_request_call(p,false); END IF;
 IF p->>'kind'='PAPER_POSTEXECUTION_UNKNOWN' THEN RETURN ctp_paper.postexecution_unknown_call(p,false); END IF;
 IF p->>'kind'='PAPER_POSTEXECUTION_NOT_SENT' THEN RETURN ctp_paper.postexecution_not_sent_call(p,false); END IF;
 IF p->>'kind'='PAPER_POSTEXECUTION_START' THEN RETURN ctp_paper.postexecution_start_after_stop_check(p); END IF;
 IF p->>'kind'='PAPER_POSTEXECUTION_PREPARE' THEN RETURN ctp_paper.postexecution_preparation_journal_call(p,false); END IF;
 IF p->>'kind'='PAPER_POSTEXECUTION_RESERVE' THEN RETURN ctp_paper.postexecution_reserve(p,false); END IF;
 RETURN ctp_paper.evaluate_and_reserve_before_postexecution(p);
END $$;

COMMIT;
