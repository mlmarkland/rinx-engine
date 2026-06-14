# Task 12 — Apply 015_supporter_sessions.sql (supporter session v0).
param(
  [string]$Region = 'us-east-1',
  [string]$ClusterArn = 'arn:aws:rds:us-east-1:100002491542:cluster:rinx-voter-data-1',
  [string]$SecretArn = 'arn:aws:secretsmanager:us-east-1:100002491542:secret:rds-db-credentials/cluster-64T2ZW3FI4QNS6TYPEBPIV42EY/rinxvoteradmin/1780809719016-gkuyl0',
  [string]$Database = 'postgres'
)

$ErrorActionPreference = 'Stop'

if (-not $env:AWS_ACCESS_KEY_ID) {
  aws configure export-credentials --format env-no-export | ForEach-Object {
    if ($_ -match '^([^=]+)=(.+)$') {
      Set-Item -Path "env:$($matches[1])" -Value $matches[2].Trim('"')
    }
  }
}

function Invoke-RdsSql([string]$Sql) {
  $payload = @{
    resourceArn = $ClusterArn
    secretArn = $SecretArn
    database = $Database
    sql = $Sql
  } | ConvertTo-Json -Compress
  $tmp = Join-Path $env:TEMP 'rinx-supporter-sessions-migration.json'
  Set-Content -Path $tmp -Value $payload -Encoding UTF8
  aws rds-data execute-statement --region $Region --cli-input-json "file://$tmp" | Out-Null
}

$statements = @(
@'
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
)
'@
  'CREATE INDEX IF NOT EXISTS idx_supporter_sessions_last_seen ON staff_ops.supporter_sessions (last_seen_at DESC)'
@'
CREATE TABLE IF NOT EXISTS staff_ops.donor_verifications (
  verification_id   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id        UUID REFERENCES staff_ops.supporter_sessions (session_id),
  source            TEXT NOT NULL,
  amount_usd        NUMERIC(10,2),
  recurring         BOOLEAN,
  external_id       TEXT,
  metadata_json     JSONB,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
)
'@
  'CREATE INDEX IF NOT EXISTS idx_donor_verifications_session ON staff_ops.donor_verifications (session_id, created_at DESC)'
)

Write-Host 'Applying Task 12 supporter session schema ...'
foreach ($stmt in $statements) {
  Write-Host '  ->' ($stmt.Substring(0, [Math]::Min(72, $stmt.Length)).Replace("`n", ' ')) '...'
  Invoke-RdsSql ($stmt + ';')
}

Write-Host 'OK: supporter session schema applied'