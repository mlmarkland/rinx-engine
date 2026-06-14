# PR-14: Terraform apply for staff.rinx.win nocoDB ECS service.
param(
  [Parameter(Mandatory = $true)]
  [string]$StaffCidr,
  [string]$Region = 'us-east-1',
  [string]$StaffHostname = 'staff.rinx.win',
  [string]$JwtSecret = ''
)

$ErrorActionPreference = 'Stop'
$tfDir = 'C:\dev\rinx\infra\terraform\environments\staging'
$tfBin = 'C:\dev\rinx\tools\terraform\terraform.exe'
if (-not (Test-Path $tfBin)) { $tfBin = 'terraform' }

if (-not $JwtSecret) {
  $JwtSecret = -join ((48..57) + (65..90) + (97..122) | Get-Random -Count 48 | ForEach-Object { [char]$_ })
  Write-Host "Generated ephemeral NC_AUTH_JWT_SECRET (store in SSM/tfvars for prod stability)"
}

if (-not $env:AWS_ACCESS_KEY_ID) {
  aws configure export-credentials --format env-no-export | ForEach-Object {
    if ($_ -match '^([^=]+)=(.+)$') {
      Set-Item -Path "env:$($matches[1])" -Value $matches[2].Trim('"')
    }
  }
}

Push-Location $tfDir
try {
  & $tfBin init -input=false
  Set-Content -Path (Join-Path $tfDir '.nocodb-jwt.secret') -Value $JwtSecret -NoNewline
  & $tfBin apply -auto-approve `
    -var "enable_nocodb=true" `
    -var "staff_allowed_cidrs=[`"$StaffCidr`"]" `
    -var "staff_hostname=$StaffHostname" `
    -var "nocodb_jwt_secret=$JwtSecret"

  Write-Host ""
  Write-Host "Staff ALB:" (& $tfBin output -raw staff_alb_dns_name)
  Write-Host "Staff URL:" (& $tfBin output -raw staff_url)
  Write-Host ""
  Write-Host "ACM validation records:"
  & $tfBin output -json staff_acm_dns_validation_records | ConvertFrom-Json | Format-List
  Write-Host "Cloudflare staff CNAME:"
  & $tfBin output -json cloudflare_staff_dns | ConvertFrom-Json | Format-List
  Write-Host ""
  Write-Host "If apply stalled on cert validation, add Cloudflare DNS below then run:"
  Write-Host "  pwsh C:\dev\rinx\scripts\finish-nocodb-staff.ps1 -StaffCidr `"$StaffCidr`""
} finally {
  Pop-Location
}