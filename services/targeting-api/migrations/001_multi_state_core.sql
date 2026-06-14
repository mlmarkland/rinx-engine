-- PR-10 core: multi-state metadata (NC data stays in voter_registration / voter_history for now)
-- Apply with rinxvoteradmin against Aurora postgres database.

BEGIN;

CREATE TABLE IF NOT EXISTS rinx_states (
  state_code   CHAR(2) PRIMARY KEY,
  state_name   TEXT NOT NULL,
  active       BOOLEAN NOT NULL DEFAULT FALSE,
  reg_format   TEXT,
  history_format TEXT,
  notes        TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO rinx_states (state_code, state_name, active, reg_format, history_format, notes)
VALUES (
  'NC',
  'North Carolina',
  TRUE,
  'nc/ncvoter_Statewide.txt',
  'nc/ncvhis_Statewide.txt',
  'Tab-delimited quoted fields per NCSBE layout_ncvoter / layout_ncvhis'
)
ON CONFLICT (state_code) DO UPDATE SET
  active = EXCLUDED.active,
  reg_format = EXCLUDED.reg_format,
  history_format = EXCLUDED.history_format,
  notes = EXCLUDED.notes,
  updated_at = now();

CREATE TABLE IF NOT EXISTS rinx_ingest_runs (
  run_id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  state_code     CHAR(2) NOT NULL REFERENCES rinx_states(state_code),
  file_type      TEXT NOT NULL CHECK (file_type IN ('registration', 'history')),
  source_bucket  TEXT,
  source_key     TEXT,
  source_bytes   BIGINT,
  source_etag    TEXT,
  row_count      BIGINT,
  elections_covered TEXT[],
  status         TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'running', 'complete', 'failed')),
  error_message  TEXT,
  started_at     TIMESTAMPTZ,
  completed_at   TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_rinx_ingest_runs_state
  ON rinx_ingest_runs (state_code, file_type, completed_at DESC);

CREATE TABLE IF NOT EXISTS rinx_elections (
  election_id    TEXT PRIMARY KEY,
  state_code     CHAR(2) REFERENCES rinx_states(state_code),
  election_date  DATE NOT NULL,
  election_lbl   TEXT NOT NULL,
  election_desc  TEXT NOT NULL,
  scope          TEXT NOT NULL CHECK (scope IN ('federal', 'state', 'local', 'special')),
  include_in_model BOOLEAN NOT NULL DEFAULT FALSE,
  cycle_year     INT NOT NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (state_code, election_lbl)
);

CREATE INDEX IF NOT EXISTS idx_rinx_elections_model
  ON rinx_elections (include_in_model, cycle_year, election_date);

-- Normalized registration identity for 50-state future (empty until per-state ingest lands)
CREATE TABLE IF NOT EXISTS rinx_voter_identity (
  source_state    CHAR(2) NOT NULL REFERENCES rinx_states(state_code),
  state_voter_id  TEXT NOT NULL,
  national_crosswalk TEXT,
  status_cd       TEXT,
  party_cd        TEXT,
  cong_dist_abbrv TEXT,
  birth_year      TEXT,
  registr_dt      TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (source_state, state_voter_id)
);

CREATE INDEX IF NOT EXISTS idx_rinx_voter_identity_cd
  ON rinx_voter_identity (source_state, cong_dist_abbrv);

-- NC bridge: expose existing ingest under multi-state contract without reload
CREATE OR REPLACE VIEW v_rinx_voter_registration AS
SELECT
  'NC'::CHAR(2) AS source_state,
  vr.ncid       AS state_voter_id,
  vr.*
FROM voter_registration vr;

CREATE OR REPLACE VIEW v_rinx_voter_history AS
SELECT
  'NC'::CHAR(2) AS source_state,
  vh.ncid       AS state_voter_id,
  vh.*
FROM voter_history vh;

COMMIT;