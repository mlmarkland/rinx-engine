# Compare local NC voter history file vs S3 + Aurora column contract.
param(
  [string]$LocalPath = 'C:\dev\voter-data\nc\ncvhis_Statewide.txt',
  [string]$S3Bucket = 'rinx-s3-nc-vote-data-bucket-1',
  [string]$S3Key = 'nc/ncvhis_Statewide.txt',
  [string]$Region = 'us-east-1'
)

$ErrorActionPreference = 'Stop'
if (-not (Test-Path $LocalPath)) { throw "Missing local file: $LocalPath" }

$localSize = (Get-Item $LocalPath).Length
$s3Size = [int64](aws s3api head-object --bucket $S3Bucket --key $S3Key --region $Region --query ContentLength --output text)

$reader = [System.IO.StreamReader]::new($LocalPath)
$header = $reader.ReadLine()
$row1 = $reader.ReadLine()
$row2 = $reader.ReadLine()
$reader.Close()

$auroraCols = @(
  'county_id','county_desc','voter_reg_num','election_lbl','election_desc','voting_method',
  'voted_party_cd','voted_party_desc','pct_label','pct_description','ncid',
  'voted_county_id','voted_county_desc','vtd_label','vtd_description'
)
$parsedHeader = ($header -split "`t" | ForEach-Object { $_.Trim('"') })
$headerMatch = ($parsedHeader.Count -eq $auroraCols.Count) -and (
  0..($auroraCols.Count - 1) | ForEach-Object { $parsedHeader[$_] -eq $auroraCols[$_] } | Where-Object { $_ -eq $false }
).Count -eq 0

$r1 = ($row1 -split "`t" | ForEach-Object { $_.Trim('"') })

[pscustomobject]@{
  local_path     = $LocalPath
  local_bytes    = $localSize
  s3_bytes       = $s3Size
  size_match     = ($localSize -eq $s3Size)
  header_columns = $parsedHeader.Count
  aurora_columns = $auroraCols.Count
  header_match   = $headerMatch
  sample_ncid    = $r1[10]
  sample_election = $r1[4]
  verdict        = if ($localSize -eq $s3Size -and $headerMatch) { 'AUTHENTIC_NC_HISTORY' } else { 'REVIEW_NEEDED' }
} | Format-List