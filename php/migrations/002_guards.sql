-- Same promises as prisma/migrations/20261226120000_guards, in MariaDB terms.
ALTER TABLE requests MODIFY preferred_slots JSON NOT NULL DEFAULT '[]';
ALTER TABLE inspections MODIFY text_overrides JSON NOT NULL DEFAULT '{}';
ALTER TABLE photos MODIFY annotations JSON NOT NULL DEFAULT '[]';
ALTER TABLE findings MODIFY edited_fields JSON NOT NULL DEFAULT '[]';
ALTER TABLE audit_log MODIFY details JSON NOT NULL DEFAULT '{}';

ALTER TABLE appointments ADD CONSTRAINT appointments_time_order CHECK (ends_at > starts_at AND blocked_until >= ends_at);
-- One active visit per request: the triggers below keep the extra column.
ALTER TABLE appointments ADD COLUMN active_request_id CHAR(36) NULL,
  ADD UNIQUE INDEX appointments_one_active_per_request (active_request_id);
-- Nobody reviews their own inspection.
CREATE TRIGGER inspections_reviewer_insert BEFORE INSERT ON inspections FOR EACH ROW
BEGIN
  IF NEW.reviewer_id = NEW.engineer_id THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'inspections_reviewer_not_engineer'; END IF;
END;
//
CREATE TRIGGER inspections_reviewer_update BEFORE UPDATE ON inspections FOR EACH ROW
BEGIN
  IF NEW.reviewer_id = NEW.engineer_id THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'inspections_reviewer_not_engineer'; END IF;
END;
//

-- One engineer cannot hold two overlapping active visits (travel time included). The row lock on the engineer makes parallel bookings wait.
CREATE TRIGGER appointments_no_overlap_insert BEFORE INSERT ON appointments FOR EACH ROW
BEGIN
  DECLARE x INT;
  SET NEW.active_request_id = IF(NEW.status = 'active', NEW.request_id, NULL);
  IF NEW.status = 'active' THEN
    SELECT 1 INTO x FROM users WHERE id = NEW.engineer_id FOR UPDATE;
    IF EXISTS (SELECT 1 FROM appointments a WHERE a.engineer_id = NEW.engineer_id AND a.status = 'active' AND a.id <> NEW.id
        AND a.starts_at < NEW.blocked_until AND NEW.starts_at < a.blocked_until) THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'appointments_no_overlap';
    END IF;
  END IF;
END;
//
CREATE TRIGGER appointments_no_overlap_update BEFORE UPDATE ON appointments FOR EACH ROW
BEGIN
  DECLARE x INT;
  SET NEW.active_request_id = IF(NEW.status = 'active', NEW.request_id, NULL);
  IF NEW.status = 'active' THEN
    SELECT 1 INTO x FROM users WHERE id = NEW.engineer_id FOR UPDATE;
    IF EXISTS (SELECT 1 FROM appointments a WHERE a.engineer_id = NEW.engineer_id AND a.status = 'active' AND a.id <> NEW.id
        AND a.starts_at < NEW.blocked_until AND NEW.starts_at < a.blocked_until) THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'appointments_no_overlap';
    END IF;
  END IF;
END;
//
-- Audit log is append-only.
CREATE TRIGGER audit_log_no_update BEFORE UPDATE ON audit_log FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'audit_log is append-only';
//
CREATE TRIGGER audit_log_no_delete BEFORE DELETE ON audit_log FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'audit_log is append-only';
//
-- Approved report versions are immutable; pdf_key and pdf_sha are filled in once. Deleting needs SET @hc_erasure = 1 (personal-data erasure).
CREATE TRIGGER report_versions_no_update BEFORE UPDATE ON report_versions FOR EACH ROW
BEGIN
  IF NOT (NEW.id <=> OLD.id AND NEW.report_id <=> OLD.report_id AND NEW.version <=> OLD.version AND NEW.snapshot <=> OLD.snapshot AND NEW.snapshot_sha <=> OLD.snapshot_sha
      AND NEW.reason <=> OLD.reason AND NEW.approved_by_id <=> OLD.approved_by_id AND NEW.created_at <=> OLD.created_at)
    OR (OLD.pdf_key IS NOT NULL AND NOT NEW.pdf_key <=> OLD.pdf_key) OR (OLD.pdf_sha IS NOT NULL AND NOT NEW.pdf_sha <=> OLD.pdf_sha) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'report_versions is immutable';
  END IF;
END;
//
CREATE TRIGGER report_versions_no_delete BEFORE DELETE ON report_versions FOR EACH ROW
BEGIN
  IF COALESCE(@hc_erasure, 0) <> 1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'report_versions is immutable'; END IF;
END;
//
-- A published checklist version never changes.
CREATE TRIGGER checklist_versions_no_update BEFORE UPDATE ON checklist_versions FOR EACH ROW
BEGIN
  IF OLD.published_at IS NOT NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'published checklist version is immutable'; END IF;
END;
//
CREATE TRIGGER checklist_versions_no_delete BEFORE DELETE ON checklist_versions FOR EACH ROW
BEGIN
  IF OLD.published_at IS NOT NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'published checklist version is immutable'; END IF;
END;
//
-- Foreign keys do not fire delete triggers in MariaDB, so a report with approved versions cannot vanish by cascade.
ALTER TABLE report_versions DROP FOREIGN KEY report_versions_report_id_fkey;
ALTER TABLE report_versions ADD CONSTRAINT report_versions_report_id_fkey FOREIGN KEY (report_id) REFERENCES reports(id) ON DELETE RESTRICT ON UPDATE CASCADE;

-- Work done after the answer to the browser, or by cron. Ids only, never personal data.
CREATE TABLE jobs (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(64) NOT NULL,
  data JSON NOT NULL,
  singleton_key VARCHAR(191) NULL UNIQUE,
  run_at DATETIME(3) NOT NULL,
  attempts INT NOT NULL DEFAULT 0,
  locked_until DATETIME(3) NULL,
  failed_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX jobs_run_at_idx (failed_at, run_at)
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_nopad_bin;
