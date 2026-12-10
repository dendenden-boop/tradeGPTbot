BEGIN;

CREATE TABLE ctp_paper.successor_terminal_release (
 tenant_id uuid NOT NULL,
 reservation_id uuid NOT NULL,
 release_key text NOT NULL CHECK(release_key ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'),
 event_id uuid NOT NULL,
 observed_ms bigint NOT NULL CHECK(observed_ms BETWEEN 0 AND 8640000000000000),
 request jsonb NOT NULL CHECK(octet_length(request::text)<=24576),
 response_hash bytea NOT NULL CHECK(octet_length(response_hash)=32),
 PRIMARY KEY(tenant_id,reservation_id), UNIQUE(tenant_id,release_key), UNIQUE(tenant_id,event_id),
 FOREIGN KEY(tenant_id,reservation_id) REFERENCES ctp_paper.postexecution_commitment(tenant_id,reservation_id)
);
ALTER TABLE ctp_paper.successor_terminal_release ENABLE ROW LEVEL SECURITY;
ALTER TABLE ctp_paper.successor_terminal_release FORCE ROW LEVEL SECURITY;
CREATE POLICY successor_terminal_release_tenant ON ctp_paper.successor_terminal_release
 USING(tenant_id=NULLIF(current_setting('app.tenant_id',true),'')::uuid)
 WITH CHECK(tenant_id=NULLIF(current_setting('app.tenant_id',true),'')::uuid);
CREATE TRIGGER successor_terminal_release_immutable BEFORE UPDATE OR DELETE ON ctp_paper.successor_terminal_release
 FOR EACH ROW EXECUTE FUNCTION public.ctp_immutable_row();
CREATE TRIGGER successor_terminal_release_no_truncate BEFORE TRUNCATE ON ctp_paper.successor_terminal_release
 FOR EACH STATEMENT EXECUTE FUNCTION public.ctp_immutable_row();
REVOKE ALL ON ctp_paper.successor_terminal_release FROM PUBLIC,ctp_paper_risk_admission;

-- Both the writer and this recovery operation take the existing tenant lock.
-- Looking up a missing execution key by itself never establishes no commit.
CREATE FUNCTION ctp_paper.successor_terminal_cause(s ctp_paper.postexecution_commitment,observed bigint) RETURNS jsonb
 LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE stop_id uuid; stop_at bigint; unknown_id uuid; unknown_at bigint; ambiguity_id uuid; ambiguity_at bigint;
 r public.risk_reservation%ROWTYPE; i ctp_paper.admission_issuance%ROWTYPE; handoff boolean;
BEGIN
 IF s.tenant_id IS DISTINCT FROM NULLIF(current_setting('app.tenant_id',true),'')::uuid
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_SCOPE'; END IF;
 IF EXISTS(SELECT 1 FROM ctp_paper.successor_execution_stage WHERE tenant_id=s.tenant_id AND reservation_id=s.reservation_id)
  OR EXISTS(SELECT 1 FROM ctp_paper.execution_commit WHERE tenant_id=s.tenant_id AND reservation_id=s.reservation_id)
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_CONFLICT'; END IF;
 SELECT * INTO STRICT i FROM ctp_paper.admission_issuance WHERE tenant_id=s.tenant_id AND reservation_id=s.reservation_id;
 SELECT * INTO STRICT r FROM public.risk_reservation WHERE "tenantId"=s.tenant_id AND id=s.reservation_id;
 IF ROW(r."accountId",r."intentId",r."decisionId",r.mode,r.status,r.version,r."consumedAmount")
  IS DISTINCT FROM ROW(s.account_id,s.intent_id,i.decision_id,'PAPER'::public."TradingMode",'ACTIVE'::public."ReservationStatus",0,0::numeric)
  OR EXISTS(SELECT 1 FROM public.submission_attempt WHERE "tenantId"=s.tenant_id AND "orderId"=i.order_id)
  OR EXISTS(SELECT 1 FROM public.fill WHERE "tenantId"=s.tenant_id AND "orderId"=i.order_id)
  OR EXISTS(SELECT 1 FROM ctp_execution.evidence WHERE "tenantId"=s.tenant_id AND "orderId"=i.order_id)
  OR EXISTS(SELECT 1 FROM ctp_execution.authoritative_event WHERE "tenantId"=s.tenant_id AND "orderId"=i.order_id)
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 SELECT event_id,observed_ms INTO unknown_id,unknown_at FROM ctp_paper.postexecution_unknown_journal
  WHERE tenant_id=s.tenant_id AND reservation_id=s.reservation_id;
 SELECT event_id,observed_ms INTO ambiguity_id,ambiguity_at FROM ctp_paper.postexecution_start_ambiguity
  WHERE tenant_id=s.tenant_id AND reservation_id=s.reservation_id;
 SELECT event_id,stopped_ms INTO stop_id,stop_at FROM ctp_paper.postexecution_not_sent_journal
  WHERE tenant_id=s.tenant_id AND reservation_id=s.reservation_id;
 handoff:=EXISTS(SELECT 1 FROM ctp_paper.postexecution_start_request WHERE tenant_id=s.tenant_id AND reservation_id=s.reservation_id)
  OR EXISTS(SELECT 1 FROM ctp_paper.postexecution_start_journal WHERE tenant_id=s.tenant_id AND reservation_id=s.reservation_id);
 IF num_nonnulls(stop_id,unknown_id,ambiguity_id)>1 OR (stop_id IS NOT NULL AND handoff)
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 IF unknown_id IS NOT NULL OR ambiguity_id IS NOT NULL THEN
  IF NOT handoff OR observed<=coalesce(unknown_at,ambiguity_at)
  THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
  RETURN jsonb_build_object('reason','UNKNOWN_NO_COMMIT','causeEventId',coalesce(unknown_id,ambiguity_id),'holdAt',coalesce(unknown_at,ambiguity_at));
 END IF;
 IF stop_id IS NOT NULL THEN
  IF observed<stop_at THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
  RETURN jsonb_build_object('reason','NOT_SENT','causeEventId',stop_id,'holdAt',s.applied_ms);
 END IF;
 IF NOT handoff AND floor(extract(epoch FROM r."expiresAt")*1000)::bigint<=observed
 THEN RETURN jsonb_build_object('reason','RISK_EXPIRED','causeEventId',NULL,'holdAt',s.applied_ms); END IF;
 RAISE EXCEPTION 'PAPER_ADMISSION_UNSUPPORTED';
EXCEPTION WHEN no_data_found OR too_many_rows THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE';
END $$;

CREATE FUNCTION ctp_paper.derive_successor_terminal_release(
 s ctp_paper.postexecution_commitment,j ctp_paper.successor_terminal_release,previous_revision bigint,previous_hash bytea,previous_state text
) RETURNS jsonb LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE cause jsonb; d ctp_paper.reservation_debit%ROWTYPE; i ctp_paper.admission_issuance%ROWTYPE;
 x ctp_paper.execution_commit%ROWTYPE; hold jsonb; event jsonb; after_text text; after_hash bytea; resolved boolean;
BEGIN
 cause:=ctp_paper.successor_terminal_cause(s,j.observed_ms);
 resolved:=cause->>'reason'='UNKNOWN_NO_COMMIT';
 SELECT * INTO STRICT d FROM ctp_paper.reservation_debit WHERE tenant_id=s.tenant_id AND reservation_id=s.reservation_id AND ordinal=1;
 SELECT * INTO STRICT i FROM ctp_paper.admission_issuance WHERE tenant_id=s.tenant_id AND reservation_id=s.reservation_id;
 SELECT * INTO STRICT x FROM ctp_paper.execution_commit WHERE tenant_id=s.tenant_id AND execution_id=s.execution_id;
 hold:=jsonb_build_object('id',d.hold_id::text,'asset',d.asset,'amount',trim_scale(d.amount)::text,
  'status',CASE WHEN resolved THEN 'UNKNOWN' ELSE 'RESERVED' END,'reflected',false);
 IF ROW(j.tenant_id,j.reservation_id) IS DISTINCT FROM ROW(s.tenant_id,s.reservation_id)
  OR j.request->>'key' IS DISTINCT FROM s.idempotency_key OR j.request->>'releaseKey' IS DISTINCT FROM j.release_key
  OR j.request->'target' IS DISTINCT FROM i.request-'binding'-'operation'
  OR j.request->'source' IS DISTINCT FROM x.request||jsonb_build_object('kind','PAPER_CURRENT_RISK_CERTIFY')
  OR j.observed_ms<=s.applied_ms OR previous_revision<>s.revision+(CASE WHEN resolved THEN 1 ELSE 0 END)
  OR previous_hash IS DISTINCT FROM sha256(convert_to(previous_state,'UTF8'))
  OR (SELECT count(*) FROM jsonb_array_elements(previous_state::jsonb->'holds') h WHERE h->>'id'=d.hold_id::text)<>1
  OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(previous_state::jsonb->'holds') h WHERE h=hold)
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 event:=jsonb_build_object('id',j.event_id::text,'type','RELEASE','timestamp',j.observed_ms,'holdId',d.hold_id::text,'resolved',resolved);
 after_text:=ctp_admission.canonical(jsonb_set(previous_state::jsonb,'{holds}',coalesce((
  SELECT jsonb_agg(value ORDER BY ordinality) FROM jsonb_array_elements(previous_state::jsonb->'holds') WITH ORDINALITY
  WHERE value->>'id'<>d.hold_id::text),'[]'::jsonb)));
 after_hash:=sha256(convert_to(after_text,'UTF8'));
 RETURN jsonb_build_object('kind','RELEASED','selector',j.request,'receipt',(cause-'holdAt')||jsonb_build_object(
  'eventId',j.event_id,'reservationId',s.reservation_id,'holdId',d.hold_id,'bookId',s.book_id,
  'orderId',i.order_id,'intentId',s.intent_id,
  'revision',(previous_revision+1)::text,'releasedAt',j.observed_ms,'bookHash',encode(after_hash,'hex')),
  'portfolio',jsonb_build_object('before',previous_state::jsonb,'event',event,'afterText',after_text,
   'revision',previous_revision::text,'previousHash',encode(previous_hash,'hex'),
   'previousWatermark',jsonb_build_object('timestamp',cause->'holdAt','released',false,'unknown',resolved,
    'fingerprint',encode(sha256(convert_to(ctp_admission.canonical(jsonb_build_object('type','COMMITMENT','hold',hold)),'UTF8')),'hex'))));
EXCEPTION WHEN no_data_found OR too_many_rows THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE';
END $$;

CREATE FUNCTION ctp_paper.validate_successor_terminal_release(
 s ctp_paper.postexecution_commitment,j ctp_paper.successor_terminal_release,prior_revision bigint,prior_hash bytea,prior_state text
) RETURNS jsonb LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE result jsonb; event_text text; after_hash bytea;
BEGIN
 result:=ctp_paper.derive_successor_terminal_release(s,j,prior_revision,prior_hash,prior_state);
 event_text:=ctp_admission.canonical(result #> '{portfolio,event}');
 after_hash:=decode(result #>> '{receipt,bookHash}','hex');
 IF j.response_hash IS DISTINCT FROM sha256(convert_to(result::text,'UTF8'))
  OR NOT EXISTS(SELECT 1 FROM ctp_paper.admission_book_event e WHERE e.tenant_id=s.tenant_id AND e.book_id=s.book_id
   AND e.account_id=s.account_id AND e.revision=prior_revision+1 AND e.cause_id=j.event_id AND e.kind='RELEASE'
   AND e.previous_revision=prior_revision AND e.previous_hash=prior_hash AND e.state_hash=after_hash
   AND e.state_text=result #>> '{portfolio,afterText}')
  OR NOT EXISTS(SELECT 1 FROM ctp_portfolio.evidence v WHERE v."tenantId"=s.tenant_id AND v.book=s.book_id
   AND v."accountId"=s.account_id AND v.mode='PAPER' AND v.id=j.event_id::text AND v.payload=event_text
   AND v.fingerprint=sha256(convert_to(event_text,'UTF8')) AND v.ledger IS NULL)
  OR NOT EXISTS(SELECT 1 FROM ctp_portfolio.hold_watermark w WHERE w."tenantId"=s.tenant_id AND w.book=s.book_id
   AND w."accountId"=s.account_id AND w.mode='PAPER' AND w."holdId"=result #>> '{receipt,holdId}'
   AND w.timestamp=j.observed_ms AND w.released AND NOT w.unknown
   AND w.fingerprint=sha256(convert_to(ctp_admission.canonical((result #> '{portfolio,event}')-'id'-'timestamp'),'UTF8')))
  OR NOT EXISTS(SELECT 1 FROM ctp_portfolio.outbox o WHERE o."tenantId"=s.tenant_id AND o.book=s.book_id
   AND o."accountId"=s.account_id AND o.mode='PAPER' AND o.revision=prior_revision+1 AND o.type='RELEASE' AND o."eventId"=j.event_id::text)
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 RETURN result;
END $$;

CREATE FUNCTION ctp_paper.release_unexecuted_successor(p jsonb,read_only boolean) RETURNS jsonb
 LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE previous_receipt jsonb; t uuid; s ctp_paper.postexecution_commitment%ROWTYPE; j ctp_paper.successor_terminal_release%ROWTYPE;
 b ctp_portfolio.book%ROWTYPE; e ctp_paper.admission_book_event%ROWTYPE; result jsonb; event jsonb; event_text text;
 semantic jsonb:=(p-'kind') #- '{source,authorization}'; k text:=p->>'releaseKey'; hold_id text; after_text text; after_hash bytea;
BEGIN
 IF ctp_paper.valid_admission_runtime() IS NOT TRUE THEN RAISE EXCEPTION 'PAPER_ADMISSION_ROLE_UNSAFE'; END IF;
 IF NOT coalesce(ctp_market.snapshot_keys(p,ARRAY['kind','key','releaseKey','source','target']),false)
  OR p->>'kind' IS DISTINCT FROM 'PAPER_SUCCESSOR_EXECUTION_RELEASE' OR octet_length(p::text)>24576
  OR jsonb_typeof(p->'releaseKey') IS DISTINCT FROM 'string' OR k !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'
  OR current_setting('transaction_isolation')<>'read committed'
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_INPUT'; END IF;
 previous_receipt:=ctp_paper.postexecution_reserve((p-'releaseKey')||jsonb_build_object('kind','PAPER_POSTEXECUTION_READ'),true);
 IF previous_receipt->>'kind'='MISSING' THEN
  IF read_only THEN RETURN jsonb_build_object('kind','MISSING','selector',semantic); END IF;
  RAISE EXCEPTION 'PAPER_ADMISSION_MISSING';
 END IF;
 IF previous_receipt->>'kind' IS DISTINCT FROM 'REPLAYED' THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 t:=NULLIF(current_setting('app.tenant_id',true),'')::uuid;
 SELECT * INTO STRICT s FROM ctp_paper.postexecution_commitment WHERE tenant_id=t AND reservation_id=(previous_receipt #>> '{receipt,reservationId}')::uuid;
 PERFORM 1 FROM public.exchange_account WHERE "tenantId"=t AND id=s.account_id AND mode='PAPER' AND status='ACTIVE'
  AND "permissionEpoch"=(p #>> '{source,authorization,permissionEpoch}')::bigint FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'PAPER_ADMISSION_SCOPE'; END IF;
 SELECT * INTO j FROM ctp_paper.successor_terminal_release WHERE tenant_id=t AND release_key=k;
 IF FOUND THEN
  IF j.request IS DISTINCT FROM semantic OR j.reservation_id<>s.reservation_id
  THEN RAISE EXCEPTION 'PAPER_ADMISSION_CONFLICT'; END IF;
  SELECT * INTO STRICT e FROM ctp_paper.admission_book_event WHERE tenant_id=t AND book_id=s.book_id AND cause_id=j.event_id;
  SELECT * INTO STRICT e FROM ctp_paper.admission_book_event WHERE tenant_id=t AND book_id=s.book_id AND revision=e.previous_revision;
  RETURN ctp_paper.validate_successor_terminal_release(s,j,e.revision,e.state_hash,e.state_text);
 END IF;
 IF EXISTS(SELECT 1 FROM ctp_paper.successor_terminal_release WHERE tenant_id=t AND reservation_id=s.reservation_id)
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_CONFLICT'; END IF;
 IF read_only THEN RETURN jsonb_build_object('kind','MISSING','selector',semantic); END IF;
 SELECT * INTO STRICT b FROM ctp_portfolio.book WHERE "tenantId"=t AND id=s.book_id AND "accountId"=s.account_id AND mode='PAPER' FOR UPDATE;
 j.tenant_id:=t;j.reservation_id:=s.reservation_id;j.release_key:=k;j.request:=semantic;
 j.event_id:=gen_random_uuid();j.observed_ms:=floor(extract(epoch FROM clock_timestamp())*1000)::bigint;
 result:=ctp_paper.derive_successor_terminal_release(s,j,b.revision,b.state_hash,b.state);
 event:=result #> '{portfolio,event}'; event_text:=ctp_admission.canonical(event);
 hold_id:=result #>> '{receipt,holdId}';after_text:=result #>> '{portfolio,afterText}';after_hash:=decode(result #>> '{receipt,bookHash}','hex');
 INSERT INTO ctp_paper.successor_terminal_release VALUES(t,j.reservation_id,j.release_key,j.event_id,j.observed_ms,j.request,sha256(convert_to(result::text,'UTF8')));
 UPDATE ctp_portfolio.hold_watermark w SET timestamp=j.observed_ms,released=true,unknown=false,
  fingerprint=sha256(convert_to(ctp_admission.canonical(event-'id'-'timestamp'),'UTF8'))
  WHERE w."tenantId"=t AND w.book=s.book_id AND w."holdId"=hold_id AND NOT w.released AND w.timestamp<j.observed_ms
   AND w.timestamp=(result #>> '{portfolio,previousWatermark,timestamp}')::bigint
   AND w.unknown=(result #>> '{portfolio,previousWatermark,unknown}')::boolean
   AND w.fingerprint=decode(result #>> '{portfolio,previousWatermark,fingerprint}','hex');
 IF NOT FOUND THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 INSERT INTO ctp_portfolio.evidence("tenantId",book,"accountId",mode,id,fingerprint,payload,ledger)
  VALUES(t,b.id,s.account_id,'PAPER',j.event_id::text,sha256(convert_to(event_text,'UTF8')),event_text,NULL);
 INSERT INTO ctp_portfolio.outbox("tenantId",book,"accountId",mode,revision,type,"eventId")
  VALUES(t,b.id,s.account_id,'PAPER',b.revision+1,'RELEASE',j.event_id::text);
 INSERT INTO ctp_paper.admission_book_event(tenant_id,account_id,book_id,revision,cause_id,kind,previous_revision,previous_hash,state_text,state_hash)
  VALUES(t,s.account_id,b.id,b.revision+1,j.event_id,'RELEASE',b.revision,b.state_hash,after_text,after_hash);
 UPDATE ctp_portfolio.book SET state=after_text,state_hash=after_hash,revision=b.revision+1 WHERE "tenantId"=t AND id=b.id AND revision=b.revision;
 IF NOT FOUND THEN RAISE EXCEPTION 'PAPER_ADMISSION_CONFLICT'; END IF;
 UPDATE ctp_paper.admission_book_head SET revision=b.revision+1,state_hash=after_hash WHERE tenant_id=t AND book_id=b.id;
 SET CONSTRAINTS ALL IMMEDIATE;
 RETURN result;
EXCEPTION WHEN no_data_found OR too_many_rows THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE';
END $$;

CREATE FUNCTION ctp_paper.guard_successor_terminal_release() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM ctp_paper.successor_terminal_release WHERE tenant_id=NEW.tenant_id AND reservation_id=NEW.reservation_id)
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_CONFLICT' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER successor_terminal_preparation BEFORE INSERT ON ctp_paper.postexecution_preparation_journal
 FOR EACH ROW EXECUTE FUNCTION ctp_paper.guard_successor_terminal_release();
CREATE TRIGGER successor_terminal_request BEFORE INSERT ON ctp_paper.postexecution_start_request
 FOR EACH ROW EXECUTE FUNCTION ctp_paper.guard_successor_terminal_release();
CREATE TRIGGER successor_terminal_start BEFORE INSERT ON ctp_paper.postexecution_start_journal
 FOR EACH ROW EXECUTE FUNCTION ctp_paper.guard_successor_terminal_release();
CREATE TRIGGER successor_terminal_stop BEFORE INSERT ON ctp_paper.postexecution_not_sent_journal
 FOR EACH ROW EXECUTE FUNCTION ctp_paper.guard_successor_terminal_release();
CREATE TRIGGER successor_terminal_unknown BEFORE INSERT ON ctp_paper.postexecution_unknown_journal
 FOR EACH ROW EXECUTE FUNCTION ctp_paper.guard_successor_terminal_release();
CREATE TRIGGER successor_terminal_ambiguity BEFORE INSERT ON ctp_paper.postexecution_start_ambiguity
 FOR EACH ROW EXECUTE FUNCTION ctp_paper.guard_successor_terminal_release();
CREATE TRIGGER successor_terminal_claim BEFORE INSERT ON ctp_paper.successor_execution_stage
 FOR EACH ROW EXECUTE FUNCTION ctp_paper.guard_successor_terminal_release();

REVOKE ALL ON FUNCTION ctp_paper.successor_terminal_cause(ctp_paper.postexecution_commitment,bigint),
 ctp_paper.derive_successor_terminal_release(ctp_paper.postexecution_commitment,ctp_paper.successor_terminal_release,bigint,bytea,text),
 ctp_paper.validate_successor_terminal_release(ctp_paper.postexecution_commitment,ctp_paper.successor_terminal_release,bigint,bytea,text),
 ctp_paper.release_unexecuted_successor(jsonb,boolean),ctp_paper.guard_successor_terminal_release()
 FROM PUBLIC,ctp_paper_risk_admission;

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
 IF NOT (has_unknown OR has_execution)
  AND NOT EXISTS(SELECT 1 FROM ctp_paper.successor_terminal_release WHERE tenant_id=s.tenant_id AND reservation_id=s.reservation_id) THEN
  SELECT * INTO w FROM ctp_portfolio.hold_watermark WHERE "tenantId"=s.tenant_id AND book=s.book_id AND "holdId"=d.hold_id::text;
  IF NOT FOUND OR w.timestamp<>s.applied_ms OR w.released OR w.unknown
   OR w.fingerprint<>sha256(convert_to(ctp_admission.canonical(jsonb_build_object('type','COMMITMENT','hold',hold)),'UTF8'))
  THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 END IF;
 RETURN after_text;
END $$;

CREATE OR REPLACE FUNCTION ctp_paper.check_successor_unknown_collateral(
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
  OR (NOT EXISTS(SELECT 1 FROM ctp_paper.successor_terminal_release WHERE tenant_id=s.tenant_id AND reservation_id=s.reservation_id)
   AND NOT EXISTS(SELECT 1 FROM ctp_portfolio.hold_watermark w WHERE w."tenantId"=s.tenant_id AND w.book=s.book_id
   AND w."accountId"=s.account_id AND w.mode='PAPER' AND w."holdId"=p #>> '{event,hold,id}' AND w.timestamp=observation
   AND w.unknown AND NOT w.released AND w.fingerprint=decode(p->>'fingerprint','hex')))
  OR NOT EXISTS(SELECT 1 FROM ctp_portfolio.evidence v WHERE v."tenantId"=s.tenant_id AND v.book=s.book_id AND v."accountId"=s.account_id
   AND v.mode='PAPER' AND v.id=cause_event::text AND v.payload=event_text AND v.fingerprint=sha256(convert_to(event_text,'UTF8')) AND v.ledger IS NULL)
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 RETURN p;
END $$;

CREATE OR REPLACE FUNCTION ctp_paper.validate_committed_execution(t uuid,k text) RETURNS void
 LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE x ctp_paper.execution_commit%ROWTYPE; i ctp_paper.admission_issuance%ROWTYPE; s ctp_paper.attempt_start%ROWTYPE;
 b ctp_portfolio.book%ROWTYPE; previous ctp_paper.admission_book_event%ROWTYPE; e ctp_paper.admission_book_event%ROWTYPE;
 next_execution ctp_paper.execution_commit%ROWTYPE; claim ctp_paper.successor_execution_stage%ROWTYPE;
 account_fills uuid[]; account_ledgers uuid[];
 successor ctp_paper.postexecution_commitment%ROWTYPE; expected_revision bigint;
 expected_hash bytea; expected_state text; companion_count integer:=0; unknown_head jsonb;
 terminal ctp_paper.successor_terminal_release%ROWTYPE; terminal_head jsonb;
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
  SELECT * INTO terminal FROM ctp_paper.successor_terminal_release WHERE tenant_id=t AND reservation_id=successor.reservation_id;
  IF FOUND THEN
   terminal_head:=ctp_paper.validate_successor_terminal_release(successor,terminal,expected_revision,expected_hash,expected_state);
   expected_revision:=(terminal_head #>> '{receipt,revision}')::bigint;
   expected_hash:=decode(terminal_head #>> '{receipt,bookHash}','hex');
   expected_state:=terminal_head #>> '{portfolio,afterText}';
  END IF;
 END IF;
 IF claim.execution_id IS NOT NULL AND companion_count<>1 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 SELECT * INTO b FROM ctp_portfolio.book WHERE "tenantId"=t AND id=x.book_id;
 IF NOT FOUND OR ROW(b."accountId",b.mode,b.revision,b.state_hash,b.state) IS DISTINCT FROM ROW(x.account_id,'PAPER'::public."TradingMode",expected_revision,expected_hash,expected_state)
  OR NOT EXISTS(SELECT 1 FROM ctp_paper.admission_book_head WHERE tenant_id=t AND book_id=x.book_id AND revision=expected_revision AND state_hash=expected_hash)
 THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
 PERFORM ctp_paper.validate_execution_effect_rows(x,i,1+companion_count,account_fills,account_ledgers,'paper-pristine-execution-v1');
END $$;

CREATE OR REPLACE FUNCTION ctp_paper.admission_book(o jsonb) RETURNS jsonb
 LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE r jsonb; e ctp_paper.admission_book_event%ROWTYPE; rid uuid; predecessor_key text;
BEGIN
 r:=ctp_paper.admission_book_v55(o);
 SELECT * INTO e FROM ctp_paper.admission_book_event WHERE tenant_id=(o->>'tenantId')::uuid AND book_id=(r->>'bookId')::uuid AND revision=(r->>'revision')::bigint;
 IF e.kind='RELEASE' THEN
  SELECT x.execution_key INTO predecessor_key FROM ctp_paper.successor_terminal_release j
   JOIN ctp_paper.postexecution_commitment s USING(tenant_id,reservation_id)
   JOIN ctp_paper.execution_commit x USING(tenant_id,execution_id)
   WHERE j.tenant_id=e.tenant_id AND j.event_id=e.cause_id AND s.book_id=e.book_id;
  IF FOUND THEN
   PERFORM ctp_paper.validate_committed_execution(e.tenant_id,predecessor_key);
   RETURN r;
  END IF;
  SELECT reservation_id INTO rid FROM ctp_paper.withdrawal_release WHERE tenant_id=e.tenant_id AND book_id=e.book_id AND event_id=e.cause_id AND book_revision=e.revision AND book_hash=e.state_hash;
  IF NOT FOUND THEN RAISE EXCEPTION 'PAPER_ADMISSION_EVIDENCE'; END IF;
  PERFORM ctp_paper.validate_withdrawal_release(e.tenant_id,rid);
 END IF;
 RETURN r;
END $$;

CREATE OR REPLACE FUNCTION ctp_paper.successor_execution_commit(p jsonb,read_only boolean) RETURNS jsonb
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
  IF EXISTS(SELECT 1 FROM ctp_paper.successor_terminal_release j
   JOIN ctp_paper.postexecution_commitment s USING(tenant_id,reservation_id)
   WHERE j.tenant_id=t AND s.idempotency_key=p->>'key')
  THEN RAISE EXCEPTION 'PAPER_ADMISSION_CONFLICT'; END IF;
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
 IF p->>'kind'='PAPER_SUCCESSOR_EXECUTION_RELEASE' THEN RETURN ctp_paper.release_unexecuted_successor(p,false); END IF;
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
 IF p->>'kind'='PAPER_SUCCESSOR_EXECUTION_RELEASE' THEN RETURN ctp_paper.release_unexecuted_successor(p,true); END IF;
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

CREATE FUNCTION ctp_paper.check_successor_terminal_cause() RETURNS trigger
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE predecessor_key text;
BEGIN
 SELECT x.execution_key INTO STRICT predecessor_key FROM ctp_paper.postexecution_commitment s
  JOIN ctp_paper.execution_commit x USING(tenant_id,execution_id)
  WHERE s.tenant_id=NEW.tenant_id AND s.reservation_id=NEW.reservation_id;
 PERFORM ctp_paper.validate_committed_execution(NEW.tenant_id,predecessor_key);
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER successor_terminal_causality AFTER INSERT ON ctp_paper.successor_terminal_release
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ctp_paper.check_successor_terminal_cause();
REVOKE ALL ON FUNCTION ctp_paper.check_successor_terminal_cause() FROM PUBLIC,ctp_paper_risk_admission;

COMMIT;
