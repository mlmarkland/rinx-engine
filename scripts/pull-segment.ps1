# PR-20a: CLI segment pull against api.rinx.win
param(
  [string]$Api = 'https://api.rinx.win',
  [string]$Cd = '03',
  [string]$County = '',
  [string]$Party = 'REP,UNA',
  [string]$RequestedBy = $env:USERNAME,
  [int]$MaxRows = 5000,
  [switch]$PreviewOnly
)

$ErrorActionPreference = 'Stop'

function Get-StaffKey {
  if ($env:RINX_STAFF_API_KEY) { return $env:RINX_STAFF_API_KEY.Trim() }
  $raw = aws secretsmanager get-secret-value --secret-id rinx/staff-api-key --region us-east-1 --query SecretString --output text 2>$null
  if ($LASTEXITCODE -eq 0 -and $raw) {
    $j = $raw | ConvertFrom-Json
    if ($j.apiKey) { return $j.apiKey }
  }
  throw 'Set RINX_STAFF_API_KEY or ensure rinx/staff-api-key in Secrets Manager'
}

$filter = @{
  version = 1
  state = 'NC'
  geography = @{ congressionalDistricts = @($Cd) }
  registration = @{
    status = @('A')
    party = @($Party -split ',' | ForEach-Object { $_.Trim() } | Where-Object { $_ })
  }
  elections = @{ all = @(); any = @(); none = @() }
  output = @{ columnSet = 'walk_list'; maxRows = $MaxRows }
}
if ($County) {
  $filter.geography.counties = @($County.ToUpper())
}

$headers = @{
  'Content-Type' = 'application/json'
  'X-RINX-STAFF-KEY' = Get-StaffKey
}
$body = @{ filter = $filter; requestedBy = $RequestedBy; role = 'studio' } | ConvertTo-Json -Depth 10 -Compress

if ($PreviewOnly) {
  $res = Invoke-RestMethod -Uri "$Api/v1/staff/segments/preview" -Method POST -Headers $headers -Body $body
  $res | ConvertTo-Json -Depth 6
  exit 0
}

$pull = Invoke-RestMethod -Uri "$Api/v1/staff/segments/pull" -Method POST -Headers $headers -Body $body
$pull | ConvertTo-Json -Depth 6
Write-Host "Export: $Api/v1/staff/segments/$($pull.exportId)"