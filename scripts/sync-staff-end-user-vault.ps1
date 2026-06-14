# Maintain rinx/staff-end-user-vault — single AWS bundle for staff+ end-user credentials.
# Machine/infra secrets (Aurora admin, nocodb-app, ECS env) stay in their own SM secrets.
# PR-21 will export this vault to 1Password Business.
param(
  [string]$Region = 'us-east-1',
  [string]$VaultSecretId = 'rinx/staff-end-user-vault',
  [string]$NocodbAdminSecretId = 'nocoDB-admin-credentials',
  [string]$StaffApiKeySecretId = 'rinx/staff-api-key',
  [string]$NocodbReadonlySecretId = 'rinx/nocodb-readonly',
  [switch]$WhatIf
)

$ErrorActionPreference = 'Stop'

if (-not $env:AWS_ACCESS_KEY_ID) {
  aws configure export-credentials --format env-no-export | ForEach-Object {
    if ($_ -match '^([^=]+)=(.+)$') {
      Set-Item -Path "env:$($matches[1])" -Value $matches[2].Trim('"')
    }
  }
}

function Get-SmJson {
  param([string]$SecretId)
  $raw = aws secretsmanager get-secret-value --secret-id $SecretId --region $Region --query SecretString --output text 2>$null
  if ($LASTEXITCODE -ne 0 -or -not $raw) { return $null }
  try { return $raw | ConvertFrom-Json } catch { return $raw }
}

function Get-NocodbAdminLogin {
  $secret = Get-SmJson -SecretId $NocodbAdminSecretId
  if (-not $secret) { return $null }
  $prop = $secret.PSObject.Properties | Select-Object -First 1
  if (-not $prop) { return $null }
  return @{ username = $prop.Name; password = [string]$prop.Value }
}

function Get-ExistingVault {
  $raw = aws secretsmanager get-secret-value --secret-id $VaultSecretId --region $Region --query SecretString --output text 2>$null
  if ($LASTEXITCODE -ne 0 -or -not $raw) { return $null }
  return $raw | ConvertFrom-Json
}

function New-StaffVaultDocument {
  $now = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')
  $entries = [System.Collections.Generic.List[object]]::new()

  $admin = Get-NocodbAdminLogin
  if ($admin) {
    $entries.Add([ordered]@{
      id = 'staff_portal_nocodb_admin'
      label = 'RINX Staff Ops (nocoDB admin)'
      type = 'login'
      url = 'https://staff.rinx.win'
      username = $admin.username
      password = $admin.password
      audience = @('general_staff', 'power_user', 'delegate')
      onePasswordVault = 'RINX Staff'
      sourceSecret = $NocodbAdminSecretId
      notes = 'Primary staff browser login at staff.rinx.win. Issue per-person logins before PR-21 1Password cutover.'
    })
  }

  $apiKey = Get-SmJson -SecretId $StaffApiKeySecretId
  if ($apiKey -and $apiKey.apiKey) {
    $entries.Add([ordered]@{
      id = 'staff_api_key'
      label = 'RINX Staff API key (ARM job review)'
      type = 'api_key'
      url = 'https://api.rinx.win'
      header = 'X-RINX-STAFF-KEY'
      value = [string]$apiKey.apiKey
      audience = @('power_user')
      onePasswordVault = 'RINX Staff'
      sourceSecret = $StaffApiKeySecretId
      notes = 'Backup to nocoDB grid. Used by review-arm-job.ps1 and automation.'
    })
  }

  $readonly = Get-SmJson -SecretId $NocodbReadonlySecretId
  if ($readonly -and $readonly.username) {
    $entries.Add([ordered]@{
      id = 'staff_ops_db_readonly'
      label = 'staff_ops DB (nocoDB external source)'
      type = 'database'
      host = [string]$readonly.host
      port = [string]$readonly.port
      database = [string]$readonly.dbname
      username = [string]$readonly.username
      password = [string]$readonly.password
      audience = @('delegate')
      onePasswordVault = 'RINX Staff (Delegate)'
      sourceSecret = $NocodbReadonlySecretId
      notes = 'Delegate-only: nocoDB external source re-wiring. General staff never need this.'
    })
  }

  $entries.Add([ordered]@{
    id = 'ops_studio_access'
    label = 'ops.rinx.win Segment Studio'
    type = 'login'
    url = 'https://ops.rinx.win'
    username = 'staff email (Cloudflare Access)'
    password = '(one-time PIN to your inbox — no shared password)'
    audience = @('principal', 'power_user', 'delegate')
    onePasswordVault = 'RINX Ops'
    sourceSecret = 'Cloudflare Access app RINX Ops Studio'
    notes = 'PR-22b: Cloudflare Access at ops.rinx.win. Allow: *@rinx.win + contractors in infra/ops-access-config.json allowEmails.'
  })

  $entries.Add([ordered]@{
    id = 'www_admin_overlay'
    label = 'www.rinx.win admin overlay'
    type = 'password'
    url = 'https://www.rinx.win/admin.html'
    value = 'rinx2026'
    audience = @('principal', 'power_user')
    onePasswordVault = 'RINX Ops'
    sourceSecret = 'admin.html (client-side)'
    notes = 'Client-side gate only. Move server-side in PR-16; rotate when staff joins.'
  })

  $existing = Get-ExistingVault
  if ($existing -and $existing.entries) {
    $knownIds = @($entries | ForEach-Object { $_.id })
    foreach ($item in $existing.entries) {
      if ($item.id -and ($knownIds -notcontains $item.id)) {
        $entries.Add($item)
        Write-Host "Preserved custom entry: $($item.id)"
      }
    }
  }

  return [ordered]@{
    schemaVersion = 1
    purpose = 'Single export bundle for 1Password migration (PR-21). Infra/machine secrets remain in separate SM secrets.'
    updatedAt = $now
    updatedBy = 'scripts/sync-staff-end-user-vault.ps1'
    onePasswordMigrationTarget = '1Password Business — RINX Staff + RINX Ops vaults'
    entries = @($entries)
  }
}

$doc = New-StaffVaultDocument
$json = $doc | ConvertTo-Json -Depth 10 -Compress

if ($WhatIf) {
  Write-Host "WHATIF would write $($doc.entries.Count) entries to $VaultSecretId"
  $doc.entries | ForEach-Object { Write-Host "  - $($_.id) [$($_.type)] audience=$($_.audience -join ',')" }
  exit 0
}

$exists = aws secretsmanager describe-secret --secret-id $VaultSecretId --region $Region 2>$null
if ($LASTEXITCODE -eq 0) {
  Write-Host "Updating $VaultSecretId ($($doc.entries.Count) entries) ..."
  aws secretsmanager put-secret-value --secret-id $VaultSecretId --region $Region --secret-string $json | Out-Null
} else {
  Write-Host "Creating $VaultSecretId ($($doc.entries.Count) entries) ..."
  aws secretsmanager create-secret `
    --name $VaultSecretId `
    --description 'RINX staff+ end-user credentials — export bundle for 1Password (PR-21)' `
    --region $Region `
    --secret-string $json | Out-Null
}

Write-Host 'Done. Retrieve for 1Password prep (do not commit output):'
Write-Host "  aws secretsmanager get-secret-value --secret-id $VaultSecretId --region $Region --query SecretString --output text"
Write-Host 'After generating new staff-facing secrets, re-run this script or add entries then re-sync.'