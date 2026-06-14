# PR-21b: Apply 013_geo_presets_coi.sql (Tier A presets + Tier B COI suggestions).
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
  $tmp = Join-Path $env:TEMP 'rinx-geo-presets-migration.json'
  Set-Content -Path $tmp -Value $payload -Encoding UTF8
  aws rds-data execute-statement --region $Region --cli-input-json "file://$tmp" | Out-Null
}

$statements = @(
@'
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
)
'@
  'CREATE INDEX IF NOT EXISTS idx_geo_presets_state ON staff_ops.geo_presets (state_code, promoted_at DESC)'
@'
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
)
'@
  'CREATE INDEX IF NOT EXISTS idx_coi_suggestions_state_status ON staff_ops.coi_tier_b_suggestions (state_code, status, created_at DESC)'
  "COMMENT ON TABLE staff_ops.geo_presets IS 'Tier A staff-curated geography COI presets (PR-21b).'"
  "COMMENT ON TABLE staff_ops.coi_tier_b_suggestions IS 'Tier B algorithmic COI suggestions — never auto-applied.'"
)

Write-Host 'Applying PR-21b geo presets + COI Tier B schema ...'
foreach ($stmt in $statements) {
  Write-Host '  ->' ($stmt.Substring(0, [Math]::Min(72, $stmt.Length)).Replace("`n", ' ')) '...'
  Invoke-RdsSql ($stmt + ';')
}
Write-Host 'OK: staff_ops.geo_presets + coi_tier_b_suggestions schema applied'