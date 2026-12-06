---
id: XPD-RES-2026-12-06-hwcampaign-w15-emulation
kind: research
title: "Offline behavioural model of the pen data path: the chain has four ceilings and the stock capture exceeds one of the firmware's own constants by exactly one byte per frame"
scope: [report-rate, usart2, usb, firmware, model]
lifecycle: active
reviewed: 2026-12-06
date: 2026-12-06
baseline: XA-f6e8eb565043
method: "discrete-event simulation in TypeScript (`bun scripts/sim/`), fitted to the P1 window A and B captures"
evidence:
  - "static: artifacts/manifests/XA-f6e8eb565043-deco-mw-main-flash-second.md — the image every constant below is read from"
  - "static: .scratch/fw/work/listing.txt — sub_800990C (parser), sub_8009878 (per-byte callback), sub_8007108 (ring clear), sub_80004EC4 (RX ISR)"
  - "static: specs/results/2026-12-06-campaign-w3-digitiser-protocol/README.md — frame forms, gates, dispatch table, 0xA0 path"
  - "static: specs/results/2026-12-06-campaign-w4-pacing/README.md — no flow control, no poll, free-running sender"
  - "static: specs/results/2026-12-06-campaign-w5-reportpath/README.md — report sender at class slot +0x1C, reached from the USB ISR"
  - "device: artifacts/manifests/XA-0f845c07784c-p1-a.md — P1 window A, the fit target"
  - "device: artifacts/manifests/XA-3e8862e5299b-p1-b.md — P1 window B, the cross-check"
  - "offline: scripts/sim/observe.ts reads both captures; its counts agree with scripts/bench/captureStats.ts exactly"
  - "provisional: scripts/sim/ — every rate, latency and histogram in this dossier is a model prediction, not a measurement"
---

# Offline behavioural model of the pen data path

**This is a model.** Nothing here is what `XHW-01` does. The simulator encodes what the image says
and what two host captures say, runs that forward, and reports where the two cannot both be true.
Grades used throughout: **FACT** (read from the artifact or the capture), **INFERENCE** (a reading of
them), **MODEL** (produced by the simulator), **NOT MEASURED**.

The headline is a conflict, not a rate: **at 19200 8N1 a frame can occupy at most 9.104 byte-times
and still arrive 210.91 times a second, while the parser cannot act on fewer than 10 buffered
bytes.** One of those two numbers is wrong, and the campaign has been treating both as settled.

---

## 1. What runs

`scripts/sim/` is a discrete-event pipeline, one event stream, integer-microsecond timestamps:

| Stage | Modelled after | Loses data how |
| --- | --- | --- |
| Digitiser | a frame clock plus a byte clock derived from it | nothing; it is the input |
| USART2 line | 8N1 at `baud`, one byte at a time | `framing` when a source byte cannot start |
| RX ring | `unk_200010C0`, count wrapping at 0xFF | `ringResync` — `sub_8007108` clears 256 bytes |
| Parser | `sub_800990C`, transcribed gate by gate | `noSession`, `a0`, `droppedType` |
| Flag latch | one sticky thread flag, one shared context | `latchOverwrite` |
| Thread → sender → FIFO | `sub_8009F8C` busy guard, `sub_8009E3C` FIFO | `epBusy` |
| Endpoint | EP 0x83, `bInterval` 1, 12-byte packets | nothing; it is the output |

Each stage counts its own loss, because "which stage gives first" is the question the campaign has
been asking. `bun scripts/sim/sweep.ts` prints every table below; `bun scripts/sim/tune.ts` runs the
fit; `bun scripts/sim/observe.ts` derives the fit target from the captures; `bun test scripts/sim`
checks the model's invariants.

## 2. Parameters: which are measured, which are assumed

| Parameter | Value | Grade | Source or reason |
| --- | --- | --- | --- |
| `baud` | 19200 | FACT | `sub_8007604` → `sub_8006B28(1, 0x4B00)`, the only baud write in the image |
| `bitsPerByte` | 10 | FACT | 8N1; CR3 = 0 and CR1 M = 0 (`w4`) |
| `parseGateBytes` | 10 | FACT | `CMP R4,#0xA; BCS` at `0x080099D8` |
| `gateABytes` | 9 | FACT | `CMP R4,#9; BCC` at `0x0800992A` |
| `ringBytes` | 256 | FACT | `unk_200010C0`; `sub_8007108` clears `0x100` |
| `ringResyncAt` | 0xFF | FACT | `sub_8009878` flushes on a count of 0xFF |
| `usbSlotUs` | 1000 | FACT | EP 0x83 `bInterval` 1 in the recovered `.data` image; FS frame |
| `usbPacketBytes` | 12 | FACT | `wMaxPacketSize` of EP 0x83 |
| `tickUs` | 1000 | FACT | RTX5 at 1 kHz |
| `serviceUs` | 2.2 | FACT | 750 cycles at 72 MHz is 10.4 µs; the dossier's 0.22 % budget is 2.2 µs |
| `frameBytes` | 9 / 10 / 12 | **ASSUMED** | not recoverable statically; §5 shows this is the crux |
| `sourceRateHz` | swept | **ASSUMED** | the quantity under test |
| `sourceJitterMs` | 0 | **ASSUMED** | a scan process is periodic; swept 0–1.5 |
| `overrunPolicy` | `stall` / `drop` | **ASSUMED** | a sender with no FIFO is held; one that keeps its clock corrupts |
| `sourceHasFifo` | false | **ASSUMED** | buffering trades staleness for loss |
| `interFrameBits` | 0 | **ASSUMED** | idle time between frames |
| `wakeQuantised` | false | **ASSUMED** | RTX5 wakes on the flag, not on the tick; the tick variant is the pessimistic case |
| `fifoDepth` | 1 | **ASSUMED** | `sub_8009E3C` depth; 1 makes the busy guard the constraint |
| `senderMode` | `thread` | **ASSUMED** | the task brief's ordering; `isr` is `w5`'s endpoint-service path |
| `hostJitterMs` | 0 | **ASSUMED** | USBPcap stamps in the kernel below HidUsb; this absorbs host behaviour, not device behaviour |

The one parameter that cannot be left out and cannot be read from the image is `frameBytes`.

## 3. Result 1 — four ceilings, and only one of them is software

MODEL, `bun scripts/sim/sweep.ts saturation`, source rate rising, everything else at its measured value:

```
frameBytes=10 (line cap 192.00 frames/s)
 src Hz | host Hz | parsed | stale ms | stale fifo | backlog | dominant
    100 |  100.00 |   1200 |    6.000 |        6.0 |     0.0 | none
    190 |  190.01 |   2280 |    5.737 |        5.7 |     0.1 | none
    200 |  192.01 |   2303 |    5.708 |      246.0 |     4.0 | none
    213 |  192.01 |   2303 |    5.708 |      597.2 |     9.9 | none
    500 |  192.01 |   2303 |    5.708 |     3699.0 |    61.6 | none
   2000 |  192.01 |   2303 |    5.708 |     5425.5 |    90.4 | none
```

- The knee is at **192.00 frames/s**, and it is the wire: 19200 ÷ (10 bit × 10 B).
- **Nothing is discarded at the knee under `stall`.** The sender is held, the frames are late, and
  the age on arrival stays flat at 5.7 ms. A blocked digitiser samples slower; it does not report
  stale data.
- **Under `sourceHasFifo` the same wire produces 5.4 s of age at 2000 Hz.** Backlog, not loss — and
  it grows without bound, because §4 of `w4` established there is no flow control anywhere.
- **The endpoint is a separate, higher ceiling at 1000 reports/s.** At 460800 the line stops
  mattering and `epBusy` is the whole loss (50 % at a 2000 Hz source).
- **The parser is a ceiling of its own**, and it is the only one that is not a rate: at
  `frameBytes=9` with the real 10-byte gate the pipeline collapses to **103.09 Hz** and 52 % of
  bytes end in a `noSession` flush (MODEL). A 9-byte frame can never be consumed by a 10-byte
  window without dragging the next frame's header into `buf[9]`.

The status of the four ceilings, in order of which binds first:

| Ceiling | Value at stock | Binding? |
| --- | --- | --- |
| wire | 192.0 frames/s at 10 B, 213.33 at 9 B | **yes, in every configuration that uses 19200** |
| parser window | one report per `parseGateBytes` bytes consumed | yes, and it moves with `frameBytes` |
| endpoint | 1000 reports/s | only above 1000; irrelevant below |
| thread, flag, compute | 5.2 ms of budget per frame against 2.2 µs of work | **never** (MODEL: 500 µs of service time moves the rate by 0.02 Hz) |

## 4. Result 2 — what loses, at each saturation point

MODEL, same run. The loss mode is stage-specific and the stages do not overlap:

| Regime | What the host sees | Dominant mechanism |
| --- | --- | --- |
| source below every ceiling | every frame, one report each | nothing |
| source above the wire, sender held | 192.0 Hz of fresh samples | none — the source is slowed |
| source above the wire, sender buffering | 192.0 Hz of ageing samples | none — backlog, unbounded |
| source above the wire, sender keeps its clock | 106.7 Hz of garbage (`drop`, 19200) | `framing` — byte loss, then parser desync |
| source above 1000 Hz, wire fast enough | 1000.0 Hz | `epBusy` — one report in flight |
| frame shorter than the parser window | ~half the frames | `noSession` flush after a mis-framed window |

The two rows that matter for the campaign: `stall` and `drop` disagree by a factor of 1.8 in rate
and by everything in data quality, and the firmware cannot tell them apart either — it has no
flow-control mechanism at all (`w4`, verified). The distinguishing observation is the digitiser's TX
line, not the host stream.

## 5. Result 3 — the observation is not reachable from the measured constants

FACT, from `artifacts/captures/p1-20261206T020502Z-usbpcap-winA.pcap`, re-derived offline by
`scripts/sim/observe.ts` and cross-checked against `captureStats.ts` (identical counts):

- window A: 2534 completions in 12.010 s, **210.91 Hz**, mean gap 4.741 ms
- window B: 2531 completions in 12.001 s, **210.81 Hz**, mean gap 4.744 ms
- gaps land on the 1 ms frame grid: A = `1:2 2:4 3:63 4:1074 5:888 6:500`

The arithmetic that follows is not a model, it is a division:

```
210.91 reports/s × 10 bytes × 10 bit  = 21091 bit/s
the verified wire                    = 19200 bit/s   → 192.00 reports/s at 10 bytes
bytes per frame the wire allows      = 19200 / (10 × 210.91) = 9.104
```

**FACT:** with 10-byte frames the verified 19200 cannot deliver 210.91 reports/s. It is 9.0 % short.
**FACT:** with 9-byte frames it can — 213.33 frames/s, which brackets the observation.
**FACT:** the parser requires 10 buffered bytes before the type dispatch will act
(`CMP R4,#0xA`), and the only 9-byte gate in `sub_800990C` is the `0xA0` path, which copies 10 bytes,
flushes, and emits **no** report (`w3` §4).

So the model says the three facts cannot all hold. Every candidate resolution, with what would
settle it:

| # | Resolution | Instrument |
| --- | --- | --- |
| 1 | frames are 9 bytes and the pen path is not the `0xA0` path — i.e. the dispatch gate is not the gate the pen frames pass | a logic-analyser capture on PA3 counting bytes between headers |
| 2 | the runtime baud is not 19200 — the constant is right and the clock it divides is not 72 MHz | PA3 edge timing against the MCU's own baud; or read BRR at run time |
| 3 | the report cadence is not one report per parsed pen frame | a device-side report counter, or EP 0x83 payload deltas against a known motion |

MODEL confirmation that this is not a modelling artefact: `bun scripts/sim/tune.ts` sweeps 1280
combinations of `baud`, `frameBytes`, source rate, host jitter, wake quantisation and sender context.
**No combination with `baud = 19200` and `frameBytes = 10` exceeds 192.02 Hz.** No combination with
`frameBytes = 9` and the 10-byte gate exceeds 103.1 Hz.

## 6. Result 4 — if the native rate were N Hz

MODEL, `sweep.ts native`, both UARTs at the cell baud, 10-byte frames, source paced on its own clock:

| N Hz | 19200 `stall` | 19200 `drop` | 115200 `stall` | 115200 `drop` | 460800 both |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 100 | 100.00 | 100.00 | 100.00 | 100.00 | 100.00 |
| 200 | 192.01 | 100.00 (`framing`) | 200.00 | 200.00 | 200.00 |
| 400 | 192.01 | 133.33 (`framing`) | 399.98 | 399.98 | 400.02 |
| 1000 | 192.01 | 166.67 (`framing`) | 1000.00 | 1000.00 | 1000.00 |
| 2000 | 192.01 | 181.82 (`framing`) | 1000.00 (`epBusy`) | 1000.00 (`framing`) | 1000.00 (`epBusy`) |

Where each fails, in one line each:

- **19200** fails first at N ≈ 192 and never recovers. `stall` fails gracefully (slower pen, fresh
  data); `drop` fails as garbage, and the host still sees ~100–180 Hz of it, which is exactly the
  shape that would be mistaken for a working stream.
- **115200** passes everything to 1000 Hz; at 2000 it fails at the **endpoint**, not the wire.
- **460800** fails only at the endpoint, and only above 1000 Hz. Above that, baud is irrelevant —
  `bInterval` 1 is the hard wall.
- **The USB endpoint at 1 ms is a 1000 Hz ceiling that no baud change can move.** MODEL and FACT
  agree on this one; it is the only ceiling the campaign can name without a new measurement.

## 7. Result 5 — the fit

MODEL and FACT together, `sweep.ts fit` and `tune.ts`:

| Parameter set | Rate (MODEL) | Observed | TV distance |
| --- | ---: | ---: | ---: |
| measured set: 19200, 10 B | 192.01 | 210.91 | 0.452 |
| 19200, 9 B, real 10-byte gate | 103.08 | 210.91 | 0.875 |
| 21333 baud, 10 B | 213.33 | 210.91 | 0.337 |
| 21333 baud, 10 B, host jitter 0.7 ms | 213.33 | 210.91 | 0.179 |
| **21090 baud, 10 B, host jitter 0.9 ms** | **210.90** | **210.91** | **0.170** |

- **The rate is reproduced to 0.01 Hz**, and only by a parameter set whose wire carries ≥ 21091 bit/s
  per 10-byte frame. The best set pins the line at exactly the observation.
- **The gap shape is not reproduced better than TV 0.17 and the residual is structural.** The model
  puts its mode at 5 ms; the capture puts its mode at 4 ms with a 20 % tail at 6. A perfectly
  periodic source on a 1 ms grid can only produce two adjacent integers; producing a mode at 4 and a
  tail at 6 needs a one-sided delay, which lives in the host's two-URB pipeline, not in the firmware.
- **`hostJitterMs` is the only knob that moves the shape** (TV 0.391 at 0 → 0.170 at 0.9 ms) and it is
  a host property. The model cannot separate device period from host stamping with a host-side
  instrument, and it does not pretend to.
- Cross-check: fitted on A, checked on B. B lands at 210.89 Hz against an observed 210.81, TV 0.152.
  The set is not over-fitted to one window.

**MODEL conclusion on the campaign's pass-5 arithmetic:** "91 bits per report, 98.9 % utilisation" is
the right *shape* of answer with the wrong byte count. The utilisation is 100 %, and the budget is
**9.104 bytes**, not 9 — which is why the same arithmetic that "closed" also quietly required a
frame the parser cannot consume.

## 8. Sensitivity of the result

MODEL, `sweep.ts sensitivity`, measured set as the baseline (192.01 Hz):

| Change | Rate | Δ | Reading |
| --- | ---: | ---: | --- |
| `frameBytes` 9 | 103.08 | −88.93 | the model's most sensitive assumption by far |
| `frameBytes` 12 | 160.02 | −31.99 | same mechanism |
| `overrunPolicy` `drop` | 106.66 | −85.35 | the second most sensitive, and unobservable from the host |
| `sourceRateHz` 240 | 192.01 | 0.00 | the wire is the constraint, not the source |
| `sourceRateHz` 190 | 190.01 | −2.00 | source-limited below the knee |
| `serviceUs` 500 (×227) | 191.99 | −0.02 | compute is 4 orders of magnitude away |
| `wakeQuantised` | 192.01 | 0.00 | the tick is not in the loop |
| `senderMode` `isr` | 192.01 | 0.00 | the w5 path changes nothing below 1 kHz |
| `fifoDepth` 2 | 192.01 | 0.00 | the busy guard is not binding below 192 Hz |
| `sourceJitterMs` 0.5 | 192.01 | 0.00 | swallowed by the held source |
| `hostJitterMs` 1 | 192.01 | 0.00 | rate unaffected; shape moves (TV 0.391 → 0.170) |

Ranked: **`frameBytes` ≫ `overrunPolicy` ≫ source rate ≫ everything else.** The firmware-side
parameters — thread latency, tick quantisation, sender context, FIFO depth, service time — are all
worth 0.00 Hz. That is the model's cleanest negative result and it agrees with the static read:
there is no software stage in this pipeline that can pace anything.

## 9. Latency, stage by stage

MODEL, baseline run, per-report stage timestamps:

| Stage | p50 | p95 | max |
| --- | ---: | ---: | ---: |
| frame start → frame end on the wire | 5208.3 µs | 5208.3 | 5208.3 |
| frame end → flag latch | 0.0 µs | 0.0 | 0.0 |
| latch → thread | 22.2 µs | 22.2 | 22.2 |
| thread → USB slot | 477.8 µs | 936.1 | 977.8 |
| slot → host stamp | 0.0 µs | 0.0 | 0.0 |
| **total, frame start → host** | **5708.3 µs** | **6166.7** | **6208.3** |

Serialisation is 91 % of it and the USB frame grid is 8 %. The firmware contributes 22 µs. Any
optimisation aimed at the software stages is aimed at 0.4 % of the delay.

## 10. What this does not say, and what would settle it

- **NOT MEASURED: the digitiser's frame length.** It is the single assumption the whole result turns
  on, and the model's answer is that the campaign must stop treating 9 B and 10 B as interchangeable.
- **NOT MEASURED: whether the digitiser buffers.** `stall` and `drop` differ by 1.8× in reported rate
  and by all of the data quality; the host stream cannot distinguish them, and neither can the image.
- **NOT MEASURED: the true report interval of `usbSlotUs` under a moving pen.** The model uses the
  measured `bInterval`; window C's 20 ms p99 gaps are not explained by it and are not addressed here.
- **NOT MEASURED: anything about the Bluetooth or dongle path.** Out of scope, one pipeline only.
- The dispatcher has no view of the host's URB pipeline, so the 4/5/6 ms shape is fitted, not derived.

The cheapest instrument that would collapse most of this: **a logic-analyser capture of PA3 (the
MCU's USART2 RX) across a pen session.** It answers `frameBytes` (count bytes between headers),
`sourceRateHz` (header-to-header), `overrunPolicy` (does a byte ever arrive while the previous one is
still shifting) and the baud, in one capture, without writing anything to the device.

## 11. Reproducing

```
bun scripts/sim/observe.ts artifacts/captures/p1-*.pcap   # the fit target, from the captures
bun scripts/sim/sweep.ts                                   # every table above
bun scripts/sim/tune.ts                                    # the 1280-set fit
bun test scripts/sim                                       # model invariants
```

Deterministic: every run is a function of `(params, seed)`; no wall-clock, no device, no network.

## What this does not grant

No device was contacted. No firmware was modified, written, flashed or patched, and no `device-write`,
`artifact-intake`, `hardware-mod` or `release` grant was used or sought. `artifacts/blobs/` and
`artifacts/stock/` were not touched; the captures were read, never rewritten.

The simulator is a **model**. Every rate, latency, loss fraction and histogram in this dossier is a
prediction of that model, marked MODEL, and none of it is evidence about `XHW-01`. The only
measurements here are the two capture windows (FACT, `device:`) and the constants read out of
`XA-f6e8eb565043` (FACT, `static:`). A model that is not refuted is a hypothesis that has not been
tested, not a result. Nothing above authorises an implementation, a firmware change, or a claim about
what the hardware does; results are evidence, and work runs from an accepted plan.
