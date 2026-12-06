---
id: XQ-04
kind: question
title: "Does the USB descriptor's bInterval bind the report period, or does a firmware timer?"
scope: [usb, report-rate]
lifecycle: answered
reviewed: 2026-12-06
blocks: [XH-01]
answeredBy: XPD-RES-2026-12-06-p1-stock-baseline
devices: [XHW-01]
evidence:
  - "static: artifacts/manifests/XA-376a67bc9faf-deco-mw-usb-hid-descriptors.md"
  - "static: specs/results/2026-12-06-p0-hardware-fingerprint/README.md"
  - "device: artifacts/manifests/XA-0f845c07784c-p1-a.md"
  - "device: artifacts/manifests/XA-3e8862e5299b-p1-b.md"
  - "device: specs/results/2026-12-06-p1-stock-baseline/README.md"
---

# XQ-04 — Descriptor or timer

## Question

Is the observed report period equal to the USB interrupt endpoint's declared `bInterval`, or is it a
period the firmware chooses independently of the descriptor?

## Why it blocks

If the descriptor binds it, the fix lives in descriptor negotiation and host behaviour — a
different, much cheaper problem than a firmware patch, and one that may not need a device write at
all. If a firmware timer binds it, `XH-01` survives and the work moves to P2/P3.

## Answer

**A device-side firmware timer / scan cadence binds the stock report period — `bInterval` does NOT.**

1. **Descriptor & bus speed (`XA-376a67bc9faf`):** `bcdUSB = 0x0200` with negotiated **USB Full Speed (`12 Mbps`, `1.000 ms` SOF frame grid)**; every IN interrupt endpoint (`0x81`, `0x82`, `0x83`) already declares **`bInterval = 1` (`1.000 ms` / `1000 Hz`)**.
2. **Live wire cadence (`XPD-RES-2026-12-06-p1-stock-baseline`):** Steady USBPcap completions on `EP 0x83` (`XA-0f845c07784c`, `XA-3e8862e5299b`) arrive at **`210.81–210.91 Hz` (`~4.74 ms` mean period)**, quantizing across `4 ms` (~43%), `5 ms` (~35%), and `6 ms` (~20%) USB Full Speed frames.
3. **Conclusion:** Host USB polling permits `1.000 ms` (`1000 Hz`), while the tablet transmits at `~4.74 ms` (`~211 Hz`). `XH-01` survives and advances to P2 static firmware inspection (`XQ-01`, `XQ-02`).
