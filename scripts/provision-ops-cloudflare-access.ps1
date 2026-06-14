# PR-22b: Provision Cloudflare Access for ops.rinx.win (self-hosted app + allow policy).
param(
  [string]$ConfigPath = '',
  [string]$Region = 'us-east-1',
  [string]$CfSecretId = 'grok-rinx-cloudflare-admin-api',
  [switch]$WhatIf
)

$ErrorActionPreference = 'Stop'
$Root = Split-Path $PSScriptRoot -Parent
if (-not $ConfigPath) { $ConfigPath = Join-Path $Root 'infra\ops-access-config.json' }
if (-not (Test-Path $ConfigPath)) { throw "Missing config: $ConfigPath" }

$config = Get-Content $ConfigPath -Raw | ConvertFrom-Json

if (-not $env:AWS_ACCESS_KEY_ID) {
  aws configure export-credentials --format env-no-export | ForEach-Object {
    if ($_ -match '^([^=]+)=(.+)$') {
      Set-Item -Path "env:$($matches[1])" -Value $matches[2].Trim('"')
    }
  }
}

$cfRaw = aws secretsmanager get-secret-value --secret-id $CfSecretId --region $Region --query SecretString --output text
$cf = $cfRaw | ConvertFrom-Json
$token = [string]($cf.apiToken ?? $cf.'grok-rinx-cloudflare-admin-api')
$accountId = [string]($cf.accountId ?? $cf.accountID).Trim()
if (-not $token -or -not $accountId) { throw 'Cloudflare token/account missing in SM secret' }

$headers = @{
  Authorization = "Bearer $token"
  'Content-Type' = 'application/json'
}

function Invoke-CfApi {
  param([string]$Method, [string]$Url, [object]$Body = $null)
  $params = @{ Uri = $Url; Method = $Method; Headers = $headers }
  if ($null -ne $Body) { $params.Body = ($Body | ConvertTo-Json -Depth 12 -Compress) }
  return Invoke-RestMethod @params
}

function Test-AccessEnabled {
  try {
    $null = Invoke-CfApi -Method GET -Url "https://api.cloudflare.com/client/v4/accounts/$accountId/access/apps"
    return $true
  } catch {
    $msg = $_.ErrorDetails.Message
    if ($msg -match 'not_enabled') { return $false }
    throw
  }
}

function Get-ZoneId([string]$Name) {
  $res = Invoke-CfApi -Method GET -Url "https://api.cloudflare.com/client/v4/zones?name=$Name"
  if (-not $res.result -or $res.result.Count -lt 1) { throw "Zone not found: $Name" }
  return $res.result[0].id
}

if (-not (Test-AccessEnabled)) {
  Write-Host @'

Cloudflare Access is NOT enabled on this account yet (one-time Zero Trust onboarding).

Manual step (principal, ~2 min):
  1. Open https://dash.cloudflare.com/ → Zero Trust (or https://one.dash.cloudflare.com)
  2. Create / finish Zero Trust organization (team name e.g. "rinx")
  3. Select Zero Trust Free plan if prompted
  4. Zero Trust → Access → Applications — confirm the UI loads

Then re-run:
  pwsh scripts/provision-ops-cloudflare-access.ps1

API token must include: Account → Access: Apps and Policies → Edit
'@
  exit 2
}

$includes = @()
foreach ($domain in @($config.emailDomains)) {
  if ($domain) { $includes += @{ email_domain = @{ domain = [string]$domain } } }
}
foreach ($email in @($config.allowEmails)) {
  if ($email) { $includes += @{ email = @{ email = [string]$email } } }
}
if ($includes.Count -lt 1) { throw 'Config must include at least one emailDomains or allowEmails entry' }

$appBody = @{
  name = [string]$config.applicationName
  domain = [string]$config.hostname
  type = 'self_hosted'
  session_duration = [string]$config.sessionDuration
  policies = @(
    @{
      name = 'RINX ops staff and contractors'
      decision = 'allow'
      precedence = 1
      include = $includes
    }
  )
}

Write-Host "Access enabled. Provisioning app for $($config.hostname) ..."
if ($WhatIf) {
  Write-Host ($appBody | ConvertTo-Json -Depth 8)
  exit 0
}

$existing = Invoke-CfApi -Method GET -Url "https://api.cloudflare.com/client/v4/accounts/$accountId/access/apps"
$match = $existing.result | Where-Object { $_.domain -eq $config.hostname -or $_.name -eq $config.applicationName } | Select-Object -First 1

if ($match) {
  Write-Host "Updating existing app $($match.id) ..."
  $res = Invoke-CfApi -Method PUT -Url "https://api.cloudflare.com/client/v4/accounts/$accountId/access/apps/$($match.id)" -Body $appBody
} else {
  Write-Host 'Creating new Access app ...'
  $res = Invoke-CfApi -Method POST -Url "https://api.cloudflare.com/client/v4/accounts/$accountId/access/apps" -Body $appBody
}

$appId = $res.result.id
Write-Host "OK: Access app id=$appId domain=$($res.result.domain)"

Write-Host ''
Write-Host 'Next (after you verify email login at ops.rinx.win):'
Write-Host '  pwsh scripts/remove-ops-gate-secrets.ps1'
Write-Host '  node scripts/build-ops-studio.mjs && node scripts/deploy-cloudflare.mjs --ops'