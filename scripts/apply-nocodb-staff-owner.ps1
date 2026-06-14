# Transfer staff_ops ownership to nocodb_readonly (see migrations/009_nocodb_staff_owner.sql).
param(
  [string]$Region = 'us-east-1',
  [string]$ClusterArn = 'arn:aws:rds:us-east-1:100002491542:cluster:rinx-voter-data-1',
  [string]$SecretArn = 'arn:aws:secretsmanager:us-east-1:100002491542:secret:rds-db-credentials/cluster-64T2ZW3FI4QNS6TYPEBPIV42EY/rinxvoteradmin/1780809719016-gkuyl0',
  [string]$Database = 'postgres'
)

$ErrorActionPreference = 'Stop'
$sqlPath = Join-Path (Split-Path $PSScriptRoot -Parent) 'services\targeting-api\migrations\009_nocodb_staff_owner.sql'
$sql = Get-Content -Path $sqlPath -Raw

$payload = @{
  resourceArn = $ClusterArn
  secretArn = $SecretArn
  database = $Database
  sql = $sql
} | ConvertTo-Json -Compress

$tmp = Join-Path $env:TEMP 'rinx-nocodb-owner.json'
Set-Content -Path $tmp -Value $payload -Encoding UTF8
aws rds-data execute-statement --region $Region --cli-input-json "file://$tmp" | Out-Null
Write-Host 'OK: staff_ops ownership -> nocodb_readonly'