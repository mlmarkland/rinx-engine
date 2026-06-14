# Two-phase Terraform apply for api.rinx.win staging (ACM DNS validation via Cloudflare).
param(
  [ValidateSet('plan', 'cert', 'apply', 'output')]
  [string]$Phase = 'plan',
  [string]$StagingDir = (Join-Path (Split-Path -Parent $MyInvocation.MyCommand.Path) '..\infra\terraform\environments\staging')
)

$ErrorActionPreference = 'Stop'
Set-Location $StagingDir

if (-not (Get-Command terraform -ErrorAction SilentlyContinue)) {
  throw 'terraform not found — install from https://developer.hashicorp.com/terraform/install'
}

# aws login creds are not visible to Terraform until exported into the shell
if (-not $env:AWS_ACCESS_KEY_ID) {
  aws configure export-credentials --format env-no-export | ForEach-Object {
    if ($_ -match '^([^=]+)=(.+)$') {
      Set-Item -Path "env:$($matches[1])" -Value $matches[2].Trim('"')
    }
  }
}

terraform init -input=false

switch ($Phase) {
  'plan' {
    terraform plan
  }
  'cert' {
    Write-Host 'Phase 1: Create ACM cert + ECR + (other resources except HTTPS listener may fail if cert pending)'
    Write-Host 'After apply, add acm_dns_validation_records from: terraform output -json acm_dns_validation_records'
    Write-Host 'Cloudflare: grey-cloud CNAME for ACM validation only.'
    terraform apply '-target=aws_acm_certificate.api' '-target=aws_ecr_repository.targeting_api' '-target=aws_ecr_lifecycle_policy.targeting_api' -auto-approve
    terraform output acm_dns_validation_records
  }
  'apply' {
    Write-Host 'Phase 2: Full apply (requires ACM validation CNAMEs in Cloudflare DNS first)'
    terraform apply
    terraform output -json cloudflare_dns | ConvertFrom-Json | Format-List
    terraform output deploy_commands
  }
  'output' {
    terraform output
  }
}