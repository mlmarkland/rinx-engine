# Register daily Windows scheduled task for principal COG heartbeat.
param(
  [string]$TaskName = 'RINX-COG-Heartbeat',
  [string]$Region = 'us-east-1',
  [string]$StaffSecretId = 'rinx/staff-api-key',
  [string]$RunAt = '09:00'
)

$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$Node = (Get-Command node -ErrorAction Stop).Source
$Wrapper = Join-Path $Root 'scripts\cog-heartbeat-scheduled.ps1'

if (-not (Test-Path $Wrapper)) { throw "Missing $Wrapper" }

$action = New-ScheduledTaskAction -Execute 'pwsh.exe' -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$Wrapper`" -Region $Region -StaffSecretId $StaffSecretId"
$trigger = New-ScheduledTaskTrigger -Daily -At $RunAt
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
$principal = New-ScheduledTaskPrincipal -UserId $env:USERNAME -LogonType Interactive -RunLevel Limited

Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Force | Out-Null
Write-Host "Registered scheduled task '$TaskName' daily at $RunAt (user: $env:USERNAME)."
Write-Host "Wrapper: $Wrapper"