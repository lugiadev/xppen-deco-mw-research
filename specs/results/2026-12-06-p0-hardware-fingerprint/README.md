---
id: XPD-RES-2026-12-06-p0-hardware-fingerprint
kind: research
title: "P0 Hardware Fingerprinting — XP-Pen Deco MW IT850B (0x28BD:0x0936) Read-Only Enumeration & External Leads"
scope: [fingerprint, usb, hid, hardware]
lifecycle: active
reviewed: 2026-12-06
date: 2026-12-06
task: XPD-TSK-p0-hardware-fingerprint
evidence:
  - "static: artifacts/manifests/XA-376a67bc9faf-deco-mw-usb-hid-descriptors.md"
  - "static: specs/devices/XHW-01-deco-mw.md"
---

# P0 Hardware Fingerprinting — XP-Pen Deco MW `IT850B` (`0x28BD:0x0936`)

Read-only USB/HID descriptor capture, host OpenTabletDriver configuration inspection, and
primary-source repository/spec verification for `XHW-01`. Zero HID Output or Feature reports were
sent, no DFU/bootloader state transition was triggered, and no third-party firmware binaries were
downloaded or ingested.

## What this does not grant

This dossier is read-only evidence (`static` / external doc review). It does **not** grant
`device-write`, `artifact-intake`, `hardware-mod`, or `release`, and does **not** self-ratify
`XD-01..03`, `XPD-PLN-bootstrap-agent-infrastructure`, or `XPD-TSK-p0-hardware-fingerprint`.

## 1. Provenance-Separated Observations

### A. Owner-Provided Identification
- **Product Model:** `IT850B` (owner statement, 2026-12-06). Does not establish PCB revision, MCU,
  bootloader, or firmware compatibility by itself.

### B. Direct Host USB/HID Observations (`FACT`, `XA-376a67bc9faf`)
- **USB Device Identity:** `0x28BD:0x0936`, `bcdDevice: 0x0000`, `iManufacturer="Hanvon Ugee"`,
  `iProduct="Deco MW"`, `iSerialNumber=3` (string omitted per R2), bus-powered `70 mA`,
  1 configuration (`wTotalLength=91`, 3 HID interfaces).
- **USB Specification vs Negotiated Speed:** Device declares `bcdUSB = 0x0200` (USB 2.0
  specification), while the live USB hub query (`Speed = 1`) confirms **negotiated bus speed is
  USB Full Speed (12 Mbps, 1 ms frame grid)**, not High Speed (`125 µs` microframes).
- **Interfaces & Polling Intervals (`bInterval` on 1 ms FS grid):**
  - `MI_00` (`if=0`, HID `0x03/0x00/0x02`): EP `0x81` IN, `wMaxPacketSize=8`, **`bInterval=1` (1 ms / 1000 Hz)**, report descriptor 177 B (2 mouse collections + 1 keyboard collection).
  - `MI_01` (`if=1`, HID `0x03/0x00/0x02`): EP `0x82` IN, `wMaxPacketSize=10`, **`bInterval=1` (1 ms / 1000 Hz)**, report descriptor 113 B (`UP=0x000D/U=0x0002` Pen, RID 7, `In=10 B`): `X 0..22352` (`8.000 in` = `203.2 mm`), `Y 0..13970` (`5.000 in` = `127.0 mm`), `2794 LPI`, `Pressure 0..8191`, `Tilt ±127`.
  - `MI_02` (`if=2`, HID `0x03/0x00/0x00`): EP `0x83` IN, `wMaxPacketSize=12`, **`bInterval=1` (1 ms / 1000 Hz)**; EP `0x03` OUT, `wMaxPacketSize=64`, `bInterval=20` (20 ms); report descriptor 36 B (`UP=0xFF0A/U=0x0001` Vendor, RID 2, `In=12 B` [1+11 B], `Out=33 B` [1+32 B]).
- **Host Driver & OTD Runtime State (read-only):**
  - `OpenTabletDriver.Daemon` (`v0.6.8.1`) and `OpenTabletDriver.UX.Wpf` are running.
  - `%LocalAppData%\OpenTabletDriver\settings.json` selects **`"Tablet": "XP-Pen Deco M"`**, maps `107.685 x 60.57281 mm` (`16:9`, `LockAspectRatio: true`) to `1920 x 1080`, runs `VoiDPlugins.OutputMode.WinInkAbsoluteMode`, and runs `HoverBridge.HoverBridgeResampler` at **`1000.0 Hz`** (`hoverBridge: true`).
  - `\Driver\USBPcap` is attached to `USB\VID_28BD&PID_0936` (`\\.\USBPcap1`/`USBPcap2` require elevated privilege; `MI_02` also allows unelevated shared `GENERIC_READ`), `ROOT\HIDCLASS\0000` (`Pentablet HID`, `\Driver\vmulti`) is present, and `\Driver\rawaccel` filters `MI_00`.

### C. External Documentation (`xp-pen.com` & `OpenTabletDriver`, NOT `device-run` measured)
- **Official XP-Pen (`IT850B` Deco MW) spec:** `8" x 5"` (`203.2 x 127.0 mm`), `5080 LPI`, claimed max report rate **`200 RPS (max)`** (5 ms nominal period), `8192` pressure, `60°` tilt, `X3 Elite` stylus, BT 5.0 + wireless receiver.
- **OpenTabletDriver (`0.6.x`, `#4357`, PR `#4704`):** `Deco MW.json` expects `14/33` bytes while `Deco M.json` expects `12/33` bytes (`28BD:0936`). Issue `#4357` reports `IT850B` matching `Deco M` over USB (`12`-byte input reports).

## 2. Key Technical Conclusions

1. **USB descriptor `bInterval` does not cap report rate (`XQ-04` narrowed):** All three IN endpoints already declare `bInterval = 1` on a USB Full Speed (`12 Mbps`, 1 ms frame) bus, permitting 1000 Hz host polling. If the physical tablet delivers ~200 RPS as claimed by XP-Pen specs, a firmware timer or scan ceiling — not `bInterval` — governs it (to be tested in P1 `XB-01`).
2. **`IT850B` Deco M/MW report-format discrepancy reconciled (`XQ-01` narrowed):** This physical `IT850B` exposes `MI_02 In=12, Out=33` (`XA-376a67bc9faf`) and binds `"XP-Pen Deco M"` in OTD `0.6.8.1`, matching `OpenTabletDriver#4357` rather than PR `#4704`'s `14`-byte `Deco MW.json`. Coupled with FCC filings `2AKDT-IT1060B` and `2AKDT-IT1060B-C`, field hardware/firmware heterogeneity exists under `0x28BD:0x0936`.
3. **R11 geometry and P1 anti-confound requirement established:** Physical digitizer scan span (`203.2 x 127.0 mm` = 16:10) must never be reduced/cropped in hardware or firmware; `16:9` applies to host osu!/OTD mapping (`107.685 x 60.57281 mm` in current `settings.json`). Because `HoverBridgeResampler` outputs synthetic 1000 Hz events in OTD, P1 `XB-01` **must** capture raw USB packets (`USBPcapCMD.exe`) or raw `MI_02` HID reports below OTD filters.
4. **No public stock dump or verified firmware read path yet (`XQ-02` narrowed):** `NiceAesth/xppen-dumps` (`stock/`) has no `Deco MW` / `Deco M` dump; `NiceAesth/xppen-tools-builds` targets `28BD:{1227, FFF1, FFF2, FFF3}` via `dfu` (`device-write`) with unverified applicability to `IT850B` / `0x28BD:0x0936`.

## 3. Unknowns / Not Measured

- **UNKNOWN:** Exact PCB revision, MCU part number, digitizer IC, flash size, bootloader PID, firmware version string, and wireless dongle/BT descriptors.
- **NOT MEASURED:** Actual stock report rate, distinct-position rate, duplicate ratio, stationary noise floor, and host-observed jitter (pending P1 `XB-01` `device-run`).
