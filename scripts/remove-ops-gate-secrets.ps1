# PR-22h: Remove temporary ops password gate secrets from Cloudflare Pages.
param(
  [string]$ProjectName = 'rinx-ops-main',
  [string]$Environment = 'production'
)

$ErrorActionPreference = 'Stop'

if (-not $env:CLOUDFLARE_API_TOKEN) {
  $cfRaw = aws secretsmanager get-secret-value --secret-id grok-rinx-cloudflare-admin-api --region us-east-1 --query SecretString --output text 2>$null
  if ($cfRaw) {
    $cf = $cfRaw | ConvertFrom-Json
    $token = $cf.apiToken ?? $cf.'grok-rinx-cloudflare-admin-api'
    if ($token) { $env:CLOUDFLARE_API_TOKEN = [string]$token }
    if ($cf.accountId -or $cf.accountID) { $env:CLOUDFLARE_ACCOUNT_ID = [string]($cf.accountId ?? $cf.accountID) }
  }
}

foreach ($name in @('RINX_OPS_GATE_PASSWORD', 'RINX_OPS_GATE_SECRET')) {
  Write-Host "Deleting Pages secret $name ..."
  npx wrangler@latest pages secret delete $name --project-name $ProjectName --env $Environment
  if ($LASTEXITCODE -ne 0) { throw "Failed to delete $name" }
}

Write-Host 'OK: temp gate secrets removed. Redeploy ops studio to pick up worker changes.'