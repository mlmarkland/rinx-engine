# PR-14: Apply staff_ops schema migration + grant nocoDB user bounded access.
param(
  [string]$Region = 'us-east-1',
  [string]$ClusterArn = 'arn:aws:rds:us-east-1:100002491542:cluster:rinx-voter-data-1',
  [string]$SecretArn = 'arn:aws:secretsmanager:us-east-1:100002491542:secret:rds-db-credentials/cluster-64T2ZW3FI4QNS6TYPEBPIV42EY/rinxvoteradmin/1780809719016-gkuyl0',
  [string]$Database = 'postgres',
  [string]$NocodbSecretId = 'rinx/nocodb-readonly'
)

$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$migration = Join-Path $root 'services\targeting-api\migrations\004_staff_ops.sql'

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
  $tmp = Join-Path $env:TEMP 'rinx-rds-sql.json'
  Set-Content -Path $tmp -Value $payload -Encoding UTF8
  aws rds-data execute-statement --region $Region --cli-input-json "file://$tmp" | Out-Null
}

function Split-RdsStatements([string]$Sql) {
  $clean = ($Sql -replace '(?m)^\s*BEGIN\s*;\s*$', '') -replace '(?m)^\s*COMMIT\s*;\s*$', ''
  $parts = [regex]::Split($clean, ';\s*(?=\r?\n|$)')
  return $parts | ForEach-Object { $_.Trim() } | Where-Object { $_ -and $_ -notmatch '^\s*--' }
}

Write-Host "Ensuring staff_ops schema exists ..."
Invoke-RdsSql 'CREATE SCHEMA IF NOT EXISTS staff_ops;'

Write-Host "Applying 004_staff_ops.sql (statement-by-statement) ..."
foreach ($stmt in (Split-RdsStatements (Get-Content $migration -Raw))) {
  if ($stmt -match '(?i)^CREATE\s+SCHEMA') { continue }
  Write-Host '  ->' ($stmt.Substring(0, [Math]::Min(72, $stmt.Length)).Replace("`n", ' ')) '...'
  Invoke-RdsSql ($stmt + ';')
}

Write-Host "Applying 006_staff_review_enum.sql ..."
& (Join-Path $PSScriptRoot 'apply-staff-review-enum.ps1') -Region $Region -ClusterArn $ClusterArn -SecretArn $SecretArn -Database $Database

$nocodbUser = (aws secretsmanager get-secret-value --secret-id $NocodbSecretId --region $Region --query 'SecretString' --output text | ConvertFrom-Json).username
if (-not $nocodbUser) { throw "Could not read username from $NocodbSecretId" }

Write-Host "Hardening $nocodbUser — staff_ops only (revoke public voter access) ..."
$grants = @(
  "REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM `"$nocodbUser`""
  "REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM `"$nocodbUser`""
  "ALTER ROLE `"$nocodbUser`" SET search_path TO staff_ops"
  "GRANT USAGE ON SCHEMA staff_ops TO `"$nocodbUser`""
  "GRANT USAGE ON SCHEMA public TO `"$nocodbUser`""
  "GRANT SELECT ON public.rinx_ingest_runs TO `"$nocodbUser`""
  "GRANT SELECT ON staff_ops.rinx_commit_audit TO `"$nocodbUser`""
  "GRANT SELECT ON staff_ops.v_ingest_runs TO `"$nocodbUser`""
  "GRANT SELECT ON staff_ops.v_arm_jobs TO `"$nocodbUser`""
  "GRANT SELECT ON staff_ops.v_commit_audit TO `"$nocodbUser`""
  "GRANT SELECT ON staff_ops.v_ingest_latest TO `"$nocodbUser`""
  "REVOKE ALL PRIVILEGES ON staff_ops.v_nc_registration_by_cd FROM `"$nocodbUser`""
  "REVOKE ALL PRIVILEGES ON staff_ops.v_nc_history_stats FROM `"$nocodbUser`""
  "REVOKE ALL PRIVILEGES ON staff_ops.v_arm_jobs FROM `"$nocodbUser`""
  "GRANT SELECT, UPDATE (review_status, reviewed_at, reviewed_by, review_note) ON staff_ops.rinx_targeting_jobs TO `"$nocodbUser`""
  "GRANT SELECT ON staff_ops.rinx_targeting_jobs TO `"$nocodbUser`""
  "GRANT SELECT ON staff_ops.rinx_segment_exports TO `"$nocodbUser`""
  "GRANT SELECT ON staff_ops.v_segment_queue TO `"$nocodbUser`""
)
foreach ($g in $grants) { Invoke-RdsSql ($g + ';') }

Write-Host "Applying segment export queue schema (008) ..."
& (Join-Path $PSScriptRoot 'apply-segment-exports-migration.ps1') -Region $Region -ClusterArn $ClusterArn -SecretArn $SecretArn -Database $Database -NocodbSecretId $NocodbSecretId

Write-Host "OK: staff_ops migration applied and grants set for $nocodbUser"