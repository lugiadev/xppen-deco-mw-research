# Automated read-only XB-01 P1 capture orchestrator for XHW-01 (IT850B, 0x28BD:0x0936).
# Zero HID writes. Supports elevated USBPcap (primary) or unelevated shared MI_02 ReadFile (fallback).
param(
    [ValidateSet('Usbpcap', 'HidPassive')]
    [string]$Mode = 'Usbpcap',
    [int]$WindowSeconds = 12,
    [string[]]$Windows = @('A', 'B', 'C', 'D'),
    [string]$UsbpcapDevice = '',
    [switch]$AutoAnalyze,
    [switch]$DryRun
)

$ErrorActionPreference = 'Stop'
$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot '..\..')
$CaptureDir = Join-Path $RepoRoot 'artifacts\captures'
if (-not (Test-Path $CaptureDir)) { New-Item -ItemType Directory -Path $CaptureDir | Out-Null }

$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if ($Mode -eq 'Usbpcap' -and -not $isAdmin -and -not $DryRun) {
    Write-Error "Mode 'Usbpcap' requires an Administrator PowerShell (USBPcap kernel devices deny non-admin opens). Re-run PowerShell as Administrator, or pass '-Mode HidPassive'."
}

Add-Type -TypeDefinition @'
using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;

public static class P1PassiveHid {
    [StructLayout(LayoutKind.Sequential)] public struct SP_DEVICE_INTERFACE_DATA { public int cbSize; public Guid InterfaceClassGuid; public int Flags; public IntPtr Reserved; }
    [StructLayout(LayoutKind.Sequential, Pack = 1)] public struct USB_DEVICE_DESCRIPTOR {
        public byte bLength, bDescriptorType; public ushort bcdUSB;
        public byte bDeviceClass, bDeviceSubClass, bDeviceProtocol, bMaxPacketSize0;
        public ushort idVendor, idProduct, bcdDevice;
        public byte iManufacturer, iProduct, iSerialNumber, bNumConfigurations;
    }
    [StructLayout(LayoutKind.Sequential, Pack = 1)] public struct USB_NODE_CONNECTION_INFORMATION_EX {
        public uint ConnectionIndex;
        public USB_DEVICE_DESCRIPTOR DeviceDescriptor;
        public byte CurrentConfigurationValue, Speed, DeviceIsHub;
        public ushort DeviceAddress;
        public uint NumberOfOpenPipes, ConnectionStatus;
    }
    [DllImport("hid.dll")] public static extern void HidD_GetHidGuid(out Guid g);
    [DllImport("setupapi.dll", SetLastError=true)] public static extern IntPtr SetupDiGetClassDevs(ref Guid g, IntPtr e, IntPtr h, uint f);
    [DllImport("setupapi.dll", SetLastError=true)] public static extern bool SetupDiEnumDeviceInterfaces(IntPtr s, IntPtr d, ref Guid g, uint i, ref SP_DEVICE_INTERFACE_DATA did);
    [DllImport("setupapi.dll", SetLastError=true, CharSet=CharSet.Unicode)] public static extern bool SetupDiGetDeviceInterfaceDetail(IntPtr s, ref SP_DEVICE_INTERFACE_DATA did, IntPtr buf, int sz, out int req, IntPtr d);
    [DllImport("setupapi.dll")] public static extern bool SetupDiDestroyDeviceInfoList(IntPtr s);
    [DllImport("kernel32.dll", SetLastError=true, CharSet=CharSet.Unicode)] public static extern IntPtr CreateFile(string p, uint acc, uint share, IntPtr sec, uint disp, uint flags, IntPtr tmpl);
    [DllImport("kernel32.dll", SetLastError=true)] public static extern bool DeviceIoControl(IntPtr h, uint code, IntPtr inB, int inS, IntPtr outB, int outS, out int ret, IntPtr ov);
    [DllImport("kernel32.dll", SetLastError=true)] public static extern bool ReadFile(IntPtr h, byte[] buf, int toRead, out int read, ref NativeOverlapped ov);
    [DllImport("kernel32.dll", SetLastError=true)] public static extern bool GetOverlappedResult(IntPtr h, ref NativeOverlapped ov, out int xfer, bool wait);
    [DllImport("kernel32.dll", SetLastError=true)] public static extern bool CancelIoEx(IntPtr h, IntPtr ov);
    [DllImport("kernel32.dll", SetLastError=true)] public static extern bool CloseHandle(IntPtr h);
    [DllImport("kernel32.dll", SetLastError=true)] public static extern IntPtr CreateEvent(IntPtr sec, bool manual, bool init, string name);
    [DllImport("kernel32.dll", SetLastError=true)] public static extern uint WaitForSingleObject(IntPtr h, uint ms);

    public static string FindDeviceInfo(ushort vid, ushort pid) {
        Guid hubGuid = new Guid("f18a0e88-c30c-11d0-8815-00a0c906bed8");
        IntPtr set = SetupDiGetClassDevs(ref hubGuid, IntPtr.Zero, IntPtr.Zero, 0x12);
        var did = new SP_DEVICE_INTERFACE_DATA { cbSize = Marshal.SizeOf(typeof(SP_DEVICE_INTERFACE_DATA)) };
        try {
            for (uint i = 0; SetupDiEnumDeviceInterfaces(set, IntPtr.Zero, ref hubGuid, i, ref did); i++) {
                int req = 0; SetupDiGetDeviceInterfaceDetail(set, ref did, IntPtr.Zero, 0, out req, IntPtr.Zero);
                IntPtr buf = Marshal.AllocHGlobal(Math.Max(req, 1024));
                try {
                    Marshal.WriteInt32(buf, IntPtr.Size == 8 ? 8 : 6);
                    if (!SetupDiGetDeviceInterfaceDetail(set, ref did, buf, Math.Max(req, 1024), out req, IntPtr.Zero)) continue;
                    string hub = Marshal.PtrToStringUni(IntPtr.Add(buf, 4));
                    IntPtr h = CreateFile(hub, 0xC0000000, 3, IntPtr.Zero, 3, 0, IntPtr.Zero);
                    if (h == new IntPtr(-1)) h = CreateFile(hub, 0x80000000, 3, IntPtr.Zero, 3, 0, IntPtr.Zero);
                    if (h == new IntPtr(-1)) h = CreateFile(hub, 0, 3, IntPtr.Zero, 3, 0, IntPtr.Zero);
                    if (h == new IntPtr(-1)) continue;
                    try {
                        for (uint p = 1; p <= 32; p++) {
                            IntPtr cb = Marshal.AllocHGlobal(512);
                            try {
                                for (int k = 0; k < 512; k++) Marshal.WriteByte(cb, k, 0);
                                Marshal.WriteInt32(cb, (int)p);
                                int ret;
                                if (!DeviceIoControl(h, 0x220448, cb, 512, cb, 512, out ret, IntPtr.Zero)) continue;
                                var info = Marshal.PtrToStructure<USB_NODE_CONNECTION_INFORMATION_EX>(cb);
                                if (info.ConnectionStatus != 1) continue;
                                if (info.DeviceDescriptor.idVendor == vid && info.DeviceDescriptor.idProduct == pid) {
                                    return info.DeviceAddress.ToString() + "|" + hub;
                                }
                            } finally { Marshal.FreeHGlobal(cb); }
                        }
                    } finally { CloseHandle(h); }
                } finally { Marshal.FreeHGlobal(buf); }
            }
        } finally { SetupDiDestroyDeviceInfoList(set); }
        return null;
    }

    public static int CaptureMi02Passive(string outJsonl, int durationMs) {
        Guid g; HidD_GetHidGuid(out g);
        IntPtr set = SetupDiGetClassDevs(ref g, IntPtr.Zero, IntPtr.Zero, 0x12);
        string targetPath = null;
        var did = new SP_DEVICE_INTERFACE_DATA { cbSize = Marshal.SizeOf(typeof(SP_DEVICE_INTERFACE_DATA)) };
        try {
            for (uint i = 0; SetupDiEnumDeviceInterfaces(set, IntPtr.Zero, ref g, i, ref did); i++) {
                int req = 0; SetupDiGetDeviceInterfaceDetail(set, ref did, IntPtr.Zero, 0, out req, IntPtr.Zero);
                IntPtr buf = Marshal.AllocHGlobal(Math.Max(req, 1024));
                try {
                    Marshal.WriteInt32(buf, IntPtr.Size == 8 ? 8 : 6);
                    if (SetupDiGetDeviceInterfaceDetail(set, ref did, buf, Math.Max(req, 1024), out req, IntPtr.Zero)) {
                        string path = Marshal.PtrToStringUni(IntPtr.Add(buf, 4));
                        if (path.IndexOf("vid_28bd&pid_0936&mi_02", StringComparison.OrdinalIgnoreCase) >= 0) { targetPath = path; break; }
                    }
                } finally { Marshal.FreeHGlobal(buf); }
            }
        } finally { SetupDiDestroyDeviceInfoList(set); }
        if (targetPath == null) throw new Exception("MI_02 HID interface for 0x28BD:0x0936 not found.");

        IntPtr h = CreateFile(targetPath, 0x80000000, 3, IntPtr.Zero, 3, 0x40000000, IntPtr.Zero);
        if (h == new IntPtr(-1)) throw new Exception("Failed to open MI_02 for shared GENERIC_READ: win32=" + Marshal.GetLastWin32Error());
        IntPtr ev = CreateEvent(IntPtr.Zero, true, false, null);
        int count = 0;
        try {
            using (var sw = new StreamWriter(outJsonl, false, new System.Text.UTF8Encoding(false))) {
                sw.WriteLine("# mode=HidPassive endpoint=0x83 clock=Stopwatch_QPC");
                var stopWatch = Stopwatch.StartNew();
                var rbuf = new byte[12];
                while (stopWatch.ElapsedMilliseconds < durationMs) {
                    var ov = new NativeOverlapped { EventHandle = ev };
                    int read;
                    bool ok = ReadFile(h, rbuf, rbuf.Length, out read, ref ov);
                    if (!ok) {
                        int err = Marshal.GetLastWin32Error();
                        if (err != 997) break;
                        uint w = WaitForSingleObject(ev, 250);
                        if (w == 258) { CancelIoEx(h, IntPtr.Zero); continue; }
                        if (!GetOverlappedResult(h, ref ov, out read, false)) continue;
                    }
                    long tUs = (long)(stopWatch.Elapsed.Ticks / 10);
                    if (read > 0) {
                        sw.Write("{\"tUs\":"); sw.Write(tUs);
                        sw.Write(",\"endpoint\":131,\"hex\":\"");
                        sw.Write(BitConverter.ToString(rbuf, 0, read).Replace("-", "").ToLowerInvariant());
                        sw.WriteLine("\"}");
                        count++;
                    }
                }
            }
        } finally {
            CancelIoEx(h, IntPtr.Zero);
            CloseHandle(ev);
            CloseHandle(h);
        }
        return count;
    }
}
'@

function Invoke-UsbpcapCmd {
    param([string]$Arguments)
    $psi = New-Object System.Diagnostics.ProcessStartInfo('C:\Program Files\USBPcap\USBPcapCMD.exe', $Arguments)
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true
    $psi.UseShellExecute = $false
    $psi.CreateNoWindow = $true
    $pr = [System.Diagnostics.Process]::Start($psi)
    $out = $pr.StandardOutput.ReadToEnd()
    $err = $pr.StandardError.ReadToEnd()
    $pr.WaitForExit()
    return [pscustomobject]@{
        ExitCode = $pr.ExitCode
        StdOut   = $out
        StdErr   = $err
    }
}

function Resolve-UsbpcapFilter {
    param([string]$Preferred, [string]$DeviceAddress)
    if ($Preferred) { return $Preferred }
    $ifacesRes = Invoke-UsbpcapCmd '--extcap-interfaces'
    $candidates = @()
    foreach ($line in ($ifacesRes.StdOut -split "\r?\n")) {
        if ($line -match 'interface \{value=([^}]+)\}') {
            $candidates += $Matches[1]
        }
    }
    $addrMatches = @()
    foreach ($iface in $candidates) {
        $cfgRes = Invoke-UsbpcapCmd "--extcap-config --extcap-interface $iface"
        $cfgLines = $cfgRes.StdOut -split "\r?\n"
        $hasAddr = $false
        $children = [System.Collections.Generic.HashSet[string]]::new()
        [void]$children.Add($DeviceAddress)
        foreach ($cfgLine in $cfgLines) {
            if ($cfgLine -match ("value \{arg=99\}\{value=$([regex]::Escape($DeviceAddress))\}")) {
                $hasAddr = $true
            }
        }
        if (-not $hasAddr) { continue }
        $addrMatches += $iface
        $changed = $true
        while ($changed) {
            $changed = $false
            foreach ($cfgLine in $cfgLines) {
                if ($cfgLine -match '\{value=([^}]+)\}.*\{parent=([^}]+)\}') {
                    if ($children.Contains($Matches[2]) -and $children.Add($Matches[1])) {
                        $changed = $true
                    }
                }
            }
        }
        foreach ($cfgLine in $cfgLines) {
            if ($cfgLine -match '\{value=([^}]+)\}.*HID-compliant pen' -and $children.Contains($Matches[1])) {
                return $iface
            }
        }
    }
    if ($addrMatches.Count -eq 1) { return $addrMatches[0] }
    throw "Could not auto-resolve USBPcap filter via --extcap-config (found candidates: $($candidates -join ', '); exit=$($ifacesRes.ExitCode)). Pass -UsbpcapDevice \\.\USBPcap1 (or 2)."
}

$prompts = @{
    'A' = 'Window A (Stationary): Place pen tip gently on one fixed spot and hold completely still for the full window.'
    'B' = 'Window B (Slow Ramp): Draw one slow, steady continuous diagonal across the full active area (~20 cm) for the full window.'
    'C' = 'Window C (Fast Ramp): Make continuous fast diagonal sweeps across the full active area without lifting the pen.'
    'D' = 'Window D (Step-and-Hold): Make 5 abrupt ~2 cm hops across the pad, holding completely still >=1.5 s after each hop.'
}

$stamp = (Get-Date).ToUniversalTime().ToString('yyyyMMddTHHmmssZ')
$otdRunning = [bool](Get-Process -Name 'OpenTabletDriver.Daemon' -ErrorAction SilentlyContinue)
Write-Host "XHW-01 IT850B P1 Capture ($Mode) | OTD Daemon running=$otdRunning | Duration=${WindowSeconds}s/window" -ForegroundColor Cyan

$devInfo = [P1PassiveHid]::FindDeviceInfo(0x28BD, 0x0936)
if (-not $devInfo) { Write-Error 'XP-Pen Deco MW IT850B (0x28BD:0x0936) not found on USB.' }
$parts = $devInfo.Split('|', 2)
$devAddr = $parts[0]
$hubPath = $parts[1]
if ($Mode -eq 'Usbpcap') {
    $usbpcapDev = Resolve-UsbpcapFilter -Preferred $UsbpcapDevice -DeviceAddress $devAddr
    Write-Host "Resolved USBPcap filter: $usbpcapDev (deviceAddress=$devAddr)" -ForegroundColor Green
} else {
    Write-Host "Resolved HID MI_02 shared read target (deviceAddress=$devAddr)" -ForegroundColor Green
}
if ($DryRun) {
    Write-Host "DryRun OK: hubPath=$hubPath" -ForegroundColor Green
    exit 0
}

$captured = @()
foreach ($w in $Windows) {
    Write-Host "`n--- $($prompts[$w]) ---" -ForegroundColor Yellow
    Read-Host "Position stylus and press ENTER when ready to record Window $w (${WindowSeconds}s)"
    if ($Mode -eq 'Usbpcap') {
        $outFile = Join-Path $CaptureDir "p1-$stamp-usbpcap-win$w.pcap"
        $proc = Start-Process -FilePath 'C:\Program Files\USBPcap\USBPcapCMD.exe' -ArgumentList @('-d', $usbpcapDev, '--devices', $devAddr, '-b', '4096', '--inject-descriptors', '-o', "`"$outFile`"") -NoNewWindow -PassThru
        Write-Host "RECORDING Window $w now (${WindowSeconds}s)..." -ForegroundColor Magenta
        Start-Sleep -Seconds $WindowSeconds
        Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue
        Start-Sleep -Milliseconds 250
        Write-Host "Saved -> $outFile ($((Get-Item $outFile).Length) bytes)" -ForegroundColor Green
    } else {
        $outFile = Join-Path $CaptureDir "p1-$stamp-hidpassive-win$w.jsonl"
        Write-Host "RECORDING Window $w now (${WindowSeconds}s)..." -ForegroundColor Magenta
        $n = [P1PassiveHid]::CaptureMi02Passive($outFile, $WindowSeconds * 1000)
        Write-Host "Captured $n MI_02 HID reports -> $outFile" -ForegroundColor Green
    }
    $captured += $outFile
}

Write-Host "`nCapture complete. Analyze and register manifests with:" -ForegroundColor Green
Write-Host "bun run scripts/bench/parseUsbpcap.ts --register-manifests $($captured -join ' ')"
if ($AutoAnalyze) {
    & bun run (Join-Path $PSScriptRoot 'parseUsbpcap.ts') --register-manifests @captured
}
