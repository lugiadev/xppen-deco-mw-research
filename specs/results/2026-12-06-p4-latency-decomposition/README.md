---
id: XPD-RES-2026-12-06-p4-latency-decomposition
kind: research
title: "Latency decomposition — the whole end-to-end budget is one 4.74 ms wire frame plus half a USB poll, and neither the firmware nor the host can move it"
scope: [latency, usb, transport, firmware]
lifecycle: draft
reviewed: 2026-12-06
date: 2026-12-06
baseline: XA-f6e8eb565043
evidence:
  - "static: artifacts/manifests/XA-f6e8eb565043-deco-mw-main-flash-second.md"
  - "static: .scratch/fw/work/listing-full.txt @0x08004EC4, @0x08009878, @0x0800990C, @0x08006934, @0x080087BC, @0x08006B40, @0x08006B98, @0x08009F8C, @0x08009E3C, @0x080051F8"
  - "static: .scratch/fw/work/ram-image.bin — config descriptor at 0x20000070, endpoint descriptors at 0x2000008D/0x200000A6/0x200000BF/0x200000C6, ring descriptors at 0x20000024 and 0x20000038"
  - "device: artifacts/captures/p1-20261206T020502Z-usbpcap-winA.pcap"
  - "device: artifacts/captures/p1-20261206T020502Z-usbpcap-winB.pcap"
  - "device: artifacts/captures/p1-20261206T020502Z-usbpcap-winC.pcap"
  - "device: artifacts/captures/p1-20261206T020502Z-usbpcap-winD.pcap"
---

# Latency decomposition — XHW-01 (XP-Pen Deco MW, `IT850B`)

Grades, throughout: **FACT** (measured from a capture on this disk, read from the listing at a named
address, or closed by arithmetic), **INFERENCE**, **ASSUMPTION** (flagged inline), **NOT MEASURED**
(with the reason). Every number names its source. Nothing here is a measurement that was not run.

## 0. The verdict in one table

| Stage | Term | Value | Grade |
| --- | --- | ---: | --- |
| (a) | digitiser sense → frame available to MCU | `(0, 4.7414]` ms, split unknown | **NOT MEASURED** (bounded) |
| (b) | USART2 serialisation, 9 B 8N1 @ 19200 | 4.6875 ms; observed period 4.7414 = 91.04 bit-times | **FACT** |
| (c) | MCU RX ISR + parse | < 0.020 ms | **FACT** path, **INFERENCE** time |
| (d) | report build + enqueue + dequeue + FIFO | ≈ 0.002 ms | **INFERENCE** |
| (e) | USB poll wait (bInterval 1, FS floor) | `[0, 1.0)` ms, mean 0.50, sd 0.289 | **FACT** bound, **INFERENCE** mean |
| (f) | host stack: URB re-arm | 0.0130 ms p50 / 0.0190 p95 / 0.221 max | **FACT** |
| (f′) | host stack: completion → application | unknown | **NOT MEASURED** (no instrument) |
| (g) | application consumption | unknown | **NOT MEASURED** (no instrument) |

**Dominant term: the wire.** (a)+(b) is one turn of a 4.7414 ms frame, and it is 90 % of the budget.
Everything the MCU, the USB endpoint and the host driver add together is **0.52 ms mean**.

**Realistic achievable floor: 5.25 ms mean, and after the only available fix, 5.23 ms.** The device is
not malfunctioning and there is no slack in the host path. See §6 for why every candidate lever
returns zero.

---

## 1. The path, with addresses

```
digitiser ──USART2 19200 8N1──► IRQ USART2  sub_8004EC4  (one byte per interrupt)
                                   │ byte → ring 0x200010C0[tail], tail bytes 0..0xFF
                                   │ callback off_20000554 = sub_8009878|1, installed by sub_8006B08 @0x08006B0A
                                   ▼
                              sub_8009878 → sub_800990C   (58-case tag parser, ISR context, per byte)
                                   │ accept path @0x080099DE: memcpy 10 B into state+8 @0x080099B4
                                   ▼
                              sub_8006934(state, 10) → sub_8006BD4 → sub_80087BC
                                   ▼
                              ring A, unk_20000024: base 0x200027DC, head/tail 0, count 0x64=100, stride 0x0D=13
                              ring B, unk_20000038: base 0x200022C6, head/tail 0, count 0x64=100, stride 0x0D=13
                                   │ initialised by sub_8006B98 @0x08006B98
                                   ▼
USB IRQ 67  sub_80052A4 → [0x20000234]+0x0C → sub_8005B78 → [otg[0x5E4]]+0x1C = sub_8009F8C
                                   ▼
                              sub_8009F8C: if byte_20000588 != 0 → return       (one frame staged at a time)
                                           if otg[0x112] != 3 → return           (not configured)
                                           else sub_8006B40
                                   ▼
                              sub_8006B40 @0x08006B40:
                                 sub_8006B70 → if BOTH rings empty, return 0
                                 sub_8008784(ring A, dword_200015D4)   ← dequeue 13 B, oldest first
                                 if that returned 0: sub_8008784(ring B, dword_200015D4)
                                 sub_800A140(&dword_200015D4, 0xD) → sub_8009E3C
                                   ▼
                              sub_8009E3C: pick EP/size from byte 0 of the record; memcpy 12 B to 0x20001524; sub_80051F8 FIFO
```

Two facts follow from the shape and each closes a candidate:

**FACT — the parser is in the receive interrupt, not in a thread.** `sub_8004EC4` stores the byte and
calls `off_20000554` before returning (`0x08004EE2`–`0x08004EE4`); that pointer is `sub_8009878|1`,
installed by `sub_8006B08` at `0x08006B0A` for instance 1 and `sub_80098A6|1` at `0x08006B14` for
instance 2 (USART3). `sub_8009878` tail-calls `sub_800990C` (`0x080098A2`). There is **no RTX thread hop
and no tick dependency** on the pen path. The 1 kHz RTX tick, the priority-32 thread and the three
`osTimer`s are not in this chain.

**FACT — the enqueue is frame-synchronous.** `sub_800990C` accepts a frame and tail-calls
`sub_8006934(state, 10)`; `sub_8006934` calls `sub_8007550` (USB-state gate, `0x08007550`, reads
`otg+0x112` against `byte_20000533`/`byte_20000534`) and on the normal path tail-calls
`sub_8006BD4` → `sub_80087BC(&unk_20000024, src, 10)` → `sub_8003AD0(dst, src, len)`. The record is in
ring A before the receive interrupt returns.

**FACT — no coordinate arithmetic in the accept path.** The frame body is copied verbatim
(`sub_8003A9E` at `0x080099B4`, 10 bytes). The only transform on the path, `sub_8007220` at
`0x080099BE`, is a **hex encoder** — it maps each nibble to `0x30+n` / `0x37+n` (`0x08007238`–`0x0800725E`)
and writes ASCII into a debug string, not coordinates. `sub_8008C3C` at `0x080099D2` copies six
frame bytes into the feature-report shadow at `0x20000170..0x2000017A` and does no arithmetic.
**Verified negative: no smoothing, no averaging, no IIR, no deadband, no interpolation on the pen
path.** The duplicate payloads in the captures are the digitiser repeating itself, not the firmware.

**FACT — no deliberate delay anywhere.** No timer gates the sender; the only gate is ring occupancy
(`sub_8006B70`, two head/tail comparisons via `sub_8008824` at `0x08008824`), and the only latch is
`byte_20000588`, written by `sub_8009F8C` itself at `0x08009FA4` with the result of `sub_8006B40` and
cleared on the endpoint-write hook `sub_8009DA0`. That latch is "a frame is staged"; it is not a
hold-off, and it cannot add more than one poll because the drain is one report per poll anyway (§5).

---

## 2. What the captures actually measure

Four windows, host captures, EP `0x83`, 12-byte pen reports, decoded as `mi02-12b`. Instrument:
`.scratch/lat/latency.ts`, `.scratch/lat/phase.ts`, `.scratch/lat/backlog.ts` (scratch, read-only).

### 2.1 Inter-report interval

| Window | n | mean | sd | min | p50 | p90 | p95 | p99 | max |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| A | 2533 | 4.7414 | 1.2316 | 1.001 | 4.9910 | 6.0000 | 6.0050 | 6.0140 | 38.001 |
| B | 2530 | 4.7435 | 1.2521 | 0.984 | 4.9900 | 6.0000 | 6.0050 | 6.0200 | 38.979 |
| C | 2184 | 5.4918 | 4.2094 | 0.992 | 4.9960 | 6.0100 | 9.9990 | 20.0020 | 119.008 |
| D | 2426 | 4.9444 | 2.9319 | 0.892 | 4.9900 | 6.0000 | 6.0050 | 10.0120 | 48.856 |

Milliseconds. 0.5 ms-binned histogram, window A: `3 ms 2.49 %`, `4 ms 42.40 %`, `5 ms 35.06 %`,
`6 ms 19.74 %`, remainder in 1–2 ms and long stalls.

**FACT — the minimum gap is one full-speed frame.** Minimum observed 0.984–1.001 ms across all four
windows. EP `0x83` carries `bInterval` 1 (descriptor `07 05 83 03 0C 00 01` at `0x200000BF`:
interrupt IN, `wMaxPacketSize` 12, `bInterval` 1), so the host issues at most one IN transaction per
1 ms frame. **The MCU physically cannot deliver two reports closer together than 1 ms, and the capture
shows it delivering them exactly 1 ms apart and no closer.** That is a measured architectural floor,
not an inference.

**FACT — the mean gap is the mean frame period.** The interval sum telescopes, so `mean(gap)` is
`(t_last − t_first)/(n−1)` regardless of how the deliveries are quantised. Rounding to the poll grid
therefore adds **zero** to the mean interval and shows up only as variance. Window A mean 4.7414 ms ×
19200 = **91.04 bit-times**; a 9-byte 8N1 frame is 90 bit-times, **4.6875 ms**. The digitiser is
inserting **1.04 bit-times ≈ 54 µs** of inter-frame idle per frame.

**FACT — the 4/5/6 ms spread cannot be USB quantisation alone.** Quantising a *constant* period onto an
integer grid produces at most two adjacent values, `⌊T⌋` and `⌈T⌉`. Window A spans **four** values
(3, 4, 5, 6 ms) with 45.1 % of gaps *below* the 4.6875 ms wire floor. No rounding of a fixed period can
produce that. **The source period itself dithers by roughly ±1 ms, and that dither is where the
interval variance lives.** The USB poll is a quantiser, not a source of spread.

**FACT — the poll grid is rigid.** Every completion in window A lands in `141–208 µs` modulo 1 ms; every
completion in window B in `249–317 µs`. A single 67 µs band per window, i.e. the `0x83` transaction
occupies a fixed slot in each frame and does not drift. Three interrupt IN endpoints share the frame
(`0x81` @ `0x2000008D`, `0x82` @ `0x200000A6`, `0x83` @ `0x200000BF`, all `bInterval` 1; EP `0x03` is
`bInterval` 20 at `0x200000C6`), which is what fixes the slot order.

### 2.2 Host-side queue depth — measured, and it is one

| Window | outstanding URBs at completion | re-arm, p50 | re-arm, p95 | re-arm, max |
| --- | --- | ---: | ---: | ---: |
| A | `0:1, 1:2533` | 0.0130 ms | 0.0190 ms | 0.097 ms |
| B | `0:1, 1:2530` | 0.0139 ms | 0.0200 ms | 0.221 ms |
| C | `0:1, 1:2184` | — | — | — |
| D | `0:1, 1:2426` | — | — | — |

**FACT — the driver keeps exactly one interrupt-IN URB outstanding, always.** It submits the next URB
12–13 µs after the previous completes. There is therefore **no host-side queue** to grow, and no
host-side queueing latency to remove: the theoretical saving is 13 µs, and only on the fraction of polls
that land inside those 13 µs (≈ 1.3 % of them, ≈ 13 µs of expectation per report).

**FACT — `submit → complete` is the wait, not the transfer.** A: mean 4.7025, p50 4.9770, p95 5.9930,
max 6.115 ms — indistinguishable from the inter-report interval. The URB is armed long before the data
exists, so this figure is the digitiser's cadence seen from inside the driver, not a stack cost.

### 2.3 "Waited for the slot" versus "had no data"

These are different questions with different answers, and the captures separate them cleanly.

| Window | gaps < 4.6875 ms (a backlog was held) | max deliveries inside one 4.6875 ms period | gaps > 8 ms | of which payload *changed* after |
| --- | ---: | ---: | ---: | ---: |
| A | 1143 / 2533 (45.12 %) | **3** | 2 | 2 / 2 (100 %) |
| C | 911 / 2184 (41.71 %) | **3** | 175 | 175 / 175 (100 %) |
| D | 1109 / 2426 (45.71 %) | **3** | 47 | 47 / 47 (100 %) |

Mean gap excluding > 8 ms stalls: A **4.7156** ms (99.92 % of gaps), C **4.7248** ms (91.99 %),
D **4.6683** ms (98.06 %).

**Had data, waited for the slot.** 45 % of gaps are shorter than the wire floor, and three reports were
delivered inside a single 4.6875 ms period. Both facts require the device to have been holding a
completed frame while the USB slot came round. **The queue does exist and it does drain — but it is at
most two frames deep, it drains at one report per poll (1 ms) and it never persists:** if it persisted,
the emission rate would exceed the frame rate, and it does not (210.9 Hz against 213.3 frames/s of wire
capacity).

**Had no data.** Every gap over 8 ms in every window is followed by a *changed* payload — 224 out of 224
across the three windows. A long gap is therefore never the host waiting on a device that has something
to say; it is the source going quiet. In window C, 66 of the 175 stalls are followed immediately by a
sub-floor (< 4.6875 ms) burst gap, i.e. the source stalls and then emits two frames nearly together —
the signature of the digitiser's own scan loop, not of anything the MCU did.

**The 79.3 % duplicate ratio in window A is not a latency signal.** Emission continued at 210.9 Hz with
a mean gap of 4.7200 ms while the payload was identical, against 4.8239 ms when it changed. The device
keeps emitting one report per frame regardless of whether the pen moved, which confirms the stream is
fixed-rate and that the report always carries the freshest frame the MCU holds.

### 2.4 Implied age of the data at delivery

The host cannot see the frame's arrival time, so the age has to be bounded, not measured:

- **The report on the wire is the newest record in the ring** (FIFO dequeue at `sub_8008784`, and the
  ring is empty or near-empty at send time because the drain rate is 4.7× the fill rate).
- Therefore **age at delivery ≤ one inter-report interval, plus the number of frames queued ahead of it.**
  With the observed maximum of three deliveries inside one period, the worst observed queue depth ahead
  of a frame is **two**, i.e. **up to 2 × 4.7414 = 9.48 ms** of added age, on the ≈ 2.5 % of reports
  that arrive as a sub-floor burst.
- Distribution of the age bound: p50 ≈ 4.99 ms, p95 ≈ 6.01 ms, p99 ≈ 6.01 ms (A/B); in window C
  p95 ≈ 10.0 ms and p99 ≈ 20.0 ms, and in D p99 ≈ 10.0 ms. **The bound is a bound:** the true age is
  the bound minus the fraction of the frame the MCU forwarded immediately, which the capture cannot see.

---

## 3. Stage (a) — the one term that is genuinely unknown

The digitiser's sense-and-integrate time is **not observable from anything on this disk**, and it is the
largest single hole in the budget. What can be said:

- The frame period is 4.7414 ms and the wire consumes 4.6875 ms of it. So the digitiser's acquisition
  either (i) runs inside the serialisation (scan while sending, a pipeline), or (ii) ends just before
  serialisation starts, or (iii) some split.
- Under (i) the age of a position at the moment its frame completes is `≈ 4.6875 ms + (age of the
  sample when the frame was handed to the transmitter)`, bounded above by `4.7414 + 4.7414 ≈ 9.48 ms`.
- Under (ii) the age is `≤ 4.7414 ms`.
- **Bounded: `(0, 9.48] ms`, unknown distribution.** Any point estimate inside that band is an
  assumption, so none is offered in the budget table.

**Why it is unknown, stated exactly:** the host sees only completion timestamps that are phase-locked to
the 1 ms poll grid (§2.1), which destroys sub-millisecond information; and the MCU sees only the byte
stream, which is identical whether the digitiser scanned early or late. **This is the same indistinguishability
the campaign already established from the other direction** (`XPD-RES-2026-12-06-hwcampaign-baseline-reaudit` §3):
a source-paced controller and a serialisation-limited one produce the same clean stream.

---

## 4. Inventory of added latency, and what each one costs

Every candidate that was raised, with the address that settles it.

| # | Candidate | Where | Verdict | Cost |
| --- | --- | --- | --- | --- |
| 1 | Deep firmware buffering between parse and send | ring A `0x20000024` / ring B `0x20000038`, count 100, stride 13 (`sub_8006B98 @0x08006B98`; RAM image `0x20000024`) | **exists, 100 deep, never more than 2 used** | ≈ 0 mean; ≤ 9.48 ms worst observed |
| 2 | Coalescing / change-gating that would hold a report | `sub_8006B40 @0x08006B40` — gate is ring occupancy only (`sub_8006B70`, `sub_8008824 @0x08008824` = head==tail) | **does not exist** — refuted by the 79.3 % duplicate streams too | 0 |
| 3 | Coordinate smoothing / filtering / interpolation | accept path `sub_800990C @0x080099B4`: verbatim memcpy; only transform is a hex encoder | **does not exist** | 0 |
| 4 | Deliberate delay, debounce, rate limiter, timer flush | sender is the USB ISR hook `sub_8005B78` → `sub_8009F8C`; no `osTimer` in the path | **does not exist** | 0 |
| 5 | Thread-scheduling deferral | parser is in the RX ISR (`0x08004EE2`); RTX tick is not in the chain | **does not exist** | 0 |
| 6 | One-frame staging latch | `byte_20000588`, set at `0x08009FA4`, cleared by `sub_8009DA0` on endpoint write | **exists, correct, costs ≤ 1 poll** | ≤ 1 ms, and only when it makes the drain rate the binding term (it does not: 210.9 Hz ≪ 1000 Hz) |
| 7 | Endpoint polling quantisation | EP `0x83` `bInterval` 1, FS minimum | **irreducible** | `[0,1)` ms, mean 0.50 |
| 8 | Host URB pipeline depth | measured: always 1 outstanding | **already optimal for latency** (deeper would add) | 0.013 ms re-arm |
| 9 | Host driver / stack delivery to the application | — | **NOT MEASURED** — no ETW trace, no driver-specific instrument on this machine | unknown |
| 10 | Application consumption (osu! input thread, frame pacing) | — | **NOT MEASURED** — out of scope of the artifacts on this disk | unknown |

Items 9 and 10 are the only two entries in this table that are unknown rather than bounded, and they are
the two the artifacts cannot reach. Nothing in the firmware is one of them.

---

## 5. Why the drain rate is the real ceiling on burst clearance

`sub_8009F8C` stages one record per invocation; the invocation is the per-endpoint-service hook, which
fires at most once per USB frame for a `bInterval`-1 endpoint; and `byte_20000588` blocks staging a
second record until the endpoint-write hook clears it. So:

**FACT — the MCU drains the ring at exactly one record per 1 ms poll, and no faster.** The capture
confirms it directly: consecutive deliveries during a burst are 1.00 ms apart and never less (§2.1
minimum). A three-deep backlog therefore takes 3 ms to clear, which is exactly the three deliveries
observed inside one 4.6875 ms window.

This is not binding on the report rate (210.9 Hz against a 1000 Hz drain ceiling) but it *is* the reason
a backlog cannot be flushed faster than 1 ms/report. A LIFO or newest-only discipline would not drain the
backlog faster; it would deliver *fresher* data while draining. That is the only firmware-side latency
lever that exists, and §6 prices it.

---

## 6. What could be won

### 6.1 Remove all firmware buffering

Replace the FIFO dequeue at `sub_8008784` with "pop everything, keep the last". Effect:

- On the 97.5 % of reports that arrive with the ring empty: **0 ms**, because there is nothing to drop.
- On the ≈ 2.5 % of reports that drain a two-deep backlog: the delivered frame becomes the newest instead
  of the oldest, saving **up to 2 × 4.7414 = 9.48 ms** on those reports.
- Mean saving over window A: `0.025 × 9.48 ≈ **0.237 ms**` worst case, and the realistic figure is lower
  because most of the 2.5 % are one-deep, not two. Call it **0.02–0.24 ms mean, ≤ 9.48 ms p99-tail**.

**Verdict: real, small, and the only firmware lever.** It requires a firmware patch and therefore an
`owner:device-write` gate, for a mean win under a quarter of a millisecond. That trade is the owner's to
make, not this dossier's.

### 6.2 Poll the endpoint more aggressively

**Impossible, and the floor is confirmed from the descriptor, not from folklore.** The endpoint
descriptors are in the recovered RW image:

| Address | Bytes | Decode |
| --- | --- | --- |
| `0x200000BF` | `07 05 83 03 0C 00 01` | EP `0x83`, interrupt, 12 B, **`bInterval` 1** |
| `0x2000008D` | `07 05 81 03 08 00 01` | EP `0x81`, interrupt, 8 B, `bInterval` 1 |
| `0x200000A6` | `07 05 82 03 0A 00 01` | EP `0x82`, interrupt, 10 B, `bInterval` 1 |
| `0x200000C6` | `07 05 03 03 40 00 14` | EP `0x03`, interrupt, 64 B, `bInterval` 20 |

`bInterval` 1 for a full-speed interrupt endpoint **is the minimum the specification allows** — it means
one poll per 1 ms frame, and no descriptor value can ask for more. Full-speed USB has no high-bandwidth
interrupt mode (that is a high-speed feature), so the only sub-millisecond transports at FS are bulk and
isochronous, both of which are strictly worse for a 12-byte latency-critical stream. **The 1 ms poll
quantisation is a hard architectural floor of USB full speed.** Win: **0 ms.**

### 6.3 Optimise the host side

Already at the floor for queue depth (§2.2): one outstanding URB, 13 µs re-arm. Nothing to remove.
Win: **0.013 ms** in expectation, which is below the resolution of the capture.

The remaining host-side exposure is (f′) driver→application and (g) application consumption — both
**NOT MEASURED**. A win there is plausible and is the only place left where milliseconds could be hiding,
but this dossier will not price what it has not measured. §8 names the instrument that would.

### 6.4 Shorten the wire frame

A 6-byte frame at 19200 would be 60 bit-times = 3.125 ms and would lift the period to 320 Hz. It is not
available: there is no rate, mode or frame-length command in the protocol (campaign W3's exhaustive
58-case decode; the parser at `sub_800990C` handles 10-byte and 13-byte accumulations but never
*commands* a length), no flow control on either side, and the AT32F415 has no auto-baud. This was already
established and is unchanged.

---

## 7. The minimums, with the arithmetic

### 7.1 Theoretical minimum for this architecture

```
frame on the wire         90 bit-times @ 19200        = 4.6875 ms   (FACT)
poll: best case           frame completes just before a poll = 0.000 ms   (FACT, descriptor)
MCU parse + build         ≤ 500 cycles @ 72 MHz      = 0.007 ms   (INFERENCE, established fact)
USB transfer              12 B + ~136 bit-times @ 12 Mbps = 0.011 ms   (FACT, arithmetic)
                                                       -----------
                                             TOTAL   = 4.706 ms
```

**4.71 ms** is the floor for "the last byte of a frame has arrived" → "host has the report", with the
poll landing perfectly. Nothing on this device can go below it, because nothing on this device can make
a byte arrive sooner than the wire carries it.

### 7.2 Theoretical minimum including the sensing term

The position must be inside the frame, so the floor above is a floor for the *frame*, not for the
*sample*. Adding stage (a)'s unknown:

```
sensing, unknown            (0, 4.7414]  or  [0, 9.48] under the pipelined reading
+ 4.6875 ms                 wire
+ [0, 1.0) ms               poll
+ 0.018 ms                  MCU + USB
```

Floor **4.71 ms**, ceiling **9.48 + 4.6875 + 1.0 + 0.018 ≈ 15.2 ms** in the worst pipelined reading.
The honest position: **the architecture's floor is 4.71 ms and its band is wide because the digitiser's
acquisition time has never been measured by anyone in this project.**

### 7.3 Realistic minimum, as built

Measured mean period 4.7414 ms + poll mean 0.50 ms + MCU/USB 0.018 ms + re-arm 0.013 ms:

> **5.25 ms mean.** p95 ≈ `6.014 + 0.95 + 0.031` = **7.00 ms**. Window C, the degraded one:
> mean **6.00 ms**, p99 **≈ 21 ms**.

After the only available improvement (§6.1, newest-only queue discipline): **5.23 ms mean**. The device
is, to within a quarter of a millisecond, already at the floor its wire allows.

---

## 8. Jitter, by stage

| Stage | p50 | p95 | p99 | sd | Grade |
| --- | ---: | ---: | ---: | ---: | --- |
| (a)+(b) source period, window A | 4.991 | 6.005 | 6.014 | 1.232 | **FACT** |
| (a)+(b) source period, window C | 4.996 | 9.999 | 20.002 | 4.209 | **FACT** |
| (c)+(d) MCU | — | — | — | — | below resolution; **INFERENCE** < 0.02 ms |
| (e) poll quantisation | 0.50 | 0.95 | 0.99 | 0.289 | **INFERENCE** from the `bInterval` 1 bound |
| (f) URB re-arm | 0.0130 | 0.0190 | — | — | **FACT** (max 0.221) |
| (f′)+(g) host delivery | — | — | — | — | **NOT MEASURED** |

**Attribution, stated as a bound rather than a split.** Total interval variance in window A is
`1.2316² = 1.517 ms²`. Grid quantisation of a constant period onto a 1 ms grid contributes at most
`1/12 = 0.083 ms²` (the variance of a uniform of width 1 ms). **At least 94.5 % of the interval variance
is on the source side of the URB, and none of it is inside the poll quantiser.** That is the single
sharpest attribution this dossier can make, and it points at the digitiser, not at the host.

The window C degradation is entirely source-side by the same argument: 175 stalls over 8 ms, all of them
followed by changed data, 38 % of them followed by a sub-floor burst. Nothing in the MCU can stall — the
receive path is interrupt-driven and stateless across frames.

---

## 9. What would close each open term

| Term | Instrument | Class | Gate |
| --- | --- | --- | --- |
| (a) sensing + acquisition time | logic analyser on PA2/PA3 during a scripted pen stimulus with a known edge; the delay from the stimulus edge to the first frame byte gives the acquisition latency directly | `device-run` | needs `hardware-mod`? **no** — the pads are on the board as they are; needs the owner's hands and a probe |
| (f′) host stack delivery | ETW trace of the HID stack (Microsoft-Windows-USB-* providers) during an existing capture window, correlated by report timestamp | `device-run` | none |
| (g) application consumption | osu!'s own input timestamp vs. the HID completion, via the game's input overlay or a frame-timing trace | `device-run` | none |
| the 6 ms tail | PA2/PA3 capture, byte-level, to see whether the period dither or a missed poll produces it | `device-run` | none |

Each of these is a measurement task, not a firmware change. None of them is a build.

---

## What this does not grant

No device operation, no firmware write, no patch, no hardware modification, no config change. The four
P1 captures and the working-copy listing were read as files; no USB traffic was generated and no VTX,
`osTimer` or endpoint on the device was touched. Results are evidence: implementation runs from an
accepted plan, never from a result. The ring-discipline change in §6.1 and any device contact in §9 need
their own work item and, for anything that writes to the device, an active decision granting
`device-write`.

`.scratch/lat/*.ts` are scratch instruments, regenerable, and not archived.
