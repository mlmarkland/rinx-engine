# Complete nocoDB staff deploy after Cloudflare DNS records are added.
param(
  [string]$StaffCidr = '74.219.29.147/32',
  [string]$Region = 'us-east-1'
)

$ErrorActionPreference = 'Stop'
$tfDir = 'C:\dev\rinx\infra\terraform\environments\staging'
$tf = 'C:\dev\rinx\tools\terraform\terraform.exe'
if (-not (Test-Path $tf)) { $tf = 'terraform' }

$jwtFile = Join-Path $tfDir '.nocodb-jwt.secret'
if (-not (Test-Path $jwtFile)) {
  throw "Missing $jwtFile — re-run deploy-nocodb-staff.ps1 or restore JWT from backup"
}
$jwt = Get-Content $jwtFile -Raw

aws configure export-credentials --format env-no-export | ForEach-Object {
  if ($_ -match '^([^=]+)=(.+)$') {
    Set-Item -Path "env:$($matches[1])" -Value $matches[2].Trim('"')
  }
}

Push-Location $tfDir
try {
  & $tf apply -auto-approve `
    -var "enable_nocodb=true" `
    -var "staff_allowed_cidrs=[`"$StaffCidr`"]" `
    -var "nocodb_jwt_secret=$jwt"

  Write-Host ""
  Write-Host "Staff URL: https://staff.rinx.win"
  Write-Host "ALB:" (& $tf output -raw staff_alb_dns_name)
} finally {
  Pop-Location
}