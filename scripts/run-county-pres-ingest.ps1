# PR-21b: Fetch MEDSL county pres file + ingest Trump 2020/2024 rows for a live state.
param(
  [string]$State = 'NC',
  [string]$InputPath = '',
  [switch]$SkipDownload,
  [switch]$ApplyDb,
  [switch]$NoWikipedia
)

$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$defaultInput = Join-Path $root 'data\reference\medsl\countypres_2000-2024.csv'
if (-not (Test-Path $defaultInput)) {
  $alt = Join-Path $root 'data\reference\medsl\countypres_2000-2024.tab'
  if (Test-Path $alt) { $defaultInput = $alt }
}
if (-not $InputPath) { $InputPath = $defaultInput }

if (-not $SkipDownload) {
  & (Join-Path $PSScriptRoot 'fetch-medsl-county-pres.ps1')
}

$outJson = Join-Path $root "data\reference\county-pres\$State.json"
$pyArgs = @(
  (Join-Path $PSScriptRoot 'ingest-county-pres-results.py'),
  '--state', $State,
  '--input', $InputPath,
  '--output', $outJson
)
if ($ApplyDb) {
  $env:RINX_STAFF_OPS_SYNC = '1'
  if (-not $env:AWS_ACCESS_KEY_ID) {
    aws configure export-credentials --format env-no-export | ForEach-Object {
      if ($_ -match '^([^=]+)=(.+)$') {
        Set-Item -Path "env:$($matches[1])" -Value $matches[2].Trim('"')
      }
    }
  }
  $pyArgs += '--apply-db'
}
if ($NoWikipedia) { $pyArgs += '--no-wikipedia' }

python @pyArgs
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }