# PR-21b: Apply 012_county_pres_results.sql (reference county Trump pres results).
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
  $tmp = Join-Path $env:TEMP 'rinx-county-pres-migration.json'
  Set-Content -Path $tmp -Value $payload -Encoding UTF8
  aws rds-data execute-statement --region $Region --cli-input-json "file://$tmp" | Out-Null
}

$statements = @(
  'CREATE SCHEMA IF NOT EXISTS reference'
@'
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
)
'@
  'CREATE INDEX IF NOT EXISTS idx_county_pres_state_year ON reference.county_pres_results (state_code, election_year)'
@'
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
)
'@
  "COMMENT ON TABLE reference.county_pres_results IS 'County Trump general results for Tier B COI (PR-21b). 2020+2024 only; not ARM overlay.'"
  "COMMENT ON TABLE reference.county_pres_ingest_runs IS 'Audit trail for county pres reference ingest (MEDSL + Wikipedia adjudication).'"
)

Write-Host 'Applying PR-21b county pres reference schema ...'
foreach ($stmt in $statements) {
  Write-Host '  ->' ($stmt.Substring(0, [Math]::Min(72, $stmt.Length)).Replace("`n", ' ')) '...'
  Invoke-RdsSql ($stmt + ';')
}
Write-Host 'OK: reference.county_pres_results schema applied'