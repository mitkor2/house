CREATE EXTENSION IF NOT EXISTS btree_gist;

-- One engineer cannot hold two overlapping active visits (travel time included).
ALTER TABLE appointments ADD CONSTRAINT appointments_time_order
  CHECK (ends_at > starts_at AND blocked_until >= ends_at);
ALTER TABLE appointments ADD CONSTRAINT appointments_no_overlap
  EXCLUDE USING gist (engineer_id WITH =, tstzrange(starts_at, blocked_until, '[)') WITH &&)
  WHERE (status = 'active');
-- One active visit per request.
CREATE UNIQUE INDEX appointments_one_active_per_request ON appointments (request_id) WHERE status = 'active';

-- Nobody reviews their own inspection.
ALTER TABLE inspections ADD CONSTRAINT inspections_reviewer_not_engineer
  CHECK (reviewer_id IS NULL OR reviewer_id <> engineer_id);

-- Audit log is append-only.
CREATE FUNCTION hc_audit_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'audit_log is append-only'; END $$;
CREATE TRIGGER audit_log_append_only BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION hc_audit_append_only();

-- Approved report versions are immutable. pdf_key/pdf_sha may be filled in once.
-- Deletion is only possible inside a personal-data erasure (SET LOCAL hc.erasure = 'on').
CREATE FUNCTION hc_report_version_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF current_setting('hc.erasure', true) = 'on' THEN RETURN OLD; END IF;
    RAISE EXCEPTION 'report_versions is immutable';
  END IF;
  IF (to_jsonb(NEW) - 'pdf_key' - 'pdf_sha') IS DISTINCT FROM (to_jsonb(OLD) - 'pdf_key' - 'pdf_sha')
     OR (OLD.pdf_key IS NOT NULL AND NEW.pdf_key IS DISTINCT FROM OLD.pdf_key)
     OR (OLD.pdf_sha IS NOT NULL AND NEW.pdf_sha IS DISTINCT FROM OLD.pdf_sha) THEN
    RAISE EXCEPTION 'report_versions is immutable';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER report_versions_immutable BEFORE UPDATE OR DELETE ON report_versions
  FOR EACH ROW EXECUTE FUNCTION hc_report_version_immutable();

-- A published checklist version never changes.
CREATE FUNCTION hc_checklist_version_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.published_at IS NOT NULL THEN RAISE EXCEPTION 'published checklist version is immutable'; END IF;
  RETURN COALESCE(NEW, OLD);
END $$;
CREATE TRIGGER checklist_versions_immutable BEFORE UPDATE OR DELETE ON checklist_versions
  FOR EACH ROW EXECUTE FUNCTION hc_checklist_version_immutable();
