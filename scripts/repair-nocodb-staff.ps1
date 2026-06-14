# Idempotent nocoDB staff plane repair — strip bad auto-links, verify grids load.
# Run anytime staff.rinx.win throws errors after clicking around.
param(
  [string]$NocoUrl = 'https://staff.rinx.win',
  [string]$AdminSecretId = 'nocoDB-admin-credentials',
  [string]$Region = 'us-east-1',
  [switch]$FullReprovision
)

$ErrorActionPreference = 'Stop'

function Get-NocoAuth {
  param([hashtable]$Headers, [string]$Url)
  $secretJson = aws secretsmanager get-secret-value --secret-id $AdminSecretId --region $Region --query SecretString --output text
  $secret = $secretJson | ConvertFrom-Json
  $email = ($secret.PSObject.Properties | Select-Object -First 1).Name
  $password = ($secret.PSObject.Properties | Select-Object -First 1).Value
  $body = @{ email = $email; password = $password } | ConvertTo-Json
  $signin = Invoke-RestMethod -Uri "$Url/api/v1/auth/user/signin" -Method POST -Body $body -ContentType 'application/json'
  $Headers['xc-auth'] = $signin.token
}

function Remove-BadColumns {
  param([hashtable]$Headers, [string]$Url, [object]$TableMeta)
  $removed = 0
  foreach ($c in $TableMeta.columns) {
    if ($c.uidt -in @('Links', 'LinkToAnotherRecord', 'Rollup', 'Lookup', 'Formula', 'Barcode', 'QrCode')) {
      try {
        Invoke-RestMethod -Uri "$Url/api/v2/meta/columns/$($c.id)" -Headers $Headers -Method DELETE | Out-Null
        Write-Host "  removed $($c.column_name) ($($c.uidt))"
        $removed++
      } catch {
        Write-Host "  skip $($c.column_name): meta delete failed"
      }
    }
  }
  return $removed
}

if ($FullReprovision) {
  & (Join-Path $PSScriptRoot 'apply-nocodb-staff-owner.ps1')
  & (Join-Path $PSScriptRoot 'provision-nocodb-staff-bases.ps1')
}

$headers = @{}
Get-NocoAuth -Headers $headers -Url $NocoUrl

$base = (Invoke-RestMethod -Uri "$NocoUrl/api/v2/meta/bases" -Headers $headers).list | Select-Object -First 1
if (-not $base) { throw 'No nocoDB base found — run provision-nocodb-staff-bases.ps1' }

$detail = Invoke-RestMethod -Uri "$NocoUrl/api/v2/meta/bases/$($base.id)" -Headers $headers
$src = $detail.sources | Where-Object { -not $_.is_meta } | Select-Object -First 1
if ($src -and -not $src.is_schema_readonly) {
  Invoke-RestMethod -Uri "$NocoUrl/api/v2/meta/bases/$($base.id)/sources/$($src.id)" -Headers $headers -Method PATCH `
    -Body (@{ is_schema_readonly = $true } | ConvertTo-Json) -ContentType 'application/json' | Out-Null
  Write-Host 'Locked external source read-only.'
}

$tables = (Invoke-RestMethod -Uri "$NocoUrl/api/v2/meta/bases/$($base.id)/tables" -Headers $headers).list |
  Where-Object { $_.meta.hidden -ne $true }

$failures = @()
foreach ($t in $tables) {
  Write-Host "Table $($t.table_name) ..."
  $meta = Invoke-RestMethod -Uri "$NocoUrl/api/v2/meta/tables/$($t.id)" -Headers $headers
  $null = Remove-BadColumns -Headers $headers -Url $NocoUrl -TableMeta $meta
  $meta = Invoke-RestMethod -Uri "$NocoUrl/api/v2/meta/tables/$($t.id)" -Headers $headers
  foreach ($v in $meta.views) {
    try {
      $data = Invoke-RestMethod -Uri "$NocoUrl/api/v2/tables/$($t.id)/records?limit=3&viewId=$($v.id)" -Headers $headers
      Write-Host "  OK $($v.title) ($($data.list.Count) rows)"
    } catch {
      Write-Host "  FAIL $($v.title)"
      $failures += "$($t.table_name)/$($v.title)"
    }
  }
}

if ($failures.Count) {
  Write-Host ''
  Write-Host "Still failing: $($failures -join ', ')"
  Write-Host 'Try: pwsh scripts/repair-nocodb-staff.ps1 -FullReprovision'
  exit 1
}

Write-Host ''
Write-Host 'Repair OK — all staff grids load.'