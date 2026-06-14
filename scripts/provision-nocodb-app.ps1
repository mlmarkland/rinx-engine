# PR-14: Create nocodb_app Aurora user + rinx/nocodb-app secret for nocoDB metadata (NC_DB).
param(
  [string]$Region = 'us-east-1',
  [string]$ClusterArn = 'arn:aws:rds:us-east-1:100002491542:cluster:rinx-voter-data-1',
  [string]$AdminSecretArn = 'arn:aws:secretsmanager:us-east-1:100002491542:secret:rds-db-credentials/cluster-64T2ZW3FI4QNS6TYPEBPIV42EY/rinxvoteradmin/1780809719016-gkuyl0',
  [string]$Database = 'postgres',
  [string]$ReadonlySecretId = 'rinx/nocodb-readonly',
  [string]$AppSecretId = 'rinx/nocodb-app',
  [string]$AppUser = 'nocodb_app'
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
    secretArn   = $AdminSecretArn
    database    = $Database
    sql         = $Sql
  } | ConvertTo-Json -Compress
  $tmp = Join-Path $env:TEMP 'rinx-rds-sql.json'
  Set-Content -Path $tmp -Value $payload -Encoding UTF8
  aws rds-data execute-statement --region $Region --cli-input-json "file://$tmp" | Out-Null
}

$readonly = aws secretsmanager get-secret-value --secret-id $ReadonlySecretId --region $Region --query 'SecretString' --output text | ConvertFrom-Json
$dbHost = $readonly.host
if (-not $dbHost) { throw "Could not read host from $ReadonlySecretId" }

$password = -join ((48..57) + (65..90) + (97..122) | Get-Random -Count 32 | ForEach-Object { [char]$_ })
$escaped = $password -replace "'", "''"

Write-Host "Ensuring Aurora role $AppUser exists ..."
$createRole = @"
DO `$`$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '$AppUser') THEN
    CREATE ROLE $AppUser WITH LOGIN PASSWORD '$escaped';
  ELSE
    ALTER ROLE $AppUser WITH LOGIN PASSWORD '$escaped';
  END IF;
END
`$`$;
"@
Invoke-RdsSql $createRole

$grants = @(
  "GRANT CONNECT ON DATABASE postgres TO `"$AppUser`""
  "GRANT USAGE, CREATE ON SCHEMA public TO `"$AppUser`""
  "GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO `"$AppUser`""
  "GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO `"$AppUser`""
  "ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO `"$AppUser`""
  "ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO `"$AppUser`""
)
foreach ($g in $grants) {
  Write-Host "  -> $g"
  Invoke-RdsSql ($g + ';')
}

$secretJson = @{
  port     = 5432
  host     = $dbHost
  username = $AppUser
  dbname   = $Database
  password = $password
  engine   = 'aurora-postgresql'
} | ConvertTo-Json -Compress

$existing = aws secretsmanager describe-secret --secret-id $AppSecretId --region $Region 2>$null
if ($LASTEXITCODE -eq 0) {
  Write-Host "Updating Secrets Manager secret $AppSecretId ..."
  aws secretsmanager put-secret-value --secret-id $AppSecretId --region $Region --secret-string $secretJson | Out-Null
} else {
  Write-Host "Creating Secrets Manager secret $AppSecretId ..."
  aws secretsmanager create-secret `
    --name $AppSecretId `
    --description 'nocodb_app Aurora credentials (nocoDB metadata DDL on public)' `
    --region $Region `
    --secret-string $secretJson | Out-Null
}

Write-Host "OK: $AppUser provisioned; NC_DB should use secret $AppSecretId"
Write-Host "Staff data bases still use $ReadonlySecretId (readonly + bounded UPDATE)."