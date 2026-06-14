# PR-21b: Run Tier B COI engine (adjacency + voter behavior + county pres results).
param(
  [string]$State = 'NC',
  [switch]$Persist,
  [string]$Output = ''
)

$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent

$env:RINX_STAFF_OPS_SYNC = '1'
if (-not $env:AWS_ACCESS_KEY_ID) {
  aws configure export-credentials --format env-no-export | ForEach-Object {
    if ($_ -match '^([^=]+)=(.+)$') {
      Set-Item -Path "env:$($matches[1])" -Value $matches[2].Trim('"')
    }
  }
}

$pyArgs = @(
  (Join-Path $PSScriptRoot 'run-coi-tier-b.py'),
  '--state', $State
)
if ($Persist) { $pyArgs += '--persist' }
if ($Output) { $pyArgs += '--output', $Output }

python @pyArgs
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }