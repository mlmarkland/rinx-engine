# PR-22a: Set temporary ops.rinx.win password gate secrets on Cloudflare Pages.
# Password = suffix of rinx/staff-end-user-vault secret name (after "rinx/").
param(
  [string]$ProjectName = 'rinx-ops-main',
  [string]$VaultSecretName = 'rinx/staff-end-user-vault',
  [string]$GatePassword = '',
  [string]$GateSecret = '',
  [string]$Environment = 'production',
  [switch]$WhatIf
)

$ErrorActionPreference = 'Stop'
$Root = Split-Path $PSScriptRoot -Parent

if (-not $env:CLOUDFLARE_API_TOKEN) {
  $cfRaw = aws secretsmanager get-secret-value --secret-id grok-rinx-cloudflare-admin-api --region us-east-1 --query SecretString --output text 2>$null
  if ($cfRaw) {
    $cf = $cfRaw | ConvertFrom-Json
    $token = $cf.apiToken ?? $cf.'grok-rinx-cloudflare-admin-api'
    if ($token) { $env:CLOUDFLARE_API_TOKEN = [string]$token }
    if ($cf.accountId -or $cf.accountID) { $env:CLOUDFLARE_ACCOUNT_ID = [string]($cf.accountId ?? $cf.accountID) }
  }
}

if (-not $GatePassword) {
  if ($VaultSecretName -notmatch '^rinx/(.+)$') {
    throw "VaultSecretName must start with rinx/ (got: $VaultSecretName)"
  }
  $GatePassword = $Matches[1]
}

if (-not $GateSecret) {
  $GateSecret = [Convert]::ToBase64String((1..32 | ForEach-Object { Get-Random -Maximum 256 }))
}

Write-Host "Ops gate password source: $VaultSecretName -> gate suffix (not secret value)"
Write-Host "Project: $ProjectName · environment: $Environment"
if ($WhatIf) {
  Write-Host "WhatIf: would set RINX_OPS_GATE_PASSWORD and RINX_OPS_GATE_SECRET"
  exit 0
}

function Set-PagesSecret([string]$Name, [string]$Value) {
  Write-Host "Setting $Name ..."
  $Value | npx wrangler@latest pages secret put $Name `
    --project-name $ProjectName `
    --env $Environment
  if ($LASTEXITCODE -ne 0) { throw "wrangler secret put failed for $Name" }
}

Set-PagesSecret 'RINX_OPS_GATE_PASSWORD' $GatePassword
Set-PagesSecret 'RINX_OPS_GATE_SECRET' $GateSecret

Write-Host 'OK: ops gate secrets configured. Redeploy ops studio: node scripts/build-ops-studio.mjs && node scripts/deploy-cloudflare.mjs --ops'