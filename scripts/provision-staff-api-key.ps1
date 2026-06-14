# Create rinx/staff-api-key in Secrets Manager and wire RINX_STAFF_API_KEY into targeting-api ECS.
param(
  [string]$Region = 'us-east-1',
  [string]$SecretId = 'rinx/staff-api-key',
  [string]$Cluster = 'rinx-staging-cluster',
  [string]$Service = 'rinx-staging-targeting-api',
  [string]$TaskFamily = 'rinx-staging-targeting-api',
  [switch]$Rotate,
  [switch]$SkipDeploy,
  [switch]$SkipTest
)

$ErrorActionPreference = 'Stop'

if (-not $env:AWS_ACCESS_KEY_ID) {
  aws configure export-credentials --format env-no-export | ForEach-Object {
    if ($_ -match '^([^=]+)=(.+)$') {
      Set-Item -Path "env:$($matches[1])" -Value $matches[2].Trim('"')
    }
  }
}

function Get-OrCreate-StaffKey {
  $exists = aws secretsmanager describe-secret --secret-id $SecretId --region $Region 2>$null
  if ($LASTEXITCODE -eq 0 -and -not $Rotate) {
    Write-Host "Using existing secret $SecretId (pass -Rotate to replace)."
    return (aws secretsmanager get-secret-value --secret-id $SecretId --region $Region --query SecretString --output text)
  }
  $key = -join ((48..57) + (65..90) + (97..122) | Get-Random -Count 40 | ForEach-Object { [char]$_ })
  $json = (@{ apiKey = $key } | ConvertTo-Json -Compress)
  if ($exists -and $Rotate) {
    Write-Host "Rotating $SecretId ..."
    aws secretsmanager put-secret-value --secret-id $SecretId --region $Region --secret-string $json | Out-Null
  } else {
    Write-Host "Creating $SecretId ..."
    aws secretsmanager create-secret --name $SecretId --description 'RINX staff API key for targeting-api review endpoints' --region $Region --secret-string $json | Out-Null
  }
  return $json
}

$secretJson = Get-OrCreate-StaffKey | ConvertFrom-Json
$secretArn = (aws secretsmanager describe-secret --secret-id $SecretId --region $Region --query ARN --output text)
$valueFrom = "${secretArn}:apiKey::"
Write-Host "Secret ARN: $secretArn"

$td = aws ecs describe-task-definition --task-definition $TaskFamily --region $Region --query taskDefinition --output json | ConvertFrom-Json
$container = $td.containerDefinitions | Where-Object name -eq 'targeting-api' | Select-Object -First 1
if (-not $container) { throw 'targeting-api container not found in task definition' }

$envList = @()
if ($container.environment) {
  $envList = @($container.environment | Where-Object { $_.name -ne 'RINX_STAFF_API_KEY' })
}
$secretList = @(@{ name = 'RINX_STAFF_API_KEY'; valueFrom = $valueFrom })
if ($container.secrets) {
  $secretList = @($container.secrets | Where-Object { $_.name -ne 'RINX_STAFF_API_KEY' }) + $secretList
}

$register = @{
  family = $TaskFamily
  taskRoleArn = $td.taskRoleArn
  executionRoleArn = $td.executionRoleArn
  networkMode = $td.networkMode
  containerDefinitions = @(
    @{
      name = $container.name
      image = $container.image
      essential = $true
      portMappings = $container.portMappings
      environment = $envList
      secrets = $secretList
      logConfiguration = $container.logConfiguration
      healthCheck = $container.healthCheck
    }
  )
  requiresCompatibilities = $td.requiresCompatibilities
  cpu = $td.cpu
  memory = $td.memory
}

$regPath = Join-Path $env:TEMP 'rinx-targeting-api-task.json'
# ConvertTo-Json emits secrets as PSCustomObject; ECS CLI needs plain objects in file
$json = $register | ConvertTo-Json -Depth 12
Set-Content -Path $regPath -Value $json -Encoding UTF8
$regOut = aws ecs register-task-definition --region $Region --cli-input-json "file://$regPath" --output json 2>&1
if ($LASTEXITCODE -ne 0) { throw "register-task-definition failed: $regOut" }
$regOut = $regOut | ConvertFrom-Json
$newArn = $regOut.taskDefinition.taskDefinitionArn
Write-Host "Registered: $newArn"

if (-not $SkipDeploy) {
  aws ecs update-service --cluster $Cluster --service $Service --task-definition $newArn --force-new-deployment --region $Region | Out-Null
  Write-Host 'Waiting for service stable ...'
  aws ecs wait services-stable --cluster $Cluster --services $Service --region $Region
  Write-Host 'ECS service stable.'
}

# Allow execution role to read secret (idempotent inline policy)
$execRole = ($td.executionRoleArn -split '/')[-1]
$policyName = 'rinx-staff-api-key-secret'
$policyDoc = @{
  Version = '2012-10-17'
  Statement = @(
    @{
      Effect = 'Allow'
      Action = @('secretsmanager:GetSecretValue')
      Resource = $secretArn
    }
  )
} | ConvertTo-Json -Depth 6 -Compress
$polPath = Join-Path $env:TEMP 'rinx-staff-key-policy.json'
Set-Content -Path $polPath -Value $policyDoc -Encoding UTF8
aws iam put-role-policy --role-name $execRole --policy-name $policyName --policy-document "file://$polPath" | Out-Null
Write-Host "IAM: $execRole policy $policyName attached."

if (-not $SkipTest) {
  Start-Sleep -Seconds 5
  Write-Host ''
  Write-Host '--- Auth test (no key should 401) ---'
  try {
    $null = Invoke-RestMethod -Method Patch -Uri 'https://api.rinx.win/v1/staff/jobs/clu_d962d4f9/review' -ContentType 'application/json' -Body '{"reviewedBy":"AuthTest","reviewStatus":"reviewed"}'
    Write-Host 'WARN: request without key succeeded (auth may not be live yet)'
  } catch {
    if ($_.ErrorDetails.Message -match '401|Unauthorized') { Write-Host 'OK: unauthenticated request rejected' }
    else { Write-Host "Response: $($_.ErrorDetails.Message)" }
  }

  $env:RINX_STAFF_API_KEY = $secretJson.apiKey
  Write-Host ''
  Write-Host '--- Auth test (with key) ---'
  try {
    $resp = Invoke-RestMethod -Method Patch -Uri 'https://api.rinx.win/v1/staff/jobs/clu_d962d4f9/review' -Headers @{ 'X-RINX-STAFF-KEY' = $secretJson.apiKey } -ContentType 'application/json' -Body '{"reviewedBy":"KeyTest","reviewStatus":"reviewed","reviewNote":"staff API key provision test"}'
    Write-Host "OK: $($resp.jobId) -> $($resp.reviewStatus)"
  } catch {
    Write-Host "With-key test: $($_.ErrorDetails.Message)"
  }
  Remove-Item Env:RINX_STAFF_API_KEY -ErrorAction SilentlyContinue
}

Write-Host ''
Write-Host 'Syncing staff end-user vault (rinx/staff-end-user-vault) ...'
& (Join-Path $PSScriptRoot 'sync-staff-end-user-vault.ps1') -Region $Region

Write-Host ''
Write-Host 'Done. Retrieve key for local scripts:'
Write-Host "  aws secretsmanager get-secret-value --secret-id $SecretId --region $Region --query SecretString --output text"
Write-Host 'Staff+ bundle (for future 1Password):'
Write-Host "  aws secretsmanager get-secret-value --secret-id rinx/staff-end-user-vault --region $Region --query SecretString --output text"
Write-Host 'Do not commit secrets. PR-21 will port the vault to 1Password.'