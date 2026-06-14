# Build and push rinx-targeting-api image to ECR (run after terraform creates the repo).
param(
  [string]$Region = 'us-east-1',
  [string]$AccountId = '100002491542',
  [string]$Repository = 'rinx-targeting-api',
  [string]$Tag = 'latest'
)

$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$ApiDir = Join-Path $Root 'services\targeting-api'
$Registry = "$AccountId.dkr.ecr.$Region.amazonaws.com"
$Image = "$Registry/${Repository}:$Tag"

Write-Host "Logging in to ECR ($Registry)..."
aws ecr get-login-password --region $Region | docker login --username AWS --password-stdin $Registry

Write-Host "Building $Image from $ApiDir ..."
docker build -t $Image $ApiDir

Write-Host "Pushing $Image ..."
docker push $Image

Write-Host "Done. ECS task definition should reference: $Image"