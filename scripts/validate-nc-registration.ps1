# Compare local NC registration file vs S3 + Aurora column contract.
# Usage: pwsh scripts/validate-nc-registration.ps1 [-LocalPath C:\dev\voter-data\nc\ncvoter_Statewide.txt]

param(
  [string]$LocalPath = 'C:\dev\voter-data\nc\ncvoter_Statewide.txt',
  [string]$S3Bucket = 'rinx-s3-nc-vote-data-bucket-1',
  [string]$S3Key = 'nc/ncvoter_Statewide.txt',
  [string]$Region = 'us-east-1'
)

$ErrorActionPreference = 'Stop'

if (-not (Test-Path $LocalPath)) {
  throw "Missing local file: $LocalPath"
}

$localSize = (Get-Item $LocalPath).Length
$s3Meta = aws s3api head-object --bucket $S3Bucket --key $S3Key --region $Region | ConvertFrom-Json
$s3Size = [int64]$s3Meta.ContentLength

$reader = [System.IO.StreamReader]::new($LocalPath)
$header = $reader.ReadLine()
$row1 = $reader.ReadLine()
$row2 = $reader.ReadLine()
$reader.Close()

$headerCols = ($header -split "`t" | Where-Object { $_ -ne '' }).Count
$ncid1 = ($row1 -split "`t")[3].Trim('"')
$ncid2 = ($row2 -split "`t")[3].Trim('"')

$auroraCols = @(
  'county_id','county_desc','voter_reg_num','ncid','last_name','first_name','middle_name',
  'name_suffix_lbl','status_cd','voter_status_desc','reason_cd','voter_status_reason_desc',
  'res_street_address','res_city_desc','state_cd','zip_code','mail_addr1','mail_addr2',
  'mail_addr3','mail_addr4','mail_city','mail_state','mail_zipcode','full_phone_number',
  'confidential_ind','registr_dt','race_code','ethnic_code','party_cd','gender_code',
  'birth_year','age_at_year_end','birth_state','drivers_lic','ssn','no_dl_ssn_chkbx',
  'hava_id_req','precinct_abbrv','precinct_desc','municipality_abbrv','municipality_desc',
  'ward_abbrv','ward_desc','cong_dist_abbrv','super_court_abbrv','judic_dist_abbrv',
  'nc_senate_abbrv','nc_house_abbrv','county_commiss_abbrv','county_commiss_desc',
  'township_abbrv','township_desc','school_dist_abbrv','school_dist_desc','fire_dist_abbrv',
  'fire_dist_desc','water_dist_abbrv','water_dist_desc','sewer_dist_abbrv','sewer_dist_desc',
  'sanit_dist_abbrv','sanit_dist_desc','rescue_dist_abbrv','rescue_dist_desc',
  'munic_dist_abbrv','munic_dist_desc','dist_1_abbrv','dist_1_desc','vtd_abbrv','vtd_desc'
)

$parsedHeader = ($header -split "`t" | ForEach-Object { $_.Trim('"') })
$headerMatch = ($parsedHeader.Count -eq $auroraCols.Count) -and (
  0..($auroraCols.Count - 1) | ForEach-Object { $parsedHeader[$_] -eq $auroraCols[$_] } | Where-Object { $_ -eq $false }
).Count -eq 0

[pscustomobject]@{
  local_path      = $LocalPath
  local_bytes     = $localSize
  s3_bytes        = $s3Size
  size_match      = ($localSize -eq $s3Size)
  header_columns  = $parsedHeader.Count
  aurora_columns  = $auroraCols.Count
  header_match    = $headerMatch
  sample_ncid_1   = $ncid1
  sample_ncid_2   = $ncid2
  verdict         = if ($localSize -eq $s3Size -and $headerMatch) { 'AUTHENTIC_NC_REGISTRATION' } else { 'REVIEW_NEEDED' }
} | Format-List