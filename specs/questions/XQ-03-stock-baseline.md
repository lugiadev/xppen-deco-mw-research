---
id: XQ-03
kind: question
title: "What is the stock report interval, and what is the effective independent sample rate?"
scope: [report-rate, baseline]
lifecycle: answered
reviewed: 2026-12-06
blocks: [XH-01, XH-02, XB-01]
answeredBy: XPD-RES-2026-12-06-p1-stock-baseline
devices: [XHW-01]
evidence:
  - "static: artifacts/manifests/XA-376a67bc9faf-deco-mw-usb-hid-descriptors.md"
  - "device: artifacts/manifests/XA-0f845c07784c-p1-a.md"
  - "device: artifacts/manifests/XA-3e8862e5299b-p1-b.md"
  - "device: artifacts/manifests/XA-283746d694ee-p1-c.md"
  - "device: artifacts/manifests/XA-d7dc6a04dd01-p1-d.md"
  - "device: specs/results/2026-12-06-p1-stock-baseline/README.md"
---

# XQ-03 — Stock baseline

## Question

At stock settings, uncropped physical area (`16:9` host OTD mapping downstream per R11), no smoothing:
what is the report rate, what is the distinct-position rate, what is the duplicate ratio, and what is
the inter-report jitter?

## Why it blocks

Every later claim is a delta from this. Without it, "improved" has no referent, and `XB-01` has
nothing to compare against.

## Answer

Settled by `XB-01` (`XPD-RES-2026-12-06-p1-stock-baseline`, `USBPcapCMD.exe` on `\\.\USBPcap1`,
`EP 0x83` `MI_02` 12 B vendor mode, below OTD `0.6.8.1` `HoverBridgeResampler`):

- **Stock steady report rate:** **`210.81–210.91 Hz`** (`~4.74 ms` mean period across A & B; `211.55–212.06 Hz` in-range burst rate across A, B, D; `182.01 Hz` aggregate in fast-sweep Window C due to `72` brief out-of-hover gaps / `1` OOR `0xc0`). Both hover and tip-down transmit at `~211 Hz`.
- **Distinct-position rate & duplicate ratio (calibrated against Window A `p99` noise floor `(2, 2)` raw units = `0.010 mm` at `5080 LPI`):**
  - **Window A (Stationary):** `43.55 Hz` distinct, **`79.3%`** duplicates (`99.4% <= floor`).
  - **Window B (Sweep, mostly hover):** `205.48 Hz` distinct, **`2.5%`** duplicates (`3.5% <= floor`).
  - **Window C (Fast sweep):** `181.59 Hz` distinct (`99.8%` of `182.01 Hz`), **`0.2%`** duplicates (`0.9% <= floor`).
  - **Window D (Step-and-hold, 4 dwells >=1s):** `137.64 Hz` distinct, **`31.9%`** duplicates (`55.9% <= floor`), crisp instantaneous step transitions with zero synthetic smoothing trail.
- **USBPcap kernel arrival jitter (`p50 / p95 / p99`):** `4.990–4.997 / 6.005 / 6.014–6.020 ms` in steady windows A & B (quantized to `4/5/6 ms` on the `1.000 ms` USB FS frame grid).
- **Physical scan area (R11):** Uncropped `MI_02` `5080 LPI` coordinates observed up to `X=6016..33078, Y=1861..19950` (`135.3 x 90.4 mm`), independent of OTD's downstream `107.685 x 60.573 mm` mapping.
