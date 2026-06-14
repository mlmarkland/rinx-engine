-- PR-14: Staff ops plane — ARM job queue, commit audit, ingest views for nocoDB.
-- Apply with rinxvoteradmin against Aurora postgres.

BEGIN;

CREATE SCHEMA IF NOT EXISTS staff_ops;

CREATE TABLE IF NOT EXISTS staff_ops.rinx_targeting_jobs (
  job_id          TEXT PRIMARY KEY,
  status          TEXT NOT NULL DEFAULT 'complete'
    CHECK (status IN ('running', 'complete', 'pending_review', 'committed', 'rejected', 'failed')),
  feature_source  TEXT,
  feature_set     TEXT,
  strike_list     INTEGER[],
  preset          TEXT,
  districts       TEXT[],
  segment_count   INTEGER,
  voter_count     BIGINT,
  summary_json    JSONB,
  segments_json   JSONB,
  error_message   TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at    TIMESTAMPTZ,
  reviewed_at     TIMESTAMPTZ,
  reviewed_by     TEXT,
  review_note     TEXT,
  review_status   TEXT NOT NULL DEFAULT 'unreviewed'
    CHECK (review_status IN ('unreviewed', 'reviewed', 'rejected'))
);

CREATE INDEX IF NOT EXISTS idx_staff_jobs_completed
  ON staff_ops.rinx_targeting_jobs (completed_at DESC NULLS LAST);

CREATE INDEX IF NOT EXISTS idx_staff_jobs_review
  ON staff_ops.rinx_targeting_jobs (review_status, completed_at DESC NULLS LAST);

CREATE TABLE IF NOT EXISTS staff_ops.rinx_commit_audit (
  audit_id        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id          TEXT REFERENCES staff_ops.rinx_targeting_jobs (job_id),
  action          TEXT NOT NULL CHECK (action IN ('commit', 'clear', 'reject')),
  actor           TEXT,
  districts       TEXT[],
  metadata_json   JSONB,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_staff_commit_job
  ON staff_ops.rinx_commit_audit (job_id, created_at DESC);

CREATE OR REPLACE VIEW staff_ops.v_ingest_runs AS
SELECT
  run_id,
  state_code,
  file_type,
  status,
  row_count,
  source_bucket,
  source_key,
  source_etag,
  started_at,
  completed_at,
  error_message,
  created_at
FROM public.rinx_ingest_runs;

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
  review_status,
  reviewed_at,
  reviewed_by,
  review_note,
  created_at,
  completed_at,
  error_message
FROM staff_ops.rinx_targeting_jobs;

CREATE OR REPLACE VIEW staff_ops.v_commit_audit AS
SELECT
  audit_id,
  job_id,
  action,
  actor,
  districts,
  metadata_json,
  created_at
FROM staff_ops.rinx_commit_audit;

COMMIT;