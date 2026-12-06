---
id: XPD-RES-2026-12-06-p3-motion-degradation
kind: research
title: "The 182 Hz window is 359 reports that never arrived, not a slower clock: the cadence is 212.06 Hz in every window, the stalls are whole slots, and they are not on the USB wire"
scope: [report-rate, report-loss, hover, usb, offline-analysis]
lifecycle: active
reviewed: 2026-12-06
date: 2026-12-06
baseline: "54d26fe"
evidence:
  - "offline: scripts/analysis/run.ts over artifacts/captures/p1-20261206T020502Z-usbpcap-win{A,B,C,D}.pcap"
  - "device: artifacts/manifests/XA-0f845c07784c-p1-a.md"
  - "device: artifacts/manifests/XA-3e8862e5299b-p1-b.md"
  - "device: artifacts/manifests/XA-283746d694ee-p1-c.md"
  - "device: artifacts/manifests/XA-d7dc6a04dd01-p1-d.md"
  - "static: specs/devices/XHW-01-deco-mw.md"
  - "static: specs/results/2026-12-06-p1-stock-baseline/README.md"
  - "static: specs/results/2026-12-06-campaign-w4-pacing/README.md"
---

# The 182 Hz window is 359 reports that never arrived, not a slower clock

Reproduce every number below with one command:

```
bun run scripts/analysis/run.ts artifacts/captures/p1-20261206T020502Z-usbpcap-win{A,B,C,D}.pcap
```

Labels: **FACT** observed in the cited artifact; **INFERENCE** follows from facts plus a stated
assumption; **NOT MEASURED** the instrument cannot see it.

## 0. Answer

**FACT.** Window C does not report more slowly. A, B and C share the same report period to three
decimals — `4.716 / 4.717 / 4.716 ms`, i.e. `212.06 / 212.00 / 212.06 Hz`. C's 182.09 Hz is that
cadence multiplied by the fraction of slots that actually carried a report: `212.06 × 0.8588 = 182.13`.
**The 182 Hz window is 359 whole report slots (14.1 %) that never arrived**, in 181 stall events
spanning 2 to 25 nominal periods each.

**FACT.** The stalls are not in the USB transport, not in the host capture, not in a lower scan rate,
and not displaced by out-of-range or idle frames. They occur in hover, they scale with pen speed
inside C, and within C the reports that do arrive carry a position that has advanced only one nominal
period — which is what a held or filtered coordinate looks like, not what a clean dropped frame looks
like.

**INFERENCE.** The loss sits in the acquisition path or the report path upstream of EP 0x83, on the
device side of the USB wire. It is therefore **not an avoidable host-side or transport limitation**,
and it is **not established as avoidable at all**: the same symptom is produced by a digitiser that
stops emitting and by an MCU that overruns its receiver, and this instrument cannot separate them.

## 1. Instrument, inputs and what the four files are

**FACT.** Four USBPcap captures of `XHW-01` (`IT850B`, `0x28BD:0x0936`), `12 s` each, `EP 0x83`
interrupt IN, `12 B` payload, `bInterval = 1 ms` (declared in the configuration descriptor and
observed). Timestamps are URB completions at the USBPcap driver below `HidUsb`; a completion can be
no earlier than the device handed the data over, and no later than the next `1 ms` USB frame.

**FACT — same device in all four files.** Each capture re-enumerates and carries the same control
traffic: an identical 18-byte device descriptor
(`12 01 00 02 00 00 00 40 bd 28 36 09 00 01 01 02 03 01` → `idVendor 0x28BD`, `idProduct 0x0936`,
`bcdDevice 0x0100`) and an identical 91-byte configuration descriptor (`wTotalLength 0x5B`, three HID
interfaces, `EP 0x83` at `0x0C` bytes, `bInterval 1`). No file shows a second device, a
re-enumeration mid-capture, or a status other than `0x0`.

**FACT.** The completion timestamps are quantised to the 1 ms USB frame. Within a capture they drift
across a 177–216 µs band (A `127..304 µs`, B `235..419`, C `324..497`, D `425..641`), which is a
clock offset of roughly 15 ppm between the host frame counter and the PC clock. **Sub-millisecond
timing is therefore not resolvable**; every interval below is an integer number of 1 ms frames.

**NOT MEASURED.** Whether the pen-to-tablet link was wired, 2.4 GHz or Bluetooth for each window. The
USB side is `0x0936` with a wired-only descriptor set, and no `0xF8` (wireless-on) frame appears, so
the receiver path is the wired one as far as this instrument can tell. A wireless window would be a
different experiment.

## 2. Field map, derived and validated here

Every one of the 9 677 reports is 12 bytes, `byte0 = 0x02` in all of them.

| Byte | Field | Evidence |
| --- | --- | --- |
| 0 | report id | constant `0x02` across all four files |
| 1 | status tag | `0xA0` hover (6 848), `0xA1` tip (2 828), `0xC0` out-of-range (1) |
| 2–3 | X, little-endian 16-bit | see below |
| 4–5 | Y, little-endian 16-bit | see below |
| 6–7 | pressure, 13-bit | `p = b6 \| ((b7 & 0x1F) << 8)` |
| 8 | tilt candidate A, signed 8-bit | −12..+41 observed |
| 9 | tilt candidate B, signed 8-bit | −18..+59 observed |
| 10–11 | unused | zero in all 9 677 reports |

*Byte order.* Under the LE reading the mean absolute step is `73.65` counts on X in window B; under
BE it is `22 933`. A correct byte order cannot produce a 300× larger typical step, so X/Y are 16-bit
little-endian. **FACT.**

*High bytes.* `byte10` and `byte11` are zero in every report. The existing parser's `raw[10] << 16`
and `raw[11] << 16` terms are inert on these captures, and the two coordinates are 16-bit, not 18-bit.
**FACT.**

*Pressure and the tip flag.* `b7` bit 5 (`0x20`) is set in all 9 677 reports and bits 6–7 are never
set, so bit 13 of the 16-bit word at 6–7 cannot carry signal; the payload is 13-bit with a constant
flag above it. `p > 0` coincides with `0xA1` in every report, and `p = 0` with `0xA0` in every report,
with no exceptions. **FACT.** That coupling is why the tip flag and the pressure field can never be
independent, and therefore why a "flag-only" report cannot exist in this format.

*Bytes 8–9.* In window A the pen is stationary (X spans 36 counts, Y 88) and byte 8 takes 2 values
with a mean step of `0.00` per report, byte 9 takes 23 values around 33 with a mean step of `0.05`.
That is not a position field. In window B, byte 8 correlates `r = −0.75` with X — but B is a
monotone sweep, so X and time are collinear and the correlation is confounded by a slow drift.
**INFERENCE:** bytes 8–9 behave like a pen-angle pair. **NOT MEASURED:** that they are tilt. Proving
it needs a run where the angle is held fixed and the position varies, or vice versa; none of these
four windows is that run. Nothing later in this dossier depends on the tilt field.

## 3. The cadence, and where the slots go

A report train of one nominal period, delivered on a 1 ms grid, gives an integer number of frames per
interval. Fitting `k = round(dt / b)` and `b = mean(dt / k)` gives one period for the whole capture.
Two fitting definitions were used and agree to 0.01 ms (`mean(dt/k)` and `Σdt/Σk`); the slot counts are
identical under both.

**FACT.**

| W | reports | dur s | report Hz | fitted period ms | slots | missing slots | missing % | k=1 | k=2 | k=3 | k=4–6 | k≥7 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| A stationary | 2 534 | 12.01 | 210.91 | 4.716 | 2 547 | 14 | 0.5 | 2 531 | 0 | 0 | 0 | 2 |
| B slow sweep | 2 531 | 12.00 | 210.81 | 4.717 | 2 544 | 14 | 0.6 | 2 528 | 0 | 0 | 0 | 2 |
| C fast sweep | 2 185 | 11.99 | 182.09 | 4.716 | 2 543 | **359** | **14.1** | 2 003 | 109 | 46 | 14 | 12 |
| D step-and-hold | 2 427 | 12.00 | 202.25 | 4.668 | 2 567 | 141 | 5.5 | 2 377 | 30 | 7 | 0 | 12 |

Interval histogram, ms:count —

```
A: 1:2   2:4   3:63  4:1074 5:888 6:500 37:1 38:1
B: 1:2   2:5   3:58  4:1075 5:890 6:498 38:1 39:1
C: 1:5   2:2   3:29  4:875  5:704 6:388 8:14 9:41 10:43 11:11 13:12 14:21 15:11 16:2
   18:3 19:1 20:2 23:1 24:5 28:2 32:1 34:2 37:2 38:2 39:1 42:1 43:1 66:1 119:1
D: 1:13  2:18  3:83  4:995  5:796 6:472 8:2  9:11 10:14 11:3 14:3 15:4 38:2 39:1
   41:1 42:2 43:1 44:1 46:2 47:1 49:1
```

**The interval populations are separated by empty bins.** 6→8 ms is empty in all four windows, and
12→13 ms is empty in C and D. The observed set is `{1..6} ∪ {8..11} ∪ {13..16} ∪ {18..24} ∪ …`:
short of one period, one period, two periods, three. One period alone jitters over 3–6 ms, so
"multiple of the period" is approximate; the nearest-multiple assignment is unambiguous only because
the bins between the clusters are empty. That is what makes the whole-slot reading defensible rather
than a modelling convenience. **FACT.**

Two definitional notes. First, the short intervals (1–3 ms) are not extra reports; they are the
same stream delivered early after a late one, and they are why the mean period is fitted rather than
assumed. They are 2.7 % of intervals in A and 4.7 % in D. Second, `dt = 4, 5, 6` do not carry
different amounts of motion: in window B the median step is `89, 88, 88` counts for `dt = 4, 5, 6`.
**The 4/5/6 spread is delivery quantisation, not a varying sample interval.** **FACT.**

The fitted period for D is `4.668 ms`, about 1 % short of the other three. Restricting to same-mode
intervals between 3 and 6 ms gives `4.61–4.65 ms` for every window including D, so the difference is
an artefact of D's larger short-interval population rather than a different clock; no conclusion below
depends on it.

## 4. Report classes — (a) missing, (b) unchanged, (c) flag change

Classification is bit-exact: all 12 bytes of adjacent reports are XOR-ed, the population of differing
bit counts is accumulated, and each pair is bucketed by which field groups differ. A payload that
differs in one bit is not a duplicate. **FACT.**

| W | pairs | (b) identical | (c) status-only | pressure-only | tilt-only | no position change | position change |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| A | 2 533 | 2 010 (79.4 %) | **0** | 286 | 56 | 2 369 (93.5 %) | 164 |
| B | 2 530 | 64 (2.5 %) | **0** | 0 | 12 | 80 (3.2 %) | 2 450 |
| C | 2 184 | 5 (0.2 %) | **0** | 0 | 5 | 15 (0.7 %) | 2 169 |
| D | 2 426 | 775 (31.9 %) | **0** | 408 | 11 | 1 276 (52.6 %) | 1 150 |

- **(a) reports missing entirely: 359 slots in C**, 141 in D, 14 each in A and B (§3). This is the
  category that carries the whole deficit.
- **(b) present but payload unchanged: 2 010 in A (79.4 %), 775 in D, 64 in B, 5 in C.** These are
  the prior pass's "duplicate %", recomputed bit-exactly and confirmed. They are not a defect: A and
  D contain long stationary holds, and a stationary pen legitimately produces the same 12 bytes.
  Window C, the one that matters, has 5 identical pairs in 2 184 — every report carries a new
  position, so C is the *best* case for sample independence in the set.
- **(c) present with a status or flag change only: zero, in all four windows.** It cannot happen in
  this format: the tip state and the pressure field are coupled one-to-one (§2), so any change of tag
  also changes bytes 6–7 and lands in a different bucket. The `0xA0`→`0xA1` transition was checked
  pair by pair; it always carries a pressure change.

The "distinct payload rate" from the prior pass is reproduced: `43.6 / 205.6 / 181.8 / 137.7 Hz`.
Under R10 those are payload-change rates, not independent position samples per second.

## 5. H1 — the controller throttles under motion: refuted for the cadence, partly supported for stalls

**FACT.** The nominal cadence is the same at 0 mm/s, 90 mm/s and 605 mm/s: `4.716`, `4.717`, `4.716` ms.
There is no slow-down of the clock under motion. Any model in which the device "drops to 182 Hz under
load" is refuted by the identical period and by the hole between the one-period and two-period
interval populations — a genuinely slower clock
would fill the interval distribution, not hollow it out.

**FACT.** Inside C the stall rate does rise with speed. 250 ms buckets, terciles by mean speed:
`416 mm/s → 1.7 events / 4.1 slots`, `664 → 4.2 / 8.4`, `867 → 5.5 / 10.3`. Pearson `r = 0.63` between
stalls per bucket and mean speed, `r = 0.47` between missing slots and speed.

**FACT — speed alone does not explain it.** Window D moves six times slower than C on average
(hover p50 `84` vs `621 mm/s`) and stalls at the same rate: `15.0` vs `15.2` events per second of
hover. A and B move at 0 and 90 mm/s and stall at `0.26` and `0.17` per second of hover. Whatever
governs the stall rate is not a function of instantaneous speed across windows.

| W | hover s | tip s | hover stalls | tip stalls | stalls/s hover | stalls/s tip |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| A | 7.68 | 4.33 | 2 | 0 | 0.26 | 0.00 |
| B | 11.94 | 0.06 | 2 | 0 | 0.17 | 0.00 |
| C | 11.81 | 0.18 | 180 | 1 | 15.24 | 5.43 |
| D | 3.20 | 8.79 | 48 | 1 | 15.00 | 0.11 |

**FACT.** 232 of 234 stall events begin in hover. Pooled, hover stalls at `6.7/s` and tip-down at
`0.15/s`, a factor of 45. **INFERENCE, not established:** hover is the weaker coupling state (the pen
is further from the coil array) and loses frames when the pen moves. The confound is real — in D the
tip-down segments are stationary holds and the hover segments are the moves — so this dataset cannot
separate "hover" from "moving in the air". Window A separates them weakly (both states stationary:
2 hover stalls in 7.68 s, 0 tip stalls in 4.33 s) and that is too few events to carry the claim.

## 6. H2 — out-of-range and idle frames displace data frames: refuted

**FACT.** Across 9 677 reports: one `0xC0` out-of-range frame, zero `0xF2` idle frames, zero `0xB4`,
zero `0xF8`. One frame cannot displace 359 slots.

**FACT.** Wire budget, interrupt IN at full speed, 12 B payload, 27 B per transfer including USB
overhead ≈ 18 µs:

| W | reports/s | bus busy | 1 ms frames carrying nothing |
| --- | ---: | ---: | ---: |
| A | 210.91 | 3.80 % | 78.9 % |
| B | 210.81 | 3.79 % | 78.9 % |
| C | 182.09 | 3.28 % | 81.8 % |
| D | 202.25 | 3.64 % | 79.8 % |

Four fifths of the available frames carry nothing, and two IN URBs are outstanding at all times
(§8), so the endpoint could carry two reports per frame if the device had them. There is no transport
pressure to relieve and no slot to reclaim by removing a non-data frame.

## 7. H3 — tracking is lost and re-acquired: refuted as stated, and the one measurement that does not fit

Two independent tests.

**Turning angle.** For every interval, the cosine between the step into it and the step across it:
median `1.00` in every window, `≤ 1 %` of intervals below `cos 0.5`. Straight-line motion continues
straight through the stalls; there is no direction break at a stall boundary. **FACT.**

**Position advance.** Ratio of the step across a stall to the median step of its six nearest normal
neighbours — 1.0 means the coordinate moved one sample period, 2.0 means two:

| W | stalls 8–11 ms | step / neighbour | stalls ≥ 12 ms | step / neighbour |
| --- | ---: | ---: | ---: | ---: |
| B | 0 | — | 2 | 8.24 |
| C | 104 | 0.93 | 69 | 1.00 |
| D | 27 | 0.85 | 18 | 6.20 |

Window B is the clean case: its two 38 ms stalls advance `8.2` periods for `8.1` periods elapsed. The
pen kept moving and the samples are simply not there. **FACT**, and it is what "reports missing
entirely" looks like. D behaves the same way (`6.2` periods over a ~40 ms stall) — its ratio is noisier
because the stall sits in hover between stationary holds, so the neighbour median is close to zero.

Window C is not that. Its stalls advance one nominal period in two to five periods of elapsed time.
The heterogeneity is visible in the distribution for the 69 long stalls: `38` pairs at 0.75–1.25,
`15` at 2.5–4 or more, `12` below 0.75. Roughly a fifth behave like B; the majority do not.

**This is the honest limit of the data.** The delivered coordinate advances about one period per
report regardless of how long the report took to arrive. That is what a held, filtered or
re-predicted coordinate looks like, and it means the coordinate cannot be used to date a report. It
is **not** consistent with "the pen moved and the frames were dropped", which would show the full
`k`-period advance. A report that carries a stale position and a report that carries a fresh position
are therefore indistinguishable on arrival, and every latency statement derived from position
continuity is unsupported.

## 8. H4 — host-side capture artefact: refuted

Six checks, all **FACT**:

1. **The host was waiting throughout every stall.** The two EP 0x83 URBs alternate
   `complete → re-arm` with a 10 µs gap between the completion record and the re-submission of the
   same IRP id. During a 119 ms silence the host had re-armed within 10 µs of the previous completion
   and held a pending IN for the whole stall. A host that had stopped reading would have stopped
   re-arming.
2. **No record loss.** Per IRP id the sequence is strictly `C, S, C, S, …`: `same-direction-repeats = 0`
   in all four files, `submits = completes` in A, B and C (`2534/2534`, `2531/2531`, `2185/2185`), and
   D differs by one completion at capture start. A dropped capture record would break the alternation
   for that IRP, because the submission and the completion travel the same record path.
3. **Two URBs were in flight**, so the driver could complete two reports in consecutive frames; it
   never does except in the short-interval bursts.
4. **The same device produced all four files** (§1), so A/B/C are directly comparable.
5. **Gap structure is device-cadence structure, not record-loss structure.** The stalls are whole
   multiples of `4.716 ms`, and the 6→8 ms hole is preserved. A capture that lost records at random
   would smear the interval distribution; it would not produce an empty bin at 7 ms.
6. **No catch-up burst after a stall.** The interval immediately after a stall has median `4.00`
   (A), `4.50` (B), `5.03` (C), `4.97` (D) ms against an in-window median of `4.99`; zero stalls in A,
   B and D are followed by an interval under 3 ms, and exactly one in C. A host that had been
   accumulating data would flush it.

What check 6 does *not* rule out is a one-deep mailbox that is overwritten. That case is covered by
§7's position test rather than here, and §7 does not settle it either.

## 9. H5 — pressure and tilt interleave with position and consume slots: refuted

**FACT.** There is exactly one report type on `EP 0x83`: 12 bytes carrying status, X, Y, pressure and
both angle bytes, in every one of the 9 677 reports. There is no position-only frame, no
pressure-only frame, no auxiliary frame, and no report whose only change is a status bit (§4). The 286
pressure-only and 56 tilt-only pairs in A (408 and 11 in D) are ordinary reports at the nominal
cadence in which the pen was stationary and only the analog channel moved; they occupy the same slot
any other report would, and in C the counts are 0 pressure-only and 5 tilt-only. Pressure and angle
cost nothing extra.

## 10. Correlation and scatter

250 ms buckets, pen speed from a symmetric ±1-report difference that refuses to span a gap
(`mm/s` at 200 counts/mm; the 5080 LPI scale is an **INFERENCE** from the `MI_02` geometry, so every
speed scales linearly if that number is wrong).

| W | buckets | rate↔speed | rate↔\|accel\| | rate↔pressure | rate↔hover | stalls/bucket↔speed |
| --- | ---: | --- | --- | --- | --- | --- |
| A | 48 | r=−0.07 ρ=−0.06 | r=−0.16 ρ=−0.08 | r=0.07 | r=0.17 | r=0.10 |
| B | 48 | r=0.23 ρ=−0.01 | r=0.06 ρ=−0.07 | r=−0.81 | r=0.78 | r=−0.34 |
| C | 47 | r=−0.50 ρ=−0.55 | r=−0.75 ρ=−0.79 | r=−0.01 | r=−0.01 | **r=0.63** |
| D | 47 | r=−0.61 ρ=−0.69 | r=−0.63 ρ=−0.68 | r=0.67 | r=−0.61 | r=0.60 |

`r` is Pearson, `ρ` is Spearman over bucket ranks. B's pressure and hover correlations are not
physical: B is 99.5 % hover and its pressure field is 0 throughout, so both variables are near-constant
and the coefficients are noise on a few stragglers.

The scatter, window C, 250 ms buckets — rate against mean speed. Note the point at `(58 mm/s, 84 Hz)`
is one bucket containing the 119 ms stall, and the plume is *bounded above* at ~212 Hz everywhere:

```
rate 212 |.             :.. .         . .
         |               .    ..    .   .:      .
         |             .  .    .:    :..   .
         |               .    . . .     : .        . .
         |                      .          ..   . .
         |                            . :           .
         |
         |                                          .
         |                                   .
         |
         |
rate 84  |                            .
         +--------------------------------------------
          speed 58 .. 1017 mm/s
```

Three readings that the coefficients alone would hide:

- **The ceiling is flat.** No bucket exceeds 212 Hz, at any speed. Nothing in C reports *faster* than
  the stationary window; the whole distribution is a ceiling with a hole cut out of it.
- **Acceleration tracks the hole more strongly than speed** (`r = −0.75` vs `−0.50`), but acceleration
  and speed are not independent in a back-and-forth sweep and the 250 ms averaging makes both
  approximate. **NOT MEASURED:** which of the two the device actually responds to; that needs a bench
  that varies one and holds the other.
- **D reverses the pressure sign** (`r = +0.67`): in D the pen is tip-down when stationary, and the
  stalls happen in the hover segments between holds. Rate, pressure and hover are three labels on the
  same state change there.

## 11. Hypothesis table

| H | Claim | Verdict | Decisive number |
| --- | --- | --- | --- |
| H1 | The controller throttles under motion | **Refuted for the cadence; partially supported for stall rate** | Period `4.716 / 4.717 / 4.716 ms` at 0, 90, 605 mm/s; but stalls/s rises `0.17 → 15.2` and D contradicts a pure speed law |
| H2 | Out-of-range/idle frames displace data frames | **Refuted** | 1 `0xC0`, 0 idle in 9 677 reports; 79–82 % of 1 ms frames empty |
| H3 | Tracking is lost and re-acquired | **Refuted as stated** | Turn cosine medians 0.99–1.00 at stall boundaries; 53 of C's 69 long stalls advance less than 1.75 periods, i.e. no re-acquisition jump |
| H4 | Host-side capture artefact | **Refuted** | 0 alternation breaks, 2 URBs pending through every stall, identical device descriptors |
| H5 | Pressure/tilt interleave and consume slots | **Refuted** | One report type, every field in every report, 0 status-only pairs |

## 12. Is the 182 Hz window avoidable?

**FACT.** Not by the host, and not by the transport. The endpoint is idle four fifths of the time, the
host is waiting throughout each stall, and the capture is lossless. No host-side change (polling rate,
buffer depth, read cadence) can recover a report the device did not send.

**INFERENCE — and this is the answer to "why":** the loss is upstream of the endpoint, in the
acquisition path or the report path. The report period is `4.716 ms`, which is `91.0` bit-times of a
9-byte 8N1 frame at 19 200 baud to within 0.5 % (`91 × 52.08 µs = 4.739 ms`; the observed period
implies 19 296 baud). The repo already records a measured 91.0-bit-time cadence on the digitiser's
19 200-baud link (`XPD-RES-2026-12-06-campaign-w4-pacing`). If that identity holds — one USB report per
9-byte digitiser frame, with no buffering — then **a missing report is a missing frame**, and the
deficit is a property of the digitiser-to-MCU link, not of USB.

Two mechanisms produce a missing frame and this instrument cannot separate them:

- **The digitiser stops emitting.** The pen is in hover, moving; the acquisition fails for whole
  frames and nothing goes out. This is a sensing/tracking behaviour and **not** an avoidable software
  limitation. Its practical ceiling is mitigation (interpolation, prediction), never a rate increase.
- **The MCU drops a received frame** (receiver overrun, a full report buffer, a missed interrupt while
  it services USB). This *is* an implementation limitation and is avoidable in firmware.

What separates them, in ascending cost:

1. **Count frames on the 19 200-baud link in the same window.** If 9-byte frames keep arriving at
   212 Hz while USB reports stall, the MCU is dropping them and the fix is in reach. If the line goes
   idle in step with the stalls, the digitiser is not sending and the receiving firmware is innocent.
   This is the single experiment that settles the question, it needs no device write, and it is the
   one instrument this dossier is missing.
2. **A controlled bench:** pen held at a fixed height and moved at fixed speeds, 30 s per cell. That
   separates height from speed, which §5 shows the current four windows cannot do.
3. **A fast tip-down sweep.** If a 600 mm/s sweep with the nib down produces no stalls, the trigger is
   hover acquisition and the practical advice for `osu!` is "keep the nib down" rather than any host
   setting.

Until 1 or 2 exists, the correct statement is: **the 182 Hz window is an acquisition-side loss of whole
frames, measured, reproducible, and not attributable to the host or the wire.** Whether it is
avoidable is **NOT MEASURED**.

## 13. Not determined

- Whether the missing frames were never emitted, or emitted and dropped by the MCU (§12).
- What the stall trigger is: speed, acceleration, height, or a state the report stream does not carry.
  Speed explains C internally (`r = 0.63`) and fails across windows (D).
- Whether bytes 8–9 are tilt. They are not position; nothing here proves they are angle.
- Whether the coordinate is filtered, held or predicted during a stall (§7). The one-period advance is
  measured; its cause is not.
- Whether the pen-to-tablet link was wired or 2.4 GHz in each window (§1).
- Absolute latency, in either direction. The completion timestamp is quantised to the 1 ms frame
  (§1), so no sub-millisecond claim can be made from these files.
- Anything about other pens, other firmware revisions, or the Bluetooth and dongle paths.

## 14. Method notes

- Rate is `(n − 1) / (t_last − t_first)`. Counting `n / duration` instead changes C by `+0.15 Hz`
  and nothing else; the slot accounting is count-based and unaffected.
- "Duplicate" always means a bit-identical 12-byte payload. Field-wise comparison is reported
  separately in §4 so the two definitions cannot be confused.
- "Stall" is `dt > 6 ms`, the largest interval one nominal period plus 1 ms of grid jitter can
  produce. The prior pass used `dt > 12 ms`; both are reported in §3 and §7.
- Speed is a symmetric difference over ±1 report, refusing to span a gap; acceleration is the
  difference of two such speeds over ±1. Both are reported as approximations, not as physical truth.
- Every number was produced by `scripts/analysis/run.ts` from the four captures, and every raw claim
  it makes was cross-checked against `scripts/bench/usbpcapReader.ts` (an independent reader) before
  being written down.

## What this does not grant

Evidence, not permission. This dossier grants no `device-write`, no `artifact-intake`, no
`hardware-mod` and no `release`. It does not raise the report rate, does not establish a firmware
defect, and does not authorise a patch. Any rate or latency number it reports is `device-run` for
these four captures only, and an implementation still needs an accepted plan.
