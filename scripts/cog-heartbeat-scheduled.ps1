# Daily COG heartbeat — fetches staff key from Secrets Manager, calls API.
param(
  [string]$Region = 'us-east-1',
  [string]$StaffSecretId = 'rinx/staff-api-key',
  [string]$ApiUrl = 'https://api.rinx.win'
)

$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$LogDir = Join-Path $Root 'infra\cog-trace'
New-Item -ItemType Directory -Force -Path $LogDir | Out-Null
$LogFile = Join-Path $LogDir 'heartbeat.log'

function Write-Log([string]$Msg) {
  $line = "$(Get-Date -Format 'yyyy-MM-ddTHH:mm:ssK') $Msg"
  Add-Content -Path $LogFile -Value $line
  Write-Host $line
}

try {
  if (-not $env:AWS_ACCESS_KEY_ID) {
    aws configure export-credentials --format env-no-export | ForEach-Object {
      if ($_ -match '^([^=]+)=(.+)$') {
        Set-Item -Path "env:$($matches[1])" -Value $matches[2].Trim('"')
      }
    }
  }
  $raw = aws secretsmanager get-secret-value --secret-id $StaffSecretId --region $Region --query SecretString --output text
  $key = ($raw | ConvertFrom-Json).apiKey
  if (-not $key) { throw 'staff-api-key missing apiKey field' }
  $env:RINX_STAFF_API_KEY = $key
  $env:RINX_API_URL = $ApiUrl
  Push-Location $Root
  node scripts/cog-heartbeat.mjs
  if ($LASTEXITCODE -ne 0) { throw "cog-heartbeat.mjs exit $LASTEXITCODE" }
  Write-Log 'heartbeat ok'
} catch {
  Write-Log "heartbeat failed: $($_.Exception.Message)"
  exit 1
} finally {
  Pop-Location
}