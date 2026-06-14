# RINX read-only Postgres MCP launcher — uses rinx/nocodb-readonly (staff_ops scope).
# Requires: aws login + network path to Aurora (VPC; same as staff.rinx.win nocoDB).
param()

$ErrorActionPreference = 'Stop'

$envFile = Join-Path (Split-Path (Split-Path $PSScriptRoot -Parent) -Parent) '.grok\local\mcp.env'
if (-not $env:RINX_POSTGRES_MCP_URL -and (Test-Path $envFile)) {
  Get-Content $envFile | ForEach-Object {
    if ($_ -match '^RINX_POSTGRES_MCP_URL=(.+)$') {
      $env:RINX_POSTGRES_MCP_URL = $matches[1]
    }
  }
}

function Get-PostgresMcpUrl {
  if ($env:RINX_POSTGRES_MCP_URL) {
    return $env:RINX_POSTGRES_MCP_URL.Trim()
  }

  $region = if ($env:AWS_DEFAULT_REGION) { $env:AWS_DEFAULT_REGION } else { 'us-east-1' }
  $secretId = if ($env:RINX_POSTGRES_SECRET_ID) { $env:RINX_POSTGRES_SECRET_ID } else { 'rinx/nocodb-readonly' }

  if (-not $env:AWS_ACCESS_KEY_ID) {
    aws configure export-credentials --format env-no-export 2>$null | ForEach-Object {
      if ($_ -match '^([^=]+)=(.+)$') {
        Set-Item -Path "env:$($matches[1])" -Value $matches[2].Trim('"')
      }
    }
  }

  $raw = aws secretsmanager get-secret-value --secret-id $secretId --region $region --query SecretString --output text 2>&1
  if ($LASTEXITCODE -ne 0) {
    throw "Failed to read $secretId. Run 'aws login' first. Error: $raw"
  }

  $secret = $raw | ConvertFrom-Json
  foreach ($k in @('host', 'port', 'username', 'password', 'dbname')) {
    if (-not $secret.$k) { throw "Secret $secretId missing field: $k" }
  }

  $user = [uri]::EscapeDataString([string]$secret.username)
  $pass = [uri]::EscapeDataString([string]$secret.password)
  $dbHost = [string]$secret.host
  $dbPort = [string]$secret.port
  $dbName = [string]$secret.dbname

  return "postgresql://${user}:${pass}@${dbHost}:${dbPort}/${dbName}?sslmode=require"
}

$url = Get-PostgresMcpUrl

# RDS uses Amazon CA; Node pg client may need this on some Windows setups.
$env:NODE_TLS_REJECT_UNAUTHORIZED = '0'

$npx = (Get-Command npx -ErrorAction SilentlyContinue).Source
if (-not $npx) { throw 'npx not found on PATH' }

& $npx -y @modelcontextprotocol/server-postgres $url