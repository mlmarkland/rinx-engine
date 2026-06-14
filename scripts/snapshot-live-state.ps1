# Capture live production state locally for hot rollback before risky deploys.
param(
  [string]$Label = "pr-16-pre-deploy",
  [string]$Region = 'us-east-1',
  [string]$ClusterArn = 'arn:aws:rds:us-east-1:100002491542:cluster:rinx-voter-data-1',
  [string]$SecretArn = 'arn:aws:secretsmanager:us-east-1:100002491542:secret:rds-db-credentials/cluster-64T2ZW3FI4QNS6TYPEBPIV42EY/rinxvoteradmin/1780809719016-gkuyl0',
  [string]$Database = 'postgres',
  [string]$EcsCluster = 'rinx-staging-cluster',
  [string]$EcsService = 'rinx-staging-targeting-api',
  [string]$EcrRepo = 'rinx-targeting-api'
)

$ErrorActionPreference = 'Stop'
$Root = Split-Path $PSScriptRoot -Parent
$Stamp = Get-Date -Format 'yyyy-MM-ddTHHmmss'
$OutDir = Join-Path $Root "infra\snapshots\$Label-$Stamp"
New-Item -ItemType Directory -Path $OutDir -Force | Out-Null

if (-not $env:AWS_ACCESS_KEY_ID) {
  aws configure export-credentials --format env-no-export | ForEach-Object {
    if ($_ -match '^([^=]+)=(.+)$') {
      Set-Item -Path "env:$($matches[1])" -Value $matches[2].Trim('"')
    }
  }
}

function Save-Json([string]$Name, $Object) {
  $path = Join-Path $OutDir $Name
  $Object | ConvertTo-Json -Depth 20 | Set-Content -Path $path -Encoding UTF8
  Write-Host "  saved $Name"
}

function Save-Text([string]$Name, [string]$Text) {
  Set-Content -Path (Join-Path $OutDir $Name) -Value $Text -Encoding UTF8
  Write-Host "  saved $Name"
}

function Invoke-RdsQuery([string]$Sql) {
  $payload = @{
    resourceArn = $ClusterArn
    secretArn = $SecretArn
    database = $Database
    sql = $Sql
    includeResultMetadata = $true
  } | ConvertTo-Json -Compress
  $tmp = Join-Path $env:TEMP "rinx-snapshot-rds-$([guid]::NewGuid()).json"
  Set-Content -Path $tmp -Value $payload -Encoding UTF8
  $raw = aws rds-data execute-statement --region $Region --cli-input-json "file://$tmp" --output json
  Remove-Item $tmp -Force -ErrorAction SilentlyContinue
  return ($raw | ConvertFrom-Json)
}

function Fetch-Url([string]$Url) {
  try {
    $res = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 30
    return @{
      url = $Url
      status = [int]$res.StatusCode
      body = $res.Content
      ok = $true
    }
  } catch {
    $status = $null
    $body = $_.Exception.Message
    if ($_.Exception.Response) {
      $status = [int]$_.Exception.Response.StatusCode
      try {
        $reader = New-Object System.IO.StreamReader($_.Exception.Response.GetResponseStream())
        $body = $reader.ReadToEnd()
      } catch { }
    }
    return @{
      url = $Url
      status = $status
      body = $body
      ok = $false
    }
  }
}

Write-Host "Snapshot -> $OutDir"

$meta = @{
  label = $Label
  capturedAt = (Get-Date).ToUniversalTime().ToString('o')
  purpose = 'Hot rollback baseline before PR-16 deploy'
  account = '100002491542'
  region = $Region
}
Save-Json 'meta.json' $meta

Write-Host 'HTTP probes ...'
$probes = @(
  'https://api.rinx.win/v1/health',
  'https://api.rinx.win/v1/staff/health',
  'https://api.rinx.win/v1/public/map-state',
  'https://www.rinx.win/api/v1/health',
  'https://www.rinx.win/api/map-state',
  'https://www.rinx.win/api/v1/public/map-state',
  'https://ops.rinx.win/'
)
$probeResults = @()
foreach ($url in $probes) {
  $probeResults += Fetch-Url $url
}
Save-Json 'http-probes.json' $probeResults

Write-Host 'ECS + ECR ...'
$ecsPath = Join-Path $OutDir 'ecs-service.json'
aws ecs describe-services --cluster $EcsCluster --services $EcsService --region $Region --output json | Set-Content -Path $ecsPath -Encoding UTF8
Write-Host '  saved ecs-service.json'
$ecsService = Get-Content $ecsPath -Raw | ConvertFrom-Json
$taskDefArn = $null
if ($ecsService.services -and $ecsService.services.Count -gt 0) {
  $taskDefArn = $ecsService.services[0].taskDefinition
}
if ($taskDefArn) {
  $taskDefPath = Join-Path $OutDir 'ecs-task-definition.json'
  aws ecs describe-task-definition --task-definition $taskDefArn --region $Region --output json | Set-Content -Path $taskDefPath -Encoding UTF8
  Write-Host '  saved ecs-task-definition.json'
} else {
  Write-Warning 'ECS service not found in describe-services response'
}

$ecrPath = Join-Path $OutDir 'ecr-image-latest.json'
aws ecr describe-images --repository-name $EcrRepo --image-ids imageTag=latest --region $Region --output json 2>$null | Set-Content -Path $ecrPath -Encoding UTF8
if ((Get-Item $ecrPath).Length -gt 4) { Write-Host '  saved ecr-image-latest.json' }

Write-Host 'Aurora staff_ops ...'
$aurora = @{}
$queries = @{
  job_counts = @"
SELECT status, review_status, COUNT(*)::int AS n
FROM staff_ops.rinx_targeting_jobs
GROUP BY status, review_status
ORDER BY status, review_status
"@
  recent_jobs = @"
SELECT job_id, status, review_status, preset, segment_count, voter_count,
       array_length(districts, 1) AS district_count, completed_at
FROM staff_ops.rinx_targeting_jobs
ORDER BY completed_at DESC NULLS LAST
LIMIT 25
"@
  commit_audit = @"
SELECT audit_id, job_id, action, actor, created_at
FROM staff_ops.rinx_commit_audit
ORDER BY created_at DESC
LIMIT 25
"@
  overlay_tables = @"
SELECT table_name
FROM information_schema.tables
WHERE table_schema = 'staff_ops'
  AND table_name IN ('rinx_map_overlay_state', 'rinx_map_merge_signals')
ORDER BY table_name
"@
}

foreach ($key in $queries.Keys) {
  try {
    $aurora[$key] = Invoke-RdsQuery $queries[$key]
  } catch {
    $aurora[$key] = @{ error = $_.Exception.Message }
  }
}

if ($aurora.overlay_tables.records -and $aurora.overlay_tables.records.Count -gt 0) {
  foreach ($extra in @('overlay_state', 'merge_signal_count')) {
    try {
      if ($extra -eq 'overlay_state') {
        $aurora[$extra] = Invoke-RdsQuery 'SELECT * FROM staff_ops.rinx_map_overlay_state'
      } else {
        $aurora[$extra] = Invoke-RdsQuery 'SELECT COUNT(*)::int AS n FROM staff_ops.rinx_map_merge_signals'
      }
    } catch {
      $aurora[$extra] = @{ error = $_.Exception.Message }
    }
  }
}

Save-Json 'aurora-staff-ops.json' $aurora

Write-Host 'Copy deploy bundles ...'
$bundleDirs = @(
  @{ src = Join-Path $Root 'deploy'; dst = 'bundles-www' }
  @{ src = Join-Path $Root 'ops-deploy'; dst = 'bundles-ops' }
  @{ src = 'C:\dev\rinx-deploy'; dst = 'bundles-www-alias' }
  @{ src = 'C:\dev\rinx-deploy-ops'; dst = 'bundles-ops-alias' }
)
foreach ($b in $bundleDirs) {
  if (Test-Path $b.src) {
    $dest = Join-Path $OutDir $b.dst
    Copy-Item -Path $b.src -Destination $dest -Recurse -Force
    Write-Host "  copied $($b.src) -> $($b.dst)"
  }
}

if (Test-Path (Join-Path $Root '.git')) {
  Push-Location $Root
  Save-Text 'git-rev.txt' (git rev-parse HEAD 2>$null)
  Save-Text 'git-status.txt' (git status --short 2>$null)
  Pop-Location
}

$rollback = @"
# Hot rollback — $($meta.capturedAt)

Snapshot: ``$OutDir``

## Cloudflare Pages (fastest)

```powershell
cd C:\dev\rinx
npx wrangler pages deploy "$OutDir\bundles-www" --project-name rinx-win --branch main --commit-dirty=true
npx wrangler pages deploy "$OutDir\bundles-ops" --project-name rinx-ops --branch production --commit-dirty=true
```

Or copy bundles back then deploy:

```powershell
Copy-Item -Recurse -Force "$OutDir\bundles-www\*" C:\dev\rinx\deploy\
Copy-Item -Recurse -Force "$OutDir\bundles-ops\*" C:\dev\rinx\ops-deploy\
node scripts/deploy-cloudflare.mjs --www --ops
```

## ECS targeting-api

Previous task definition: ``$(if ($taskDefArn) { $taskDefArn } else { 'see ecs-service.json' })``

```powershell
aws ecs update-service --cluster $EcsCluster --service $EcsService `
  --task-definition $taskDefArn --force-new-deployment --region $Region
```

If ECR ``:latest`` was overwritten, use digest from ``ecr-image-latest.json`` in this folder.

## Aurora (PR-16 migration only)

If ``010_map_overlay.sql`` causes issues and no production overlay was committed:

```sql
DROP TABLE IF EXISTS staff_ops.rinx_map_merge_signals;
DROP TABLE IF EXISTS staff_ops.rinx_map_overlay_state;
DROP INDEX IF EXISTS staff_ops.idx_staff_jobs_status_review;
```

API without PR-16 routes still works on prior image; new routes 404 until redeployed.

## Verify rollback

- ``GET https://api.rinx.win/v1/health`` — staffOpsSync true
- ``GET https://www.rinx.win`` — map loads
- ``GET https://ops.rinx.win`` — Segment Studio loads
"@

Save-Text 'ROLLBACK.md' $rollback

Write-Host "`nOK: snapshot at $OutDir"
Write-Host "Read ROLLBACK.md in that folder for hot rollback steps."