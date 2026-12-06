---
id: XPD-RES-2026-12-08-arch-campaign
kind: research
title: "Architectural reengineering campaign — firmware-first, host software excluded from verdicts"
scope: [firmware, report-rate, latency, transport]
lifecycle: active
reviewed: 2026-12-08
date: 2026-12-08
baseline: XA-f6e8eb565043
evidence:
  - "static: specs/results/2026-12-06-hwcampaign-control/contradiction-ledger.md"
  - "static: specs/results/2026-12-06-research-frontier/README.md"
  - "device: artifacts/captures/p1-20261206T020502Z-usbpcap-winA.pcap"
---

# Architectural reengineering campaign

Owner scope override, 2026-12-08. The firmware is the product. It is evaluated as a **standalone embedded
system**, against the stock firmware as baseline, with standalone HID compatibility tests — not against what any
host application happens to do.

---

## 1. What this campaign reverses, and why the earlier reasoning was wrong

Three rejections from the previous campaign are **withdrawn**, and the reason for each is recorded so it is not
repeated.

| Rejected | Why it was rejected | Why that was wrong |
|---|---|---|
| Firmware resampling (N8) | "OTD already resamples at 1000 Hz" | **Host software is not a design constraint on firmware.** A firmware capability is judged on latency, freshness, accuracy and cost — not on whether something else exists |
| One-report-per-frame | treated as architecture | It is **one call site**, not a hardware limit. The endpoint is idle 78 % of the time and the MCU has three orders of magnitude of headroom |
| +4.72 ms latency cost of resampling | measured for "firmware bracketing" | That was **lookahead interpolation's** cost. A **newest-sample emitter adds zero bracketing latency**. One algorithm's cost was applied to the whole family |

Also withdrawn: rejecting higher USD cadence because of clock drift. **Drift is an engineering problem** — how to
align emission to the host frame without a second free-running oscillator — not grounds for rejection.

---

## 2. The arithmetic correction CL-99 forced

P4 reported "the wire is 90 % of latency" using a 4.6875 ms serialisation term — **9 bytes at 19200**. The link
runs at **115200** with **10-byte** frames, so serialisation is **0.868 ms**. P4 also merged two different
metrics, which is what produced the misleading 90 %.

**Two metrics, separated for good:**

| Component | Value | Grade |
|---|---:|---|
| Serialise 10 B at 115200 | **0.868 ms** | V |
| RX ISR + parse | < 0.020 ms | V |
| Build + queue + FIFO | ≈ 0.002 ms | I |
| USB IN-token wait (`bInterval` 1) | 0…1.0 ms, mean 0.500 | V |
| Host URB re-arm | 0.013 ms p50 | V |
| **Transport latency** (measured → host) | **1.403 ms mean / 1.903 ms max** | I |
| Panel pacing wait | 0…4.716 ms, mean **2.358** | V |
| **Data freshness** (measured → host) | **3.761 ms mean / 6.619 ms max** | I |

**Serialisation is 62 % of transport latency and 23 % of freshness. Panel pacing is 63 % of freshness.**

That reframes the whole optimisation space: the dominant freshness term is the panel's inter-sample interval,
which no resampler can create and a higher panel rate would fix.

---

## 3. The six quantities that must never be merged

| Quantity | Meaning | Current |
|---|---|---|
| **Physical acquisition rate** | panel measurements/s | **unknown**, ≤ 211/s |
| **UART frame rate** | frames crossing USART2/s | ≤ 1152/s at 115200; ~211 observed |
| **Distinct payload rate** | reports differing from predecessor/s | 43.55–205.48/s, motion-dependent |
| **USB emission rate** | reports sent/s | 210.91/s stock |
| **Data-freshness age** | time since the sample was measured | 3.761 ms mean |
| **Positional accuracy** | error vs ground truth | scheme-dependent |

Every dossier in this campaign must label emitted reports **REAL** or **SYNTHETIC**, and no synthetic cadence
may be presented as sampling.

---

## 4. Work items

| ID | Direction | Owner brief |
|---|---|---|
| A1 | Emission architectures: stock, newest-sample hold, bracketed interpolation, bounded prediction, hybrid, timestamped | benchmark all against stock |
| A2 | Parser replacement and missing-frame recovery | the highest-value firmware direction |
| A3 | Independent acquisition and report pipelines; DMA; alternative scheduling; drift handling | prove in simulation |
| A4 | Clean-room replacement feasibility and the minimum viable firmware | component inventory |
| A5 | Device-side telemetry in report bytes 10–11; digitizer mode investigation | make the device measurable |

Queued: A6 minimal targeted binary patch review; A7 full functional reconstruction of remaining unknowns.

---

## 5. Standing rules for this campaign

1. **Host software is not evidence.** No verdict may cite an application's existing behaviour.
2. **Baseline is the stock firmware.** Every alternative is measured against it on the same inputs.
3. **Synthetic is labelled.** Always.
4. **Drift is engineering.** Design for it; do not reject on it.
5. **No hardware inference from host reports.** The bridge is lossy; host counts bound what survived it, not
   what the panel produced.
6. **CL-17 blocks deployment.** Before any future write proposal, the bootloader erase window covering the
   boot-state store at `0x0801C000` must be resolved and a recovery procedure established.

## What this does not grant

No device interaction, no firmware write, no flashing, no protection change, no electrical probing, no hardware
modification. Offline research, simulation and prototype development only.

---

## 6. Clock architecture and frequency scaling branch (2026-12-08)

Owner-directed branch. Investigate clock frequency as an independent performance variable for both the MCU and
the candidate digitiser controller. **Offline only** — no physical clock or voltage modification, no out-of-spec
operation.

| ID | Direction |
|---|---|
| C1 | Complete AT32F415 clock tree; every independently clocked subsystem; why 72 MHz when the part is rated higher |
| C2 | HW08xx documented operating frequencies; is scanning cadence clock-derived, divided, externally paced, or physics-bound |
| C3 | What additional headroom actually buys a redesigned firmware — with arithmetic, and a blunt list of what it does not buy |

### Hypothesis handed to C1, to confirm or refute

The SDK's five supported tiers (48 / 72 / 96 / 120 / 144 MHz) are **exactly the SYSCLK values from which 48 MHz
USB Full Speed can be derived by a clean divider**:

| Tier | PLL mult from 12 MHz HSE | USB divider needed | Clean? |
|---:|---:|---:|---|
| 48 | ×4 | ÷1.0 | yes |
| 72 | ×6 | ÷1.5 | yes |
| 96 | ×8 | ÷2.0 | yes |
| 120 | ×10 | ÷2.5 | yes |
| 144 | ×12 | ÷3.0 | yes |
| *150* | *×12.5 — not integer from 12 MHz* | *÷3.125* | **no** |

**So the tier list may be USB-driven rather than performance-driven, and the manufacturer's headline maximum may
simply be incompatible with USB Full Speed from a 12 MHz crystal.** That would answer "why not 150" without
invoking power or thermals.

This is a hypothesis, not a finding. C1 must confirm it from the register-level USB clock derivation and, if the
part is genuinely rated at 150 MHz by a different route (e.g. a different PLL source or a fractional USB
divider), refute it.

### The rule for this branch

**Frequency scaling must not be assumed to raise physical sampling rate.** The panel paces the samples at
~211/s; the MCU carries them. Scaling the carrier does not move the source. C3 is required to quantify both
sides and state plainly where scaling is worth nothing.

### What already bounds this branch

C3's answer is constrained in advance by measured facts: stock compute is **642 cycles = 0.189 %** of a frame;
the wire is **18 % utilised**; and the USB frame period (1 ms) is set by the host, not the MCU. Any of those
alone makes core frequency a poor lever. The branch exists to test whether a *substantially redesigned* firmware
changes that conclusion — not to re-litigate the stock one.
