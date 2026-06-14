-- PR-21b: County presidential results reference (Tier B COI algorithm input).
-- Trump general elections 2020 + 2024 only. Not used for ARM scoring overlay.
-- Apply with rinxvoteradmin against Aurora postgres.

BEGIN;

CREATE SCHEMA IF NOT EXISTS reference;

CREATE TABLE IF NOT EXISTS reference.county_pres_results (
  state_code      CHAR(2) NOT NULL,
  county_fips     CHAR(5) NOT NULL,
  county_name     TEXT NOT NULL,
  election_year   SMALLINT NOT NULL CHECK (election_year IN (2020, 2024)),
  trump_votes     INTEGER NOT NULL CHECK (trump_votes >= 0),
  total_votes     INTEGER NOT NULL CHECK (total_votes > 0),
  trump_pct       NUMERIC(7, 4) NOT NULL CHECK (trump_pct >= 0 AND trump_pct <= 1),
  data_source     TEXT NOT NULL CHECK (data_source IN ('medsl', 'wikipedia_adjudicated')),
  source_doi      TEXT,
  source_url      TEXT,
  adjudication_note TEXT,
  ingested_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (state_code, county_fips, election_year)
);

CREATE INDEX IF NOT EXISTS idx_county_pres_state_year
  ON reference.county_pres_results (state_code, election_year);

CREATE TABLE IF NOT EXISTS reference.county_pres_ingest_runs (
  run_id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  state_code              CHAR(2) NOT NULL,
  election_years          SMALLINT[] NOT NULL,
  medsl_file_path         TEXT,
  medsl_file_sha256       TEXT,
  rows_upserted           INTEGER NOT NULL DEFAULT 0,
  wikipedia_fallback_rows INTEGER NOT NULL DEFAULT 0,
  county_conflicts        JSONB,
  notes                   TEXT,
  created_at              TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON TABLE reference.county_pres_results IS
  'County Trump general results for Tier B COI (PR-21b). 2020+2024 only; not ARM overlay.';
COMMENT ON TABLE reference.county_pres_ingest_runs IS
  'Audit trail for county pres reference ingest (MEDSL + Wikipedia adjudication).';

COMMIT;