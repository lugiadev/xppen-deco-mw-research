---
id: XPD-RES-2026-12-06-p20-stall-gating
kind: research
title: "The window C holes are not on a clock: no 10 ms or 100 ms phase, no count gate, no drift — and the strongest predictor of a hole is the hole before it"
scope: [report-rate, report-loss, offline-analysis, usb]
lifecycle: active
reviewed: 2026-12-06
date: 2026-12-06
baseline: "2cec8fe"
evidence:
  - "offline: scripts/stalls/run.ts over artifacts/captures/p1-20261206T020502Z-usbpcap-win{A,B,C,D}.pcap"
  - "device: artifacts/manifests/XA-0f845c07784c-p1-a.md"
  - "device: artifacts/manifests/XA-3e8862e5299b-p1-b.md"
  - "device: artifacts/manifests/XA-283746d694ee-p1-c.md"
  - "device: artifacts/manifests/XA-d7dc6a04dd01-p1-d.md"
  - "static: specs/devices/XHW-01-deco-mw.md"
  - "static: specs/results/2026-12-06-p3-motion-degradation/README.md"
  - "static: specs/results/2026-12-06-p19-cl61-reconciliation/README.md"
  - "static: specs/results/2026-12-06-campaign-w4-pacing/README.md"
---

# The window C holes are not on a clock

Reproduce every number below with one command:

```
bun run scripts/stalls/run.ts artifacts/captures/p1-20261206T020502Z-usbpcap-win{A,B,C,D}.pcap
```

Labels: **FACT** observed in the cited artifact; **INFERENCE** follows from facts plus a stated
assumption; **NOT MEASURED** the instrument cannot see it. "Hole" is one contiguous run of empty
slots; "k" is the interval across it in nominal periods; "missing" is `k − 1`.

## 0. Answer

**FACT — not periodic on any firmware timescale.** The 181 holes of window C are not phase-locked to
10 ms (Rayleigh `R = 0.101, Z = 1.86, p = 0.156`) or to 100 ms (`R = 0.080, Z = 1.17, p = 0.311`),
and the slot-occupancy spectrum has no power at either period (shuffled-gap null `p = 0.652` at
10.6 ms, `p = 0.657` at 100.6 ms). No slot-ordinal residue class 2…64 beats chance after correction
(best `N = 37`, `p = 0.036`, Bonferroni `2.27`). One weak low-frequency envelope survives at
~250 ms (`p = 0.002`) but it is the pen's own motion, not a scheduler: it fails a whole-grid search
correction (`p = 0.299`), and the hole spectrum rank-correlates `0.569` with the pen-speed spectrum
over the same 48 periods. **The statistical negative agrees with the image:** the report builder has
one call site, no timer and no re-send path, so there is no scheduler in the report path to leave a
periodic signature (P19 §5).

**FACT — the best predictor of a hole is a hole.** Given `n` consecutive slots delivered since the
last hole, the probability the next slot is empty is `0.494 / 0.341 / 0.225 / 0.086 / 0.032` for
`n = 0 / 1 / 2 / 3 / 4–6`. That is a recovery over ~3 periods (14 ms), not a coin flip per frame and
not a steady hazard. No motion feature comes close: the best sample-level predictor, mean pen speed
over the preceding 200 ms, reaches AUC `0.660` inside C, and its paired control is not significant.

**FACT — motion gates the rate inside a window and fails to gate it across windows.** Per-second loss
tracks per-second median speed at `r = 0.632` inside C. Across windows it does not: window D hovers
at a median `83 mm/s` and loses at `18.30` holes per second of hover, window C at `616 mm/s` and
`17.64` — the same rate at a factor of seven in speed. Windows A and B, stationary or slow, lose at
`0.26` and `0.17` holes per second of hover. **NOT MEASURED** what state C and D share that A and B
lack.

**INFERENCE — not releasable by any host-side or transport change, and not a timer anybody can
move.** The loss is whole slots, it lands back on the same grid (closing-report residual against a
perfect slot grid: `−1.5 / −0.4 / −0.1 / +0.6 / +1.9` ms), it needs no clock change (the sub-ms
completion offset drifts smoothly `339 → 403 µs` over the capture and is `383 µs` both before and
after a hole), and it is not counted out by any modulus. What remains is a device state that
suppresses emission for 1–3 periods and clears.

## 1. What was recomputed, and the one accounting change that matters

The four P1 captures are the same files P3 used. Every P3 figure below was recomputed from the pcap,
not copied.

**FACT.** `scripts/stalls/core.ts` decodes EP 0x83 independently of `scripts/analysis/decode.ts`,
and assigns slot ordinals by **accumulating `round(dt / b)`** rather than by rounding absolute time
`(t − t0) / b`. This matters: the absolute-time assignment lets a 1 % error in the fitted period
swallow real gaps as the grid drifts across 2 500 slots. Under the accumulated assignment the
accounting is **invariant to the fitted period** — forcing `b = 4.668` or `b = 4.716` on window D
gives the identical 2 568 slots, 141 missing, 49 holes.

| W | reports | b ms | slots | missing | missing % | Hz | holes | slots in holes | k set |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| A stationary | 2 534 | 4.716 | 2 548 | 14 | 0.5 | 210.91 | 2 | 14 | 8 |
| B slow sweep | 2 531 | 4.717 | 2 545 | 14 | 0.6 | 210.81 | 2 | 14 | 8 |
| C fast hover | 2 185 | 4.716 | 2 544 | **359** | **14.1** | 182.09 | **181** | 359 | 2,3,4,5,6,7,8,9,14,25 |
| D step-and-hold | 2 427 | 4.668 | 2 568 | 141 | 5.5 | 202.25 | 49 | 141 | 2,3,8,9,10 |

P3's numbers are confirmed to the slot: 181 holes and 359 missing slots in C, and
2 / 2 / 181 / 49 holes with 14 / 14 / 359 / 141 missing slots in A / B / C / D; the same period in
A, B and C. The differences are `±1` slot in A and C, from the change of
assignment above, and P3's D period of 4.668 ms is reproduced but does not affect any count here.

**FACT — hole length.** `k = 2 → 109, 3 → 46, 4 → 6, 5 → 6, 6 → 2, 7 → 3, 8 → 5, 9 → 2, 14 → 1,
25 → 1`. 60 % of holes cost exactly one slot, 25 % cost two, 15 % cost three or more.

## 2. The hole train

**FACT.** 180 inter-hole intervals in C: min `8.5 ms`, p25 `21.7`, median `21.7`, mean `63.2`,
max `733.2`; CV `1.45`; lag-1 autocorrelation `0.144`; `68.9 %` of intervals below the mean. In
slots: `2 / 3 / 4.5 / 17.3 / 155` (min/p25/p50/p75/max). The mode is 2 slots: two holes separated by
a single delivered report, which is the tightest spacing the stream allows.

**FACT.** The process is bursty, not memoryless: `P(empty) = 0.141`, `P(empty | previous slot empty)
= 0.496`, `P(empty | previous slot delivered) = 0.083`. A Poisson process would make the first two
equal.

**FACT.** Holes rarely chain. 181 events form 119 runs; 77 of those runs are a single hole and the
longest run is 4. Two gap events are adjacent only when a single delivered report separates them. **INFERENCE:**
the device does not sit in a slower period for a stretch of samples — it misses whole slots and
immediately resumes the normal cadence. A period switch would produce long runs of `k = 2` intervals.

**FACT.** Non-stationary within C: holes per quarter `[11, 46, 71, 53]`. Window D's are almost all in
the first quarter `[36, 3, 2, 8]`. D's front-loading is a start-of-capture effect and is not present
in C.

## 3. Periodicity — the test the brief asked for, and it is negative

Three independent instruments, all on the reconstructed slot grid.

**Circular phase (Rayleigh).** Epoch-invariant, so a firmware timer whose origin is unknown is not a
problem.

| W | period | R | Z | p |
| --- | ---: | ---: | ---: | ---: |
| C | 10 ms | 0.101 | 1.86 | 0.156 |
| C | 100 ms | 0.080 | 1.17 | 0.311 |
| C | 250 ms | 0.183 | 6.07 | 0.0022 |
| C | 500 ms | 0.058 | 0.61 | 0.546 |
| C | 1000 ms | 0.135 | 3.32 | 0.036 |
| D | 10 ms | 0.278 | 3.80 | 0.022 |
| D | 100 ms | 0.063 | 0.20 | 0.824 |
| D | 500 ms | 0.383 | 7.20 | 0.0006 |

Eight periods × two windows is sixteen tests; the only nominal 10 ms hit (D) becomes `p = 0.35`
corrected, and D has 49 events. **The 10 ms and 100 ms firmware timers leave no phase signature.**

**Spectrum against a shuffled-gap null.** The null keeps the exact multiset of hole lengths and the
total loss but destroys their timing, so a surviving peak is timing structure and not the trivial
sparseness of a mostly-ones series.

| W | best peak | power | per-peak null p | whole-grid corrected p |
| --- | ---: | ---: | ---: | ---: |
| C | 247.9 ms (52.6 slots) | 1.929 | 0.005 | **0.299** |
| C | 487.6 ms (103.4 slots) | 1.870 | 0.015 | — |
| C | 10.56 ms | 0.022 | 0.652 | — |
| C | 100.6 ms | 0.115 | 0.657 | — |
| D | 431.3 ms (92.4 slots) | 1.358 | 0.005 | **0.154** |
| D | 10.45 ms | 0.031 | 0.065 | — |
| D | 99.6 ms | 0.195 | 0.398 | — |

The 248 ms and 488 ms peaks are harmonics of one envelope and are the same structure the 250 ms
Rayleigh sees. Once the search over 48 periods is paid for, **`p = 0.299`**: not a line in the
spectrum. The 10 ms and 100 ms bins are flat by both measures.

**Count gates.** Slot-ordinal residues `N = 2…64`: C best `N = 37, p = 0.036, max/expected 2.45×`,
Bonferroni `2.27`; D best `N = 57, p = 0.029`, Bonferroni `1.80`. **No periodic report budget, no
buffer length, no frame counter.**

**The envelope is the pen.** Over the same 48 periods, the rank correlation between the hole-spectrum
powers and the pen-speed-spectrum powers is `0.569`. The pen-speed spectrum's own top periods are
1 886, 198, 857, 1 685, 348 and 1 202 ms — the slow hand, not a clock. **FACT.**

## 4. What a hole follows — the strongest predictor in the data

**FACT.** Discrete-time hazard `P(hole | n consecutive slots delivered)`, window C:

| n | 0 | 1 | 2 | 3 | 4 | 5 | 6–11 | 12–15 | 16+ |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| P(hole) | 0.494 | 0.341 | 0.225 | 0.086 | 0.024 | 0.024 | 0.03–0.10 | 0.03–0.09 | 0.043 |
| holes/slots | 178/360 | 62/182 | 27/120 | 8/93 | 2/85 | 2/83 | — | — | 43/989 |

Window D reproduces the shape: `0.648 / 0.280 / 0.278 / 0.000 / … 0.009`.

`n = 0` here is dominated by hole continuation and is mechanical. The informative rows are `n = 1`
and `n = 2`: after a hole has closed there is a `34 %` chance the next slot is also empty and a `23 %`
chance the one after that is, against a `8 %` base for a delivered slot. By `n = 3` the hazard is
back to `0.086`, and from `n = 4` it sits between `0.016` and `0.104`, centred near `0.045`.

**INFERENCE.** The device enters a state that suppresses emission and clears within about three
report periods (14 ms). This is the shape of a re-acquire, not the shape of an independent per-frame
coin flip.

**Control for motion.** Splitting by the pen's speed at that slot (speed carried on the slot grid,
gap-spanning legs rejected):

| speed band | P(hole after 1 good slot) | n | P(hole after ≥3 good slots) | n |
| --- | ---: | ---: | ---: | ---: |
| slow third | 0.692 | 65 | 0.076 | 576 |
| middle third | 0.324 | 37 | 0.052 | 679 |
| fast third | 0.063 | 80 | 0.021 | 627 |

**FACT.** The bump is present in all three bands, so it is not simply "the pen was still moving".
**FACT.** Its size varies with speed — `9×` / `6×` / `3×` the same band's post-recovery rate in the
slow, middle and fast thirds — so motion modulates it strongly. **NOT MEASURED** which is cause: the
speed estimate next to a hole is carried from the last delivered report, so the band assignment there
is approximate.

**FACT — an early-delivered interval is not a precursor.** In C, `P(next interval is a hole)` is
`0.060` after a normal 3.2–6.4 ms interval and `0.028` after a short one (36 cases). In D it is the
reverse (`0.013` vs `0.044`, 114 cases). The short intervals P3 identified as early deliveries are
not the start of a dropout in either window.

## 5. What the pen was doing — pre-hole features

200 ms lookback, every interval labelled, no sample excluded (window C: 181 positives, 1 999
baseline, base rate 8.3 %). AUC is Mann-Whitney, `p` is a 1 000-draw label permutation.

| feature | hole median | baseline median | AUC | p |
| --- | ---: | ---: | ---: | ---: |
| mean speed mm/s | 786 | 707 | **0.660** | 0.001 |
| mean turn angle rad | 0.135 | 0.122 | 0.625 | 0.001 |
| mean abs accel mm/s² | 37 860 | 35 041 | 0.618 | 0.001 |
| mean abs jerk | 6.46e7 | 5.98e7 | 0.591 | 0.001 |
| distance from centre mm | 36.1 | 31.7 | 0.581 | 0.002 |
| distance from edge (0 = border) | 0.401 | 0.487 | 0.398 | 0.001 |
| tilt pair sum | 32.0 | 36.7 | 0.364 | 0.001 |
| pressure | 0 | 0 | 0.480 | 0.026 |
| **tilt span** | 21.0 | 22.0 | **0.496** | **0.852** |

**FACT.** Speed is the best of them and it is weak: AUC `0.660` means a randomly chosen hole beats a
randomly chosen baseline report on pre-speed two times in three. Nothing here separates the classes.

**Decile profile of speed** — the shape is a plateau, not a threshold:

| decile | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| hole % | 1.1 | 1.7 | 4.4 | 6.1 | 17.7 | 12.7 | 12.2 | 11.0 | 17.7 | 15.5 |
| base % | 10.8 | 10.8 | 10.5 | 10.4 | 9.3 | 9.8 | 9.8 | 9.9 | 9.3 | 9.5 |

Everything above the median is over-represented roughly equally. The gate is "moving", not
"moving faster than X".

**Paired control.** Each hole's 400 ms lookback against the 400 ms before it — same pen, same
capture, one lookback earlier. Sign test:

| feature | rises | falls | median delta | p |
| --- | ---: | ---: | ---: | ---: |
| distance from edge | 64 | 116 | −0.088 | 1.4e-4 |
| distance from centre mm | 112 | 68 | +4.55 | 1.4e-3 |
| mean speed mm/s | 106 | 74 | +16.6 | 0.021 |
| tilt pair sum | 76 | 104 | −1.32 | 0.044 |
| turn angle | 99 | 81 | +0.005 | 0.21 |
| acceleration | 92 | 88 | +267 | 0.82 |
| jerk | 89 | 91 | — | 0.94 |

**FACT.** Speed's paired delta is `+16.6 mm/s` on a median of `786` — two per cent. **The pen is not
accelerating into a hole.** Acceleration and jerk, which P3's bucketed correlation put ahead of
speed, are flat in the paired test. The only robust paired effects are positional (further from the
edge, further from the centre), and in C position is weakly a proxy for time.

**Clean-subset control**, for completeness: restricting the baseline to the 130 reports of 2 185 whose
200 ms lookback contains no hole gives speed AUC `0.986`. That number is not usable — with 181 holes
in 12 s there is almost no clean baseline left, so the 130 survivors are the pen's slowest moments by
construction. It is reported here so the two numbers cannot be confused.

## 6. Where

**FACT — C is clustered.** 181 onsets over 1 999 baseline samples in an 8 × 5 grid: `χ² = 98.5,
df = 15, p = 1.6e-13`. Cells hold between 0 and 24 onsets against 3 to 149 baseline samples; the
rate ratio varies `0.0 → 3.1×`.

**FACT — the clustering survives a time-matched null.** Relocating every onset to a random baseline
sample within ±60 ms of the real one and recomputing gives a null median `χ² = 31.8`; 300 draws,
`p = 0.003`, the floor. The same holds at ±40, ±100 and ±250 ms.

**FACT — the effect size is modest and partly speed.** The hotspot (x 24 000–31 000, y 3 000–13 000)
holds 20.8 % of baseline samples and 34 % of onsets: `1.65×`. The pen's speed in that zone is
`736 mm/s` against `669` elsewhere, and hole pre-speed there is `800` against `779`. **INFERENCE:** the
hotspot is largely the fast part of the panel, with a residual positional effect that this dataset
cannot separate from hand habit. Onsets also sit low in Y (median `8 385` against baseline `11 892`).

**FACT — D is not clustered** once time is controlled: `χ² = 9.6, df = 3, p = 0.022`, time-matched
null `p = 0.226`. D's apparent clustering is "the holes happen where the pen was during the first
quarter".

## 7. Pressure, tilt, hover

**FACT.** C is 2 152 hover, 32 tip, 1 out-of-range, with pressure zero in 2 153 of 2 185 reports. **A
pressure or hover-transition explanation cannot be tested in window C** — there is no pressure to
test. Its pressure and press-rate AUCs (`0.480`, `0.486`) are noise on a constant field.

**FACT.** D is 1 865 tip, 562 hover, and there pressure does predict: press-rate AUC `0.150`, mean
pressure `0.246`, hover fraction `0.770`. That is the contact-to-hover transition, and P3 already
showed D's holes sit in the hover between holds.

**FACT — the state that matters is hover, not pressure.** Holes whose bracketing reports are both
hover, and the same per second of that state:

| W | hover s | hover→hover holes | holes/s hover | tip s | tip→tip holes | holes/s tip |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| A | 7.62 | 2 | 0.26 | 4.33 | 0 | 0.00 |
| B | 11.88 | 2 | 0.17 | 0.06 | 0 | 0.00 |
| C | 10.15 | 179 | **17.64** | 0.15 | 1 | 6.63 |
| D | 2.62 | 48 | **18.30** | 8.71 | 1 | 0.11 |

Two holes in 9 677 reports start and end with the nib down, across 13.2 s of tip-down contact:
`0.15/s`. Hover is `7.2/s` pooled. **INFERENCE, and the only immediately actionable finding in this
dossier:** with the nib down the loss is effectively absent in this dataset.

**FACT — tilt is not a trigger.** C's tilt fields span `−12…41` and `−18…59` and the hole distribution
is shifted *down* (median `32` against `36.7`), not toward an extreme. Tilt span is the one feature
that is exactly at chance (`p = 0.852`).

## 8. Mechanism screen

One row per candidate the brief named, plus the ones this pass adds.

| candidate | test | result |
| --- | --- | --- |
| 10 ms firmware timer collision | Rayleigh at 10 ms; spectrum at 10.6 ms | **refuted.** C `p = 0.156`; spectrum null `p = 0.652`; and no timer exists in the report path at all (P19 §5) |
| 100 ms firmware timer collision | Rayleigh at 100 ms; spectrum at 100.6 ms | **refuted.** C `p = 0.311`; spectrum null `p = 0.657` |
| other periodic panel activity | 48-period spectrum, whole-grid correction | **refuted.** corrected `p = 0.299`; the surviving 248/488 ms envelope is the pen (rank `r = 0.569`) |
| report-budget / buffer-length gate | slot-ordinal residues N = 2…64 | **refuted.** Bonferroni 2.27 (C), 1.80 (D) |
| panel frequency hop | closing-report residual against a perfect slot grid; period fit per window | **refuted at >1 ms.** Residual `−1.5…+1.9 ms`, median `−0.1`, no trend; period identical in A/B/C |
| pen coil / battery re-tune | sub-ms completion offset continuity | **not supported.** Offset drifts smoothly `339→403 µs`; `383 µs` median both before and after a hole |
| host polling gap | was a read pending at each onset; closing-completion latency | **refuted.** 181/181 of C's holes, 49/49 of D's, had a request in flight before onset; median closing latency `18 ms` |
| host/RTX thread starvation | same, plus P3 §8's six checks | **refuted.** A starved host stops re-arming; it never did |
| MCU report-buffer overflow | wire duty at the run baud | **refuted.** USART2 runs 115200 8N1 (P19 §2), so 10 bytes at 210.8/s is 18.3 % of the wire; the parser gates on a byte count, with no timer and no retry (P19 §4.1, §5) |
| parser resync after a bad header byte | parser structure (P19 §4.1) | **possible, untested.** `sub_800990C` flushes when `buf[0]` is not a header, so one corrupted character costs exactly one report — the 1-slot signature 60 % of these holes show |
| MCU flash write or other long blocking op | hole-length distribution and timing | **not supported.** 60 % of holes cost one slot (4.7 ms), and 181 blocking operations in 12 s is not a flash-write pattern. The only two long holes are 14 and 25 slots (66 and 119 ms); flash duration is not measured here |
| device state with recovery | hazard as a function of run of delivered slots | **supported.** 0.34 → 0.23 → 0.09 → ~0.04 over three periods, in all three speed bands |

## 9. Is it releasable?

The question was "if the stalls are gated by something releasable, that is worth more than any rate
increase". The answer this instrument gives, and its limit:

**FACT — not by the host, not by the wire, not by a timer.** Every hole had a read pending
throughout; the endpoint is idle four fifths of the time (`XPD-RES-2026-12-06-p3-motion-degradation`
§6); the loss is whole slots that land back on the same grid; and no 10 ms, 100 ms or count-based gate
exists. There is no setting to change.

**INFERENCE — the gate is a device state with a ~14 ms recovery.** The hazard curve is the shape of
a lock or acquisition loop that fails and re-locks, not a per-frame loss. P19 constrains the remaining
space hard: one host report per 10-byte parse, byte-gated, header-checked, no timer, no retry, no
re-send, and the port at 115200 leaves 82 % of the wire idle. That leaves two mechanisms, and this
instrument still cannot separate them:

- **The panel stops sending.** Hover is the weakly coupled state, motion is the trigger, and the train
  resumes on the original cadence with a coordinate that advanced one period. That is an acquisition
  failure, not an implementation defect.
- **A character is lost on the USART and the parser resyncs.** `sub_800990C` flushes when `buf[0]` is
  not a header, so one corrupted character costs exactly one report — the 1-slot hole that 60 % of
  these are. Any such explanation now has to explain the hazard shape as well: the error rate would
  have to stay elevated for ~14 ms after each loss.

**FACT — the one measurement still missing has changed shape since P3.** It is no longer "count 9-byte
frames at 19 200 baud"; the run port is 115200 and the frame is 10 bytes (P19). The decisive trace is
USART2 RX with the ASIC reset line, across one hover, which P19 §7 already specifies and which is a
device-contact instrument outside this dossier's scope. Add one question to it: **do the ten bytes
arrive during a hole?** If they do, the panel sent the frame and the MCU lost it — releasable in
firmware. If the line goes idle in step with the holes, the panel did not send it — not releasable by
any host or firmware setting this repo can reach.

**INFERENCE — the practical answer today is behavioural, not a patch.** 2 holes in 9 677 reports had
the nib down at both ends. Whatever the mechanism, keeping the pen in contact makes it rare.

## 10. Not determined

- Whether the missing reports were never sent by the panel or sent and lost at the MCU (§9).
- What state C and D share that A and B do not. Speed is excluded. Hover alone is not enough: A is
  7.6 s of hover at 0 mm/s with two holes; D is 2.6 s of hover at 83 mm/s with forty-eight.
- Whether the positional paired effect (further from edge, further from centre) is physical or a
  proxy for time.
- Whether the hotspot is geometry or habit; the time-matched null controls the moment, not the hand.
- What the coordinate does during a hole. The closing report advanced one nominal period in 76 % of
  C's holes and 63 % of D's, and the full `k` periods in 7 % and 6 % — this instrument reports the
  ratio, not its cause.
- Absolute latency in either direction; completion timestamps are quantised to the 1 ms USB frame.
- Anything about other pens, other firmware revisions, or the wireless paths.

## 11. Method notes

- A hole is `round(dt / b) ≥ 2`, not `dt > 6 ms`. On a 1 ms delivery grid with a drifting sub-ms
  offset a one-period interval lands anywhere in 3–6.1 ms, so a millisecond threshold misfires at the
  seam. This is not a matter of taste: a `dt > 6 ms` threshold reported 352 events in C summing to
  518 missing slots, against a measured total of 359 — an impossible account. The slot definition
  gives 181 / 359, matching P3.
- Slot ordinals accumulate `round(dt / b)`; they are never assigned from absolute time (§1).
- Window C's 2 185 reports include the single out-of-range `0xC0` frame; one hole is bracketed by it
  (`oor → hover`). Counting it changes no total.
- `k` is the ordinal difference; `missing = k − 1`. With the accumulated assignment `Σ(k − 1)` over
  holes equals `slots − reports` exactly in all four windows.
- The spectrum null shuffles the hole-length multiset into random non-overlapping positions, keeping
  total loss and run-length distribution and destroying only timing. 200 draws per window; the
  whole-grid correction compares the observed maximum with each shuffle's own maximum.
- AUC p-values are 1 000-draw label permutations, two-sided on `|AUC − 0.5|`.
- Rayleigh is epoch-invariant, so an unknown timer origin does not need to be estimated.
- χ² p-values use a Wilson-Hilferty normal approximation (checked against `χ²(3.84, 1) = 0.047`).
- Speed is a symmetric ±1-report difference at 200 counts/mm (the 5080 LPI scale is an INFERENCE from
  the `MI_02` geometry, so every mm/s figure scales linearly if that is wrong). Legs spanning a hole
  are rejected, and the speed used to band the hazard table is carried from the last delivered slot.
- The post-hole advance ratio is undefined when the six nearest normal neighbour steps have a median
  at or below 2 counts (stationary pen). That excludes both of window A's holes, which is why A has
  `n = 0` in that table rather than a ratio.

## Files

1. `01-stall-inventory.md` — every hole in every window, with the report before and after it.

## What this does not grant

Evidence, not permission. This dossier grants no `device-write`, no `artifact-intake`, no
`hardware-mod` and no `release`. It does not establish a firmware defect, does not raise the report
rate, and does not authorise a patch. Every number in it is `offline` evidence from the four P1
captures named in the front matter, replaying captured bytes with no device in the loop. A result is
not a plan; implementation runs from an accepted plan.
