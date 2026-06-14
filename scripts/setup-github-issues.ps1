# Bootstrap GitHub Issues + labels + Project for RINX PAC.
# Requires: GitHub CLI (gh), authenticated — run: gh auth login
#
# Usage:
#   pwsh scripts/setup-github-issues.ps1 -Repo "mlmarkland/rinx-engine" [-CreateProject] [-SeedIssues]
#
param(
  [Parameter(Mandatory = $true)]
  [string]$Repo,
  [switch]$CreateProject,
  [switch]$SeedIssues,
  [string]$DefaultBranch = 'main'
)

$ErrorActionPreference = 'Stop'
$Root = Split-Path $PSScriptRoot -Parent
$Gh = if (Get-Command gh -ErrorAction SilentlyContinue) { 'gh' } else { 'C:\Program Files\GitHub CLI\gh.exe' }
if (-not (Test-Path (Join-Path $Root '.github\labels.json'))) {
  throw "Missing $(Join-Path $Root '.github\labels.json') — run from repo root that contains .github/"
}
$LabelsFile = Join-Path $Root '.github\labels.json'
$ConfigFile = Join-Path $Root '.github\ISSUE_TEMPLATE\config.yml'

if (-not (Test-Path $Gh) -and -not (Get-Command gh -ErrorAction SilentlyContinue)) {
  throw 'GitHub CLI (gh) not found. Install: winget install GitHub.cli'
}

& $Gh auth status 2>&1 | Out-Null
if ($LASTEXITCODE -ne 0) {
  throw 'Not logged in. Run: gh auth login'
}

Write-Host "Repository: $Repo"
Write-Host "Labels file: $LabelsFile"

# Ensure remote (optional — skip if already set)
$gitRoot = git -C $Root rev-parse --show-toplevel 2>$null
if ($gitRoot) {
  $remoteUrl = git -C $gitRoot remote get-url origin 2>$null
  if (-not $remoteUrl) {
    Write-Host "Adding git remote origin https://github.com/$Repo.git"
    git -C $gitRoot remote add origin "https://github.com/$Repo.git"
  }
}

# Patch template config contact link
if (Test-Path $ConfigFile) {
  $cfg = Get-Content $ConfigFile -Raw
  $cfg = $cfg -replace 'OWNER/REPO', $Repo
  Set-Content -Path $ConfigFile -Value $cfg -Encoding UTF8
  Write-Host "Updated ISSUE_TEMPLATE/config.yml contact link"
}

$labels = Get-Content $LabelsFile -Raw | ConvertFrom-Json
foreach ($label in $labels) {
  $name = $label.name
  $color = $label.color
  $desc = $label.description
  & $Gh label create $name --repo $Repo --color $color --description $desc --force 2>&1 | Out-Null
  Write-Host "  label: $name"
}
Write-Host "Labels synced ($($labels.Count))"

if ($CreateProject) {
  $projectTitle = 'RINX PAC — eng queue'
  Write-Host "Creating GitHub Project v2: $projectTitle"
  $projectUrl = & $Gh project create --owner ($Repo.Split('/')[0]) --title $projectTitle --format json | ConvertFrom-Json
  $projectNum = $projectUrl.number
  Write-Host "Project #$projectNum created"
  Write-Host "Open: https://github.com/users/$($Repo.Split('/')[0])/projects/$projectNum"
  Write-Host ""
  Write-Host 'Suggested Project fields (add in GitHub UI):'
  Write-Host '  Status: Triage | Ready | In progress | Verify | Done'
  Write-Host '  Priority: P0 | P1 | P2'
  Write-Host '  Queue: Task 13 | PR-12.5 | PR-17 | PR-16.5 | Infra'
  Write-Host ''
  Write-Host 'Suggested views:'
  Write-Host '  Board — group by Status'
  Write-Host '  Table — filter label:area:mobile OR label:priority:P0'
  Write-Host '  Roadmap — date field optional'
}

if ($SeedIssues) {
  Write-Host 'Seeding backlog issues from mobile E2E review…'
  $issues = @(
    @{
      title = 'PR-12.5 — Ops patron grants panel (paste rinx_sid, staff verify)'
      labels = 'type:task,priority:P1,queue:pr-12.5,surface:ops,area:patron,status:ready'
      body = @"
## Goal
Staff grant patron status from ops.rinx.win without principal bootstrap URL.

## Exit
- Paste ``rinx_sid`` → staff API verify → audit row
- Replaces break-glass ``?patron_key=`` for routine principal testing

## Queue
Maps to ``queue:pr-12.5`` · parallel to Task 13 · before PR-17 for testing velocity.

## Authoritative
``infra/LATEST-STATUS.json`` — add step when scheduled.
"@
    },
    @{
      title = 'Task 13 — Metrics + failure loop (agency-metrics.js)'
      labels = 'type:task,priority:P1,queue:task-13,surface:www,area:agency,status:ready'
      body = @"
## Goal
Ship ``agency-metrics.js`` + ``window.rinxAgencyEvents`` export per 1A plan §18.

## Exit
- Drop-off events for FIND→FIX→FINISH on mobile + desktop
- Document correction cadence in CONTEXT-PORT

## Authoritative
``infra/LATEST-STATUS.json`` currentStep: ``pr-1a-2-metrics-failure-loop``
"@
    },
    @{
      title = 'ARM rate limit — stagger or raise caps for mobile E2E / power users'
      labels = 'type:enhancement,priority:P2,area:arm,surface:api,surface:www,status:triage'
      body = @"
## Context
PR-22c caps ``POST /v1/cluster/run``. Back-to-back ARMs from same IP (tests or rapid re-ARM) can 429.

## Ideas
- Higher burst for verified patron sessions
- Client backoff already exists; document operator guidance

## Tests
``node scripts/test-mobile-e2e.mjs`` — iPhone 12 warns when run after SE ARM
"@
    },
    @{
      title = 'Mobile — verify real Safari Anedot return flow (not just verifyFromReturn)'
      labels = 'type:task,priority:P2,area:mobile,area:patron,surface:www,status:triage'
      body = @"
## Context
Playwright covers patron via ``verifyFromReturn`` and principal bootstrap. Real Anedot return on physical iPhone SE not in CI.

## Exit
Manual test checklist in issue comment + optional BrowserStack / Sauce session
"@
    }
  )

  foreach ($issue in $issues) {
    $bodyFile = Join-Path $env:TEMP "rinx-issue-body.md"
    Set-Content -Path $bodyFile -Value $issue.body -Encoding UTF8
    & $Gh issue create --repo $Repo --title $issue.title --label $issue.labels --body-file $bodyFile
    Remove-Item $bodyFile -Force
  }
  Write-Host "Seeded $($issues.Count) issues"
}

Write-Host ''
Write-Host 'Next steps:'
Write-Host "  1. Push .github/ to $Repo (branch $DefaultBranch)"
Write-Host '  2. Open Project → add automation: label area:mobile → Status Triage'
Write-Host '  3. Link Sentry → GitHub integration (optional) → tag source:sentry'
Write-Host '  4. Reference issues in commits: Fixes #N'
Write-Host ''
Write-Host 'Docs: .github/ISSUE_TRACKING.md'