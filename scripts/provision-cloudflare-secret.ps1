# Store Cloudflare Pages deploy credentials in AWS Secrets Manager.
# NOT a Cloudflare password — use an API token (Dashboard → API Tokens → Edit Cloudflare Pages).
param(
  [string]$Region = 'us-east-1',
  [string]$SecretId = 'rinx/cloudflare-deploy',
  [Parameter(Mandatory = $true)]
  [string]$ApiToken,
  [Parameter(Mandatory = $true)]
  [string]$AccountId,
  [string]$PagesProjectWww = 'rinx-win',
  [string]$PagesProjectOps = 'rinx-ops',
  [switch]$Rotate
)

$ErrorActionPreference = 'Stop'

if (-not $env:AWS_ACCESS_KEY_ID) {
  aws configure export-credentials --format env-no-export | ForEach-Object {
    if ($_ -match '^([^=]+)=(.+)$') {
      Set-Item -Path "env:$($matches[1])" -Value $matches[2].Trim('"')
    }
  }
}

$payload = @{
  apiToken         = $ApiToken.Trim()
  accountId        = $AccountId.Trim()
  pagesProjectWww  = $PagesProjectWww.Trim()
  pagesProjectOps  = $PagesProjectOps.Trim()
} | ConvertTo-Json -Compress

$exists = aws secretsmanager describe-secret --secret-id $SecretId --region $Region 2>$null
if ($LASTEXITCODE -eq 0) {
  if (-not $Rotate) {
    Write-Host "Secret $SecretId already exists. Pass -Rotate to replace values."
    exit 0
  }
  Write-Host "Updating $SecretId ..."
  aws secretsmanager put-secret-value --secret-id $SecretId --region $Region --secret-string $payload | Out-Null
} else {
  Write-Host "Creating $SecretId ..."
  aws secretsmanager create-secret `
    --name $SecretId `
    --description 'Cloudflare Pages deploy — API token + account ID (not login password)' `
    --region $Region `
    --secret-string $payload | Out-Null
}

$arn = aws secretsmanager describe-secret --secret-id $SecretId --region $Region --query ARN --output text
Write-Host "Done. ARN: $arn"
Write-Host ""
Write-Host "Deploy:"
Write-Host "  cd C:\dev\rinx"
Write-Host "  node scripts/build-deploy.mjs"
Write-Host "  node scripts/build-ops-studio.mjs"
Write-Host "  node scripts/deploy-cloudflare.mjs --www --ops"