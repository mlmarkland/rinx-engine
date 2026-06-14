# Populate rinx/cog-registry in Secrets Manager + wire ECS task IAM for COG resolver.
param(
  [string]$Region = 'us-east-1',
  [string]$SecretId = 'rinx/cog-registry',
  [string]$TaskRole = 'rinx-staging-ecs-task',
  [string]$TemplatePath = (Join-Path (Split-Path -Parent $MyInvocation.MyCommand.Path) '..\infra\cog-holder-registry.template.json'),
  [switch]$SkipIam
)

$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)

if (-not $env:AWS_ACCESS_KEY_ID) {
  aws configure export-credentials --format env-no-export | ForEach-Object {
    if ($_ -match '^([^=]+)=(.+)$') {
      Set-Item -Path "env:$($matches[1])" -Value $matches[2].Trim('"')
    }
  }
}

if (-not (Test-Path $TemplatePath)) { throw "Missing template: $TemplatePath" }

$registry = Get-Content $TemplatePath -Raw | ConvertFrom-Json
$registry.updatedAt = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')
$secretString = ($registry | ConvertTo-Json -Depth 10 -Compress:$false)

$exists = aws secretsmanager describe-secret --secret-id $SecretId --region $Region 2>$null
if ($LASTEXITCODE -eq 0) {
  Write-Host "Updating $SecretId ..."
  aws secretsmanager put-secret-value --secret-id $SecretId --region $Region --secret-string $secretString | Out-Null
} else {
  Write-Host "Creating $SecretId ..."
  aws secretsmanager create-secret `
    --name $SecretId `
    --description 'RINX COG holder registry (opaque IDs; never commit real identities)' `
    --region $Region `
    --secret-string $secretString | Out-Null
}

$secretArn = (aws secretsmanager describe-secret --secret-id $SecretId --region $Region --query ARN --output text)
Write-Host "Secret ARN: $secretArn"

if (-not $SkipIam) {
  $policyName = 'rinx-staging-cog-secrets-s3'
  $policyDoc = @"
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": ["secretsmanager:GetSecretValue"],
      "Resource": ["$secretArn"]
    },
    {
      "Effect": "Allow",
      "Action": ["s3:PutObject", "s3:GetObject"],
      "Resource": [
        "arn:aws:s3:::rinx-s3-nc-vote-data-bucket-1/ops/cog/*"
      ]
    }
  ]
}
"@
  $policyFile = Join-Path $env:TEMP 'rinx-cog-task-policy.json'
  Set-Content -Path $policyFile -Value $policyDoc -Encoding UTF8
  Write-Host "Attaching IAM inline policy $policyName on $TaskRole ..."
  aws iam put-role-policy --role-name $TaskRole --policy-name $policyName --policy-document "file://$policyFile" | Out-Null
  Remove-Item $policyFile -Force
}

Write-Host "COG registry provisioned ($($registry.holders.Count) holders from template)."