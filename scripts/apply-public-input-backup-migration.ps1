# PR-16 polish: Apply 011_public_input_backup.sql (restore audit + backup row).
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
  $tmp = Join-Path $env:TEMP 'rinx-public-input-backup-migration.json'
  Set-Content -Path $tmp -Value $payload -Encoding UTF8
  aws rds-data execute-statement --region $Region --cli-input-json "file://$tmp" | Out-Null
}

$statements = @(
  'ALTER TABLE staff_ops.rinx_commit_audit DROP CONSTRAINT IF EXISTS rinx_commit_audit_action_check'
  "ALTER TABLE staff_ops.rinx_commit_audit ADD CONSTRAINT rinx_commit_audit_action_check CHECK (action IN ('commit', 'clear', 'reject', 'restore'))"
  "INSERT INTO staff_ops.rinx_map_overlay_state (overlay_key) VALUES ('public_backup') ON CONFLICT (overlay_key) DO NOTHING"
  "COMMENT ON TABLE staff_ops.rinx_map_overlay_state IS 'Singleton public overlay (overlay_key=public) + latest backup snapshot (overlay_key=public_backup).'"
)

Write-Host 'Applying PR-16 public input backup migration (011) ...'
foreach ($stmt in $statements) {
  Write-Host '  ->' ($stmt.Substring(0, [Math]::Min(72, $stmt.Length)).Replace('`n', ' ')) '...'
  Invoke-RdsSql ($stmt + ';')
}

Write-Host 'OK: migration 011 applied'