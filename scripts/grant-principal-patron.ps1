# Principal patron — mint bootstrap key, verify session(s), optional staff break-glass.
param(
  [string]$SessionId = '',
  [string]$Region = 'us-east-1',
  [string]$ApiBase = 'https://api.rinx.win',
  [string]$PrincipalSecretId = 'rinx/principal-patron-key',
  [string]$StaffKeySecretId = 'rinx/staff-api-key',
  [string]$StaffVaultSecretId = 'rinx/staff-end-user-vault',
  [string]$ClusterArn = 'arn:aws:rds:us-east-1:100002491542:cluster:rinx-voter-data-1',
  [string]$DbSecretArn = 'arn:aws:secretsmanager:us-east-1:100002491542:secret:rds-db-credentials/cluster-64T2ZW3FI4QNS6TYPEBPIV42EY/rinxvoteradmin/1780809719016-gkuyl0',
  [string]$Database = 'postgres',
  [switch]$RotateKey,
  [switch]$VerifyLatestOperator
)

$ErrorActionPreference = 'Stop'

if (-not $env:AWS_ACCESS_KEY_ID) {
  aws configure export-credentials --format env-no-export | ForEach-Object {
    if ($_ -match '^([^=]+)=(.+)$') {
      Set-Item -Path "env:$($matches[1])" -Value $matches[2].Trim('"')
    }
  }
}

function Invoke-RdsSql([string]$Sql) {
  $payload = @{
    resourceArn = $ClusterArn
    secretArn   = $DbSecretArn
    database    = $Database
    sql         = $Sql
  } | ConvertTo-Json -Compress
  $tmp = Join-Path $env:TEMP 'rinx-grant-patron.json'
  Set-Content -Path $tmp -Value $payload -Encoding UTF8
  return aws rds-data execute-statement --region $Region --cli-input-json "file://$tmp" --output json | ConvertFrom-Json
}

function Resolve-StaffApiKey {
  $sm = aws secretsmanager get-secret-value --secret-id $StaffKeySecretId --region $Region --query SecretString --output text 2>$null
  if ($sm) {
    $parsed = $sm | ConvertFrom-Json
    if ($parsed.apiKey) { return [string]$parsed.apiKey }
    return [string]$sm
  }
  $vault = aws secretsmanager get-secret-value --secret-id $StaffVaultSecretId --region $Region --query SecretString --output text 2>$null
  if ($vault) {
    $doc = $vault | ConvertFrom-Json
    $entry = $doc.entries | Where-Object { $_.id -eq 'staff_api_key' } | Select-Object -First 1
    if ($entry -and $entry.value) { return [string]$entry.value }
  }
  return $null
}

function Ensure-PrincipalKey {
  $existing = $null
  try {
    $existing = aws secretsmanager get-secret-value --secret-id $PrincipalSecretId --region $Region --query SecretString --output text 2>$null
  } catch { }

  if ($existing -and -not $RotateKey) {
    try {
      $doc = $existing | ConvertFrom-Json
      if ($doc.key) { return [string]$doc.key }
    } catch {
      return [string]$existing
    }
  }

  $key = [guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')
  $payload = (@{ key = $key; purpose = 'principal_patron_bootstrap'; createdAt = (Get-Date).ToUniversalTime().ToString('o') } | ConvertTo-Json -Compress)
  if ($existing) {
    aws secretsmanager put-secret-value --secret-id $PrincipalSecretId --region $Region --secret-string $payload | Out-Null
  } else {
    aws secretsmanager create-secret --name $PrincipalSecretId --region $Region --secret-string $payload | Out-Null
  }
  Write-Host "Principal patron key stored in $PrincipalSecretId"
  return $key
}

function Verify-SessionStaff([string]$Sid, [string]$StaffKey) {
  $uri = "$ApiBase/v1/staff/supporter/sessions/$Sid/verify"
  $body = @{ amountUsd = 47; recurring = $true; source = 'staff_manual'; role = 'operator' } | ConvertTo-Json -Compress
  $resp = Invoke-RestMethod -Method Post -Uri $uri -Headers @{ 'X-Rinx-Staff-Key' = $StaffKey } -ContentType 'application/json' -Body $body
  return $resp
}

function Verify-SessionSql([string]$Sid) {
  Invoke-RdsSql @"
UPDATE staff_ops.supporter_sessions
SET verified = true,
    verified_at = now(),
    verify_source = 'staff_manual',
    verify_amount_usd = 47,
    verify_recurring = true,
    role = CASE WHEN role = 'unset' THEN 'operator' ELSE role END,
    role_source = COALESCE(role_source, 'principal_grant'),
    updated_at = now(),
    last_seen_at = now()
WHERE session_id = '$Sid'::uuid
  AND revoked_at IS NULL;
"@ | Out-Null
  Invoke-RdsSql @"
INSERT INTO staff_ops.donor_verifications (session_id, source, amount_usd, recurring)
SELECT '$Sid'::uuid, 'staff_manual', 47, true
WHERE NOT EXISTS (
  SELECT 1 FROM staff_ops.donor_verifications
  WHERE session_id = '$Sid'::uuid AND source = 'staff_manual'
);
"@ | Out-Null
}

$key = Ensure-PrincipalKey
$bootstrapUrl = "https://www.rinx.win/?patron_key=$key"
Write-Host ""
Write-Host "Principal patron bootstrap URL (save in browser once):"
Write-Host $bootstrapUrl
Write-Host ""

$targets = @()
if ($SessionId) {
  $targets += $SessionId
}

if ($VerifyLatestOperator) {
  $rows = Invoke-RdsSql @"
SELECT session_id::text AS sid
FROM staff_ops.supporter_sessions
WHERE role = 'operator' AND verified = false AND revoked_at IS NULL
ORDER BY last_seen_at DESC
LIMIT 3
"@
  foreach ($rec in $rows.records) {
    $targets += $rec[0].stringValue
  }
}

$targets = $targets | Select-Object -Unique
$staffKey = Resolve-StaffApiKey

foreach ($sid in $targets) {
  if (-not $sid) { continue }
  Write-Host "Verifying session $sid ..."
  $ok = $false
  if ($staffKey) {
    try {
      $resp = Verify-SessionStaff -Sid $sid -StaffKey $staffKey
      Write-Host "  staff API -> verified=$($resp.verified) role=$($resp.role)"
      $ok = $true
    } catch {
      Write-Host "  staff API failed ($($_.Exception.Message)); falling back to SQL"
    }
  }
  if (-not $ok) {
    Verify-SessionSql -Sid $sid
    Write-Host "  SQL grant complete"
  }
}

if (-not $targets.Count) {
  Write-Host "No sessions verified. Pass -SessionId <uuid> or -VerifyLatestOperator"
}

Write-Host ""
Write-Host "After API redeploy with principal-verify route, open the bootstrap URL on each browser."
Write-Host "The key persists in localStorage and auto-verifies future sessions on that device."