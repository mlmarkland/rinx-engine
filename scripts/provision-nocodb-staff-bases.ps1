# PR-14.1: Idempotent nocoDB staff workflow setup via Meta API.
param(
  [string]$NocoUrl = 'https://staff.rinx.win',
  [string]$AdminSecretId = 'nocoDB-admin-credentials',
  [string]$ReadonlySecretId = 'rinx/nocodb-readonly',
  [string]$IntegrationId = 'intfcsm92mlgyawe4',
  [string]$BaseTitle = 'RINX Staff Workflow',
  [string]$Region = 'us-east-1',
  [string]$ClusterArn = 'arn:aws:rds:us-east-1:100002491542:cluster:rinx-voter-data-1',
  [string]$AdminSecretArn = 'arn:aws:secretsmanager:us-east-1:100002491542:secret:rds-db-credentials/cluster-64T2ZW3FI4QNS6TYPEBPIV42EY/rinxvoteradmin/1780809719016-gkuyl0',
  [switch]$SkipDelete,
  [switch]$SkipDbGrants,
  [switch]$WhatIf
)

$ErrorActionPreference = 'Stop'

function Get-NocoAuth {
  param([hashtable]$Headers, [string]$Url)
  $secretJson = aws secretsmanager get-secret-value --secret-id $AdminSecretId --region $Region --query SecretString --output text
  $secret = $secretJson | ConvertFrom-Json
  $email = ($secret.PSObject.Properties | Select-Object -First 1).Name
  $password = ($secret.PSObject.Properties | Select-Object -First 1).Value
  $body = @{ email = $email; password = $password } | ConvertTo-Json
  $signin = Invoke-RestMethod -Uri "$Url/api/v1/auth/user/signin" -Method POST -Body $body -ContentType 'application/json'
  $Headers['xc-auth'] = $signin.token
  Write-Host 'Signed in to nocoDB.'
}

function Invoke-Noco {
  param(
    [hashtable]$Headers,
    [string]$Url,
    [string]$Method = 'GET',
    [string]$Path,
    $Body = $null
  )
  $uri = "$Url$Path"
  $params = @{ Uri = $uri; Method = $Method; Headers = $Headers }
  if ($null -ne $Body) {
    $params.Body = ($Body | ConvertTo-Json -Depth 12 -Compress)
    $params.ContentType = 'application/json'
  }
  if ($WhatIf -and $Method -ne 'GET') {
    Write-Host "WHATIF $Method $Path"
    return $null
  }
  return Invoke-RestMethod @params
}

function Invoke-RdsSql {
  param([string]$Sql)
  $payload = @{
    resourceArn = $ClusterArn
    secretArn = $AdminSecretArn
    database = 'postgres'
    sql = $Sql
  } | ConvertTo-Json -Compress
  $tmp = Join-Path $env:TEMP 'rinx-rds-provision.json'
  Set-Content -Path $tmp -Value $payload -Encoding UTF8
  aws rds-data execute-statement --region $Region --cli-input-json "file://$tmp" | Out-Null
}

function Ensure-ReadonlyGrants {
  param([string]$NocodbUser)
  Write-Host "Ensuring $NocodbUser is scoped to staff_ops only ..."
  $grants = @(
    "REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM `"$NocodbUser`""
    "REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM `"$NocodbUser`""
    "REVOKE USAGE ON SCHEMA public FROM `"$NocodbUser`""
    "ALTER ROLE `"$NocodbUser`" SET search_path TO staff_ops"
    "GRANT USAGE ON SCHEMA staff_ops TO `"$NocodbUser`""
    "REVOKE ALL PRIVILEGES ON staff_ops.v_nc_registration_by_cd FROM `"$NocodbUser`""
    "REVOKE ALL PRIVILEGES ON staff_ops.v_nc_history_stats FROM `"$NocodbUser`""
    "REVOKE ALL PRIVILEGES ON staff_ops.v_arm_jobs FROM `"$NocodbUser`""
    "GRANT USAGE ON SCHEMA public TO `"$NocodbUser`""
    "GRANT SELECT ON public.rinx_ingest_runs TO `"$NocodbUser`""
    "GRANT SELECT ON staff_ops.rinx_commit_audit TO `"$NocodbUser`""
    "GRANT SELECT ON staff_ops.v_ingest_runs TO `"$NocodbUser`""
    "GRANT SELECT ON staff_ops.v_commit_audit TO `"$NocodbUser`""
    "GRANT SELECT ON staff_ops.v_ingest_latest TO `"$NocodbUser`""
    "GRANT SELECT, UPDATE (review_status, reviewed_at, reviewed_by, review_note) ON staff_ops.rinx_targeting_jobs TO `"$NocodbUser`""
    "GRANT SELECT ON staff_ops.rinx_targeting_jobs TO `"$NocodbUser`""
    "GRANT SELECT ON staff_ops.rinx_segment_exports TO `"$NocodbUser`""
    "GRANT SELECT ON staff_ops.v_segment_queue TO `"$NocodbUser`""
  )
  foreach ($g in $grants) {
    if ($WhatIf) { Write-Host "WHATIF $g"; continue }
    Invoke-RdsSql ($g + ';')
  }
}

function Wait-SourceReady {
  param([hashtable]$Headers, [string]$Url, [string]$BaseId, [int]$MaxSeconds = 90)
  $deadline = (Get-Date).AddSeconds($MaxSeconds)
  while ((Get-Date) -lt $deadline) {
    $base = Invoke-Noco -Headers $Headers -Url $Url -Path "/api/v2/meta/bases/$BaseId"
    $ext = $base.sources | Where-Object { $_.fk_integration_id -eq $IntegrationId -and -not $_.is_meta } | Select-Object -First 1
    if ($ext) { return $ext }
    Start-Sleep -Seconds 3
  }
  throw 'Timed out waiting for external source on base.'
}

function Get-SourceSchemaConfig {
  param([string]$Database = 'postgres')
  return @{
    schema = 'staff_ops'
    schemas = @('staff_ops')
    database = $Database
    includeSchemas = @('staff_ops')
    searchPath = @('staff_ops')
  }
}

function Set-SourceSchemaConfig {
  param(
    [hashtable]$Headers,
    [string]$Url,
    [string]$BaseId,
    [string]$SourceId,
    [switch]$Writable
  )
  $body = @{ config = (Get-SourceSchemaConfig) }
  if ($Writable) { $body.is_schema_readonly = $false }
  Invoke-Noco -Headers $Headers -Url $Url -Method PATCH -Path "/api/v2/meta/bases/$BaseId/sources/$SourceId" -Body $body | Out-Null
}

function Get-StaffOpsDiffCount {
  param([hashtable]$Headers, [string]$Url, [string]$BaseId, [string]$SourceId)
  $diff = Invoke-Noco -Headers $Headers -Url $Url -Path "/api/v2/meta/bases/$BaseId/meta-diff/$SourceId"
  $items = @($diff)
  if ($diff.PSObject.Properties.Name -contains 'tables') { $items = @($diff.tables) }
  $core = @('v_ingest_latest', 'v_ingest_runs', 'rinx_targeting_jobs', 'v_commit_audit', 'v_segment_queue')
  $names = @($items | ForEach-Object { $_.table_name })
  $coreMatch = @($core | Where-Object { $names -contains $_ }).Count
  return @{ total = $items.Count; names = $names; match = $coreMatch; hasSegment = $names -contains 'v_segment_queue' }
}

function Wait-MetaSync {
  param(
    [hashtable]$Headers,
    [string]$Url,
    [string]$BaseId,
    [string]$SourceId,
    [int]$MinTables = 5,
    [int]$MaxSeconds = 180,
    [switch]$Force
  )
  if ($WhatIf) { return }
  if (-not $Force) {
    $existing = (Invoke-Noco -Headers $Headers -Url $Url -Path "/api/v2/meta/bases/$BaseId/tables").list
    if ($existing.Count -ge $MinTables) {
      Write-Host "Tables already present ($($existing.Count)); skipping meta sync."
      return
    }
  }
  $pre = Get-StaffOpsDiffCount -Headers $Headers -Url $Url -BaseId $BaseId -SourceId $SourceId
  Write-Host "Meta-diff before sync: $($pre.total) tables — $($pre.names -join ', ')"
  if ($pre.match -lt 4) {
    throw "Meta-diff missing staff_ops workflow tables (found $($pre.match)/4). Check readonly grants and source schema."
  }
  try {
    $job = Invoke-Noco -Headers $Headers -Url $Url -Method POST -Path "/api/v1/db/meta/projects/$BaseId/meta-diff/$SourceId" -Body @{}
    Write-Host "Meta sync job: $($job.id)"
  } catch {
    if ($_.ErrorDetails.Message -match 'already in progress') {
      Write-Host 'Meta sync already running; waiting...'
    } else { throw }
  }
  $deadline = (Get-Date).AddSeconds($MaxSeconds)
  while ((Get-Date) -lt $deadline) {
    Start-Sleep -Seconds 4
    $tables = Invoke-Noco -Headers $Headers -Url $Url -Path "/api/v2/meta/bases/$BaseId/tables"
    $names = @($tables.list | ForEach-Object { $_.table_name })
    $coreCount = ($names | Where-Object { $_ -match '^(v_ingest|rinx_targeting|v_commit)' }).Count
    $hasSegment = $names -contains 'rinx_segment_exports'
    if ($tables.list.Count -ge 4 -and $coreCount -ge 4 -and ($hasSegment -or $tables.list.Count -ge $MinTables)) {
      Write-Host "Meta sync complete ($($tables.list.Count) tables): $($names -join ', ')"
      return
    }
  }
  throw 'Meta sync timed out before staff_ops tables appeared.'
}

function Remove-AutoLinkColumns {
  param(
    [hashtable]$Headers,
    [string]$Url,
    [string]$TableId,
    [string]$TableName = ''
  )
  $meta = Invoke-Noco -Headers $Headers -Url $Url -Path "/api/v2/meta/tables/$TableId"
  foreach ($c in $meta.columns) {
    if ($c.uidt -in @('Links', 'LinkToAnotherRecord', 'Rollup', 'Lookup', 'Formula')) {
      try {
        Invoke-Noco -Headers $Headers -Url $Url -Method DELETE -Path "/api/v2/meta/columns/$($c.id)" | Out-Null
        Write-Host "Removed auto-inferred column $($c.column_name) ($($c.uidt)) on $TableName"
      } catch {
        Write-Host "Skip auto column $($c.column_name) on ${TableName}: $($_.Exception.Message)"
      }
    }
  }
}

function Set-ViewColumnVisibility {
  param(
    [hashtable]$Headers,
    [string]$Url,
    [string]$ViewId,
    [string[]]$HideColumnNames,
    [object]$TableMeta
  )
  $cols = Invoke-Noco -Headers $Headers -Url $Url -Path "/api/v2/meta/views/$ViewId/columns"
  $nameById = @{}
  foreach ($c in $TableMeta.columns) { $nameById[$c.id] = $c.column_name }
  foreach ($vc in $cols.list) {
    $name = $nameById[$vc.fk_column_id]
    if ($HideColumnNames -contains $name) {
      $null = Invoke-Noco -Headers $Headers -Url $Url -Method PATCH -Path "/api/v1/db/meta/views/$ViewId/columns/$($vc.id)" -Body @{ show = $false }
      Write-Host "  hide column $name on view $ViewId"
    }
  }
}

# --- main ---
$headers = @{}
Get-NocoAuth -Headers $headers -Url $NocoUrl

$ro = aws secretsmanager get-secret-value --secret-id $ReadonlySecretId --region $Region --query SecretString --output text | ConvertFrom-Json
if (-not $SkipDbGrants) {
  & (Join-Path $PSScriptRoot 'apply-segment-exports-migration.ps1') -Region $Region -ClusterArn $ClusterArn -SecretArn $AdminSecretArn
  Ensure-ReadonlyGrants -NocodbUser $ro.username
  & (Join-Path $PSScriptRoot 'apply-nocodb-staff-owner.ps1') -Region $Region -ClusterArn $ClusterArn -SecretArn $AdminSecretArn
}

$intConfig = @{
  client = 'pg'
  connection = @{
    host = $ro.host
    port = "$($ro.port)"
    user = $ro.username
    password = $ro.password
    database = $ro.dbname
    ssl = @{ rejectUnauthorized = $false }
  }
  searchPath = @('staff_ops')
}
$intBody = @{
  title = 'RINX Staff Ops (Aurora)'
  type = 'database'
  sub_type = 'pg'
  config = $intConfig
}
try {
  Invoke-Noco -Headers $headers -Url $NocoUrl -Method PATCH -Path "/api/v2/meta/integrations/$IntegrationId" -Body $intBody | Out-Null
  Write-Host "Integration $IntegrationId patched (database=$($ro.dbname), searchPath=staff_ops)."
} catch {
  $createdInt = Invoke-Noco -Headers $headers -Url $NocoUrl -Method POST -Path '/api/v2/meta/integrations' -Body $intBody
  $IntegrationId = $createdInt.id
  Write-Host "Created integration $IntegrationId (database=$($ro.dbname), searchPath=staff_ops)."
}

$keep = @{
  'v_ingest_latest' = 'NC file ingest (latest)'
  'v_ingest_runs' = 'NC file ingest (history)'
  'rinx_targeting_jobs' = 'Donor strike queue'
  'v_commit_audit' = 'Commit audit'
  'v_segment_queue' = 'Segment pull queue'
}
$remove = @(
  'v_arm_jobs', 'v_nc_registration_by_cd', 'v_nc_history_stats', 'rinx_commit_audit',
  'rinx_segment_definitions', 'rinx_segment_exports', 'rinx_commit_audit'
)

if (-not $SkipDelete) {
  $bases = Invoke-Noco -Headers $headers -Url $NocoUrl -Path '/api/v2/meta/bases'
  foreach ($b in $bases.list) {
    Invoke-Noco -Headers $headers -Url $NocoUrl -Method DELETE -Path "/api/v2/meta/bases/$($b.id)" | Out-Null
    Write-Host "Deleted base: $($b.title)"
  }
}

$created = Invoke-Noco -Headers $headers -Url $NocoUrl -Method POST -Path '/api/v2/meta/bases' -Body @{
  title = $BaseTitle
  meta = @{ iconColor = '#7D26CD' }
}
$baseId = $created.id
Write-Host "Created base $BaseTitle ($baseId)"

Invoke-Noco -Headers $headers -Url $NocoUrl -Method POST -Path "/api/v2/meta/bases/$baseId/sources" -Body @{
  fk_integration_id = $IntegrationId
  alias = 'rinx-staff-ops'
  is_schema_readonly = $false
  config = (Get-SourceSchemaConfig -Database $ro.dbname)
} | Out-Null
Write-Host 'Linked external source (schema=staff_ops).'

$source = Wait-SourceReady -Headers $headers -Url $NocoUrl -BaseId $baseId
$sourceId = $source.id
Write-Host "External source: $sourceId ($($source.alias))"

Set-SourceSchemaConfig -Headers $headers -Url $NocoUrl -BaseId $baseId -SourceId $sourceId -Writable
Write-Host 'Source schema config applied (includeSchemas=staff_ops).'

$preTables = (Invoke-Noco -Headers $headers -Url $NocoUrl -Path "/api/v2/meta/bases/$baseId/tables").list
foreach ($t in $preTables) {
  try {
    Invoke-Noco -Headers $headers -Url $NocoUrl -Method DELETE -Path "/api/v2/meta/tables/$($t.id)" | Out-Null
    Write-Host "Cleared table/view: $($t.table_name)"
  } catch {
    Write-Host "Skip clear $($t.table_name) (nocoDB meta only)."
  }
}

Wait-MetaSync -Headers $headers -Url $NocoUrl -BaseId $baseId -SourceId $sourceId -Force -MinTables 5

function Remove-NocoTableMeta {
  param([hashtable]$Headers, [string]$Url, [object]$Table)
  # Never DELETE on external PG — ownership grants can DROP real views/tables. Hide meta only.
  try {
    Invoke-Noco -Headers $Headers -Url $Url -Method PATCH -Path "/api/v2/meta/tables/$($Table.id)" -Body @{
      table_name = $Table.table_name
      meta = @{ hidden = $true }
    } | Out-Null
    Write-Host "Hidden table/view (meta only): $($Table.table_name)"
    return $true
  } catch {
    Write-Host "Skip $($Table.table_name): nocoDB meta unchanged."
    return $false
  }
}

$tables = (Invoke-Noco -Headers $headers -Url $NocoUrl -Path "/api/v2/meta/bases/$baseId/tables").list
foreach ($t in $tables) {
  if ($remove -contains $t.table_name -or -not $keep.ContainsKey($t.table_name)) {
    Remove-NocoTableMeta -Headers $headers -Url $NocoUrl -Table $t | Out-Null
  } elseif ($keep.ContainsKey($t.table_name)) {
    $tableMeta = Invoke-Noco -Headers $headers -Url $NocoUrl -Path "/api/v2/meta/tables/$($t.id)"
    $view = $tableMeta.views | Where-Object { $_.is_default } | Select-Object -First 1
    if (-not $view) { $view = $tableMeta.views | Select-Object -First 1 }
    if ($view) {
      Invoke-Noco -Headers $headers -Url $NocoUrl -Method PATCH -Path "/api/v1/db/meta/views/$($view.id)" -Body @{
        title = $keep[$t.table_name]
      } | Out-Null
      Write-Host "Renamed view $($t.table_name) -> $($keep[$t.table_name])"
    }
  }
}

$armTable = (Invoke-Noco -Headers $headers -Url $NocoUrl -Path "/api/v2/meta/bases/$baseId/tables").list |
  Where-Object table_name -eq 'rinx_targeting_jobs' | Select-Object -First 1
if (-not $armTable) { throw 'Donor strike queue table missing after provision.' }

$armMeta = Invoke-Noco -Headers $headers -Url $NocoUrl -Path "/api/v2/meta/tables/$($armTable.id)"
Remove-AutoLinkColumns -Headers $headers -Url $NocoUrl -TableId $armTable.id -TableName 'rinx_targeting_jobs'
$armMeta = Invoke-Noco -Headers $headers -Url $NocoUrl -Path "/api/v2/meta/tables/$($armTable.id)"
$defaultView = $armMeta.views | Where-Object { $_.is_default } | Select-Object -First 1
if ($defaultView) {
  Invoke-Noco -Headers $headers -Url $NocoUrl -Method PATCH -Path "/api/v1/db/meta/views/$($defaultView.id)" -Body @{ title = 'All strikes' } | Out-Null
  $hide = @('status', 'summary_json', 'segments_json', 'strike_list', 'error_message')
  Set-ViewColumnVisibility -Headers $headers -Url $NocoUrl -ViewId $defaultView.id -HideColumnNames $hide -TableMeta $armMeta
}

$unreviewed = Invoke-Noco -Headers $headers -Url $NocoUrl -Method POST -Path "/api/v1/db/meta/tables/$($armTable.id)/grids" -Body @{ title = 'Unreviewed' }
$reviewCol = $armMeta.columns | Where-Object column_name -eq 'review_status' | Select-Object -First 1
if ($reviewCol) {
  Invoke-Noco -Headers $headers -Url $NocoUrl -Method POST -Path "/api/v1/db/meta/views/$($unreviewed.id)/filters" -Body @{
    fk_column_id = $reviewCol.id
    comparison_op = 'eq'
    value = 'unreviewed'
  } | Out-Null
  $hideUnrev = @('status', 'summary_json', 'segments_json', 'strike_list', 'error_message', 'created_at', 'reviewed_at')
  Set-ViewColumnVisibility -Headers $headers -Url $NocoUrl -ViewId $unreviewed.id -HideColumnNames $hideUnrev -TableMeta $armMeta
  Write-Host 'Created Donor strike queue -> Unreviewed view.'
}

$segTable = (Invoke-Noco -Headers $headers -Url $NocoUrl -Path "/api/v2/meta/bases/$baseId/tables").list |
  Where-Object table_name -eq 'v_segment_queue' | Select-Object -First 1
if ($segTable) {
  $segMeta = Invoke-Noco -Headers $headers -Url $NocoUrl -Path "/api/v2/meta/tables/$($segTable.id)"
  $segDefault = $segMeta.views | Where-Object { $_.is_default } | Select-Object -First 1
  if ($segDefault) {
    $hideSeg = @('filter_json', 's3_bucket', 's3_key', 'ingest_run_id', 'definition_id', 'export_id')
    Set-ViewColumnVisibility -Headers $headers -Url $NocoUrl -ViewId $segDefault.id -HideColumnNames $hideSeg -TableMeta $segMeta
  }
  $statusCol = $segMeta.columns | Where-Object column_name -eq 'status' | Select-Object -First 1
  if ($statusCol) {
    $inProgress = Invoke-Noco -Headers $headers -Url $NocoUrl -Method POST -Path "/api/v1/db/meta/tables/$($segTable.id)/grids" -Body @{ title = 'In progress' }
    foreach ($st in @('pending', 'running')) {
      $null = Invoke-Noco -Headers $headers -Url $NocoUrl -Method POST -Path "/api/v1/db/meta/views/$($inProgress.id)/filters" -Body @{
        fk_column_id = $statusCol.id
        comparison_op = 'eq'
        value = $st
        logical_op = 'or'
      }
    }
    Write-Host 'Created Segment pull queue -> In progress view (pending + running).'
  }
}

Invoke-Noco -Headers $headers -Url $NocoUrl -Method PATCH -Path "/api/v2/meta/bases/$baseId/sources/$sourceId" -Body @{
  is_schema_readonly = $true
} | Out-Null

foreach ($t in (Invoke-Noco -Headers $headers -Url $NocoUrl -Path "/api/v2/meta/bases/$baseId/tables").list) {
  if ($t.meta.hidden -eq $true) { continue }
  $tmeta = Invoke-Noco -Headers $headers -Url $NocoUrl -Path "/api/v2/meta/tables/$($t.id)"
  Remove-AutoLinkColumns -Headers $headers -Url $NocoUrl -TableId $t.id -TableName $t.table_name | Out-Null
}

# Hide duplicate meta rows if sync ran twice (external PG quirk)
$allTables = (Invoke-Noco -Headers $headers -Url $NocoUrl -Path "/api/v2/meta/bases/$baseId/tables").list
$seenNames = @{}
foreach ($t in ($allTables | Sort-Object order)) {
  if ($remove -contains $t.table_name) {
    Remove-NocoTableMeta -Headers $headers -Url $NocoUrl -Table $t | Out-Null
    continue
  }
  if ($seenNames.ContainsKey($t.table_name)) {
    Remove-NocoTableMeta -Headers $headers -Url $NocoUrl -Table $t | Out-Null
  } else {
    $seenNames[$t.table_name] = $true
  }
}

$finalTables = (Invoke-Noco -Headers $headers -Url $NocoUrl -Path "/api/v2/meta/bases/$baseId/tables").list |
  Where-Object { -not $remove.Contains($_.table_name) -and $_.meta.hidden -ne $true }
$finalNames = @($finalTables | ForEach-Object { "$($_.title) ($($_.table_name))" })
Write-Host ''
Write-Host 'PR-14.1 provision complete.'
Write-Host "Open: $NocoUrl -> base '$BaseTitle'"
Write-Host "Tables: $($finalNames -join ' | ')"
Write-Host 'Staff screens: NC file ingest (latest/history) | Donor strike queue (Unreviewed) | Segment pull queue (In progress) | Commit audit'