# PR-21b: Download MEDSL County Presidential Election Returns 2000-2024 (Harvard Dataverse).
# License: CC0 1.0 — https://doi.org/10.7910/DVN/VOQCHQ
# Note: Dataverse may require a one-time guestbook submission before API download works.
param(
  [string]$OutDir = (Join-Path (Split-Path $PSScriptRoot -Parent) 'data\reference\medsl'),
  [string]$OutFile = 'countypres_2000-2024.csv',
  [int]$DatafileId = 13573089,
  [switch]$SkipDownload
)

$ErrorActionPreference = 'Stop'
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$dest = Join-Path $OutDir $OutFile

if ($SkipDownload) {
  if (-not (Test-Path $dest)) { throw "SkipDownload set but file missing: $dest" }
  Write-Host "Using existing MEDSL file: $dest"
  exit 0
}

Write-Host "Downloading MEDSL county presidential returns -> $dest"
$tmp = Join-Path $env:TEMP 'rinx-medsl-countypres.tab'
curl.exe -fsSL "https://dataverse.harvard.edu/api/access/datafile/$DatafileId" -o $tmp 2>$null
if ($LASTEXITCODE -ne 0 -or -not (Test-Path $tmp) -or (Get-Item $tmp).Length -lt 1000) {
  if (Test-Path $tmp) {
    $err = Get-Content $tmp -Raw
    if ($err -match 'Guestbook') { Write-Host $err }
    Remove-Item $tmp -Force -ErrorAction SilentlyContinue
  }
  Write-Host @"

MEDSL download blocked (Harvard Dataverse guestbook).
One-time manual step:
  1. Open https://doi.org/10.7910/DVN/VOQCHQ
  2. Download countypres_2000-2024.tab (submit guestbook: name, email, institution, position)
  3. Save to: $dest
Then re-run: pwsh scripts/run-county-pres-ingest.ps1 -SkipDownload

License: CC0 1.0 (public domain). Cite DOI 10.7910/DVN/VOQCHQ in reference.county_pres_results.
"@
  if (Test-Path $dest) {
    Write-Host "Found existing cached file — continuing with $dest"
    exit 0
  }
  exit 1
}

Move-Item -Force $tmp $dest
Write-Host "OK: $(Get-Item $dest | Select-Object -ExpandProperty Length) bytes -> $dest"