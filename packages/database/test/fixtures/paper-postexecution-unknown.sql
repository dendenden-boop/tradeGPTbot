BEGIN;

-- Opt-in diagnostic over migration 76. Only a durable START can precede
-- AFTER_START UNKNOWN. The successor's full collateral stays reserved and
-- the private reservation state and Portfolio hold advance together.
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

CREATE FUNCTION ctp_paper.derive_postexecution_unknown(
 s ctp_paper.postexecution_commitment,j ctp_paper.postexecution_unknown_journal,previous_state text
) RETURNS jsonb LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE a ctp_paper.postexecution_start_journal%ROWTYPE; d ctp_paper.reservation_debit%ROWTYPE;
 p ctp_paper.postexecution_preparation_journal%ROWTYPE; prepared jsonb; started jsonb;
 prior jsonb:=previous_state::jsonb; old_hold jsonb; hold jsonb; event jsonb; after_text text; after_hash bytea; cause jsonb;
BEGIN
 IF ROW(j.tenant_id,j.reservation_id) IS DISTINCT FROM ROW(s.tenant_id,s.reservation_id)
  OR j.observed_ms<=s.applied_ms OR s.revision>=9007199254740991
  OR s.state_hash IS DISTINCT FROM sha256(convert_to(previous_state,'UTF8'))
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
 SELECT * INTO d FROM ctp_paper.reservation_debit
  WHERE tenant_id=s.tenant_id AND reservation_id=s.reservation_id AND ordinal=1;
 IF NOT FOUND THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 old_hold:=jsonb_build_object('id',d.hold_id,'asset',d.asset,'amount',trim_scale(d.amount)::text,'status','RESERVED','reflected',false);
 IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(prior->'holds') h WHERE h=old_hold)
  OR (SELECT count(*) FROM jsonb_array_elements(prior->'holds') h WHERE h->>'id'=d.hold_id::text)<>1
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 hold:=old_hold||jsonb_build_object('status','UNKNOWN');
 event:=jsonb_build_object('id',j.event_id,'type','COMMITMENT','timestamp',j.observed_ms,'hold',hold);
 after_text:=ctp_admission.canonical(jsonb_set(prior,'{holds}',(SELECT jsonb_agg(
  CASE WHEN v=old_hold THEN hold ELSE v END ORDER BY ordinality) FROM jsonb_array_elements(prior->'holds') WITH ORDINALITY AS h(v,ordinality))));
 after_hash:=sha256(convert_to(after_text,'UTF8'));
 -- A different request kind keeps the pristine UNKNOWN RPC from replaying or
 -- adopting this cause. That kernel requires exact request equality.
 cause:=jsonb_build_object('kind','PAPER_POSTEXECUTION_UNKNOWN_CAUSE','reservationId',s.reservation_id,
  'eventId',j.event_id,'attemptId',j.attempt_id,'startEventId',j.start_event_id);
 RETURN jsonb_build_object('kind','PAPER_POSTEXECUTION_UNKNOWN_COLLATERAL','request',cause,
  'portfolio',jsonb_build_object('previousRevision',s.revision::text,'previousHash',encode(s.state_hash,'hex'),
   'revision',(s.revision+1)::text,'afterText',after_text,'afterHash',encode(after_hash,'hex'),'event',event,
   'previousFingerprint',encode(sha256(convert_to(ctp_admission.canonical(jsonb_build_object('type','COMMITMENT','hold',old_hold)),'UTF8')),'hex'),
   'fingerprint',encode(sha256(convert_to(ctp_admission.canonical(jsonb_build_object('type','COMMITMENT','hold',hold)),'UTF8')),'hex')));
END $$;

CREATE FUNCTION ctp_paper.apply_postexecution_unknown(
 s ctp_paper.postexecution_commitment,j ctp_paper.postexecution_unknown_journal,previous_state text
) RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE response jsonb:=ctp_paper.derive_postexecution_unknown(s,j,previous_state);
 p jsonb:=response->'portfolio'; event_text text:=ctp_admission.canonical(p->'event');
 after_hash bytea:=decode(p->>'afterHash','hex'); new_revision bigint:=s.revision+1;
BEGIN
 SET CONSTRAINTS ctp_paper.paper_admission_state_consistent,ctp_portfolio.paper_admission_book_consistent,
  ctp_portfolio.paper_admission_watermark_consistent,ctp_paper.paper_admission_head_consistent DEFERRED;
 PERFORM ctp_paper.append_reservation_state(s.tenant_id,s.reservation_id,j.event_id,1,'UNKNOWN',j.observed_ms);
 UPDATE ctp_portfolio.hold_watermark SET timestamp=j.observed_ms,unknown=true,fingerprint=decode(p->>'fingerprint','hex')
  WHERE "tenantId"=s.tenant_id AND book=s.book_id AND "accountId"=s.account_id AND mode='PAPER'
   AND "holdId"=p #>> '{event,hold,id}' AND timestamp=s.applied_ms AND NOT released AND NOT unknown
   AND fingerprint=decode(p->>'previousFingerprint','hex');
 IF NOT FOUND THEN RAISE EXCEPTION 'PAPER_ADMISSION_CONFLICT'; END IF;
 INSERT INTO ctp_portfolio.evidence("tenantId",book,"accountId",mode,id,fingerprint,payload,ledger)
  VALUES(s.tenant_id,s.book_id,s.account_id,'PAPER',j.event_id::text,sha256(convert_to(event_text,'UTF8')),event_text,NULL);
 INSERT INTO ctp_paper.admission_book_event(tenant_id,account_id,book_id,revision,cause_id,kind,previous_revision,previous_hash,state_text,state_hash)
  VALUES(s.tenant_id,s.account_id,s.book_id,new_revision,j.event_id,'UNKNOWN',s.revision,s.state_hash,p->>'afterText',after_hash);
 INSERT INTO ctp_paper.admission_unknown_event(tenant_id,event_id,reservation_id,intent_id,account_id,book_id,observed_ms,book_revision,book_hash,request,response,response_hash)
  VALUES(s.tenant_id,j.event_id,s.reservation_id,s.intent_id,s.account_id,s.book_id,j.observed_ms,new_revision,after_hash,
   response->'request',response,sha256(convert_to(response::text,'UTF8')));
 UPDATE ctp_portfolio.book SET revision=new_revision,state=p->>'afterText',state_hash=after_hash
  WHERE "tenantId"=s.tenant_id AND id=s.book_id AND revision=s.revision AND state_hash=s.state_hash;
 IF NOT FOUND THEN RAISE EXCEPTION 'PAPER_ADMISSION_CONFLICT'; END IF;
 UPDATE ctp_paper.admission_book_head SET revision=new_revision,state_hash=after_hash
  WHERE tenant_id=s.tenant_id AND book_id=s.book_id AND revision=s.revision AND state_hash=s.state_hash;
 IF NOT FOUND THEN RAISE EXCEPTION 'PAPER_ADMISSION_CONFLICT'; END IF;
 INSERT INTO ctp_portfolio.outbox("tenantId",book,"accountId",mode,revision,type,"eventId")
  VALUES(s.tenant_id,s.book_id,s.account_id,'PAPER',new_revision,'COMMITMENT',j.event_id::text);
 SET CONSTRAINTS ALL IMMEDIATE;
END $$;

CREATE FUNCTION ctp_paper.validate_postexecution_unknown(s ctp_paper.postexecution_commitment,previous_state text) RETURNS jsonb
 LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE j ctp_paper.postexecution_unknown_journal%ROWTYPE; expected_response jsonb; p jsonb; event_text text; after_hash bytea;
BEGIN
 SELECT * INTO j FROM ctp_paper.postexecution_unknown_journal WHERE tenant_id=s.tenant_id AND reservation_id=s.reservation_id;
 IF NOT FOUND THEN RETURN NULL; END IF;
 expected_response:=ctp_paper.derive_postexecution_unknown(s,j,previous_state);
 p:=expected_response->'portfolio'; event_text:=ctp_admission.canonical(p->'event'); after_hash:=decode(p->>'afterHash','hex');
 IF NOT EXISTS(SELECT 1 FROM ctp_paper.reservation_state_event r WHERE r.tenant_id=s.tenant_id AND r.reservation_id=s.reservation_id
  AND r.revision=2 AND r.status='UNKNOWN' AND r.observed_ms=j.observed_ms AND r.event_id=j.event_id)
  OR NOT EXISTS(SELECT 1 FROM ctp_paper.admission_unknown_event u WHERE u.tenant_id=s.tenant_id AND u.reservation_id=s.reservation_id
   AND u.event_id=j.event_id AND u.intent_id=s.intent_id AND u.account_id=s.account_id AND u.book_id=s.book_id AND u.observed_ms=j.observed_ms
   AND u.book_revision=s.revision+1 AND u.book_hash=after_hash AND u.request=expected_response->'request' AND u.response=expected_response)
  OR NOT EXISTS(SELECT 1 FROM ctp_paper.admission_book_event e WHERE e.tenant_id=s.tenant_id AND e.book_id=s.book_id AND e.account_id=s.account_id
   AND e.revision=s.revision+1 AND e.cause_id=j.event_id AND e.kind='UNKNOWN' AND e.previous_revision=s.revision
   AND e.previous_hash=s.state_hash AND e.state_hash=after_hash AND e.state_text=p->>'afterText')
  OR NOT EXISTS(SELECT 1 FROM ctp_portfolio.hold_watermark w WHERE w."tenantId"=s.tenant_id AND w.book=s.book_id
   AND w."accountId"=s.account_id AND w.mode='PAPER' AND w."holdId"=p #>> '{event,hold,id}' AND w.timestamp=j.observed_ms
   AND w.unknown AND NOT w.released AND w.fingerprint=decode(p->>'fingerprint','hex'))
  OR NOT EXISTS(SELECT 1 FROM ctp_portfolio.evidence v WHERE v."tenantId"=s.tenant_id AND v.book=s.book_id AND v."accountId"=s.account_id
   AND v.mode='PAPER' AND v.id=j.event_id::text AND v.payload=event_text AND v.fingerprint=sha256(convert_to(event_text,'UTF8')) AND v.ledger IS NULL)
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 RETURN p;
END $$;

CREATE FUNCTION ctp_paper.check_postexecution_unknown_cause() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE k text;
BEGIN
 SELECT x.execution_key INTO k FROM ctp_paper.postexecution_commitment s
 JOIN ctp_paper.execution_commit x ON x.tenant_id=s.tenant_id AND x.execution_id=s.execution_id
 WHERE s.tenant_id=NEW.tenant_id AND s.reservation_id=NEW.reservation_id;
 IF NOT FOUND OR k IS DISTINCT FROM NEW.request #>> '{source,executionKey}'
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 PERFORM ctp_paper.validate_committed_execution(NEW.tenant_id,k);
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER postexecution_unknown_cause AFTER INSERT ON ctp_paper.postexecution_unknown_journal
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ctp_paper.check_postexecution_unknown_cause();

CREATE FUNCTION ctp_paper.postexecution_unknown_call(p jsonb,read_only boolean) RETURNS jsonb
 LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE origin jsonb:=p->'source'; k text:=p->>'unknownKey'; t uuid; sem jsonb;
 started jsonb; prior jsonb; result jsonb; observed bigint; event uuid;
 attempt uuid; reservation uuid; start_event uuid; start_hash bytea; seal bytea; fresh boolean;
 j ctp_paper.postexecution_unknown_journal%ROWTYPE; s ctp_paper.postexecution_commitment%ROWTYPE;
 b ctp_portfolio.book%ROWTYPE;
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

 SELECT * INTO s FROM ctp_paper.postexecution_commitment WHERE tenant_id=t AND reservation_id=reservation;
 IF NOT FOUND THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 IF fresh THEN
  PERFORM 1 FROM public.exchange_account WHERE "tenantId"=t AND id=s.account_id FOR UPDATE;
  SELECT * INTO b FROM ctp_portfolio.book WHERE "tenantId"=t AND id=s.book_id AND "accountId"=s.account_id AND mode='PAPER' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 END IF;
 PERFORM ctp_paper.validate_committed_execution(t,origin->>'executionKey');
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
  VALUES(t,k,attempt,reservation,start_event,event,observed,sem,start_hash,result,seal) RETURNING * INTO j;
  PERFORM ctp_paper.apply_postexecution_unknown(s,j,b.state);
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
REVOKE ALL ON FUNCTION ctp_paper.postexecution_unknown_call(jsonb,boolean),
 ctp_paper.check_postexecution_unknown_cause(),
 ctp_paper.derive_postexecution_unknown(ctp_paper.postexecution_commitment,ctp_paper.postexecution_unknown_journal,text),
 ctp_paper.apply_postexecution_unknown(ctp_paper.postexecution_commitment,ctp_paper.postexecution_unknown_journal,text),
 ctp_paper.validate_postexecution_unknown(ctp_paper.postexecution_commitment,text) FROM PUBLIC,ctp_paper_risk_admission;

-- The retained migration-72 financial proof authenticates the historical
-- reservation. Only its mutable head lookup accepts the sealed successor UNKNOWN.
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

CREATE OR REPLACE FUNCTION ctp_paper.validate_committed_execution(t uuid,k text) RETURNS void
 LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE x ctp_paper.execution_commit%ROWTYPE; i ctp_paper.admission_issuance%ROWTYPE; s ctp_paper.attempt_start%ROWTYPE;
 b ctp_portfolio.book%ROWTYPE; previous ctp_paper.admission_book_event%ROWTYPE; e ctp_paper.admission_book_event%ROWTYPE;
 o public."order"%ROWTYPE; r public.risk_reservation%ROWTYPE; j ctp_paper.reservation_state_event%ROWTYPE;
 wm ctp_portfolio.hold_watermark%ROWTYPE; f public.fill%ROWTYPE; l public.ledger_transaction%ROWTYPE; fee public.fee%ROWTYPE;
 item jsonb; event jsonb; change jsonb; event_payload text; expected jsonb; n integer:=0; notional numeric:=0; native bytea;
 successor ctp_paper.postexecution_commitment%ROWTYPE; expected_revision bigint;
 expected_hash bytea; expected_state text; companion_count integer:=0; unknown_head jsonb;
BEGIN
 IF t IS DISTINCT FROM NULLIF(current_setting('app.tenant_id',true),'')::uuid THEN RAISE EXCEPTION 'PAPER_ADMISSION_SCOPE'; END IF;
 SELECT * INTO x FROM ctp_paper.execution_commit WHERE tenant_id=t AND execution_key=k;
 IF NOT FOUND OR x.seal IS DISTINCT FROM ctp_paper.execution_commit_seal(x)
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
 expected_revision:=x.revision;expected_hash:=x.state_hash;expected_state:=e.state_text;
 IF companion_count=1 THEN
  expected_state:=ctp_paper.validate_postexecution_commitment(x,successor);
  expected_revision:=successor.revision;expected_hash:=successor.state_hash;
  unknown_head:=ctp_paper.validate_postexecution_unknown(successor,expected_state);
  IF unknown_head IS NOT NULL THEN
   expected_revision:=(unknown_head->>'revision')::bigint;
   expected_hash:=decode(unknown_head->>'afterHash','hex');
   expected_state:=unknown_head->>'afterText';
  END IF;
 END IF;
 SELECT * INTO b FROM ctp_portfolio.book WHERE "tenantId"=t AND id=x.book_id;
 IF NOT FOUND OR ROW(b."accountId",b.mode,b.revision,b.state_hash,b.state) IS DISTINCT FROM ROW(x.account_id,'PAPER'::public."TradingMode",expected_revision,expected_hash,expected_state)
  OR NOT EXISTS(SELECT 1 FROM ctp_paper.admission_book_head WHERE tenant_id=t AND book_id=x.book_id AND revision=expected_revision AND state_hash=expected_hash)
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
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
  IS DISTINCT FROM change->'watermark' OR (SELECT count(*) FROM ctp_portfolio.hold_watermark WHERE "tenantId"=t AND book=x.book_id)<>1+companion_count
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
 IF (SELECT count(*) FROM public.fill WHERE "tenantId"=t AND "accountId"=x.account_id AND mode='PAPER')<>n
  OR (SELECT count(*) FROM public.ledger_transaction WHERE "tenantId"=t AND "fillId"=ANY(x.fill_ids))<>n
  OR EXISTS(SELECT 1 FROM public.ledger_transaction v WHERE v."tenantId"=t AND v."accountId"=x.account_id AND v.mode='PAPER'
   AND NOT(v.id=ANY(x.ledger_ids)) AND NOT EXISTS(SELECT 1 FROM ctp_paper.initial_funding seed_funding WHERE seed_funding.tenant_id=t AND seed_funding.account_id=x.account_id AND seed_funding.ledger_id=v.id))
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
 expected:=jsonb_build_object('kind','PAPER_EXECUTION_COMMIT_RECEIPT','version','paper-pristine-execution-v1',
  'executionKey',x.execution_key,'executionId',x.execution_id::text,'attemptId',x.attempt_id::text,'orderId',x.order_id::text,
  'intentId',x.intent_id::text,'reservationId',x.reservation_id::text,'order',(x.effects->'order')-'orderId'-'intentId',
  'reservation',(x.effects->'reservation')-'id'-'decisionId'-'debits','fillIds',to_jsonb(x.fill_ids),'ledgerTransactionIds',to_jsonb(x.ledger_ids));
 IF x.receipt IS DISTINCT FROM expected THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
END $$;

-- Replay returns the original watermark from the verified reserve event.
CREATE OR REPLACE FUNCTION ctp_paper.postexecution_basis(p jsonb) RETURNS jsonb
 LANGUAGE plpgsql SET search_path=pg_catalog SET timezone='UTC' AS $$
DECLARE replay jsonb; facts jsonb; captured jsonb; evidence jsonb; t uuid;
BEGIN
 replay:=ctp_paper.postexecution_reserve(
  p||jsonb_build_object('kind','PAPER_POSTEXECUTION_READ'),true);
 IF replay->>'kind'='MISSING' THEN RETURN replay; END IF;
 IF replay->>'kind' IS DISTINCT FROM 'REPLAYED' THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 t:=NULLIF(current_setting('app.tenant_id',true),'')::uuid;

 SELECT jsonb_build_object(
  'kind','CAPTURED',
  'request',jsonb_build_object('kind','PAPER_CURRENT_ORDER_RISK_CAPTURE','source',p->'source','target',p->'target'),
  'capturedAt',s.applied_ms,
  'target',jsonb_build_object('owner',jsonb_build_object('tenantId',t,'accountId',s.account_id,'mode','PAPER'),
   'orderId',o.id,'intentId',i.intent_id,'dbInstrumentId',o."instrumentId",'dbRuleId',i.rule_id,
   'command',cmd.command::jsonb,'commandHash',encode(cmd."commandHash",'hex'),
   'createdAt',floor(extract(epoch FROM intent."createdAt")*1000)::bigint,
   'status',o.status,'orderVersion',o.version),
  'certificate',jsonb_build_object('text',c.document_text,'hash',encode(c.document_hash,'hex'))),
  jsonb_build_object('kind','PAPER_POSTEXECUTION_BASIS','receipt',replay->'receipt',
   'event',v.payload::jsonb,'eventHash',encode(v.fingerprint,'hex'),'ledger',v.ledger,
   'book',jsonb_build_object('previousHash',encode(e.previous_hash,'hex'),'state',e.state_text,'stateHash',encode(e.state_hash,'hex')),
   'watermark',jsonb_build_object('timestamp',s.applied_ms,'fingerprint',encode(sha256(convert_to(
    ctp_admission.canonical(jsonb_build_object('type','COMMITMENT','hold',v.payload::jsonb->'hold')),'UTF8')),'hex'),
    'released',false,'unknown',false))
 INTO captured,facts
 FROM ctp_paper.postexecution_commitment s
 JOIN ctp_paper.admission_issuance i ON i.tenant_id=s.tenant_id AND i.intent_id=s.intent_id
 JOIN ctp_paper.current_risk_certificate c ON c.tenant_id=s.tenant_id AND c.id=s.certificate_id
 JOIN ctp_paper.admission_book_event e ON e.tenant_id=s.tenant_id AND e.book_id=s.book_id AND e.revision=s.revision
 JOIN ctp_portfolio.evidence v ON v."tenantId"=s.tenant_id AND v.book=s.book_id AND v.id=s.event_id::text
 JOIN ctp_portfolio.hold_watermark w ON w."tenantId"=s.tenant_id AND w.book=s.book_id
  AND w."holdId"=replay #>> '{receipt,debits,0,holdId}'
 JOIN ctp_execution.command cmd ON cmd."tenantId"=s.tenant_id AND cmd."intentId"=s.intent_id AND cmd."orderId"=i.order_id
 JOIN public.order_intent intent ON intent."tenantId"=s.tenant_id AND intent.id=s.intent_id
 JOIN public."order" o ON o."tenantId"=s.tenant_id AND o.id=i.order_id AND o."intentId"=s.intent_id
 JOIN ctp_execution.progress progress ON progress."tenantId"=s.tenant_id AND progress."orderId"=o.id
 WHERE s.tenant_id=t AND s.idempotency_key=p->>'key' AND o."accountId"=s.account_id
  AND o.mode='PAPER' AND o.status='CREATED' AND o.version=0 AND o."filledQuantity"=0
  AND o."reconciliationState"='REQUIRED' AND o."exchangeOrderId" IS NULL AND o."terminalAt" IS NULL
  AND o."averageFillPrice"=0 AND o."lastExchangeAt" IS NULL AND o."updatedAt"=o."createdAt"
  AND progress."nativeAt" IS NULL AND progress."nativeHash" IS NULL AND progress."nativeStatus" IS NULL
  AND c.document_text::jsonb #> '{source,request,authorization}' IS NOT DISTINCT FROM p #> '{source,authorization}'
  AND NOT EXISTS(SELECT 1 FROM ctp_paper.attempt_preparation a WHERE a.tenant_id=t AND a.intent_id=s.intent_id)
  AND NOT EXISTS(SELECT 1 FROM ctp_paper.attempt_start a WHERE a.tenant_id=t AND a.intent_id=s.intent_id)
  AND NOT EXISTS(SELECT 1 FROM public.submission_attempt a WHERE a."tenantId"=t AND a."orderId"=o.id)
  AND NOT EXISTS(SELECT 1 FROM ctp_execution.evidence a WHERE a."tenantId"=t AND a."orderId"=o.id)
  AND NOT EXISTS(SELECT 1 FROM ctp_execution.authoritative_event a WHERE a."tenantId"=t AND a."orderId"=o.id);
 IF NOT FOUND THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;

 SELECT to_jsonb(q) INTO STRICT evidence FROM ctp_paper.derive_postexecution_risk(captured) q;
 RETURN facts||jsonb_build_object('evidence',evidence);
END $$;

COMMIT;
