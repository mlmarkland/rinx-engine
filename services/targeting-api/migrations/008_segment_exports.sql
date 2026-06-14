-- PR-20a prep: staff segment definitions + export pull queue (Segment Studio writes here).

BEGIN;

CREATE TABLE IF NOT EXISTS staff_ops.rinx_segment_definitions (
  definition_id   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name            TEXT NOT NULL,
  description     TEXT,
  state_code      CHAR(2) NOT NULL DEFAULT 'NC',
  filter_json     JSONB NOT NULL,
  created_by      TEXT NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  archived_at     TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS staff_ops.rinx_segment_exports (
  export_id       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  definition_id   UUID REFERENCES staff_ops.rinx_segment_definitions(definition_id),
  filter_json     JSONB NOT NULL DEFAULT '{}'::jsonb,
  status          TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'running', 'ready', 'failed', 'expired')),
  preview_count   BIGINT,
  row_count       BIGINT,
  max_rows        INTEGER NOT NULL DEFAULT 5000,
  column_set      TEXT NOT NULL DEFAULT 'walk_list',
  s3_bucket       TEXT,
  s3_key          TEXT,
  error_message   TEXT,
  requested_by    TEXT NOT NULL,
  ingest_run_id   TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at    TIMESTAMPTZ,
  expires_at      TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_segment_exports_status
  ON staff_ops.rinx_segment_exports (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_segment_exports_requester
  ON staff_ops.rinx_segment_exports (requested_by, created_at DESC);

CREATE OR REPLACE VIEW staff_ops.v_segment_queue AS
SELECT
  export_id,
  definition_id,
  status,
  preview_count,
  row_count,
  max_rows,
  column_set,
  requested_by,
  s3_bucket,
  s3_key,
  error_message,
  created_at,
  completed_at,
  expires_at
FROM staff_ops.rinx_segment_exports
ORDER BY created_at DESC;

COMMIT;