BEGIN;

-- A stop prevents a future START without withdrawing or releasing collateral.
-- The new journal starts empty and cannot grant transmission authority.
CREATE TABLE ctp_paper.postexecution_not_sent_journal (
 tenant_id uuid NOT NULL, stop_key text NOT NULL CHECK(stop_key ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'),
 attempt_id uuid NOT NULL, reservation_id uuid NOT NULL, event_id uuid NOT NULL CHECK(event_id<>attempt_id),
 stopped_ms bigint NOT NULL CHECK(stopped_ms BETWEEN 0 AND 8640000000000000),
 request jsonb NOT NULL CHECK(octet_length(request::text)<=24576),
 preparation_hash bytea NOT NULL CHECK(octet_length(preparation_hash)=32),
 state jsonb NOT NULL CHECK(octet_length(state::text)<=16384),
 record_hash bytea NOT NULL CHECK(record_hash=sha256(convert_to(jsonb_build_object('request',request,
  'preparationHash',encode(preparation_hash,'hex'),'state',state)::text,'UTF8'))),
 PRIMARY KEY(tenant_id,stop_key), UNIQUE(tenant_id,attempt_id), UNIQUE(tenant_id,reservation_id), UNIQUE(tenant_id,event_id)
);
ALTER TABLE ctp_paper.postexecution_not_sent_journal ENABLE ROW LEVEL SECURITY;
ALTER TABLE ctp_paper.postexecution_not_sent_journal FORCE ROW LEVEL SECURITY;
CREATE POLICY postexecution_not_sent_tenant ON ctp_paper.postexecution_not_sent_journal
 USING(tenant_id=NULLIF(current_setting('app.tenant_id',true),'')::uuid)
 WITH CHECK(tenant_id=NULLIF(current_setting('app.tenant_id',true),'')::uuid);
CREATE TRIGGER postexecution_not_sent_immutable BEFORE UPDATE OR DELETE ON ctp_paper.postexecution_not_sent_journal
 FOR EACH ROW EXECUTE FUNCTION public.ctp_immutable_row();
CREATE TRIGGER postexecution_not_sent_no_truncate BEFORE TRUNCATE ON ctp_paper.postexecution_not_sent_journal
 FOR EACH STATEMENT EXECUTE FUNCTION public.ctp_immutable_row();
REVOKE ALL ON ctp_paper.postexecution_not_sent_journal FROM PUBLIC,ctp_paper_risk_admission;

CREATE FUNCTION ctp_paper.guard_postexecution_start_or_stop() RETURNS trigger
 LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 -- Both RPCs already hold the tenant lock through admission_lock. The two
 -- lookups must see commits made before acquiring it, even if the outer SQL
 -- statement began earlier. A fixed transaction snapshot is insufficient.
 IF current_setting('transaction_isolation')<>'read committed' THEN RAISE EXCEPTION 'PAPER_ADMISSION_INPUT'; END IF;
 IF TG_TABLE_NAME='postexecution_start_journal' THEN
  IF EXISTS(SELECT 1 FROM ctp_paper.postexecution_not_sent_journal
   WHERE tenant_id=NEW.tenant_id AND attempt_id=NEW.attempt_id) THEN RAISE EXCEPTION 'PAPER_ADMISSION_CONFLICT'; END IF;
 ELSE
  IF EXISTS(SELECT 1 FROM ctp_paper.postexecution_start_journal
   WHERE tenant_id=NEW.tenant_id AND attempt_id=NEW.attempt_id) THEN RAISE EXCEPTION 'PAPER_ADMISSION_CONFLICT'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER postexecution_start_excludes_not_sent BEFORE INSERT ON ctp_paper.postexecution_start_journal
 FOR EACH ROW EXECUTE FUNCTION ctp_paper.guard_postexecution_start_or_stop();
CREATE TRIGGER postexecution_not_sent_excludes_start BEFORE INSERT ON ctp_paper.postexecution_not_sent_journal
 FOR EACH ROW EXECUTE FUNCTION ctp_paper.guard_postexecution_start_or_stop();

CREATE FUNCTION ctp_paper.postexecution_not_sent_call(p jsonb,read_only boolean) RETURNS jsonb
 LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE origin jsonb:=p->'source'; k text:=p->>'stopKey'; reason text:=p->>'reason';
 t uuid; sem jsonb; prep jsonb; prior jsonb; result jsonb; stopped bigint; event uuid;
 attempt uuid; reservation uuid; preparation_hash bytea; seal bytea; fresh boolean;
 j ctp_paper.postexecution_not_sent_journal%ROWTYPE;
BEGIN
 IF ctp_paper.valid_admission_runtime() IS NOT TRUE THEN RAISE EXCEPTION 'PAPER_ADMISSION_ROLE_UNSAFE'; END IF;
 IF NOT coalesce(ctp_market.snapshot_keys(p,ARRAY['kind','key','preparationKey','source','target','stopKey','reason']),false)
  OR p->>'kind' IS DISTINCT FROM (CASE WHEN read_only THEN 'PAPER_POSTEXECUTION_NOT_SENT_READ' ELSE 'PAPER_POSTEXECUTION_NOT_SENT' END)
  OR octet_length(p::text)>24576 OR jsonb_typeof(p->'stopKey') IS DISTINCT FROM 'string' OR k !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'
  OR jsonb_typeof(p->'reason') IS DISTINCT FROM 'string'
  OR reason NOT IN('CONTROL','DEADLINE','AUTHORIZATION','RULES','HEALTH','CANCELLED')
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_INPUT'; END IF;
 -- Historical PREPARED validates the exact target and current epochs and
 -- takes the same GLOBAL -> tenant -> user locks as START before any lookup.
 prep:=ctp_paper.postexecution_preparation_journal_call((p-'stopKey'-'reason')
  ||jsonb_build_object('kind','PAPER_POSTEXECUTION_PREPARED_READ'),true);
 t:=NULLIF(current_setting('app.tenant_id',true),'')::uuid;
 sem:=(p-'kind')||jsonb_build_object('source',origin-'authorization');
 SELECT * INTO j FROM ctp_paper.postexecution_not_sent_journal WHERE tenant_id=t AND stop_key=k;
 fresh:=NOT FOUND;
 IF NOT fresh AND j.request IS DISTINCT FROM sem THEN RAISE EXCEPTION 'PAPER_ADMISSION_CONFLICT'; END IF;
 IF prep->>'kind'='MISSING' THEN
  IF read_only AND fresh THEN RETURN jsonb_build_object('kind','MISSING','key',k); END IF;
  RAISE EXCEPTION 'PAPER_ADMISSION_MISSING';
 END IF;
 IF prep->>'kind' IS DISTINCT FROM 'REPLAYED' THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 prior:=prep->'attempt'; attempt:=(prior #>> '{request,attemptId}')::uuid;
 reservation:=(prior #>> '{request,admission,reservationId}')::uuid;
 IF fresh AND EXISTS(SELECT 1 FROM ctp_paper.postexecution_not_sent_journal
  WHERE tenant_id=t AND attempt_id=attempt) THEN RAISE EXCEPTION 'PAPER_ADMISSION_CONFLICT'; END IF;
 IF read_only AND fresh THEN RETURN jsonb_build_object('kind','MISSING','key',k); END IF;

 preparation_hash:=sha256(convert_to(ctp_admission.canonical(prep),'UTF8'));
 IF fresh THEN
  stopped:=floor(extract(epoch FROM clock_timestamp())*1000)::bigint; event:=gen_random_uuid();
 ELSE
  stopped:=j.stopped_ms; event:=j.event_id;
 END IF;
 IF stopped<(prior #>> '{request,preparedAt}')::bigint OR event=attempt THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 result:=prior||jsonb_build_object('phase','NOT_SENT','revision','2','lastEvent',
  jsonb_build_object('id',event,'kind','NOT_SENT','expectedRevision','1','at',stopped,'reason',reason));
 seal:=sha256(convert_to(jsonb_build_object('request',sem,'preparationHash',encode(preparation_hash,'hex'),
  'state',result)::text,'UTF8'));
 IF NOT fresh THEN
  IF j.record_hash IS DISTINCT FROM seal OR j.state IS DISTINCT FROM result OR j.preparation_hash IS DISTINCT FROM preparation_hash
   OR j.attempt_id<>attempt OR j.reservation_id<>reservation THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 ELSE
  INSERT INTO ctp_paper.postexecution_not_sent_journal VALUES(t,k,attempt,reservation,event,stopped,sem,preparation_hash,result,seal);
 END IF;
 RETURN jsonb_build_object('kind',CASE WHEN fresh THEN 'NOT_SENT' ELSE 'REPLAYED' END,'key',k,'prepared',prep,'state',result);
EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE';
END $$;

CREATE FUNCTION ctp_paper.postexecution_start_after_stop_check(p jsonb) RETURNS jsonb
 LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE origin jsonb:=p->'source'; t uuid;
BEGIN
 IF ctp_paper.valid_admission_runtime() IS NOT TRUE THEN RAISE EXCEPTION 'PAPER_ADMISSION_ROLE_UNSAFE'; END IF;
 IF NOT coalesce(ctp_market.snapshot_keys(p,ARRAY['kind','key','preparationKey','source','target','startKey']),false)
  OR octet_length(p::text)>24576 OR jsonb_typeof(p->'startKey') IS DISTINCT FROM 'string'
  OR p->>'startKey' !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'
  OR NOT coalesce(ctp_market.snapshot_keys(p->'target',ARRAY['orderId','intentId','commandHash']),false)
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_INPUT'; END IF;
 t:=ctp_paper.execution_start_auth((origin-'executionKey')||jsonb_build_object('kind','PAPER_EXECUTION_START'));
 PERFORM ctp_paper.admission_lock((p->'target')||jsonb_build_object('binding',origin #> '{admission,binding}','operation','PLACE'));
 -- Report the existing barrier before current Risk can return expiry or a
 -- policy error. The reciprocal trigger also protects the insert itself.
 IF EXISTS(SELECT 1 FROM ctp_paper.postexecution_preparation_journal prep
  JOIN ctp_paper.postexecution_not_sent_journal stop USING(tenant_id,attempt_id)
  WHERE prep.tenant_id=t AND prep.preparation_key=p->>'preparationKey'
   AND prep.request=((p-'kind'-'startKey')||jsonb_build_object('source',origin-'authorization')))
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_CONFLICT'; END IF;
 RETURN ctp_paper.postexecution_start_journal_call(p,false);
END $$;

CREATE OR REPLACE FUNCTION ctp_paper.evaluate_and_reserve(p jsonb) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$ BEGIN
 IF p->>'kind'='PAPER_POSTEXECUTION_NOT_SENT' THEN RETURN ctp_paper.postexecution_not_sent_call(p,false); END IF;
 IF p->>'kind'='PAPER_POSTEXECUTION_START' THEN RETURN ctp_paper.postexecution_start_after_stop_check(p); END IF;
 IF p->>'kind'='PAPER_POSTEXECUTION_PREPARE' THEN RETURN ctp_paper.postexecution_preparation_journal_call(p,false); END IF;
 IF p->>'kind'='PAPER_POSTEXECUTION_RESERVE' THEN RETURN ctp_paper.postexecution_reserve(p,false); END IF;
 RETURN ctp_paper.evaluate_and_reserve_before_postexecution(p);
END $$;

CREATE OR REPLACE FUNCTION ctp_paper.reconcile_admission(p jsonb) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$ BEGIN
 IF p->>'kind'='PAPER_POSTEXECUTION_NOT_SENT_READ' THEN RETURN ctp_paper.postexecution_not_sent_call(p,true); END IF;
 IF p->>'kind'='PAPER_POSTEXECUTION_STARTED_READ' THEN RETURN ctp_paper.postexecution_start_journal_call(p,true); END IF;
 IF p->>'kind'='PAPER_POSTEXECUTION_PREPARATION_FACTS_READ' THEN RETURN ctp_paper.postexecution_preparation_facts(p); END IF;
 IF p->>'kind'='PAPER_POSTEXECUTION_PREPARATION_CHECK' THEN RETURN ctp_paper.postexecution_preparation_check(p); END IF;
 IF p->>'kind'='PAPER_POSTEXECUTION_PREPARED_READ' THEN RETURN ctp_paper.postexecution_preparation_journal_call(p,true); END IF;
 IF p->>'kind'='PAPER_POSTEXECUTION_BASIS_READ' THEN RETURN ctp_paper.postexecution_basis(p); END IF;
 IF p->>'kind'='PAPER_POSTEXECUTION_READ' THEN RETURN ctp_paper.postexecution_reserve(p,true); END IF;
 RETURN ctp_paper.reconcile_admission_before_postexecution(p);
END $$;
REVOKE ALL ON FUNCTION ctp_paper.guard_postexecution_start_or_stop(),ctp_paper.postexecution_not_sent_call(jsonb,boolean),
 ctp_paper.postexecution_start_after_stop_check(jsonb)
 FROM PUBLIC,ctp_paper_risk_admission;

COMMIT;
