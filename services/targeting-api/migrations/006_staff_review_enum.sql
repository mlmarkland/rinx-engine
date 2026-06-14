-- PR-14/16: Constrain staff review edits — ENUM + trigger (no arbitrary review_status).

DROP VIEW IF EXISTS staff_ops.v_arm_jobs;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_type t
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = 'staff_ops' AND t.typname = 'job_review_status'
  ) THEN
    CREATE TYPE staff_ops.job_review_status AS ENUM ('unreviewed', 'reviewed', 'rejected');
  END IF;
END
$$;

ALTER TABLE staff_ops.rinx_targeting_jobs
  DROP CONSTRAINT IF EXISTS rinx_targeting_jobs_review_status_check;

ALTER TABLE staff_ops.rinx_targeting_jobs
  ALTER COLUMN review_status DROP DEFAULT;

ALTER TABLE staff_ops.rinx_targeting_jobs
  ALTER COLUMN review_status TYPE staff_ops.job_review_status
  USING review_status::staff_ops.job_review_status;

ALTER TABLE staff_ops.rinx_targeting_jobs
  ALTER COLUMN review_status SET DEFAULT 'unreviewed'::staff_ops.job_review_status;

CREATE OR REPLACE FUNCTION staff_ops.enforce_job_review_update()
RETURNS trigger
LANGUAGE plpgsql
AS $fn$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.review_status IS DISTINCT FROM OLD.review_status THEN
    IF OLD.review_status <> 'unreviewed' THEN
      RAISE EXCEPTION 'review_status is locked after staff action (was %)', OLD.review_status;
    END IF;
    IF NEW.review_status NOT IN ('reviewed', 'rejected') THEN
      RAISE EXCEPTION 'review_status must become reviewed or rejected';
    END IF;
    IF NEW.reviewed_by IS NULL OR btrim(NEW.reviewed_by) = '' THEN
      RAISE EXCEPTION 'reviewed_by is required when marking %', NEW.review_status;
    END IF;
    NEW.reviewed_at := COALESCE(NEW.reviewed_at, now());
    IF NEW.review_status = 'rejected' THEN
      NEW.status := 'rejected';
    END IF;
  END IF;
  RETURN NEW;
END;
$fn$;

DROP TRIGGER IF EXISTS trg_enforce_job_review ON staff_ops.rinx_targeting_jobs;

CREATE TRIGGER trg_enforce_job_review
  BEFORE UPDATE ON staff_ops.rinx_targeting_jobs
  FOR EACH ROW
  EXECUTE PROCEDURE staff_ops.enforce_job_review_update();

CREATE OR REPLACE VIEW staff_ops.v_arm_jobs AS
SELECT
  job_id,
  status,
  feature_source,
  feature_set,
  strike_list,
  preset,
  districts,
  segment_count,
  voter_count,
  review_status::text AS review_status,
  reviewed_at,
  reviewed_by,
  review_note,
  created_at,
  completed_at,
  error_message
FROM staff_ops.rinx_targeting_jobs;