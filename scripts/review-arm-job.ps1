# Mark an ARM job reviewed/rejected via validated API (preferred over raw nocoDB string edits).
param(
  [Parameter(Mandatory = $true)]
  [string]$JobId,
  [Parameter(Mandatory = $true)]
  [string]$ReviewedBy,
  [ValidateSet('reviewed', 'rejected')]
  [string]$ReviewStatus = 'reviewed',
  [string]$ReviewNote = '',
  [string]$ApiBase = 'https://api.rinx.win',
  [string]$StaffKey = $env:RINX_STAFF_API_KEY,
  [string]$StaffKeySecretId = 'rinx/staff-api-key',
  [string]$StaffVaultSecretId = 'rinx/staff-end-user-vault',
  [string]$Region = 'us-east-1'
)

$ErrorActionPreference = 'Stop'

function Resolve-StaffApiKey {
  param([string]$DirectSecretId, [string]$VaultSecretId)
  $sm = aws secretsmanager get-secret-value --secret-id $DirectSecretId --region $Region --query SecretString --output text 2>$null
  if ($sm) {
    $parsed = $sm | ConvertFrom-Json
    if ($parsed.apiKey) { return [string]$parsed.apiKey }
    return [string]$sm
  }
  $vault = aws secretsmanager get-secret-value --secret-id $VaultSecretId --region $Region --query SecretString --output text 2>$null
  if ($vault) {
    $doc = $vault | ConvertFrom-Json
    $entry = $doc.entries | Where-Object { $_.id -eq 'staff_api_key' } | Select-Object -First 1
    if ($entry -and $entry.value) { return [string]$entry.value }
  }
  return $null
}

if (-not $StaffKey) {
  try { $StaffKey = Resolve-StaffApiKey -DirectSecretId $StaffKeySecretId -VaultSecretId $StaffVaultSecretId } catch { }
}
if (-not $StaffKey) {
  throw 'Set RINX_STAFF_API_KEY, pass -StaffKey, or ensure rinx/staff-api-key or rinx/staff-end-user-vault exists in Secrets Manager'
}

$body = @{
  reviewedBy   = $ReviewedBy
  reviewStatus = $ReviewStatus
} | ConvertTo-Json -Compress
if ($ReviewNote) { $body = (@{ reviewedBy = $ReviewedBy; reviewStatus = $ReviewStatus; reviewNote = $ReviewNote } | ConvertTo-Json -Compress) }

$resp = Invoke-RestMethod `
  -Method Patch `
  -Uri "$ApiBase/v1/staff/jobs/$JobId/review" `
  -Headers @{ 'X-RINX-STAFF-KEY' = $StaffKey; 'Content-Type' = 'application/json' } `
  -Body $body

Write-Host "OK: $($resp.jobId) -> $($resp.reviewStatus)"