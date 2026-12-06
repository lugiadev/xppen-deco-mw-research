---
id: XPD-RES-2026-12-06-p1-stock-baseline
kind: research
title: "P1 Stock Baseline — XP-Pen Deco MW IT850B (0x28BD:0x0936) XB-01 USBPcap Characterization"
scope: [report-rate, quantization, jitter, baseline, usb]
lifecycle: active
reviewed: 2026-12-06
date: 2026-12-06
evidence:
  - "device: artifacts/manifests/XA-0f845c07784c-p1-a.md"
  - "device: artifacts/manifests/XA-3e8862e5299b-p1-b.md"
  - "device: artifacts/manifests/XA-283746d694ee-p1-c.md"
  - "device: artifacts/manifests/XA-d7dc6a04dd01-p1-d.md"
  - "static: specs/benches/XB-01-report-rate.md"
  - "static: specs/devices/XHW-01-deco-mw.md"
---

# P1 Stock Baseline — `XHW-01` (`IT850B`, `0x28BD:0x0936`)

Owner-authorized (`specs/decisions/instruments/accept-bootstrap-p0-and-p1.md`) read-only `XB-01`
baseline measurement using `USBPcapCMD.exe` on `\\.\USBPcap1` (`device=2`, `EP 0x83` Interrupt IN,
`12 B` `MI_02` vendor report format) below `OpenTabletDriver.Daemon` (`v0.6.8.1`, `"XP-Pen Deco M"`
profile, `HoverBridgeResampler` at `1000 Hz` running downstream only). Zero HID writes, config
edits, or hardware modifications occurred.

## What this does not grant

This dossier records `device-run` baseline observations only. It does **not** grant `device-write`,
`artifact-intake`, `hardware-mod`, or `release`, and it does **not** infer MCU identity, PCB
revision, bootloader, or firmware patchability.

## 1. Per-Window `XB-01` Summary (`parseUsbpcap.ts`)

| Window | Artifact | Total / Pen Pkts | Dur (s) | Report Rate (Hz) | Changed payload rate (Hz) | Dup % | Noise Floor (X,Y) | Quant % (`<= floor`) | Jitter `p50 / p95 / p99` (ms) |
| --- | --- | ---: | ---: | ---: | ---: | ---: | --- | ---: | --- |
| **A** Stationary | `XA-0f845c07784c` | 2534 / 2534 | 12.01 | **210.91** | **43.55** | 79.3% | (2, 2) | 99.4% | 4.991 / 6.005 / 6.014 |
| **B** Slow/Med Sweep | `XA-3e8862e5299b` | 2531 / 2531 | 12.00 | **210.81** | **205.48** | 2.5% | (2, 2) | 3.5% | 4.990 / 6.005 / 6.020 |
| **C** Fast Sweep | `XA-283746d694ee` | 2185 / 2184 (+1 OOR) | 11.99 | **182.01** | **181.59** | 0.2% | (2, 2) | 0.9% | 4.997 / 9.999 / 20.002 |
| **D** Step-and-Hold | `XA-d7dc6a04dd01` | 2427 / 2427 | 12.00 | **202.25** | **137.64** | 31.9% | (2, 2) | 55.9% | 4.990 / 6.005 / 10.012 |

*Clock & path:* `USBPcapCMD.exe` kernel-mode URB completion timestamps (`\Driver\USBPcap` on
`\\.\USBPcap1`, `1 µs` PCAP resolution, directly below `HidUsb` and OTD `HoverBridgeResampler`).
Zero host-side resampler reports entered these files.

## 2. Telemetry Breakdown & Honest Protocol Deviations

- **Hover vs tip-down composition:** The owner noted minor deviations from strict continuous-nib-down
  sweeps:
  - **Window A:** `1616` hover (`tag=0xa0`, `P=0`) + `918` tip-down (`tag=0xa1`, `P=1..2799`), total
    wander across 12.01 s was `X=[18229..18265]` (`0.18 mm`) and `Y=[11221..11309]` (`0.44 mm`).
    Whole-window `p99(|ΔX|, |ΔY|) = (2, 2)` raw units (`0.010 mm` at `5080 LPI`); split check gives
    `(0, 2)` during hover vs `(2, 3)` during tip-down.
  - **Window B:** Predominantly **hover** (`2518` hover `0xa0` + `13` tip `0xa1`, peak in-range speed
    `312.7 mm/s`, two brief `38–39 ms` reversal gaps). Crucially, raw report rate (`210.81 Hz`)
    matches Window A (`210.91 Hz`), consistent with ~211 Hz overall cadence; it does not establish identical hover and tip-down rates. Distinct-position rate reached `205.48 Hz` (`97.5%` unique
    12-byte payloads).
  - **Window C:** Rapid sweep (`2152` hover + `32` tip, peak `2408.0 mm/s`) had `72` timing gaps (`Δt > 12 ms`, `max 120.0 ms`) and `1` explicit `0xc0` OOR packet; gaps alone do not identify out-of-range events,
    reducing whole-window aggregate rate to `182.01 Hz` (`181.59 Hz` distinct, `0.2%` duplicate).
    Excluding gaps (`Δt <= 12 ms`, `2111/2183` intervals), contiguous in-range bursts ran at
    `201.53 Hz`.
  - **Window D:** `562` hover + `1865` tip (`P=0..7303`), `19` intervals exceeding 12 ms (cause unknown),
    and **4 held stationary dwell plateaus >= 1 s** (`1.063 s` at `(14343, 12387)`, `1.006 s` around
    `(23120, 15175)`, `1.752 s` at `(16694, 13467)`, `1.517 s` at `(22009, 10349)`). On step entry
    (e.g. `t=1.17 s` `+1990` counts, `t=1.60 s` `+615` counts, `t=1.94 s` `-1178` counts), reported
    coordinates changed abruptly without an obvious convergence tail; smoothing or interpolation cannot be excluded. Contiguous
    in-range cadence (`Δt <= 12 ms`) was `211.55 Hz`.

## 3. Transport & Architecture Findings (`XQ-03`, `XQ-04`, R11)

1. **Stock report cadence (`~4.74 ms`, `~211 Hz`) vs `bInterval = 1 ms`:**
   Across steady windows A & B, USBPcap completion intervals peak cleanly at **4 ms (`~43%`)**,
   **5 ms (`~35%`)**, and **6 ms (`~20%`)** (in-range mean interval `4.72 ms` = `212.0 Hz`;
   whole-window `210.8–210.9 Hz`), slightly above XP-Pen's `200 RPS (max)` marketing claim.
   The P0 manifest records `bInterval = 1` at full speed. Its underlying descriptor capture is
   currently missing (see P2 dossier), so the claim cannot now be independently rechecked. If
   accurate, the declared interval is not the direct ~211 Hz limitation; the internal bottleneck
   is unidentified. USBPcap observes completions, not scan events.

2. **Stock sample-rate honesty (`XH-02` narrowed to `testing`):**
   Adjacent payloads often differ. The parser compares whole payloads, not independent physical
   samples; changed pressure or other fields also count. Neither duplication, interpolation nor
   smoothing can be ruled out from these data.

3. **R11 geometry verified uncropped:**
   Raw `MI_02` coordinates in Window C span `X = 6016..33078` and `Y = 1861..19950` (`5080 LPI`,
   exceeding `MI_01`'s `22352` max and covering `135.3 x 90.4 mm` — well outside OTD's host
   `107.685 x 60.573 mm` osu! mapping). These positions do not establish the full physical scan area or prove it is uncropped.
4. **Optional follow-up:** Window B/C could optionally be repeated with continuous pen-nib pressure
   down if nib-contact slow-sweep quantization needs extra precision, though existing data already
   provides a preliminary USB cadence baseline and narrows `XQ-04` for advancing to **P2** (`XQ-01`, `XQ-02`).

## 4. Retrospective mode separation (offline, 2026-12-06)

Using existing USBPcap captures and scripts/bench/parseUsbpcap.ts, `splitModes.ts` classified
the low tag bit as tip and computed intervals between adjacent same-mode pen reports; mode changes
and non-pen packets break a sequence. Within-mode gaps remain. These are host-completion intervals,
not scan periods; mode decoding is parser-dependent.

| Window | Mode | Intervals | Median ms | p95 ms | Mean ms |
| --- | --- | ---: | ---: | ---: | ---: |
| A | hover | 1613 | 4.991 | 6.006 | 4.758 |
| A | tip | 916 | 4.991 | 6.003 | 4.719 |
| B | hover | 2515 | 4.990 | 6.005 | 4.747 |
| B | tip | 11 | 4.014 | 6.005 | 4.639 |
| C | hover | 2148 | 4.997 | 9.999 | 5.441 |
| C | tip | 30 | 4.990 | 6.003 | 5.801 |
| D | hover | 550 | 4.990 | 10.005 | 5.778 |
| D | tip | 1853 | 4.991 | 6.003 | 4.716 |

Small B/C tip samples and movement/transition effects preclude a general mode comparison. The
parser's “distinct” values are payload changes, not distinct coordinate counts.
