$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/readDfuHistory.ps1"

$since = [datetime]'2026-12-06T21:00:00'
$until = $since.AddHours(1)
$script:rowId = 0
$script:failQuery = $false
$script:emptyConfigurationLog = $false

function New-TestEvent($Id, $ProviderName, $Instance, $OtherValue) {
    $script:rowId++
    $event = [pscustomobject]@{
        Id = $Id
        ProviderName = $ProviderName
        RecordId = $script:rowId
        TimeCreated = $since.AddSeconds(60 - $script:rowId)
        Instance = [System.Security.SecurityElement]::Escape($Instance)
        OtherValue = [System.Security.SecurityElement]::Escape($OtherValue)
    }
    $event | Add-Member ScriptMethod ToXml {
        "<Event xmlns='http://schemas.microsoft.com/win/2004/08/events/event'><EventData>" +
        "<Data Name='DeviceInstanceId'>$($this.Instance)</Data>" +
        "<Data Name='Unrelated'>$($this.OtherValue)</Data></EventData></Event>"
    }
    $event
}

function Get-WinEvent($FilterHashtable, $ErrorAction) {
    if ($FilterHashtable.StartTime -ne $since -or $FilterHashtable.EndTime -ne $until) {
        throw 'Window was not passed to Get-WinEvent'
    }
    switch ($FilterHashtable.LogName) {
        'Microsoft-Windows-Kernel-PnP/Device Management' {
            if ($script:failQuery) { throw [UnauthorizedAccessException]::new('Test log denied') }
            if ($FilterHashtable.Id -ne 1010) { throw 'Missing surprise-removal event ID' }
            New-TestEvent 1010 'Microsoft-Windows-Kernel-PnP' 'USB\vid_28bd&pid_fff1\FIXTURE_SUFFIX' ''
            New-TestEvent 1010 'Microsoft-Windows-Kernel-PnP' 'USB\VID_0000&PID_0000\0' 'USB\VID_28BD&PID_0936\0'
        }
        'Microsoft-Windows-Kernel-PnP/Configuration' {
            if ($script:emptyConfigurationLog) {
                $record = [System.Management.Automation.ErrorRecord]::new(
                    [Exception]::new('Test log has no events'), 'NoMatchingEventsFound',
                    [System.Management.Automation.ErrorCategory]::ObjectNotFound, $null
                )
                throw $record
            }
            if ($FilterHashtable.Id -notcontains 410 -or $FilterHashtable.Id -notcontains 400) {
                throw 'Missing PnP configuration event IDs'
            }
            New-TestEvent 410 'Microsoft-Windows-Kernel-PnP' 'HID\VID_28BD&PID_0936&MI_00&Col01\FIXTURE_SUFFIX' ''
            New-TestEvent 400 'Microsoft-Windows-Kernel-PnP' 'USB\VID_28BD&PID_FFF1&MI_01\FIXTURE_SUFFIX' ''
        }
        'System' {
            New-TestEvent 41 'Microsoft-Windows-Kernel-Power' '' ''
            New-TestEvent 41 'Unrelated-Provider' '' ''
        }
        default { throw "Unexpected log $($FilterHashtable.LogName)" }
    }
}

$rows = @(Read-DfuHistory -Since $since -Until $until)
if ($rows.Count -ne 4) { throw "Expected 4 matching rows, got $($rows.Count)" }
if (($rows.Id -join ',') -ne '41,400,410,1010') { throw 'Rows are out of chronological order' }
if ($rows[1].Interface -ne '01' -or $rows[2].Collection -ne '01' -or $rows[3].Pid -ne 'FFF1') {
    throw 'Expected sanitized device topology and normalized PID'
}
if (($rows | ConvertTo-Json) -match 'FIXTURE_SUFFIX') { throw 'Instance suffix leaked' }

$script:emptyConfigurationLog = $true
$rows = @(Read-DfuHistory -Since $since -Until $until)
if (($rows.Id -join ',') -ne '41,1010') { throw 'An empty log hid evidence from other channels' }

$script:failQuery = $true
try {
    Read-DfuHistory -Since $since -Until $until | Out-Null
    throw 'Expected an inaccessible log to be reported'
} catch [UnauthorizedAccessException] {
    if ($_.Exception.Message -ne 'Test log denied') { throw }
}
'DFU history regression checks passed'
