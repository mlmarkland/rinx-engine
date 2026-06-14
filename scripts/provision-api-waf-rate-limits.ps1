# PR-22c: Provision Cloudflare WAF rate limiting rules (zone http_ratelimit phase).
# CF Free: max 1 rule; period=10s; mitigation_timeout=10s. Sustained caps at origin (rate_limit.py).
param(
  [string]$ConfigPath = '',
  [string]$Region = 'us-east-1',
  [string]$CfSecretId = 'grok-rinx-cloudflare-admin-api',
  [switch]$WhatIf
)

$ErrorActionPreference = 'Stop'
$Root = Split-Path $PSScriptRoot -Parent
if (-not $ConfigPath) { $ConfigPath = Join-Path $Root 'infra\api-waf-config.json' }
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
if (-not $token) { throw 'Cloudflare API token missing in SM secret' }

$headers = @{
  Authorization = "Bearer $token"
  'Content-Type' = 'application/json'
}

function Invoke-CfApi {
  param(
    [string]$Method,
    [string]$Url,
    [object]$Body = $null,
    [switch]$AllowNotFound
  )
  $params = @{ Uri = $Url; Method = $Method; Headers = $headers }
  if ($null -ne $Body) { $params.Body = ($Body | ConvertTo-Json -Depth 12 -Compress) }
  try {
    return Invoke-RestMethod @params
  } catch {
    if ($AllowNotFound -and $_.Exception.Response.StatusCode.value__ -eq 404) { return $null }
    $detail = $_.ErrorDetails.Message
    if ($detail) { throw "Cloudflare API error: $detail" }
    throw
  }
}

function Get-ZoneId([string]$Name) {
  $res = Invoke-CfApi -Method GET -Url "https://api.cloudflare.com/client/v4/zones?name=$Name"
  if (-not $res.result -or $res.result.Count -lt 1) { throw "Zone not found: $Name" }
  return $res.result[0].id
}

function Build-HostExpression([string[]]$Hosts) {
  if ($Hosts.Count -eq 1) { return "(http.host eq `"$($Hosts[0])`")" }
  $parts = $Hosts | ForEach-Object { "http.host eq `"$_`"" }
  return "($($parts -join ' or '))"
}

function Build-RuleBody([object]$Rule, [object]$Response) {
  $hostExpr = Build-HostExpression @($Rule.hosts)
  $expr = if ($Rule.expressionExtra) { "$hostExpr and ($($Rule.expressionExtra))" } else { $hostExpr }
  $body = @{
    description = [string]$Rule.description
    expression = $expr
    action = 'block'
    enabled = $true
    ratelimit = @{
      characteristics = @('cf.colo.id', 'ip.src')
      period = [int]$Rule.period
      requests_per_period = [int]$Rule.requestsPerPeriod
      mitigation_timeout = [int]$Rule.mitigationTimeout
    }
    action_parameters = @{
      response = @{
        status_code = [int]$Response.statusCode
        content_type = [string]$Response.contentType
        content = [string]$Response.content
      }
    }
  }
  if ($Rule.requestsToOrigin) { $body.ratelimit.requests_to_origin = $true }
  return $body
}

$zoneName = [string]($config.zoneName ?? 'rinx.win')
$zoneId = Get-ZoneId $zoneName
Write-Host "Zone $zoneName id=$zoneId"

$phase = 'http_ratelimit'
$entryUrl = "https://api.cloudflare.com/client/v4/zones/$zoneId/rulesets/phases/$phase/entrypoint"
$entry = Invoke-CfApi -Method GET -Url $entryUrl -AllowNotFound

$rulesetId = $null
$existingRules = @()
if ($entry -and $entry.result) {
  $rulesetId = $entry.result.id
  $existingRules = @($entry.result.rules ?? @())
  Write-Host "Found entrypoint ruleset id=$rulesetId rules=$($existingRules.Count)"
}

$planned = @()
foreach ($rule in @($config.rules)) {
  $planned += Build-RuleBody $rule $config.rateLimitResponse
}

if ($WhatIf) {
  Write-Host ($planned | ConvertTo-Json -Depth 10)
  exit 0
}

if (-not $rulesetId) {
  Write-Host "Creating $phase entrypoint ruleset with $($planned.Count) rules ..."
  $createBody = @{
    name = 'zone'
    kind = 'zone'
    phase = $phase
    rules = $planned
  }
  $created = Invoke-CfApi -Method POST -Url "https://api.cloudflare.com/client/v4/zones/$zoneId/rulesets" -Body $createBody
  Write-Host "OK: created ruleset id=$($created.result.id)"
  exit 0
}

$byDescription = @{}
foreach ($r in $existingRules) {
  if ($r.description) { $byDescription[$r.description] = $r }
}

foreach ($ruleBody in $planned) {
  $desc = $ruleBody.description
  $match = $byDescription[$desc]
  if ($match) {
    Write-Host "Updating rule $($match.id) — $desc"
    $null = Invoke-CfApi -Method PUT -Url "https://api.cloudflare.com/client/v4/zones/$zoneId/rulesets/$rulesetId/rules/$($match.id)" -Body $ruleBody
  } else {
    Write-Host "Creating rule — $desc"
    $null = Invoke-CfApi -Method POST -Url "https://api.cloudflare.com/client/v4/zones/$zoneId/rulesets/$rulesetId/rules" -Body $ruleBody
  }
}

Write-Host ''
Write-Host 'OK: PR-22c rate limit rules provisioned.'
Write-Host 'Verify: normal donor ARM via www; deliberate flood returns 429 JSON.'