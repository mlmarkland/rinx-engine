# Bulk-reject unreviewed ARM jobs (break-glass ops).
param(
  [string]$Note = 'Bulk-reject dev/test ARM artifacts (eng script)'
)

$ErrorActionPreference = 'Stop'
$env:STAFF_KEY = (
  aws secretsmanager get-secret-value `
    --secret-id rinx/staff-api-key `
    --region us-east-1 `
    --query SecretString `
    --output text | ConvertFrom-Json
).apiKey

Set-Location (Join-Path $PSScriptRoot '..')
node scripts/bulk-reject-queue.mjs --note $Note