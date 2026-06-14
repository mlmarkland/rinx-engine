# PR-15: Load NC voter files from S3 into Aurora (repeatable ingest).
# Does NOT auto-download from NC SoS — upload new files to S3 first, then run this.
param(
  [ValidateSet('registration', 'history', 'all')]
  [string]$FileType = 'all',
  [switch]$Force,
  [switch]$DryRun,
  [switch]$BackfillMetadata,
  [switch]$NoIfChanged,
  [string]$Bucket = 'rinx-s3-nc-vote-data-bucket-1',
  [string]$Region = 'us-east-1'
)

$ErrorActionPreference = 'Stop'
$env:Path = [System.Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [System.Environment]::GetEnvironmentVariable('Path', 'User')
$root = Split-Path $PSScriptRoot -Parent
$ingestDir = Join-Path $root 'services\nc-ingest'

$args = @('ingest.py', '--file-type', $FileType, '--bucket', $Bucket, '--region', $Region)
if ($Force) { $args += '--force' }
if ($DryRun) { $args += '--dry-run' }
if ($BackfillMetadata) { $args += '--backfill-metadata' }
if ($NoIfChanged) { $args += '--no-if-changed' }

Push-Location $ingestDir
try {
  python @args
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
} finally {
  Pop-Location
}