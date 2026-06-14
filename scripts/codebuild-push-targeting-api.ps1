# One-shot AWS CodeBuild: docker build + ECR push (for machines with low local disk).
param(
  [string]$Region = 'us-east-1',
  [string]$AccountId = '100002491542',
  [string]$Repository = 'rinx-targeting-api',
  [string]$Bucket = 'rinx-s3-nc-vote-data-bucket-1',
  [string]$ProjectName = 'rinx-targeting-api-build'
)

$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$ApiDir = Join-Path $Root 'services\targeting-api'
$Registry = "$AccountId.dkr.ecr.$Region.amazonaws.com"
$RepositoryUri = "$Registry/$Repository"
$ZipKey = 'build/targeting-api-src.zip'
$ZipLocal = Join-Path $env:TEMP 'rinx-targeting-api-src.zip'
$RoleName = 'rinx-codebuild-ecr-push'
$TrustFile = Join-Path $env:TEMP 'rinx-codebuild-trust.json'
$PolicyFile = Join-Path $env:TEMP 'rinx-codebuild-policy.json'

if (-not $env:AWS_ACCESS_KEY_ID) {
  aws configure export-credentials --format env-no-export | ForEach-Object {
    if ($_ -match '^([^=]+)=(.+)$') {
      Set-Item -Path "env:$($matches[1])" -Value $matches[2].Trim('"')
    }
  }
}

$ApiInfra = Join-Path $ApiDir 'infra'
New-Item -ItemType Directory -Force -Path $ApiInfra | Out-Null
foreach ($name in @('cog-gate-catalog.json', 'cog-policy.json')) {
  Copy-Item (Join-Path $Root "infra\$name") (Join-Path $ApiInfra $name) -Force
}

Write-Host "Packaging $ApiDir ..."
if (Test-Path $ZipLocal) { Remove-Item $ZipLocal -Force }
Compress-Archive -Path (Join-Path $ApiDir '*') -DestinationPath $ZipLocal -Force

Write-Host "Upload s3://$Bucket/$ZipKey"
aws s3 cp $ZipLocal "s3://$Bucket/$ZipKey" --region $Region

@{
  Version = '2012-10-17'
  Statement = @(@{
      Effect = 'Allow'
      Principal = @{ Service = 'codebuild.amazonaws.com' }
      Action = 'sts:AssumeRole'
    })
} | ConvertTo-Json -Depth 5 | Set-Content $TrustFile -Encoding UTF8

$PolicyJson = @"
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": ["logs:CreateLogGroup","logs:CreateLogStream","logs:PutLogEvents"],
      "Resource": "*"
    },
    {
      "Effect": "Allow",
      "Action": ["s3:GetObject","s3:GetObjectVersion"],
      "Resource": "arn:aws:s3:::$Bucket/build/*"
    },
    {
      "Effect": "Allow",
      "Action": ["ecr:GetAuthorizationToken"],
      "Resource": "*"
    },
    {
      "Effect": "Allow",
      "Action": [
        "ecr:BatchCheckLayerAvailability","ecr:CompleteLayerUpload","ecr:InitiateLayerUpload",
        "ecr:PutImage","ecr:UploadLayerPart","ecr:BatchGetImage","ecr:GetDownloadUrlForLayer"
      ],
      "Resource": "arn:aws:ecr:$Region`:$AccountId`:repository/$Repository"
    }
  ]
}
"@
Set-Content -Path $PolicyFile -Value $PolicyJson -Encoding UTF8

$RoleArn = aws iam get-role --role-name $RoleName --query Role.Arn --output text 2>$null
if (-not $RoleArn) {
  Write-Host "Creating IAM role $RoleName ..."
  $RoleArn = aws iam create-role --role-name $RoleName --assume-role-policy-document "file://$TrustFile" --query Role.Arn --output text
  aws iam put-role-policy --role-name $RoleName --policy-name ecr-push --policy-document "file://$PolicyFile"
  Start-Sleep -Seconds 10
}

$ProjectJson = @{
  name = $ProjectName
  source = @{
    type = 'S3'
    location = "$Bucket/$ZipKey"
    buildspec = 'buildspec.yml'
  }
  artifacts = @{ type = 'NO_ARTIFACTS' }
  environment = @{
    type = 'LINUX_CONTAINER'
    image = 'aws/codebuild/amazonlinux-x86_64-standard:5.0'
    computeType = 'BUILD_GENERAL1_SMALL'
    privilegedMode = $true
    environmentVariables = @(
      @{ name = 'AWS_DEFAULT_REGION'; value = $Region; type = 'PLAINTEXT' }
      @{ name = 'REPOSITORY_URI'; value = $RepositoryUri; type = 'PLAINTEXT' }
    )
  }
  serviceRole = $RoleArn
} | ConvertTo-Json -Depth 6
$ProjectFile = Join-Path $env:TEMP 'rinx-codebuild-project.json'
Set-Content -Path $ProjectFile -Value $ProjectJson -Encoding UTF8

$exists = aws codebuild list-projects --region $Region --query "projects[?@=='$ProjectName']" --output text
if ($exists) {
  Write-Host "Updating CodeBuild project $ProjectName ..."
  aws codebuild update-project --region $Region --cli-input-json "file://$ProjectFile" | Out-Null
} else {
  Write-Host "Creating CodeBuild project $ProjectName ..."
  aws codebuild create-project --region $Region --cli-input-json "file://$ProjectFile" | Out-Null
}

Write-Host "Starting build ..."
$BuildId = aws codebuild start-build --project-name $ProjectName --region $Region --query 'build.id' --output text
Write-Host "Build id: $BuildId"

do {
  Start-Sleep -Seconds 15
  $status = aws codebuild batch-get-builds --ids $BuildId --region $Region --query 'builds[0].buildStatus' --output text
  Write-Host "  status: $status"
} while ($status -in @('IN_PROGRESS', 'QUEUED'))

if ($status -ne 'SUCCEEDED') {
  aws codebuild batch-get-builds --ids $BuildId --region $Region --query 'builds[0].phases' --output json
  throw "CodeBuild failed: $status"
}

Write-Host "ECR image pushed: $RepositoryUri`:latest"
Write-Host "Next: aws ecs update-service --cluster rinx-staging-cluster --service rinx-staging-targeting-api --force-new-deployment --region $Region"