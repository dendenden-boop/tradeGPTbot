BEGIN;

-- Only newly committed STARTs can attest which transaction recorded them.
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

COMMIT;
