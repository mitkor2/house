-- Only an admin reviews and approves, also an inspection of their own (DECISIONS.md D52).
DELETE FROM roles WHERE role = 'reviewer';
DROP TRIGGER inspections_reviewer_insert;
DROP TRIGGER inspections_reviewer_update;
CREATE TRIGGER inspections_reviewer_insert BEFORE INSERT ON inspections FOR EACH ROW
BEGIN
  IF NEW.reviewer_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM roles WHERE user_id = NEW.reviewer_id AND role = 'admin') THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'inspections_reviewer_is_admin'; END IF;
END;
//
CREATE TRIGGER inspections_reviewer_update BEFORE UPDATE ON inspections FOR EACH ROW
BEGIN
  IF NEW.reviewer_id IS NOT NULL AND NOT (NEW.reviewer_id <=> OLD.reviewer_id) AND NOT EXISTS (SELECT 1 FROM roles WHERE user_id = NEW.reviewer_id AND role = 'admin') THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'inspections_reviewer_is_admin'; END IF;
END;
//
