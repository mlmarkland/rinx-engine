# Publish infra ops docs to S3 (canonical AWS-discoverable copy).
param(
  [string]$Bucket = 'rinx-s3-nc-vote-data-bucket-1',
  [string]$Prefix = 'ops/architecture',
  [string]$InfraRoot = (Join-Path (Split-Path -Parent $MyInvocation.MyCommand.Path) '..\infra')
)

$ErrorActionPreference = 'Stop'
$dest = "s3://$Bucket/$Prefix"

$files = @(
  'ARCHITECTURE-AND-OPS.md',
  'FUTURE-ARCHITECTURE.md',
  'LATEST-STATUS.json',
  'SESSION-LATEST.json',
  'COG-RUNBOOK.md',
  'SWARM-ORCHESTRATOR-CONTRACT.md',
  'cog-policy.json',
  'cog-gate-catalog.json',
  'README.md'
)

$handoffDoc = Join-Path (Split-Path -Parent $InfraRoot) 'docs\handoff\CORPORATE-AWS-PHASE3-HANDOFF.md'
if (Test-Path $handoffDoc) {
  Write-Host "Upload $handoffDoc -> $dest/CORPORATE-AWS-PHASE3-HANDOFF.md"
  aws s3 cp $handoffDoc "$dest/CORPORATE-AWS-PHASE3-HANDOFF.md" --content-type 'text/markdown'
}

$extraDocs = @(
  (Join-Path (Split-Path -Parent $InfraRoot) 'docs\CONTEXT-PORT.md'),
  (Join-Path (Split-Path -Parent $InfraRoot) 'docs\ROADMAP-REEVAL-2026-06-12.md'),
  (Join-Path (Split-Path -Parent $InfraRoot) 'docs\PR-16-studio-hitl.md'),
  (Join-Path (Split-Path -Parent $InfraRoot) 'docs\PR-21a-arm-geo-scope.md'),
  (Join-Path (Split-Path -Parent $InfraRoot) 'docs\PR-22-infra-hardening.md'),
  (Join-Path (Split-Path -Parent $InfraRoot) 'docs\CAMPAIGN-MODES.md'),
  (Join-Path (Split-Path -Parent $InfraRoot) 'docs\ANEDOT-ZAPIER-EXPLORATION.md'),
  (Join-Path (Split-Path -Parent $InfraRoot) 'SESSION-RETURN.md')
)

foreach ($name in $files) {
  $local = Join-Path $InfraRoot $name
  if (-not (Test-Path $local)) { throw "Missing $local" }
  Write-Host "Upload $local -> $dest/$name"
  $ctype = if ($name.EndsWith('.json')) { 'application/json' } else { 'text/markdown' }
  aws s3 cp $local "$dest/$name" --content-type $ctype
}

foreach ($local in $extraDocs) {
  if (-not (Test-Path $local)) { throw "Missing $local" }
  $name = Split-Path -Leaf $local
  Write-Host "Upload $local -> $dest/$name"
  aws s3 cp $local "$dest/$name" --content-type 'text/markdown'
}

$index = @"
RINX PAC — Operations & Architecture docs
Last publish: $(Get-Date -Format 'yyyy-MM-ddTHH:mm:ssK')

Files in this prefix:
  ARCHITECTURE-AND-OPS.md  — full system architecture and runbook
  FUTURE-ARCHITECTURE.md   — Anedot ingest, event plane, agent swarm (spec)
  LATEST-STATUS.json       — last step / next step / continuityMode (machine-readable)
  SESSION-LATEST.json      — Grok session ID + Anedot/Zapier open work
  SESSION-RETURN.md        — one-page session resume
  ANEDOT-ZAPIER-EXPLORATION.md — Zapier use cases; programmatic donate wiring
  COG-RUNBOOK.md           — principal unreachable / violence continuity playbook
  SWARM-ORCHESTRATOR-CONTRACT.md — Grok swarm machine-plane contract
  cog-policy.json          — dead-man, break-glass, alert templates
  cog-gate-catalog.json    — KYC gate definitions
  CONTEXT-PORT.md          — session handoff / bootstrap prompt
  CORPORATE-AWS-PHASE3-HANDOFF.md — RINX satellite migration (blocked on Malibu Phase 2)
  ROADMAP-REEVAL-2026-06-12.md — mid-roadmap reevaluation & reprioritization
  PR-16-studio-hitl.md     — ARM Review + public map commit (shipped)
  PR-21a-arm-geo-scope.md  — Donor ARM county/precinct + adaptive floor (shipped)
  CAMPAIGN-MODES.md        — Campaign 1/2 ontology & map colors
  README.md                — index

Local mirror: C:\dev\rinx\infra\

Refresh: pwsh C:\dev\rinx\scripts\publish-ops-docs.ps1
"@

$tmp = Join-Path $env:TEMP 'rinx-ops-readme.txt'
Set-Content -Path $tmp -Value $index -Encoding UTF8
aws s3 cp $tmp "$dest/README.txt" --content-type 'text/plain'
Remove-Item $tmp -Force

Write-Host "Published to $dest/"
aws s3 ls "$dest/"