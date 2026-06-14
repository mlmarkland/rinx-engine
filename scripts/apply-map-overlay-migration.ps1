# PR-16: Apply 010_map_overlay.sql (public overlay pointer + merge signal hook).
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
  $tmp = Join-Path $env:TEMP 'rinx-map-overlay-migration.json'
  Set-Content -Path $tmp -Value $payload -Encoding UTF8
  aws rds-data execute-statement --region $Region --cli-input-json "file://$tmp" | Out-Null
}

$statements = @(
@'
CREATE TABLE IF NOT EXISTS staff_ops.rinx_map_overlay_state (
  overlay_key    TEXT PRIMARY KEY DEFAULT 'public',
  active_job_id  TEXT REFERENCES staff_ops.rinx_targeting_jobs (job_id),
  campaign_mode  TEXT NOT NULL DEFAULT 'campaign-1-primary-2028',
  committed_at   TIMESTAMPTZ,
  committed_by   TEXT,
  cleared_at     TIMESTAMPTZ,
  metadata_json  JSONB,
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
)
'@
  "INSERT INTO staff_ops.rinx_map_overlay_state (overlay_key) VALUES ('public') ON CONFLICT (overlay_key) DO NOTHING"
@'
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
)
'@
  'CREATE INDEX IF NOT EXISTS idx_map_merge_signals_job ON staff_ops.rinx_map_merge_signals (job_id, created_at DESC)'
  'CREATE INDEX IF NOT EXISTS idx_map_merge_signals_created ON staff_ops.rinx_map_merge_signals (created_at DESC)'
  'CREATE INDEX IF NOT EXISTS idx_staff_jobs_status_review ON staff_ops.rinx_targeting_jobs (status, review_status, completed_at DESC NULLS LAST)'
  "COMMENT ON TABLE staff_ops.rinx_map_overlay_state IS 'Singleton public overlay pointer. PR-16.5 reflexive merge reads rinx_map_merge_signals.'"
  "COMMENT ON TABLE staff_ops.rinx_map_merge_signals IS 'Per-ARM ingest hook for future crowd overlay merge. PR-16 v1 writes rows; merge algorithm deferred.'"
)

Write-Host 'Applying PR-16 map overlay schema (explicit statements) ...'
foreach ($stmt in $statements) {
  Write-Host '  ->' ($stmt.Substring(0, [Math]::Min(72, $stmt.Length)).Replace("`n", ' ')) '...'
  Invoke-RdsSql ($stmt + ';')
}

Write-Host 'OK: PR-16 map overlay schema applied'