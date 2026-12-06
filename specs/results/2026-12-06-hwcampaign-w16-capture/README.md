---
id: XPD-RES-2026-12-06-hwcampaign-w16-capture
kind: research
title: "Four USBPcap windows on XHW-01: one interrupt pipe, 1 ms frame-quantised delivery, 211 / 211 / 182 / 202 Hz, and no sample counter anywhere in the report"
scope: [usb, report-rate, transport, baseline]
lifecycle: active
reviewed: 2026-12-06
date: 2026-12-06
author: worker (W16 independent capture characterisation)
method: "independent re-implementation (scripts/bench/usbpcapReader.ts + captureStats.ts + captureReport.ts) cross-checked against scripts/bench/parseUsbpcap.ts"
verification: "all figures reproducible via scripts/bench/captureReport.ts over XA-0f845c07784c, XA-3e8862e5299b, XA-283746d694ee, XA-d7dc6a04dd01"
evidence:
  - "offline: artifacts/captures/p1-20261206T020502Z-usbpcap-winA.pcap (XA-0f845c07784c)"
  - "offline: artifacts/captures/p1-20261206T020502Z-usbpcap-winB.pcap (XA-3e8862e5299b)"
  - "offline: artifacts/captures/p1-20261206T020502Z-usbpcap-winC.pcap (XA-283746d694ee)"
  - "offline: artifacts/captures/p1-20261206T020502Z-usbpcap-winD.pcap (XA-d7dc6a04dd01)"
  - "auto: scripts/bench/captureStats.ts + scripts/bench/captureReport.ts (independent parser, second opinion)"
  - "static: scripts/bench/parseUsbpcap.ts (cross-check source, one-sample disagreement recorded below)"
  - "static: scripts/bench/captureP1.ps1 (harness: window prompts, 12 s nominal sleep, USBPcapCMD flags)"
---

Grades: **measured**, **inference**, **unknown**. Every number below is a reading of the four
capture files and nothing else. The four windows were recorded by `scripts/bench/captureP1.ps1`,
which is quoted here only for the two facts a file cannot carry: the 12 s nominal sleep and the
operator prompts per window. No conclusion in this record was taken from any other dossier.

The brief for this pass was deliberately blind: characterise the capture set from scratch. The
sections below are the order the questions were asked, with the method that answered each.

---

## 1. Which endpoints carry reports, and at what size

| Endpoint | Direction | Transfer | Endpoint carried | Host URBs in file | Records | Payload sizes seen |
|---|---|---|---|---|---|---|
| `0x83` | IN | interrupt (1) | 12 B `wMaxPacketSize`, `bInterval` 1 | yes | 4370–5068 | **12 bytes × 100 %** |
| `0x81` | IN | interrupt (1) | 8 B, `bInterval` 1 | **no** | 0 | — |
| `0x82` | IN | interrupt (1) | 10 B, `bInterval` 1 | **no** | 0 | — |
| `0x03` | OUT | interrupt (1) | 64 B, `bInterval` 20 | **no** | 0 | — |
| `0x80` | IN | control (2) | ep0 | 2 (open-time) | 4 | 8 B × 2 (setup), 18 B, 91 B |
| `0x00` | OUT | control (2) | ep0 | 1 (open-time) | 2 | 8 B (setup), 0 B (status) |

**Every pen report in all four files arrives on `0x83`, always exactly 12 bytes.** There is no
second report size anywhere: 9 677 interrupt completions across the four files, 9 677 of them
12 bytes, zero of them zero-length, zero of them short.

The descriptor is only legible because the harness passes `--inject-descriptors`, and the six
records that carry it are **synthetic**: `irpId = 0`, one shared timestamp per file, staged as
`SUBMIT → COMPLETE(stage 3)`. They are USBPcapCMD writing what it read at open time, not bus
traffic, and they must be excluded from any timing computation. Decoded:

```
Device:  bcdUSB 0x0200  idVendor 0x28bd  idProduct 0x0936  bcdDevice 0x0000
         bNumConfigurations 1  iManufacturer 1  iProduct 2  iSerial 3  ep0 max 64
Config:  wTotalLength 91  bNumInterfaces 3  bmAttributes 0x80  bMaxPower 0x23 (70 mA)
  IF0 (03/00/02):  HID desc report-len 177  EP 0x81 IN  8 B  bInterval 1
  IF1 (03/00/02):  HID desc report-len 113  EP 0x82 IN 10 B  bInterval 1
  IF2 (03/00/00):  HID desc report-len  36  EP 0x83 IN 12 B  bInterval 1
                                            EP 0x03 OUT 64 B  bInterval 20
```

Two facts follow directly and both matter downstream: the device is **bus-powered with no remote
wakeup** (`bmAttributes 0x80`), and **there is no isochronous endpoint anywhere in the
configuration**. Whatever rate this device can produce has to come through interrupt polling.

The last three of the six synthetic records are the two `GET_DESCRIPTOR` transfers (device, then
configuration) and `SET_CONFIGURATION(1)`. There is **no `GET_DESCRIPTOR(report)`** in any file, so
the HID report descriptor bodies are not recoverable from these captures — only their lengths
(177 / 113 / 36).

## 2. Report count, duration, rate

Counting rule used everywhere below: an interrupt-IN completion on a non-zero endpoint, `USBD`
status `0x0`, with a non-zero payload. Under that rule every counted record is a 12-byte `0x83`
report, so the count is not a decode judgement — it is the raw record count minus the six synthetic
control records.

| Window | File | Records | Pen reports | Capture span (s) | Pen span (s) | Rate A | Rate B |
|---|---|---:|---:|---:|---:|---:|---:|
| A | `XA-0f845c07784c` | 5 074 | 2 534 | 12.012 | 12.010 | **210.91 Hz** | 211.17 Hz |
| B | `XA-3e8862e5299b` | 5 068 | 2 531 | 12.004 | 12.001 | **210.81 Hz** | 210.92 Hz |
| C | `XA-283746d694ee` | 4 376 | 2 185 | 11.995 | 11.994 | **182.09 Hz** | 182.08 Hz |
| D | `XA-d7dc6a04dd01` | 4 859 | 2 427 | 11.996 | 11.995 | **202.25 Hz** | 202.25 Hz |

Three definitions, because the choice moves the number and the choice should be visible:

- **Rate A — first-to-last, `(n−1)/(t_last − t_first)`.** This is `1/mean gap` to within float
  error (identical to the printed digit in all four files) and it is the figure used from here on.
- **Rate B — endpoint occupancy, `n / 12 s`.** Uses the harness's `Start-Sleep -Seconds 12` as the
  window. Slightly larger than A because it does not subtract the interval lost at the tail.
- **Capture span** = first record to last record. It is anchored on the **synthetic** descriptor
  records at the head, so it measures from *file open*, not from the first bus event. Pen span is
  the honest duration and is 1–2 ms shorter.

Definition A vs definition B differ by at most 0.25 % (A) and 0.05 % (C). The capture is not
12.000 s in any file, so quoting a rate against "12 s" silently folds in up to ~0.1 % of harness
sleep slop. Both are given above; neither is rounded into a "500 Hz"-shaped claim.

## 3. Inter-report gap distribution

Gaps between consecutive `0x83` reports, milliseconds, `n−1` samples per file.

| Window | min | p10 | p50 | p90 | p99 | p99 (nearest-rank) | max | mean |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| A | 1.001 | 3.993 | **4.991** | 6.000 | 6.014 | 6.014 | 38.001 | 4.741 |
| B | 0.984 | 3.991 | **4.990** | 6.000 | 6.020 | 6.020 | 38.979 | 4.744 |
| C | 0.992 | 3.994 | **4.997** | 6.010 | 19.164 | 20.002 | 119.008 | 5.492 |
| D | 0.892 | 3.991 | **4.990** | 6.000 | 10.011 | 10.012 | 48.856 | 4.944 |

Two percentile conventions are shown because they disagree on C by 0.84 ms. The left column is
linear interpolation on the sorted sample (R type 7); the right is nearest-rank, which is what
`scripts/bench/parseUsbpcap.ts` uses. Neither is wrong; they answer slightly different questions,
and a dossier that quotes only one of them cannot be reproduced by a reader using the other.

Histogram, milliseconds, bin `[lo, hi)`, counts of `n−1` intervals:

| bin | A | B | C | D |
|---|---:|---:|---:|---:|
| `[0,1)` | 0 | 1 | 4 | 9 |
| `[1,2)` | 5 | 5 | 2 | 13 |
| `[2,3)` | 50 | 46 | 21 | 63 |
| `[3,4)` | 569 | 559 | 445 | 476 |
| `[4,5)` | **874** | **875** | **712** | **882** |
| `[5,6)` | 764 | 786 | 623 | 719 |
| `[6,7)` | 269 | 256 | 196 | 215 |
| `[7,8)` | 0 | 0 | 4 | 2 |
| `[8,9)` | 0 | 0 | 27 | 1 |
| `[9,10)` | 0 | 0 | 44 | 15 |
| `[10,12)` | 0 | 0 | 34 | 12 |
| `[12,15)` | 0 | 0 | 41 | 5 |
| `[15,20)` | 0 | 0 | 9 | 2 |
| `[20,30)` | 0 | 0 | 10 | 0 |
| `[30,50)` | 2 | 2 | 10 | 12 |
| `[50,∞)` | 0 | 0 | 2 | 0 |
| total | 2 533 | 2 530 | 2 184 | 2 426 |

A and B are unimodal and tight: 87 % of intervals fall between 3 and 6 ms, and **nothing at all**
sits between 7 and 30 ms. C and D are the same core with a heavy right tail bolted on.

The distribution is **not** what a 1 kHz reporting device would produce, and the shape is
reproducibly quantised. Expressed in whole milliseconds:

| Window | 1 ms | 2 ms | 3 ms | 4 ms | 5 ms | 6 ms | longer | mean (frames) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| A | 2 | 4 | 63 | 1 074 | 888 | 500 | 2 | 4.741 |
| B | 2 | 5 | 58 | 1 075 | 890 | 498 | 2 | 4.743 |
| C | 5 | 2 | 29 | 875 | 704 | 388 | 181 | 5.492 |
| D | 13 | 18 | 83 | 995 | 796 | 472 | 49 | 4.944 |

**Every interval is within ~0.1 ms of a whole millisecond.** Take each gap, reduce it modulo 1 ms,
fold at the half-period, and the residual is: p50 = 5–6 µs, p99 = 70–83 µs, maximum 167 µs. A
free-running interval of arbitrary length cannot do that. **Report delivery is quantised to a
1 ms grid.** Section 6 shows why that grid is the USB frame and not the timestamp clock.

## 4. Byte-identical reports

Three definitions again, because "duplicate fraction" is used loosely in this repo and the three
numbers differ by more than a rounding error on window A.

| Window | Δ-identical (`r_i == r_{i−1}`) | set-unique fraction | XY-only Δ-identical | runs > 1 | longest run |
|---|---:|---:|---:|---:|---:|
| A | **79.35 %** | 80.74 % | 93.53 % | 104 | **283** reports (1.33 s, t = 3.42 → 4.75 s) |
| B | **2.53 %** | 2.57 % | 3.16 % | 22 | 16 reports (0.07 s) |
| C | **0.23 %** | 0.23 % | 0.69 % | 5 | 2 reports (0.00 s) |
| D | **31.95 %** | 33.46 % | 52.60 % | 85 | **206** reports (0.97 s, t = 7.19 → 8.16 s) |

The left column is the figure the question asks for: the fraction of consecutive pairs where the
full 12-byte payload is identical. The middle column is `1 − distinct/n`, which is what
`parseUsbpcap.ts` prints as `dup %`; it is lower on A because the pen returns to previously-seen
values, so repeats of *transitions* (79.35 %) outnumber unique values (80.74 % duplicate by set).
The third column ignores bytes 6–9 (pressure and tilt) and asks only whether the position moved.

The lengths are the interesting part. A 283-report run is 1.33 seconds of a 12-byte payload that
does not change in a single bit. D's 206-report run is 0.97 s of a completely static pen. B (slow
ramp) barely repeats at all, and C (fast sweeps) essentially never does.

## 5. Is there a counter, timestamp or sequence number?

**No.** Three independent lines of evidence, all pointing the same way:

1. **A byte-identical run of 283 reports is a direct disproof.** Any field that increments per
   report — even one that is only 8 bits wide, even one that is masked into a flag byte — would
   break the run. A and D contain 283 and 206 consecutive identical reports respectively.
2. **No offset carries counter-shaped deltas.** For every one of the 12 byte offsets and every
   adjacent 16-bit pair, the delta sequence was checked for a `+1 mod 256` cadence. A true 8-bit
   counter sampled ~2 500 times would show ~2 490 `+1` steps and ~9 wraps. The highest `+1` count at
   any offset in any file is 448 (byte 8 in C, which also decrements 519 times); the runner-up is
   376 (byte 3 in C, the high byte of X during a fast sweep, which decrements 745 times). No offset
   is monotone; no offset wraps on a fixed period.
3. **The byte census explains every varying field.** Byte 0 is `0x02` in all 9 677 reports (report
   ID). Bytes 10 and 11 are `0x00` in all 9 677 reports — the extension bytes above a 16-bit X/Y,
   which never went non-zero because the coordinate range never exceeded 16 bits in these windows.
   Bytes 2–5 track position and are the only bytes that move in bulk. Bytes 1, 6–9 are status/pressure/tilt:
   byte 1 takes `0xa0`/`0xa1` (and once `0xc0`), byte 7 keeps its top bits at `0x20`, and bytes 6/7
   move together. Nothing is left over for a counter to live in.

Byte 1 census, for the record: A `0xa0`×1616 `0xa1`×918; B `0xa0`×2518 `0xa1`×13; C `0xa0`×2152
`0xa1`×32 `0xc0`×1; D `0xa1`×1865 `0xa0`×562.

**Consequence, and it is the load-bearing one:** with no counter in the payload, *the captures
cannot distinguish "the device produced N samples" from "N samples were delivered".* Every missing-
sample statement in section 6 is a statement about delivery, not about sampling. This is not a
limitation that a better parser fixes; it is a property of the report format as captured.

## 6. Dropped samples, buffering, pacing

### 6.1 The 1 ms grid is real, and it is the USB frame

- Interval residuals modulo 1 ms: p50 ≈ 5 µs, p99 ≈ 80 µs, worst case 167 µs (section 3).
- **No interval anywhere is shorter than 892 µs** (9 673 intervals across the four files). If the
  poll interval were 125 µs (high-speed `bInterval` 1), a device with anything queued would have
  delivered a 125–250 µs interval at least once in ~2 400 chances per file. It never does. The
  delivery grid is 1 ms.
- `bInterval` is 1 on all three IN endpoints. At full speed `bInterval` 1 = one frame = 1 ms; at
  high speed it would be one microframe = 125 µs. Only the full-speed reading is self-consistent
  with the measured grid.
- The **frame phase is bounded within each capture and drifts slowly across it**: `t mod 1 ms` sits
  in a ~100 µs window (p1→p99), and its mean moves by +45 ± 2 µs over the 12 s of each file
  (A 154→199, B 260→308, C 349→396, D 451→495). That is a 3.7–4.0 ppm beat between the USB frame
  clock and the timestamp clock — two oscillators on the same board, not one clock describing the
  other. A per-file-constant phase that beats by a few ppm is the signature of a frame-aligned
  event stamped by an independent microsecond clock.
- **No two reports ever share a millisecond** (0 collisions in 9 677), which is what one packet per
  frame per endpoint predicts.

### 6.2 The host is never the bottleneck

There are exactly **two outstanding interrupt URBs on `0x83` for the whole capture**, alternating:
two IRP ids, `ffffa706a387ea10` and `ffffa706a384f720`, submit/completion, submit/completion.
Concurrency never reaches 3 and never sits at 0 (except before the first record). The host re-arms
a completed URB in **12 µs median, 28 µs p99** — it is always waiting.

That kills the obvious alternative explanation. A 2-deep queue does not cap throughput at 211 Hz:
with a URB permanently armed and 1 000 poll opportunities per second, a device that had data ready
every frame would return 1 000 reports/s and the queue would just cycle faster. The queue depth is
irrelevant when the queue is never empty of demand. **The pin is on the device side.**

One caution on the latency figure: the submit→complete time on these URBs is 9.0 ms median (p10
8.0, p90 11.0). That is **not** input latency. It is the age of the oldest armed URB in a two-deep
queue at a 4.74 ms cadence, i.e. ≈ 2 slots. The pen→wire delay is at most one cadence plus one
frame. Quoting 9 ms as "the tablet's latency" would be a unit error dressed as a measurement.

### 6.3 No buffering, no catch-up

- **Zero zero-length completions**, **zero non-zero `USBD` status values** across all four files.
  Nothing was retried, stalled or refused at the `USBD` layer.
- After a stall the pipe does **not** dump a backlog. Of the long gaps in C (175) and D (47),
  defined as > 8 ms, the number followed by a sub-2 ms catch-up interval is **0** in every file. If
  the device were buffering a fixed-rate sample stream behind a slow link, every stall would be
  paid back by a burst. There are no bursts anywhere, and no frame ever carries two reports: each
  delivered report stands on its own frame, and nothing is re-delivered late.

### 6.4 What the stalls correlate with

| Window | gaps > 8 ms | mean step across a stall | mean step overall | ratio | Pearson(gap, step) |
|---|---:|---:|---:|---:|---:|
| A | 2 | 12.3 px | 0.1 px | ~120× | −0.009 |
| B | 2 | 247.3 px | 85.2 px | 2.9× | −0.014 |
| C | 175 | 1 173.4 px | 661.4 px | 1.8× | +0.023 |
| D | 47 | 311.1 px | 50.3 px | 6.2× | +0.069 |

At the level of individual reports, movement magnitude and interval are **uncorrelated** (|r| ≤
0.07 everywhere). At the level of stall *events*, the step measured across a stall is consistently a
large one — 1.8× the overall mean step in C on 175 events, 6.2× in D on 47. A and B have two stall
events each, so their ratios are anecdote, not evidence.

### 6.5 The rate is not constant across windows

The 2-second buckets say it better than any single number. A: 423, 424, 418, 423, 424, 419 — flat.
B: 424, 423, 414, 423, 423, 423 — flat. **C: 402, 392, 363, 339, 363, 326 — falling.** **D: 372,
390, 419, 417, 415, 414 — rising.** Whatever produces 211 Hz in A and B is not a hard oscillator
locked to anything: it is responsive to what the pen is doing and, in C, degrades further over the
window.

C's stall density per second of window runs 3, 3, 5, 11, 20, 14, 20, 30, 19, 15, 26, 9 — it builds
through the middle of the window and does not recover. D's runs 8, 14, 13, 2, 1, 2, 0, 0, 0, 3, 0,
4 — front-loaded, which is why D's rate rises across its window. C's single longest gap, 119.0 ms at
t = 10.07 s, is preceded by the one `0xc0`-tagged report in the entire capture set: the out-of-range
report is the last report before the silence, and normal reports resume with no catch-up after it.

Expected-vs-delivered, using A's cadence as the yardstick: over 11.994 s at 4.741 ms the device
"should" have delivered ≈ 2 530 reports. C delivered 2 185, i.e. **86 % of the A-rate expectation**;
D delivered 2 427, 96 %. C lost ~345 report slots; **175 of its intervals exceed 8 ms**.

## 7. Multiple endpoints in the same millisecond

**Not possible here, and the reason is not interesting.** `0x81` and `0x82` have zero host URBs in
all four files. An IN endpoint cannot transmit without a host IN token, and there is no pending
read on either pipe, so those interfaces were not being read by anything during the capture. The
capture is a single-stream capture of `0x83`; there is no cross-endpoint correlation to compute and
none is reported. For the same reason `0x03` (the 64-byte interrupt OUT) shows no traffic at all,
which is consistent with the harness being a read-only observer.

Absence of records on `0x81`/`0x82`/`0x03` is evidence about the **host**, not about the device.
The device may produce data for those interfaces; nothing was asking for it.

## 8. Judgement

**Most likely explanation for the rate.** The digitiser produces a report on its own schedule at
roughly 211 Hz, and the USB link is a faithful 1 ms-sampled window onto that schedule rather than
its cause. The three pieces that force this: (a) delivery is frame-quantised but the mean interval
(4.74 frames) is not an integer, so the pacer is *not* the frame clock — it is something
asynchronous to it; (b) the host holds a URB armed permanently and re-arms in 12 µs, so the host
never withholds a poll; (c) there is no catch-up after a stall, so nothing is being buffered
downstream of the producer. Add the negative result from 6.4 — no report-level correlation with
movement — and the picture is a producer that runs at its own pace and gets slower under load
(C: 182 Hz, with stalls whose step is 1.8× the mean).

The sub-millisecond detail is best read as: a free-running producer clock near 4.74 ms, quantised
to the frame grid on delivery, with roughly ±1 frame of service jitter on top (which is why 4, 5
and 6 all appear rather than only 4 and 5). The negative lag-1 autocorrelation of the interval
sequence (A −0.154, B −0.153) with a 5→4 / 4→6 transition dominance is what quantisation of a
stable period to a coarse grid looks like, and it is not what independent random jitter looks like.

**What the ceiling actually is.** Interrupt polling at 1 ms with `bInterval` 1 on three IN
endpoints puts a hard structural ceiling of 1 000 reports/s per endpoint, 3 000/s for the
configuration if all three were read. Observed is 211/s on the one endpoint that was open. There is
no isochronous pipe to escape through and no bulk pipe. Nothing in these files is evidence that
800–1 000 Hz is impossible; it is evidence that this firmware, in this state, was not producing it.

---

## Measurement methodology (reusable)

The order matters; each step constrains the next.

1. **Fix the record census before timing anything.** Parse the pcap global header, assert
   `LINKTYPE_USBPCAP` (249), then per record read the **`headerLen` field** rather than assuming
   27 bytes — extended control records are 28 and a hardcoded 27 desynchronises the whole file.
   Confirm every record decodes and that the loop consumed exactly `fileLength` bytes.
2. **Separate synthetic from observed records.** `USBPcapCMD --inject-descriptors` writes
   descriptor and non-data control records at open time with `irpId = 0` and a single shared
   timestamp. Any span or rate computed from "first record to last record" is anchored on those.
   Filter on `irpId != 0` for timing; keep them only for descriptor decode.
3. **Census by (endpoint, transfer type, completion bit, status, payload length)** and print the
   full cross-tab. Do not assume which endpoint is "the pen" — the census names it. Count
   zero-length completions explicitly; they are the zero-payload report a naive filter silently
   drops.
4. **State the report-rate definition.** At minimum: first-to-last with `n−1` intervals, and
   `n / nominal window`. They differ by the tail interval and by harness sleep slop. Report both.
5. **State the percentile convention.** Linear interpolation (R type 7) and nearest-rank disagree
   by up to a bin width on heavy-tailed samples. Print both when they differ.
6. **Test the timestamp grid before believing any "jitter" number.** Compute
   `min(gap mod P, P − gap mod P)` for candidate `P` (1 ms, 125 µs). A tight residual means the
   *event* is quantised, not that the clock is coarse — distinguish by checking whether timestamps
   ever land exactly on the grid (`t mod 1000 == 0` was 0/9 677 here), which a coarse clock would
   guarantee and a frame-aligned event stamped by a fine clock would not.
7. **Test the frame phase for drift, not just spread.** A per-file-constant phase that beats by a
   few ppm is two oscillators; a phase that wanders within one file is a scheduling artefact.
8. **Bound the host before blaming the device.** Reconstruct URB concurrency from `irpId` submit and
   completion pairs: maximum depth, and completion→resubmit latency. If the queue is never empty of
   demand, the host is not the clock.
9. **Separate queue latency from input latency.** `submit→complete` on a re-armed URB measures how
   long the URB sat, i.e. `depth × cadence`. It is not the device's response time.
10. **Look for catch-up after every stall.** Buffering has a signature: a long gap followed by
    sub-period intervals. Count it. Zero is a result.
11. **Hunt counters explicitly and report the negative.** Constant-byte test, monotone test, and a
    `+1 mod 256` delta census per offset. A run of byte-identical reports is the cheapest and
    strongest disproof of any per-report field.
12. **Cross-check with a second implementation.** Two parsers written against the same header spec
    but not against each other. Every disagreement is a definition or a filter, and naming it is
    the point.

Reproduce with:

```
bun run scripts/bench/captureReport.ts artifacts/captures/p1-20261206T020502Z-usbpcap-win{A,B,C,D}.pcap
bun run scripts/bench/captureStats.ts   artifacts/captures/p1-20261206T020502Z-usbpcap-win{A,B,C,D}.pcap
bun run scripts/bench/captureStats.ts --descriptors artifacts/captures/p1-20261206T020502Z-usbpcap-winA.pcap
bun run scripts/bench/parseUsbpcap.ts   artifacts/captures/p1-20261206T020502Z-usbpcap-win{A,B,C,D}.pcap
```

`captureReport.ts` prints every figure quoted in sections 3–6; `captureStats.ts` prints the census
and the URB-concurrency reconstruction of section 1 and 6.2; `--descriptors` prints the synthetic
control records decoded in section 1.

## Cross-check against `parseUsbpcap.ts`

Independent implementation (`scripts/bench/usbpcapReader.ts` + `scripts/bench/captureStats.ts`,
written from the USBPcap header layout, importing nothing from the existing parser) against the
repo parser:

| Window | mine: reports / rate / Δ-dup | `parseUsbpcap`: reports / rate / dup | Agree? |
|---|---|---|---|
| A | 2 534 / 210.91 Hz / 79.35 % | 2 534 / 210.91 Hz / 79.3 % | yes |
| B | 2 531 / 210.81 Hz / 2.53 % | 2 531 / 210.81 Hz / 2.5 % | yes |
| C | **2 185** / **182.09 Hz** / 0.23 % | **2 184** / **182.01 Hz** / 0.2 % | **no — 1 report** |
| D | 2 427 / 202.25 Hz / 31.95 % | 2 427 / 202.25 Hz / 31.9 % | yes |

The single disagreement is explained and it is a definition, not a bug: window C contains exactly
one report with byte 1 = `0xc0`, which `decodePenReport` classifies as `oor` and excludes from the
pen count. This census counts every 12-byte interrupt-IN completion regardless of tag, so it keeps
it.

That one report is also why the two tools print different p99 intervals for C — 20.002 ms from
`parseUsbpcap.ts` and 19.164 ms here. Both are correct: 20.002 ms is nearest-rank, 19.164 ms is
interpolated (R type 7), and dropping one tail sample moves an interpolated percentile by a whole
bin. The nearest-rank value is 20.002 ms under either sample set, which is the check that says the
difference is convention, not arithmetic.

Recommendation, for whoever reads this next: `oor` reports are still delivered reports and still
occupy a frame. A rate figure that drops them understates delivery slightly and, more importantly,
makes the rate definition depend on a decode table. Count them in the denominator and classify
separately.

## What could not be determined from these files alone

- **Bus speed.** USBPcap records carry no speed field. Full speed is inferred from the 1 ms grid
  plus `bInterval` 1, not read from a register.
- **NAK ratio, retries and IN-token counts.** USBPcap captures URBs, not transactions. The claim
  "the device answered ~21 % of polls" is inferred from arming state and delivery count. The
  complementary ~79 % is *assumed* to be NAK rather than ZLP or STALL — both of which would have
  left a visible record, and neither does, so the assumption is well supported but not observed.
- **Whether a missing report was never sampled or sampled and dropped.** No counter in the payload
  (section 5). This is a hard ceiling on sections 6.4 and 6.5.
- **The device's internal sample clock.** Only delivery times are visible. The 4.74 ms estimate is
  delivery cadence; the producer period could differ by any amount that the quantisation absorbs.
- **Jitter below ~100 µs.** Timestamp resolution is 1 µs but the event is frame-quantised and the
  residual spread is ~80 µs. Sub-100 µs claims are not supportable here.
- **The HID report descriptors.** No `GET_DESCRIPTOR(report)` in any file. Field boundaries used in
  section 5 are the raw byte offsets, not a decoded descriptor.
- **What `0x81`, `0x82` and `0x03` would have carried.** No host URBs were ever issued on them.
- **Anything above the USB layer.** Where the reports went after `hidclass`, whether OpenTabletDriver
  was attached, whether the pad was reporting in its native mode. The harness prints
  `OTD Daemon running` to the console only; that string is not in the pcap.
- **Generality.** One device (`0x28BD:0x0936`, `bcdDevice 0x0000`), one firmware, one host, one
  operator, four 12 s windows, one USB port. The A/B agreement at 210.9 Hz is two windows of the
  same session, not two machines.
- **Latency at the user's eyes.** Nothing in these files measures pen-to-screen. The 9 ms URB dwell
  in 6.2 is queue ageing.

## What this does not grant

Nothing here authorises a device write, a firmware patch, a clock change, a DFU entry or a vendor
software call. It is a reading of four capture files. A rate figure in this dossier — 211, 182, 202
or the 1 000/s structural ceiling — is a measurement of what happened during four twelve-second
windows and is not a target, not an acceptance criterion, and not evidence that a patch can or
should produce anything in particular. Reaching 500–1000 Hz is still a hypothesis with no
instrument behind it; this record supplies a baseline instrument and a set of numbers, and the
gates for touching the hardware are unchanged and still the owner's.
