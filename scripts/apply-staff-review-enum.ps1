# Apply 006_staff_review_enum.sql (dollar-quote aware splitter).
param(
  [string]$Region = 'us-east-1',
  [string]$ClusterArn = 'arn:aws:rds:us-east-1:100002491542:cluster:rinx-voter-data-1',
  [string]$SecretArn = 'arn:aws:secretsmanager:us-east-1:100002491542:secret:rds-db-credentials/cluster-64T2ZW3FI4QNS6TYPEBPIV42EY/rinxvoteradmin/1780809719016-gkuyl0',
  [string]$Database = 'postgres'
)

$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$sqlFile = Join-Path $root 'services\targeting-api\migrations\006_staff_review_enum.sql'

if (-not $env:AWS_ACCESS_KEY_ID) {
  aws configure export-credentials --format env-no-export | ForEach-Object {
    if ($_ -match '^([^=]+)=(.+)$') {
      Set-Item -Path "env:$($matches[1])" -Value $matches[2].Trim('"')
    }
  }
}

function Invoke-RdsSql([string]$Sql) {
  $payload = @{
    resourceArn = $ClusterArn
    secretArn   = $SecretArn
    database    = $Database
    sql         = $Sql
  } | ConvertTo-Json -Compress
  $tmp = Join-Path $env:TEMP 'rinx-rds-sql.json'
  Set-Content -Path $tmp -Value $payload -Encoding UTF8
  aws rds-data execute-statement --region $Region --cli-input-json "file://$tmp" | Out-Null
}

function Split-DollarAware([string]$Sql) {
  $statements = [System.Collections.Generic.List[string]]::new()
  $buf = New-Object System.Text.StringBuilder
  $tag = $null
  $i = 0
  while ($i -lt $Sql.Length) {
    if ($null -eq $tag -and $Sql.Substring($i).StartsWith('$$')) {
      $end = $Sql.IndexOf('$$', $i + 2)
      if ($end -lt 0) { throw 'Unclosed $$ quote in migration SQL' }
      [void]$buf.Append($Sql.Substring($i, $end - $i + 2))
      $i = $end + 2
      continue
    }
    if ($null -eq $tag -and $Sql.Substring($i).StartsWith('$fn$')) {
      $tag = '$fn$'
      [void]$buf.Append('$fn$')
      $i += 4
      continue
    }
    if ($tag -eq '$fn$') {
      if ($Sql.Substring($i).StartsWith('$fn$')) {
        [void]$buf.Append('$fn$')
        $i += 4
        $tag = $null
        continue
      }
      [void]$buf.Append($Sql[$i])
      $i++
      continue
    }
    $ch = $Sql[$i]
    [void]$buf.Append($ch)
    if ($ch -eq ';' -and $null -eq $tag) {
      $chunk = $buf.ToString().Trim()
      if ($chunk -and $chunk -notmatch '^\s*--') { $statements.Add($chunk) }
      [void]$buf.Clear()
    }
    $i++
  }
  $tail = $buf.ToString().Trim()
  if ($tail -and $tail -notmatch '^\s*--') { $statements.Add($tail) }
  return $statements
}

$raw = (Get-Content $sqlFile -Raw) -replace '(?m)^\s*--.*$', ''
$statements = Split-DollarAware $raw

Write-Host "Applying 006_staff_review_enum.sql ($($statements.Count) statements) ..."
foreach ($stmt in $statements) {
  $preview = ($stmt -replace '\s+', ' ')
  if ($preview.Length -gt 80) { $preview = $preview.Substring(0, 80) + ' ...' }
  Write-Host "  -> $preview"
  Invoke-RdsSql $stmt
}
Write-Host 'OK: review ENUM + trigger applied'