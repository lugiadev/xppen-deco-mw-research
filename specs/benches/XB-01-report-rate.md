---
id: XB-01
kind: bench
title: "Report cadence versus distinct-position cadence, host-side capture"
scope: [report-rate, quantization, jitter]
lifecycle: run
reviewed: 2026-12-06
measures: [report-rate, distinct-position-rate, stationary-noise, jitter, cadence]
procedure: "Capture the raw USB HID interrupt IN packets at the host (below OpenTabletDriver HoverBridgeResampler, WinInkAbsoluteMode, vmulti, and rawaccel) for one >=10 s window per stroke profile: (A) stationary, pen down, no movement; (B) constant slow diagonal ramp across full physical sensor; (C) constant fast diagonal ramp across full physical sensor; (D) five abrupt ~2 cm steps with >=1 s hold after each. Timestamp each report with USBPcap kernel URB completion timestamps (primary, 1 us resolution, elevated) or passive Win32 QueryPerformanceCounter ReadFile on MI_02 (fallback, unelevated), and keep raw report bytes. Calibrate the noise floor from A: the p99 of consecutive-report |ΔX| and |ΔY| at rest, in raw device units. A 'distinct position' is a report whose full position payload (X, Y, pressure, tilt, pen switches) differs from the previous report; a report identical in every payload byte is a duplicate. Report raw report rate, distinct-position rate, duplicate ratio, measured noise floor, and fraction of consecutive deltas at or below that floor for each window. Never call the distinct-position rate an independent physical sample rate: it is a host-observed count after duplicate collapse, no more. Inter-report jitter is the p50/p95/p99 of host arrival Δt per window, naming the exact capture path (USBPcap kernel filter vs HidUsb user-mode ReadFile)."
instrument: "Primary: C:\\Program Files\\USBPcap\\USBPcapCMD.exe (kernel \\Driver\\USBPcap on USB\\VID_28BD&PID_0936, requires elevated shell to open \\\\.\\USBPcapN; captures raw URB Interrupt IN packets from EP 0x83 [MI_02 12 B] or EP 0x82 [MI_01 10 B] below OTD HoverBridgeResampler/vmulti/rawaccel). Orchestrator: scripts/bench/captureP1.ps1. Analysis: scripts/bench/parseUsbpcap.ts (decodes USBPcap .pcap and passive .jsonl, applies full-payload duplicate test, calibrates Window A noise floor, computes jitter & Window D hold drift)."
disqualifies:
  - a coordinate-count claim called an independent physical sample rate
  - host-side resampling, interpolation or smoothing (including OTD HoverBridgeResampler output) counted as a rate increase
  - a rate computed without the duplicate test
  - an adjacent-distance threshold with no stationary-noise calibration
  - aggregate rate reported without the per-window speed profile (velocity confound)
  - jitter reported without naming the host clock and scheduling path
  - any hardware or firmware reduction/crop of the physical 203.2 x 127.0 mm digitizer scan area (R11; 16:9 applies only to host OTD/osu! mapping)
  - any window shorter than 10 s
  - two variables changed in one run
devices:
  - XHW-01
runs:
  - "2026-12-06 | XHW-01 | XA-0f845c07784c | USBPcapCMD.exe (\\\\.\\USBPcap1 EP 0x83, 1us URB, OTD running Deco M 107.685x60.573mm->1920x1080) | Win A (12.01s, 2534 pkts: 1616 hover + 918 tip): report 210.91 Hz, distinct 43.55 Hz, dup 79.3%, floor (2,2), quant 99.4%, jitter p50/p95/p99 4.991/6.005/6.014 ms"
  - "2026-12-06 | XHW-01 | XA-3e8862e5299b | USBPcapCMD.exe (\\\\.\\USBPcap1 EP 0x83, 1us URB, OTD running) | Win B (12.00s, 2531 pkts: 2518 hover + 13 tip): report 210.81 Hz, distinct 205.48 Hz, dup 2.5%, quant 3.5%, jitter p50/p95/p99 4.990/6.005/6.020 ms"
  - "2026-12-06 | XHW-01 | XA-283746d694ee | USBPcapCMD.exe (\\\\.\\USBPcap1 EP 0x83, 1us URB, OTD running) | Win C (11.99s, 2184 pen + 1 OOR; 72 hover-lift gaps >12ms): report 182.01 Hz (201.53 Hz in-range), distinct 181.59 Hz, dup 0.2%, quant 0.9%, jitter p50/p95/p99 4.997/9.999/20.002 ms"
  - "2026-12-06 | XHW-01 | XA-d7dc6a04dd01 | USBPcapCMD.exe (\\\\.\\USBPcap1 EP 0x83, 1us URB, OTD running) | Win D (12.00s, 2427 pkts: 562 hover + 1865 tip, 4 holds >=1s): report 202.25 Hz (211.55 Hz in-range), distinct 137.64 Hz, dup 31.9%, quant 55.9%, jitter p50/p95/p99 4.990/6.005/10.012 ms"
evidence:
  - "static: artifacts/manifests/XA-376a67bc9faf-deco-mw-usb-hid-descriptors.md"
  - "static: specs/devices/XHW-01-deco-mw.md"
  - "device: artifacts/manifests/XA-0f845c07784c-p1-a.md"
  - "device: artifacts/manifests/XA-3e8862e5299b-p1-b.md"
  - "device: artifacts/manifests/XA-283746d694ee-p1-c.md"
  - "device: artifacts/manifests/XA-d7dc6a04dd01-p1-d.md"
  - "device: specs/results/2026-12-06-p1-stock-baseline/README.md"
---

# XB-01 — report cadence versus distinct-position cadence

Executed P1 stock baseline against `XHW-01` (`IT850B`, `0x28BD:0x0936`) on 2026-12-06; full
analysis in `specs/results/2026-12-06-p1-stock-baseline/README.md`.

## P0 Hardware & Host Preconditions (`XHW-01` / `IT850B`)

1. **USB transport (`XA-376a67bc9faf`):** `bcdUSB = 0x0200`, negotiated **USB Full Speed (12 Mbps, 1 ms frame grid)**; all three IN interrupt endpoints (`0x81`, `0x82`, `0x83`) declare `bInterval = 1` (1 ms).
2. **OTD `settings.json` confound warning:** Owner's active OpenTabletDriver (`0.6.8.1`) profile binds `"Tablet": "XP-Pen Deco M"`, uses `VoiDPlugins.OutputMode.WinInkAbsoluteMode`, and enables **`HoverBridge.HoverBridgeResampler` at `1000.0 Hz`**. All `XB-01` runs used `USBPcapCMD.exe` on `\\.\USBPcap1` (`EP 0x83`) directly below OTD filters.
3. **Active report mode (`MI_02` 12 B):** `OpenTabletDriver.Daemon` remained running throughout Windows A–D, so `IT850B` streamed 12-byte vendor reports on `MI_02` (`EP 0x83`, `ReportID = 2`, `0..40640 x 0..25400`, 5080 LPI, `Pressure 0..8191`, `Tilt ±127`).
4. **Geometry control (R11):** Physical digitizer scan area (`203.2 x 127.0 mm` = 16:10) was never cropped or downscaled. Observed Window C raw `MI_02` coordinates reached `X=6016..33078, Y=1861..19950` (`135.3 x 90.4 mm`), proving uncropped hardware scan regardless of OTD's host `107.685 x 60.57281 mm` mapping.

## Automated Capture & Analysis Workflow

- **Capture (primary, kernel 1 µs URB timestamps, elevated PowerShell):**
  `powershell -ExecutionPolicy Bypass -File scripts/bench/captureP1.ps1 -Mode Usbpcap -WindowSeconds 12 -AutoAnalyze`
- **Fallback (unelevated shared `MI_02` HID read with QPC timestamps, requires OTD running):**
  `powershell -ExecutionPolicy Bypass -File scripts/bench/captureP1.ps1 -Mode HidPassive -WindowSeconds 12 -AutoAnalyze`
- **Parse, Analyze & Register Artifacts:**
  `bun run scripts/bench/parseUsbpcap.ts --register-manifests <capture-files...>`

## Metrics & Observed Stock Results (`2026-12-06`)

| Metric | Definition | Observed Range / Value (Windows A–D) | Instrument |
| --- | --- | --- | --- |
| report rate | raw pen reports reaching host per second | **210.81–210.91 Hz** steady (A, B); **182.01 / 202.25 Hz** w/ lift gaps (C, D; **201.53 / 211.55 Hz** in-range) | `USBPcapCMD.exe` URB IN (`EP 0x83`) + `parseUsbpcap.ts` |
| distinct-position rate | reports whose full payload (`X,Y,P,tilt,btns`) changed, per second | **43.55 Hz** (A rest), **137.64 Hz** (D step), **181.59 Hz** (C fast), **205.48 Hz** (B sweep) | `parseUsbpcap.ts` |
| duplicate ratio | `1 − distinct/report` | **79.3%** (A), **31.9%** (D), **2.5%** (B), **0.2%** (C) | `parseUsbpcap.ts` |
| stationary noise floor | `p99(|ΔX|)` and `p99(|ΔY|)` at rest, device units | **`(2, 2)`** (`0.010 mm` at 5080 LPI) | Window A (`parseUsbpcap.ts`) |
| quantized fraction | share of consecutive deltas with `|ΔX|<=floorX && |ΔY|<=floorY` | **99.4%** (A), **55.9%** (D), **3.5%** (B), **0.9%** (C) | `parseUsbpcap.ts` |
| host jitter | `p50`, `p95`, `p99` of host arrival Δt, naming capture path | **4.990–4.997 / 6.005 / 6.014–6.020 ms** steady (`USBPcap` kernel URB) | `parseUsbpcap.ts` |
| native sample rate | **not measured by this bench.** Needs a device-side instrument | — (distinct ratio is `97.5%–99.8%` during stock moving sweeps) | — |

## Runs

- `2026-12-06`: `XHW-01` (`IT850B`), Windows A–D (`XA-0f845c07784c`, `XA-3e8862e5299b`, `XA-283746d694ee`, `XA-d7dc6a04dd01`). See `runs:` front matter and `specs/results/2026-12-06-p1-stock-baseline/README.md`.
