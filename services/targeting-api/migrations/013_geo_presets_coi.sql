-- PR-21b: Tier A geo presets + Tier B COI suggestions.
BEGIN;

CREATE TABLE IF NOT EXISTS staff_ops.geo_presets (
  preset_id       TEXT PRIMARY KEY,
  state_code      CHAR(2) NOT NULL,
  name            TEXT NOT NULL,
  counties        TEXT[] NOT NULL,
  notes           TEXT,
  curated_by      TEXT NOT NULL,
  source          TEXT NOT NULL DEFAULT 'staff_curated'
    CHECK (source IN ('staff_curated', 'tier_b_promoted')),
  source_suggestion_id TEXT,
  promoted_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_geo_presets_state
  ON staff_ops.geo_presets (state_code, promoted_at DESC);

CREATE TABLE IF NOT EXISTS staff_ops.coi_tier_b_suggestions (
  suggestion_id   TEXT PRIMARY KEY,
  state_code      CHAR(2) NOT NULL,
  counties        TEXT[] NOT NULL,
  county_fips     TEXT[] NOT NULL,
  label           TEXT NOT NULL,
  signals_json    JSONB NOT NULL DEFAULT '{}'::jsonb,
  status          TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'promoted', 'dismissed')),
  reviewed_by     TEXT,
  reviewed_at     TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  run_id          TEXT
);

CREATE INDEX IF NOT EXISTS idx_coi_suggestions_state_status
  ON staff_ops.coi_tier_b_suggestions (state_code, status, created_at DESC);

COMMENT ON TABLE staff_ops.geo_presets IS 'Tier A staff-curated geography COI presets (PR-21b).';
COMMENT ON TABLE staff_ops.coi_tier_b_suggestions IS 'Tier B algorithmic COI suggestions — never auto-applied.';

COMMIT;