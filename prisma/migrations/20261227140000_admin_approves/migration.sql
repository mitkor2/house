-- Only an admin reviews and approves, also an inspection of their own (DECISIONS.md D52).
DELETE FROM "roles" WHERE "role" = 'reviewer';
ALTER TABLE inspections DROP CONSTRAINT inspections_reviewer_not_engineer;
CREATE FUNCTION inspections_reviewer_is_admin() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.reviewer_id IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.reviewer_id IS DISTINCT FROM OLD.reviewer_id)
    AND NOT EXISTS (SELECT 1 FROM roles WHERE user_id = NEW.reviewer_id AND role = 'admin') THEN
    RAISE EXCEPTION 'inspections_reviewer_is_admin' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER inspections_reviewer_is_admin BEFORE INSERT OR UPDATE ON inspections FOR EACH ROW EXECUTE FUNCTION inspections_reviewer_is_admin();
