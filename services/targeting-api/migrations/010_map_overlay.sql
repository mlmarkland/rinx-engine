-- PR-16: Public Battle Map overlay pointer + crowd merge signal hook (PR-16.5).
-- Committed overlay authority lives in Aurora; static map assets (cd118, pvi, meta)
-- remain in repo/deploy until a future PR versions them under s3://.../ops/map/.

BEGIN;

CREATE TABLE IF NOT EXISTS staff_ops.rinx_map_overlay_state (
  overlay_key    TEXT PRIMARY KEY DEFAULT 'public',
  active_job_id  TEXT REFERENCES staff_ops.rinx_targeting_jobs (job_id),
  campaign_mode  TEXT NOT NULL DEFAULT 'campaign-1-primary-2028',
  committed_at   TIMESTAMPTZ,
  committed_by   TEXT,
  cleared_at     TIMESTAMPTZ,
  metadata_json  JSONB,
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO staff_ops.rinx_map_overlay_state (overlay_key)
VALUES ('public')
ON CONFLICT (overlay_key) DO NOTHING;

CREATE TABLE IF NOT EXISTS staff_ops.rinx_map_merge_signals (
  signal_id      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id         TEXT NOT NULL REFERENCES staff_ops.rinx_targeting_jobs (job_id),
  source         TEXT NOT NULL DEFAULT 'donor_arm'
    CHECK (source IN ('donor_arm', 'pac_arm', 'ai_arm', 'studio_pull')),
  districts      TEXT[],
  segment_count  INTEGER,
  voter_count    BIGINT,
  signal_json    JSONB,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_map_merge_signals_job
  ON staff_ops.rinx_map_merge_signals (job_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_map_merge_signals_created
  ON staff_ops.rinx_map_merge_signals (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_staff_jobs_status_review
  ON staff_ops.rinx_targeting_jobs (status, review_status, completed_at DESC NULLS LAST);

COMMENT ON TABLE staff_ops.rinx_map_overlay_state IS
  'Singleton public overlay pointer. PR-16.5 reflexive merge reads rinx_map_merge_signals.';

COMMENT ON TABLE staff_ops.rinx_map_merge_signals IS
  'Per-ARM ingest hook for future crowd overlay merge. PR-16 v1 writes rows; merge algorithm deferred.';

COMMIT;