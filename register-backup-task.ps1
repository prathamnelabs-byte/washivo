$ErrorActionPreference = 'Stop'
$name = 'Washivo Backup'
$bat  = 'C:\Users\Pratham Ramnani\Downloads\washivo\backup.bat'

$action = New-ScheduledTaskAction -Execute 'cmd.exe' -Argument ('/c "' + $bat + '"')
$trigger = New-ScheduledTaskTrigger -Daily -At 03:15
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -DontStopOnIdleEnd -MultipleInstances IgnoreNew

Register-ScheduledTask -TaskName $name -Action $action -Trigger $trigger -Settings $settings `
  -Description 'Nightly Washivo database snapshot (keeps 30, verified with integrity_check)' -Force | Out-Null

$t = Get-ScheduledTask -TaskName $name
$i = Get-ScheduledTaskInfo -TaskName $name
Write-Output ("registered: " + $t.TaskName + " | state " + $t.State + " | next run " + $i.NextRunTime)
