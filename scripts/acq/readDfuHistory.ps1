param(
    [datetime]$Since = (Get-Date).AddHours(-24),
    [datetime]$Until = (Get-Date)
)

# Read local Windows logs only. Output never includes a device instance suffix.
function Read-DfuHistory {
    param([datetime]$Since, [datetime]$Until)

    $queries = @(
        @{ LogName = 'Microsoft-Windows-Kernel-PnP/Device Management'; Id = 1010 }
        @{ LogName = 'Microsoft-Windows-Kernel-PnP/Configuration'; Id = 400, 410 }
        @{ LogName = 'System'; Id = 41, 6008 }
    )

    $rows = foreach ($query in $queries) {
        $query.StartTime = $Since
        $query.EndTime = $Until
        try {
            $events = Get-WinEvent -FilterHashtable $query -ErrorAction Stop
        } catch {
            if (($_.FullyQualifiedErrorId -split ',', 2)[0] -eq 'NoMatchingEventsFound') { continue }
            throw
        }

        foreach ($event in $events) {
            $pidHex = $null
            $interface = $null
            $collection = $null
            $bus = $null
            if ($query.LogName -eq 'System') {
                if (@('Microsoft-Windows-Kernel-Power:41', 'EventLog:6008') -notcontains
                    "$($event.ProviderName):$($event.Id)") { continue }
            } else {
                $data = ([xml]$event.ToXml()).Event.EventData.Data
                $instance = ($data | Where-Object Name -eq 'DeviceInstanceId').'#text'
                if ($instance -notmatch '^(USB|HID)\\VID_28BD&PID_(0936|FFF1)(?:&MI_(\d{2}))?(?:&COL(\d{2}))?\\') {
                    continue
                }
                $bus = $Matches[1].ToUpperInvariant()
                $pidHex = $Matches[2].ToUpperInvariant()
                $interface = $Matches[3]
                $collection = $Matches[4]
            }

            [pscustomobject]@{
                Time = $event.TimeCreated.ToString('o')
                Log = $query.LogName
                Id = $event.Id
                RecordId = $event.RecordId
                Pid = $pidHex
                Bus = $bus
                Interface = $interface
                Collection = $collection
            }
        }
    }
    $rows | Sort-Object { [datetimeoffset]$_.Time }
}

if ($MyInvocation.InvocationName -ne '.') {
    $history = @(Read-DfuHistory -Since $Since -Until $Until)
    ConvertTo-Json -InputObject $history -Depth 3
}
