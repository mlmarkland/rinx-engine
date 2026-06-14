-- Task 12 — supporter session v0 (role + patron verification + strike list)
CREATE TABLE IF NOT EXISTS staff_ops.supporter_sessions (
  session_id        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  role              TEXT NOT NULL DEFAULT 'unset'
    CHECK (role IN ('unset', 'operator', 'legacy')),
  role_source       TEXT,
  verified          BOOLEAN NOT NULL DEFAULT false,
  verified_at       TIMESTAMPTZ,
  verify_source     TEXT,
  verify_amount_usd NUMERIC(10,2),
  verify_recurring  BOOLEAN,
  cohort_seed       JSONB,
  strike_list       INTEGER[] NOT NULL DEFAULT '{}',
  last_job_id       TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  revoked_at        TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_supporter_sessions_last_seen
  ON staff_ops.supporter_sessions (last_seen_at DESC);

CREATE TABLE IF NOT EXISTS staff_ops.donor_verifications (
  verification_id   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id        UUID REFERENCES staff_ops.supporter_sessions (session_id),
  source            TEXT NOT NULL,
  amount_usd        NUMERIC(10,2),
  recurring         BOOLEAN,
  external_id       TEXT,
  metadata_json     JSONB,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_donor_verifications_session
  ON staff_ops.donor_verifications (session_id, created_at DESC);