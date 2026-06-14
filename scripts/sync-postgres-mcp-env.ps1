# Fetch rinx/nocodb-readonly and write RINX_POSTGRES_MCP_URL to .grok/local/mcp.env (gitignored).
# Run after: aws login
param(
  [string]$Region = 'us-east-1',
  [string]$SecretId = 'rinx/nocodb-readonly',
  [switch]$PrintOnly
)

$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$localDir = Join-Path $root '.grok\local'
$envFile = Join-Path $localDir 'mcp.env'

if (-not $env:AWS_ACCESS_KEY_ID) {
  aws configure export-credentials --format env-no-export 2>$null | ForEach-Object {
    if ($_ -match '^([^=]+)=(.+)$') {
      Set-Item -Path "env:$($matches[1])" -Value $matches[2].Trim('"')
    }
  }
}

$raw = aws secretsmanager get-secret-value --secret-id $SecretId --region $Region --query SecretString --output text
if ($LASTEXITCODE -ne 0) { throw "aws secretsmanager failed for $SecretId — run 'aws login'" }

$secret = $raw | ConvertFrom-Json
$user = [uri]::EscapeDataString([string]$secret.username)
$pass = [uri]::EscapeDataString([string]$secret.password)
$url = "postgresql://${user}:${pass}@$($secret.host):$($secret.port)/$($secret.dbname)?sslmode=require"

if ($PrintOnly) {
  Write-Host "host=$($secret.host) user=$($secret.username) db=$($secret.dbname)"
  Write-Host "RINX_POSTGRES_MCP_URL=(redacted, length $($url.Length))"
  exit 0
}

New-Item -ItemType Directory -Force -Path $localDir | Out-Null
Set-Content -Path $envFile -Value "RINX_POSTGRES_MCP_URL=$url" -Encoding UTF8 -NoNewline
Write-Host "Wrote $envFile (gitignored). Restart Grok session or run: grok mcp doctor rinx-postgres"