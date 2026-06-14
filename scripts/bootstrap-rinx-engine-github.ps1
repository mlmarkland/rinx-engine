# Finish GitHub bootstrap for mlmarkland/rinx-engine (private).
# Prereq: gh auth login (as mlmarkland)
#
#   pwsh scripts/bootstrap-rinx-engine-github.ps1
param(
  [string]$Repo = 'mlmarkland/rinx-engine',
  [switch]$SkipPush
)

$ErrorActionPreference = 'Stop'
$Root = Split-Path $PSScriptRoot -Parent
$Gh = if (Get-Command gh -ErrorAction SilentlyContinue) { 'gh' } else { 'C:\Program Files\GitHub CLI\gh.exe' }

if (-not (Test-Path $Gh) -and -not (Get-Command gh -ErrorAction SilentlyContinue)) {
  throw 'GitHub CLI not found. Install: winget install GitHub.cli'
}

& $Gh auth status 2>&1 | Out-Null
if ($LASTEXITCODE -ne 0) {
  throw 'Not logged in. Run: gh auth login'
}

Push-Location $Root
try {
  $remote = git remote get-url origin 2>$null
  if (-not $remote) {
    Write-Host "Creating private repo $Repo and adding origin…"
    & $Gh repo create $Repo `
      --private `
      --description 'RINX PAC engineering — www, ops, API, infra (supersedes rinx-archive)' `
      --source . `
      --remote origin `
      --disable-wiki 2>&1 | Out-Host
    if ($LASTEXITCODE -ne 0) {
      $exists = & $Gh repo view $Repo --json name -q .name 2>$null
      if ($exists) {
        git remote add origin "https://github.com/$Repo.git" 2>$null
      } else {
        throw "gh repo create failed for $Repo"
      }
    }
  } else {
    Write-Host "Origin already set: $remote"
  }

  if (-not $SkipPush) {
    git branch -M main
    git push -u origin main
  }

  Write-Host 'Applying repo security settings…'
  & $Gh api -X PUT "repos/$Repo/vulnerability-alerts" 2>&1 | Out-Null
  & $Gh api -X PUT "repos/$Repo/automated-security-fixes" 2>&1 | Out-Null
  & $Gh repo edit $Repo --enable-issues=true 2>&1 | Out-Null

  Write-Host 'Syncing labels, Project, seed issues…'
  & $PSScriptRoot/setup-github-issues.ps1 -Repo $Repo -CreateProject -SeedIssues

  Write-Host ''
  Write-Host "Done. Repository: https://github.com/$Repo"
  Write-Host 'Project: GitHub → Projects → RINX PAC — eng queue'
} finally {
  Pop-Location
}