# PR-20d: Add last_preview_count to rinx_segment_definitions.
param(
  [string]$Region = 'us-east-1',
  [string]$ClusterArn = 'arn:aws:rds:us-east-1:100002491542:cluster:rinx-voter-data-1',
  [string]$SecretArn = 'arn:aws:secretsmanager:us-east-1:100002491542:secret:rds-db-credentials/cluster-64T2ZW3FI4QNS6TYPEBPIV42EY/rinxvoteradmin/1780809719016-gkuyl0',
  [string]$Database = 'postgres'
)

$ErrorActionPreference = 'Stop'
$Root = Split-Path $PSScriptRoot -Parent
$SqlPath = Join-Path $Root 'services\targeting-api\migrations\014_segment_definitions_preview.sql'

if (-not $env:AWS_ACCESS_KEY_ID) {
  aws configure export-credentials --format env-no-export | ForEach-Object {
    if ($_ -match '^([^=]+)=(.+)$') {
      Set-Item -Path "env:$($matches[1])" -Value $matches[2].Trim('"')
    }
  }
}

$sql = Get-Content $SqlPath -Raw
$payload = @{
  resourceArn = $ClusterArn
  secretArn = $SecretArn
  database = $Database
  sql = $sql
} | ConvertTo-Json -Compress
$tmp = Join-Path $env:TEMP 'rinx-rds-segment-defs.json'
Set-Content -Path $tmp -Value $payload -Encoding UTF8
aws rds-data execute-statement --region $Region --cli-input-json "file://$tmp" | Out-Null
Write-Host 'OK: 014_segment_definitions_preview applied'