# Apply 008_segment_exports.sql (PR-20a segment pull queue schema).
param(
  [string]$Region = 'us-east-1',
  [string]$ClusterArn = 'arn:aws:rds:us-east-1:100002491542:cluster:rinx-voter-data-1',
  [string]$SecretArn = 'arn:aws:secretsmanager:us-east-1:100002491542:secret:rds-db-credentials/cluster-64T2ZW3FI4QNS6TYPEBPIV42EY/rinxvoteradmin/1780809719016-gkuyl0',
  [string]$Database = 'postgres',
  [string]$NocodbSecretId = 'rinx/nocodb-readonly'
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
  $tmp = Join-Path $env:TEMP 'rinx-rds-segment.json'
  Set-Content -Path $tmp -Value $payload -Encoding UTF8
  aws rds-data execute-statement --region $Region --cli-input-json "file://$tmp" | Out-Null
}

$statements = @(
@'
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
)
'@
@'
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
)
'@
  'CREATE INDEX IF NOT EXISTS idx_segment_exports_status ON staff_ops.rinx_segment_exports (status, created_at DESC)'
  'CREATE INDEX IF NOT EXISTS idx_segment_exports_requester ON staff_ops.rinx_segment_exports (requested_by, created_at DESC)'
@'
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
'@
)

Write-Host 'Applying segment export queue schema ...'
foreach ($stmt in $statements) {
  Write-Host '  ->' ($stmt.Substring(0, [Math]::Min(72, $stmt.Length)).Replace("`n", ' ')) '...'
  Invoke-RdsSql ($stmt.Trim() + ';')
}

$nocodbUser = (aws secretsmanager get-secret-value --secret-id $NocodbSecretId --region $Region --query 'SecretString' --output text | ConvertFrom-Json).username
foreach ($g in @(
  "GRANT SELECT ON staff_ops.rinx_segment_exports TO `"$nocodbUser`""
  "GRANT SELECT ON staff_ops.v_segment_queue TO `"$nocodbUser`""
)) {
  Invoke-RdsSql ($g + ';')
}

Write-Host "OK: segment export queue ready for $nocodbUser"