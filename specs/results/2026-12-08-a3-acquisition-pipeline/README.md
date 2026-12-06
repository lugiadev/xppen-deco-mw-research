---
id: XPD-RES-2026-12-08-a3-acquisition-pipeline
kind: research
title: "Acquisition pipeline: decoupled sampling, SOF-synchronised emission, age metadata, DMA and the 19200 wire ceiling"
scope: [firmware, report-rate, latency, dma, scheduling, method]
lifecycle: active
reviewed: 2026-12-08
date: 2026-12-08
baseline: "67bd181"
evidence:
  - "static: .scratch/fw/work/listing.txt @0x08004EC4 (USART2 IRQ), @0x08007108 (ring memset 0x100), @0x080069A8 (report build, single call site @0x08009B5E), @0x08006B40 (drain), @0x08009F8C (USB class slot +0x1C), @0x08007614 (pen-open baud override)"
  - "static: .scratch/fw/work/data0x20000000.bin @0x00 = 0x0001C200 default baud; @0x24 ring A 0x200027DC/100/13; @0x38 ring B 0x200022C6/100/13"
  - "device: artifacts/captures/p1-20261206T020502Z-usbpcap-winA.pcap"
  - "device: artifacts/captures/p1-20261206T020502Z-usbpcap-winB.pcap"
  - "device: artifacts/captures/p1-20261206T020502Z-usbpcap-winC.pcap"
  - "device: artifacts/captures/p1-20261206T020502Z-usbpcap-winD.pcap"
  - "offline: scripts/pipeline/run.ts — 9,677 captured reports replayed through 12 architectures; bun test scripts/pipeline"
  - "static: specs/results/2026-12-06-p4-latency-decomposition/README.md"
  - "static: specs/results/2026-12-06-campaign-unlock-scatterload/README.md — 115200 default, 19200 override"
---

# Acquisition pipeline — independent of the stock one-report-per-frame design

Grades: **FACT** (read at a named address, measured from a capture on this disk, or closed by
arithmetic), **INFERENCE**, **NOT MEASURED**. No device was touched; `artifacts/` was read only.

## 0. The verdict in one table

| Question | Answer |
| --- | --- |
| Lowest freshness age | **Nobody beats stock at the stock link rate.** A1, A2 and A3 tie stock exactly: Δ p50 = 0.000 ms, Δ p95 = 0.000 ms on 9,677 real reports. |
| What the age actually is | 0.55 ms p50 (synthetic 1:1), bounded above by one 1 ms host frame. Stock is already delivery-optimal: it hands the host the freshest complete record at the first IN token after it lands. |
| Beats stock on freshness **and** accuracy at once | **No architecture does.** The only strict Pareto gain is **A3**, which adds 2 bytes of age to a report whose bytes 10-11 are 0x00 in all 9,677 captures, at 24 cycles and 4 B RAM. |
| Does DMA change anything measurable | CPU **−0.12 pp** (0.16 % → 0.04 %) on a core that is 99.4 % idle. Freshness unchanged **only** with an IDLE-line harvest; harvested per half-buffer it costs **+66.7 ms**. |
| Does bare-metal change anything measurable | CPU **−0.28 pp** (the RTX tick). The pen path is already ISR-only, so the output is bit-identical. |
| How drift is handled | SOF *is* the host's clock, delivered over USB. Clock the emitter from it and the drift term is zero by construction. If a local timer is used, idempotent newest-sample emission turns a slip into a duplicate rather than an error. Age metadata error = clock error × age. |
| Where the freshness win actually lives | The **wire**, not the scheduler: 19200 baud carries at most 213.3 nine-byte records/s and stock already emits 211.0/s. Opening the link is a `device-write`, and it is the only lever that raises the sample ceiling. |

## 1. The stock pipeline, verified

| Stage | Evidence |
| --- | --- |
| USART2 RX, one byte per interrupt | `sub_8004EC4` @0x08004EC4, `LDR R4,=0x40004400`; the callback pointer is invoked in ISR context @0x08004EE4 |
| 256 B ring at `0x200010C0` | index wraps at 0xFF @0x08004EEA; `sub_8007108` memsets `0x100` B @0x08007126 |
| Parser in the ISR, drains the ring per parse | `sub_8009878` → `sub_800990C`, tail-called from the ISR; no thread hop, no tick dependency |
| One report per frame | `sub_80069A8` has **one** call site, @0x08009B5E |
| 100 × 13 B report rings | `0x200027DC` / `0x200022C6`, count 100, stride 13 (`data0x20000000.bin` +0x24, +0x38) |
| USB ISR IRQ 67 emits via class slot +0x1C | `sub_80052A4` → `[0x20000234]+0x0C` → `sub_8005B78` → `[otg[0x5E4]]+0x1C` = `sub_8009F8C` |
| Busy gate | `byte_20000588`, set by `sub_8009F8C` @0x08009FA4 with the result of `sub_8006B40`, cleared on the endpoint-write hook `sub_8009DA0` |
| No DMA anywhere | the DMA1 controller base `0x40020000` appears nowhere in the 11,908-line listing; the receive path is interrupt-per-byte only |

Compute, per second at 211 reports: build 642 × 211 = **135 k cycles (0.188 %)**; RX at
1,920 B/s × 60 = **115 k (0.160 %)**; RTX 1 kHz tick ≈ **200 k (0.278 %)**. Total **0.62 % of one
72 MHz core**; the FPU being off costs nothing here because nothing on the pen path is float.

## 2. The link is the clock, and it is already full

The brief carried "115200, 18 % utilised". That number is the **pre-override default**: the
config blob really does hold `0x0001C200` at `0x20000000` (FACT), and the scatter-loaded copy at
`0x20000010` is the same. But at pen-open the firmware writes `MOV.W R1,#0x4B00` at **0x08007614**
= 19200, and the measured link behaviour agrees: 9 B 8N1 at 19200 is 4.6875 ms, and the capture
mean interval is 4.7414 ms = **91.04 bit-times** (FACT, p4 §2.1).

    wire ceiling   19200 / 90 bit-times = 213.33 records/s of 9 B
    stock emits    211.0 / 210.9 / 182.0 / 202.3 per window
    utilisation    98.9 % in windows A and B

Baud, cap and the busy gate are wired; the missing piece is the wire's own record count.

**Stock is not under-sampling the wire; it is the wire.** Any pipeline that emits more than 211
reports per second at 19200 is either re-sending a report it already sent or inventing one. This
single line decides most of the table in §5: architecture can move *when* a sample is delivered,
never *how many* samples exist.

## 3. Method, and what the proxy can and cannot say

`scripts/pipeline/` is a discrete-event engine: one producer grid, one consumer grid, an
architecture between them. Producer events are samples available at the MCU boundary; consumer
events are host IN tokens (1 kHz, the `bInterval = 1` floor from EP 0x83's descriptor).
- **REAL** rows are driven by the 9,677 pen reports in the four captures, replayed one window at
  a time and pooled by concatenating per-delivery age samples (never by running one stream with
  fake gaps in it).
- **SYNTHETIC** rows come from `synthetic()` in `trace.ts`, with a printed seed.
- Every row prints `REAL/SYN` counts of the deliveries it produced. A re-sent sample is counted
  in `dup`, never in the sample count.

**The proxy bias, stated plainly.** USBPcap timestamps URB completions, and completions land on
the 1 ms poll grid. Using them as *sample-available* times re-quantises an already-quantised
grid, which inflates every absolute age in §5.1 by up to one host frame. §5.1 is therefore a
**like-for-like** comparison — the ranking and the deltas are valid, the absolute p50 is not.
The unbiased absolute age comes from §5.2, whose producer times are not poll-aligned: **0.550 ms
p50, 1.00 ms p95**.

What the engine cannot see: the digitiser's own scan instant. The MCU only knows when a frame
*finished arriving*; everything before that is the wire and the panel. That limit propagates into
A3's metadata (§4.3) and it is why no firmware design can claim a sampling rate from these data.

## 4. Architectures

### 4.1 Decoupled acquisition and emission

Parser fills a newest-priority bank (8 slots, drop-oldest); a SOF-clocked emitter drains up to 8
per host frame. Measured on a 5 s **SYNTHETIC** 6:1 burst: **1,437 of 5,000 host frames carried
more than one report, 137 carried none** — the "zero or several" property, exercised.

Latency = 52 µs detect + bank wait (0–1 ms) + poll. Cycles = 642 build + 18 bank + 90/frame. RAM
= 256 + 128 B (frees 2,472 B of the stock 2,600 B report rings). Host clock: SOF, so no second
oscillator. Failure modes: bank overflow beyond 8 samples/frame (drop-oldest, counted); a stall
that outlives the bank loses intermediates but never the newest.

**Against stock:** identical at 211 samples/s (§5.1, §5.2). Decisively better the moment the
producer outruns the consumer — §5.3, 38,220 emitted / 0 lost / 0.55 ms against stock's 30,020 /
8,119 lost / 99.6 ms. That scenario needs a baud rise, so the win is real but gated.

### 4.2 USB-frame-synchronised generation

Exactly one emission per host frame, taking the freshest sample; silent when nothing is new.
Latency identical to stock *by construction*: the stock busy gate already stages one report and
one report leaves per token. Cycles 642 + 90/frame. Report-side RAM 16 B (2,584 B freed).

**Against stock:** equal on the captured grid to three decimal places, and better only when the
stock rings hold more than one record. Stock's queue peaked at **1** in the model and is reported
at **≤ 2** on hardware, so at 19200 that difference is worth ~0.1 ms at most and 0.0 ms in
practice. The interesting case is §5.3: 0.45 ms vs 99.6 ms.

### 4.3 Timestamped sample management

A2 plus capture age in report bytes 10-11. Those bytes are 0x00 in all 9,677 captured reports
(FACT), so the report is already 12 bytes wide and 2 of them are dead. 16-bit age at 1 kHz wraps
at 65.5 s; every age of interest is under 120 ms, so `(now - captured) & 0xFFFF` is exact.

Cost: **24 cycles/report, 4 B RAM, 2 dead bytes.** Error = clock error × age: 30 ppm HSE gives
0.6 µs at a 20 ms age, 1 % HSI gives 200 µs. Only the second case needs discipline, and taking
the age counter from SOF supplies it.

**The honest limit:** the MCU cannot stamp the sample's *capture* instant, only the moment the
record completed. Bytes 10-11 carry "age since frame complete". That removes the host's
poll-phase uncertainty (0–1 ms, the term the MCU actually owns) and makes staleness visible; it
does **not** measure the 4.7 ms wire term. A host that wants absolute sample time adds that
constant itself.

**Against stock:** same freshness, same positional fidelity, strictly more information. This is
the only Pareto improvement in the study.

### 4.4 DMA-assisted RX

USART2 has DMA on this part; the stock firmware programs none. The modelling law is simply

    detection latency = buffer bytes / 1,920 B/s

so a 128 B half-buffer harvest is **66.7 ms** (measured in §5.1: age p50 66.96 ms, 9,677/9,677
deliveries stale) and a 256 B transfer-complete harvest is **133 ms**. Both are far worse than
the 52 µs the per-byte ISR pays. An IDLE-line harvest is latency-neutral and is the only form
worth building.

CPU: 1,920 B/s × 60 = 115 k cycles/s becomes 213 IDLE IRQs + 15 half-transfer IRQs ≈ **31 k**, a
saving of **84 k cycles/s = 0.12 pp**. At 19200 that is the whole prize — there is no interrupt
starvation to rescue because the ISR load is 0.16 %. At 115200 it would be 0.96 % and the case
would be 8× stronger.

Loss modes it does **not** remove: the 256 B ring still overwrites after 133 ms of starvation
(same headroom as stock), framing and overrun errors still need the parser, and DMA adds two of
its own — a stream enabled mid-frame must resync on the next tag, and DMA must be armed before
the receiver or the first record lands in the wrong place.

**Against stock:** measurable on CPU, neutral on freshness at best, catastrophic at worst.

### 4.5 Alternative scheduling

| Option | Pen path | CPU vs stock | Output vs stock |
| --- | --- | --- | --- |
| RTX5 as-is | untouched — parser is in the RX ISR, no thread hop | 0 | identical (this *is* stock) |
| Bare-metal superloop, USB ISR unchanged | untouched | **−0.28 pp** (the 1 kHz tick) | bit-identical |
| SOF-driven emitter | one ISR per 1 ms frame | −0.18 pp + 90 cycles/frame | identical ages, defined emission phase |

The tick is the largest single CPU line item on the pen path and it is not on the pen path. That
is the whole scheduling result: **removing RTX saves more CPU than removing the UART ISR**, and
neither changes a delivered byte.

### 4.6 Robust newest-sample delivery

Three regimes, at a 100 Hz consumer against a 201.6/s producer (REAL grid, pooled):

| Policy | Delivered | Lost | Age p50 | Queue max | Guarantee |
| --- | ---: | ---: | ---: | ---: | --- |
| drop-oldest, depth 1 | 4,668 | 5,009 | 2.97 ms | 1 | age ≤ 1 host frame + 1 sample period, **and it never grows** |
| drop-newest, depth 1 | 4,668 | 5,009 | 7.98 ms | 1 | age ≤ 1 consumer period, but the freshest sample is the one thrown away |
| drop-newest, depth 4 | 4,791 | 4,876 | 37.97 ms | 4 | age ≤ N × consumer period — grows with the queue |

Drop-oldest is the correct policy for a pointing device: the consumer wants *now*, and a discarded
sweep sample is a continuity loss in the delivered trail, not an error in the delivered point.
Drop-newest preserves order and loses currency. The depth-1 newest mailbox is the only policy
with a bound that does not depend on a burst length.

## 5. Results

Run: `bun run scripts/pipeline/run.ts`. Engine and invariants: `bun test scripts/pipeline`.

### 5.1 Four captures pooled — REAL stimulus, age in ms

| arch | emitted | REAL/SYN | age p50 | age p95 | age p99 | age max | held p50 | held p95 | cyc/report | cpu % | lost | dup | stale | cadence |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| s0-stock | 9677 | 9677/0 | 0.964 | 0.999 | 1.01 | 1.02 | 2.96 | 6.00 | 2208 | 0.62 | 0 | 0 | 0 | REAL |
| a1-decoupled | 9677 | 9677/0 | 0.964 | 0.999 | 1.01 | 1.02 | 2.96 | 6.00 | 1580 | 0.44 | 0 | 0 | 0 | REAL |
| a2-sof-newest | 9677 | 9677/0 | 0.964 | 0.999 | 1.01 | 1.02 | 2.96 | 6.00 | 1562 | 0.44 | 0 | 0 | 0 | REAL |
| a3-timestamped | 9677 | 9677/0 | 0.964 | 0.999 | 1.01 | 1.02 | 2.96 | 6.00 | 1586 | 0.44 | 0 | 0 | 0 | REAL |
| a2b-hold-1khz | 48073 | 48073/0 | 2.96 | 6.00 | 26.98 | 118.94 | 2.96 | 6.00 | 362 | 0.50 | 0 | 38396 | 0 | REAL |
| a4-dma-idle | 9677 | 9677/0 | 0.964 | 0.999 | 1.01 | 1.02 | 2.96 | 6.00 | 1145 | 0.32 | 0 | 0 | 0 | REAL |
| a4b-dma-half | 9677 | 9677/0 | 66.96 | 67.00 | 67.01 | 67.02 | 68.96 | 72.00 | 998 | 0.28 | 0 | 0 | 9677 | REAL |
| a5a-superloop | 9677 | 9677/0 | 0.964 | 0.999 | 1.01 | 1.02 | 2.96 | 6.00 | 1214 | 0.34 | 0 | 0 | 0 | REAL |
| a5b-mcu-timer | 9677 | 9677/0 | 0.964 | 0.999 | 1.01 | 1.02 | 2.96 | 6.00 | 1562 | 0.44 | 0 | 0 | 0 | REAL |
| a6-oldest | 9677 | 9677/0 | 0.964 | 0.999 | 1.01 | 1.02 | 2.96 | 6.00 | 1562 | 0.44 | 0 | 0 | 0 | REAL |
| a6-newest | 9677 | 9677/0 | 0.964 | 0.999 | 1.01 | 1.02 | 2.96 | 6.00 | 1562 | 0.44 | 0 | 0 | 0 | REAL |
| a6-newest-4 | 9677 | 9677/0 | 0.964 | 0.999 | 1.01 | 1.02 | 2.96 | 6.00 | 1562 | 0.44 | 0 | 0 | 0 | REAL |

`age` = sample available at the MCU → host completion. `held` = age of the newest sample the host
holds, sampled at every host frame. Eleven of twelve rows are the same three decimals: at the
stock link rate the architecture is not what sets freshness.

**a2b is the R10 demonstration.** Emitting on every host frame — 48,073 deliveries, 79.9 % of them
byte-identical re-sends — makes the age *worse* (2.96 ms vs 0.964 ms) and leaves the held-sample
age *exactly* unchanged (2.96 ms). More reports, less freshness. That is what "1 kHz emission"
means when the wire only carries 211 samples/s.

### 5.2 Synthetic 1:1 — one record per frame, XH-02 refuted (SYNTHETIC, seed 0x51)

| arch | emitted | age p50 | age p95 | held p50 | cyc/report | cpu % | lost | dup |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| s0-stock | 6370 | 0.550 | 1.00 | 2.41 | 2127 | 0.63 | 0 | 0 |
| a1-decoupled | 6370 | 0.550 | 1.00 | 2.41 | 1533 | 0.45 | 0 | 0 |
| a2-sof-newest | 6370 | 0.550 | 1.00 | 2.41 | 1515 | 0.45 | 0 | 0 |
| a3-timestamped | 6370 | 0.550 | 1.00 | 2.41 | 1539 | 0.45 | 0 | 0 |
| a2b-hold-1khz | 30016 | 2.41 | 4.74 | 2.41 | 369 | 0.51 | 0 | 23646 |
| a4-dma-idle | 6370 | 0.550 | 1.00 | 2.41 | 1119 | 0.33 | 0 | 0 |
| a4b-dma-half | 6370 | 67.17 | 67.62 | 69.03 | 979 | 0.29 | 0 | 0 |
| a5a-superloop | 6370 | 0.550 | 1.00 | 2.41 | 1185 | 0.35 | 0 | 0 |

`a5b`, `a6-*` are omitted: identical to `a2-sof-newest` by construction at this ratio.

### 5.3 Synthetic 6:1 at 115200 — XH-02 supported *and* the link opened (SYNTHETIC)

This stimulus is **arithmetically impossible at 19200**: 6 records per 4.716 ms is 1,272/s against
a 213.3/s ceiling. It prices the architectures for the post-baud-change machine.

| arch | emitted | age p50 | age p95 | held p50 | cyc/report | cpu % | lost | stale |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| s0-stock | 30020 | 99.61 | 100.00 | 99.61 | 957 | 1.33 | 8119 | 29998 |
| a1-decoupled | 38220 | 0.554 | 1.00 | 0.459 | 805 | 1.42 | 0 | 0 |
| a2-sof-newest | 29172 | 0.446 | 0.811 | 0.459 | 833 | 1.12 | 9048 | 0 |
| a3-timestamped | 29172 | 0.446 | 0.811 | 0.459 | 857 | 1.16 | 9048 | 0 |
| a4-dma-idle | 29172 | 0.446 | 0.811 | 0.459 | 746 | 1.01 | 9048 | 0 |

This is the only table where the answer to "which architecture is freshest" changes: **A1**, by
two orders of magnitude. Stock's 100-deep ring becomes a 100 ms delay line; a depth-1 newest
mailbox cannot. A2 ties A1 on age and loses 9,048 samples, which is the correct trade only if the
consumer wants currency over continuity.

### 5.4 Consumer slower than producer

Age p50 2.97 / 7.98 / 37.97 ms for drop-oldest/1, drop-newest/1 and drop-newest/4 at equal loss
rates — the table above.

### 5.5 Emission-clock drift (1 kHz emitter vs 1 kHz host grid)

| clock source | error | slips per 30 s | consequence |
| --- | --- | ---: | --- |
| SOF, host-generated | 0 ppm | 0.00 | none — the emission grid *is* the host grid |
| HSE, typical | 30 ppm | 0.90 | one duplicate or one skipped duplicate |
| HSI, typical | 1 % | 300 | ten per second |

The engineering answer is in three parts, and none of them is "reject the design":

1. **Do not build a second clock.** The 1 ms SOF is the host's own timebase, broadcast by the
   host controller. A timer interrupt that reads it has zero drift by definition, because it is
   not comparing two oscillators — it is *using* the host's.
2. **If a local timer is unavoidable, make emission idempotent.** Emit "the freshest sample",
   never "the head of a queue". A slip then produces a byte-identical duplicate or a skipped
   duplicate, which costs 1 ms of duplicated traffic and zero information. Drift becomes jitter,
   and jitter is already in the budget.
3. **Price the metadata error.** Age error is ppm × age, so it is bounded by the age itself. 30 ppm
   over 20 ms is 0.6 µs — below the report's own resolution. 1 % HSI over 20 ms is 200 µs, which
   is why an HSI-clocked design *must* take its age counter from SOF.

## 6. The one experiment that would change the verdict

Everything above hinges on one unmeasured quantity: **how many records the digitiser puts on the
wire per 4.716 ms frame.** At 19200 with 9 B frames it cannot exceed 213.3/s, so if the stock
firmware is dropping samples the only fix is a baud change. Two instruments settle it, neither
used here:

- **XB: USART2 frame census.** Logic analyser on USART2 RX (or a passive tap), 10 s of pen-down
  sweeping, count records per frame by inter-record gap. Settles XH-02 directly.
- **or** the baud-change patch at 0x08007614 plus a USBPcap window: if the emitted rate rises
  above 213/s with the report payloads unchanged, the firmware was the cap, not the panel.

Until one of them runs, "one record per frame" is a **FACT about the firmware's call-site count**
and an **INFERENCE about the wire**.

## 7. Files

`scripts/pipeline/trace.ts` loads the pcaps and prints REAL/SYNTHETIC labels; `arch.ts` holds the
architectures and the cost model; `sim.ts` is the engine; `run.ts` prints §5; `pipeline.test.ts`
holds ten structural invariants (including the R10 duplicate check).

## What this does not grant

Results are evidence. This dossier grants no `device-write`, no `artifact-intake`, no
`hardware-mod` and no `release`; a baud change, a flash, or a tap on USART2 each needs an active
decision of its own class, and every cycle figure here is a model constant until an instrument
puts it on a scope.
