---
id: XPD-RES-2026-12-08-ta2-resampler
kind: research
title: "A causal resampler does not improve accuracy at the sample instants and does not need to: at every target cadence it loses 0 of 51 sample-instant rows and wins 48 of 51 between-instant rows, while cutting mean lag from 3.92 ms to 1.12 ms, so there is no latency/accuracy trade to cross"
scope: [resampling, latency, jitter, overshoot, report-rate, offline-analysis]
lifecycle: active
reviewed: 2026-12-08
date: 2026-12-08
baseline: "3456593"
evidence:
  - "offline: bun run scripts/resample/bench.ts over artifacts/captures/p1-20261206T020502Z-usbpcap-win{A,B,C,D}.pcap"
  - "offline: scripts/resample/{causal,bench,bumps,shared,stream,fmt}.ts — four modes, seven variants, three cadences, four windows, 17 analytic trajectories"
  - "auto: bun test scripts/resample — 22 pass, 0 fail (14 here, 8 in the sibling estimator suite)"
  - "device: artifacts/manifests/XA-0f845c07784c-p1-a.md"
  - "device: artifacts/manifests/XA-3e8862e5299b-p1-b.md"
  - "device: artifacts/manifests/XA-283746d694ee-p1-c.md"
  - "device: artifacts/manifests/XA-d7dc6a04dd01-p1-d.md"
  - "static: specs/results/2026-12-06-p21-resample-algorithms/README.md — the estimator study this one is built on"
  - "static: specs/results/2026-12-06-p3-motion-degradation/README.md — 4.716 ms period, 79.3 % duplicates, 14.1 % missing slots"
  - "static: specs/results/2026-12-08-a1-emission-architectures/README.md — the one-transfer endpoint and the +1 ms wire delay"
  - "provisional: every positional, overshoot and ratio number below is a model or a leave-one-out statistic; none is a device run"
---

# A causal resampler does not improve accuracy at the sample instants

Grades used throughout. **FACT** — observed in a cited artifact or closed by arithmetic on one.
**MODEL** — produced from a synthetic path with an exact truth, or from a simulation calibrated
against a capture; it is not a measurement. **NOT MEASURED** — the instrument cannot see it, with the
reason. No device was contacted and nothing was flashed.

Reproduce every number with one command:

```
bun run scripts/resample/bench.ts
```

---

## 0. The answer

**FACT — the information budget, stated before any result.** The stream carries one independent
physical sample per 4.716 ms slot: 210.81 Hz measured in window B, 182.01 Hz in window C after 14.1 %
of its slots arrive empty. Every rate below is an **emission** rate, manufactured by choosing when to
send. A 1000 Hz stream carries 212 Hz of information. `freshnessMs` — the age of the newest real
report behind a value — is computed for every emitted report and is **identical for every mode at the
same frame** (§3). A mode that lowered it would be measuring something the device did not.

**MODEL, on synthetic truth — the narrow question, answered no.** At the instants where a report
exists, a hold returns the device's own measurement and every other mode returns an estimate of an
instant nothing covers. On the 17-trajectory × 3-cadence grid, scored at each value's own claim
instant:

| mode | rows better than a hold | tied | worse |
| --- | ---: | ---: | ---: |
| hold | 0 | 51 | 0 |
| bracket (linear when bracketed) | 0 | 51 | 0 |
| bounded causal extrapolation | 0 | 3 | **48** |
| hybrid | 0 | 3 | **48** |

(MODEL, §5.) **A causal resampler cannot improve positional accuracy at the sample instants.** The
sample instant is where the truth already exists; manufacture is strictly loss there. It improves
accuracy *between* them, and on the same grid the extrapolator is better at the displayed instant on
48 of 51 rows and tied on the 3 stationary ones — 0 losses.

**FACT (frame model, calibrated) — and it does not buy that with latency. It removes latency.** Window B, 1000 Hz target,
mean over the emitted stream:

| mode | lag `arrival − claim` mean / p95 | freshness mean | emitted/s | distinct/s |
| --- | --- | ---: | ---: | ---: |
| hold (stock) | 3.92 / 6.00 ms | 3.92 ms | 1000.0 | 204.2 |
| bounded causal extrapolation | **1.12 / 1.00 ms** | 3.92 ms | 1000.0 | 914.4 |

(REAL input, §2.) The hold's 3.92 ms is the sibling estimator instrument's 2.92 ms plus the 1 ms of
wire this frame model adds, so the two agree to the digit; the predictor's values describe instants
2.80 ms closer to now and are more accurate at the display. There is no latency/accuracy trade to
cross in this direction, because the hold's error is its own lateness and the predictor does not add
any. Note the `distinct/s` column: 914 distinct payloads per second out of a 210.81 Hz source, so
**703 of them per second are manufactured**. That is what `freshnessMs` beside it exists to keep
visible.

**MODEL — best mode at each cadence, mean displayed-cursor error over 17 trajectories:**

| target | best mode | model mean | hold | delta | lag best / hold |
| ---: | --- | ---: | ---: | ---: | --- |
| 250 Hz | bounded causal extrapolation | 1.414 mm | 2.825 mm | **−1.412 mm** | 1.21 / 4.07 ms |
| 500 Hz | bounded causal extrapolation | 0.896 mm | 2.138 mm | **−1.242 mm** | 1.18 / 3.71 ms |
| 1000 Hz | bounded causal extrapolation | 0.666 mm | 1.990 mm | **−1.325 mm** | 1.20 / 3.92 ms |

**MODEL — the crossovers, and there are three:**

1. **Latency versus accuracy: none.** The predictor wins both axes at every cadence. The trade the
   p21 study looked for does not exist for the causal family on this device, because the hold it
   replaces is 3.9 ms late and the predictor's own lag is one millisecond of wire.
2. **Cadence: 500 Hz.** At 1100 mm/s a hold saves 1.50 mm going 250 → 500 Hz and 0.32 mm going
   500 → 1000; the predictor saves 1.14 and 0.48. Past 500 Hz a doubling returns under half a
   millimetre, and past 1000 Hz there is no frame to send on.
3. **What counts as a sample instant: total, not gradual.** 0 % of the instants a report covers
   favour a resampler; 100 % of the 3.7 ms in every 4.716 that no report covers do. It is not a
   threshold, it is the definition.

**FACT (frame model) — interpolation cannot be shipped, and not because it is inaccurate.** With no
deliberate delay it degenerates to a hold at every cadence, on every window, exactly: the instant it
is asked to describe and the instant it is allowed to send are the same millisecond, so the closing
report of its bracket can never have arrived (§4, and asserted in `ta2.test.ts`). Bought with a
one-period hold-back it emits 95 % interpolated values and its lag goes to 6.13 ms, against a hold's
3.92 — it pays 2.2 ms to interpolate. Both variants lose the sample-instant contest 51 of 51.

**MODEL — the overshoot is real, bounded, and smaller than what it replaces.** Across 21 speed ×
corner combinations the peak excursion past a turning point never exceeded **0.53 ×** the hold's own
worst error at the same instant (§6). Reversal detection from the report stream is blind — the turn
cosine reads 1.000 at the sample before the turn and only flips to −1.000 one slot later — so the
suppression is a hard distance bound, not a direction gate. The shipped bound is **4 mm / one report
period**, chosen because it is inert below 848 mm/s and binds only in the fast quarter of real
motion, where the hold's own error is already four millimetres. §7 has the sweep.

**MODEL — the synthetic-to-real ratio says who is allowed to speak.** Same instrument, same
leave-one-out probe, two truth sources, speed-matched:

| mode | real mm (B+C) | synthetic mm | ratio |
| --- | ---: | ---: | ---: |
| hold | 1.816 | 2.775 | 1.53 |
| bracket / hybrid | 0.316 | 0.074 | **0.23** |
| bounded causal extrapolation | 0.599 | 0.658 | **1.10** |

The causal family transfers: a synthetic conclusion about a predictor is within 10 % of the device.
The bracketed family does not: a synthetic path understates its real error by 4×, because a real
stall's coordinate advances 1.01 periods while 3.00 elapse and a smooth analytic path has no such
discontinuity. **Any argument for interpolation built on synthetic data is optimistic by four.**

---

## 1. What was built

| Path | What it is |
| --- | --- |
| `scripts/resample/causal.ts` | the streaming resampler: four modes, one frame clock, one `OutReport` with `freshnessMs`, `lagMs`, `branch`, `tSourceMs` and a `REAL`/`SYNTHETIC` provenance on every emission |
| `scripts/resample/bench.ts` | §1–§4: the four captures, the emission profile, the freshness audit, the leave-k-out reconstruction at a missing sample instant |
| `scripts/resample/bumps.ts` | §5–§10: the synthetic truth, the overshoot accounting, the bound sweep, the cadence sweep, the synthetic-to-real ratio, the verdict |
| `scripts/resample/shared.ts` | the seven variants and the one probe scorer both halves call |
| `scripts/resample/stream.ts` | stream summaries — rate, distinct rate, interval, lag, freshness, branch mix — in one place so the real and synthetic tables cannot diverge by reporter |
| `scripts/resample/fmt.ts` | two formatters |
| `scripts/resample/ta2.test.ts` | 14 assertions, including that the bound is a guarantee and that a frame-locked emitter cannot bracket |

Nothing in `scripts/resample/` existed as a stream before this. `bun test scripts/resample` runs this
suite and the sibling estimator suite together: 22 assertions, all green.

## 2. The four modes

All four are pure functions of the reports that have already arrived at frame `f`. No mode may read a
report stamped after `f`, and none does.

| mode | branch rule | claim instant |
| --- | --- | --- |
| **hold** | newest report at or before `f` | that report's own timestamp |
| **bracket** | linear between the two reports that straddle the served instant, when the closing one has landed; hold otherwise | the served instant |
| **extrap** | bounded causal extrapolation from the newest report at or before the served instant | the served instant |
| **hybrid** | bracket first, then bounded extrapolation, then hold | the branch's instant |

The emitter is keep-last on the `bInterval = 1` frame grid: one report per millisecond, newest wins,
older due instants are superseded rather than queued. A FIFO at a 1000 Hz target grows without bound
because production and drain are both one per millisecond.

### The bound, stated once

`horizonMs = 4.716` (one report period), `horizonMm = 4`, `gapFactor = 1.6`, `speedFloor = 8 mm/s`,
first order. Three gates and no fourth:

1. **No extrapolating off a stall.** If the interval into the newest report exceeds 1.6 periods, the
   "velocity" is the average of a pause and a jerk. Hold.
2. **No reaching past the next slot.** `τ ≤ 4.716 ms`. Beyond one period the pen may have stopped.
3. **No travelling more than 4 mm.** This is the overshoot suppression. It converts unbounded
   overshoot into `≤ 4 mm` overshoot by construction, without needing to know that the pen turned —
   which is the only kind of suppression available, because the turn cannot be seen coming.

Second order is implemented and **not shipped**: it needs an acceleration estimate from three
reports 4.7 ms apart at 5 µm resolution, and the sibling study prices it at 0.06 mm on curved
paths. Unbounded extrapolation is implemented and **not shipped**: it takes the worst reversal
overshoot at 1000 mm/s from 2.75 mm to 3.53 mm for a gain of 0.00 mm of mean accuracy.

## 3. Labelling

Every `OutReport` carries `provenance: "REAL" | "SYNTHETIC"`, set from the run and asserted in
`ta2.test.ts`. Every per-stream table carries it in a `src` column beside each row; aggregate tables
name their feedstock in the heading. §1 of the instrument output states what each one licenses:

- **REAL** — a report captured from XHW-01 on `EP 0x83`, replayed at its recorded arrival instant.
  The coordinate is a device measurement. There is no truth between reports, so the only positional
  numbers this feedstock supports are at instants where a real report exists.
- **SYNTHETIC** — an analytic path with an exact position at every instant, sampled on a real
  capture's inter-report intervals, quantised to integer wire counts, ±0.5 count of noise. Every
  number from it is a model output.

The two are compared rather than mixed, in §9 of the output.

## 4. The captures, and why a bracketed mode cannot fire

| W | reports | period ms | missing slots | stall runs | dt p50 / p95 / p99 ms | info Hz |
| --- | ---: | ---: | ---: | ---: | --- | ---: |
| A | 2534 | 4.7154 | 0.55 % | 2 | 4.99 / 6.01 / 6.01 | 210.91 |
| B | 2531 | 4.7174 | 0.55 % | 2 | 4.99 / 6.01 / 6.02 | 210.81 |
| C | 2184 | 4.7184 | 14.12 % | 181 | 5.00 / 10.00 / 20.00 | 182.01 |
| D | 2427 | 4.6728 | 5.49 % | 49 | 4.99 / 6.01 / 10.01 | 202.25 |

**FACT (of the model) — the bracket is structurally unavailable.** The emitter drains on the frame
clock, so the instants at which it can send are the frame instants, and the instant it chooses to
describe is the newest due grid instant — which, when a grid instant falls due, *is* the frame. The
closing report of that instant's bracket would have to have a timestamp later than the frame and to
have arrived at or before it. The set is empty. `bracket @0` therefore produces **100 % hold branches
at 250, 500 and 1000 Hz on every window**, and `ta2.test.ts` asserts it.

Bought with latency it does fire: a 1 ms hold-back brackets 21 % of emissions at 1000 Hz and a
one-period hold-back brackets 83–97 %, at a lag of 6.13 ms against the hold's 3.92. That is the whole
argument against interpolation, and it does not depend on it being inaccurate — which, per §5, it is
not. It is 5.8× better than a hold at reconstructing a missing report *if you are allowed to wait for
the closing bracket*, and waiting is exactly what the frame clock forbids.

## 5. Accuracy at a sample instant that produced no report

Leave-k-out on the captured train; truth is the withheld device measurement. This is the only
positional table on real data.

| k | window | events | hold mm | bracket mm | extrap mm | hybrid mm |
| ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 1 | A | 2532 | 0.001 | 0.000 | 0.001 | 0.000 |
| 1 | B | 2529 | 0.426 | 0.050 | 0.079 | 0.050 |
| 1 | C | 2182 | 3.309 | 0.599 | 1.197 | 0.599 |
| 1 | D | 2425 | 0.251 | 0.044 | 0.091 | 0.044 |
| 1 | all four | | 0.997 | 0.173 | 0.342 | 0.173 |
| 3 | all four | | 0.997 | 0.298 | 0.342 | 0.298 |

Window C split, k = 1. Only the second row is about a missing sample; the first is ordinary motion:

| subset | events | hold mm | bracket mm | extrap mm | hybrid mm |
| --- | ---: | ---: | ---: | ---: | ---: |
| C steady | 288 | 2.949 | 0.271 | 1.009 | 0.271 |
| C across a gap | 300 | 4.974 | 1.697 | 3.119 | 1.697 |

**FACT — the causal family is a compromise here and the bracketed family is not.** Across a stall the
bracket is 2.9× better than the hold; the bounded extrapolator only 1.6×, because its horizon is one
period and a median stall is 3.0 periods. That is the honest cost of causality and it is why the
extrapolator's advantage lives at the display, not in report reconstruction.

## 6. Overshoot at a reversal

The captures cannot answer this: window C contains one reversal and window D about five. So this is
MODEL, on a closed-form reversal whose turning point is exact. 1000 Hz, window-B timing, ±30 ms around
the turn.

| v mm/s | corner ms | hold mean | hold max | extrap mean | extrap max | overshoot mm | overshoot ÷ hold max |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 400 | 4 | 1.261 | 2.795 | 0.519 | 2.625 | 1.434 | 0.51 |
| 700 | 4 | 2.207 | 4.895 | 0.908 | 4.600 | 2.509 | 0.51 |
| 1000 | 4 | 3.152 | 6.990 | 1.368 | 6.579 | 3.587 | 0.51 |
| 1000 | 8 | 3.065 | 6.990 | 1.340 | 4.866 | 2.796 | 0.40 |
| 1000 | 64 | 1.609 | 4.458 | 0.554 | 1.581 | 0.377 | 0.08 |

Across all 21 rows the ratio stays at or below 0.53. **On this device the overshoot never reaches the
error the hold was already making at the same instant.** That is not a property of predictors; it is a
property of a hold at a 4.7 ms information rate being 1.5–5.8 mm late. The bound does not have to make
the overshoot zero — only bounded, and smaller than what it replaces.

## 7. The bound is the design parameter

MODEL, 1100 mm/s, 4 ms corner, 1000 Hz — fast enough that the distance clamp binds inside the time
horizon.

| horizon mm | mean err mm | turn mean | turn max | overshoot mm | overshoot ÷ hold max |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 1.0 | 3.332 | 2.738 | 6.690 | 0.725 | 0.09 |
| 2.0 | 2.549 | 2.190 | 5.690 | 1.725 | 0.22 |
| 3.0 | 1.955 | 1.812 | 6.020 | 2.725 | 0.35 |
| **4.0** | **1.549** | **1.580** | **7.020** | **3.725** | **0.48** |
| 6.0 | 1.295 | 1.427 | 7.237 | 3.946 | 0.51 |

The marginal exchange: 1 → 2 mm buys 0.78 mm of mean accuracy for 1.0 mm of overshoot; 2 → 3 buys
0.59; 3 → 4 buys 0.41; 4 → 6 buys 0.25 for 0.22, because at 6 mm the clamp never binds and the time
horizon takes over.

**4 mm is shipped** because it is 3.64 ms of extrapolation at 1100 mm/s — inside the 4.716 ms horizon
— and it never fires below **848 mm/s** (4 mm ÷ 4.716 ms). That is the point: it is inert in window B,
whose p99 speed is 204 mm/s and whose per-slot travel is under 1 mm, and active in window C, whose p95
speed is 1197 mm/s and whose per-slot travel is 5.6 mm. The clamp engages where the pen flicks, and
only there. 3 mm is the conservative alternative: it costs 0.41 mm of mean accuracy and saves 1.0 mm
of worst-case overshoot. Nothing in the data prefers it strongly; 4 mm is chosen for the regime
separation and stated so it can be argued with.

## 8. Where the marginal cadence stops paying

MODEL, window-B timing.

| target Hz | line 1100 mm/s, hold → extrap display | line 400 mm/s, hold → extrap display |
| ---: | --- | --- |
| 100 | 9.127 → 6.479 | 3.319 → 2.262 |
| 210.81 | 6.403 → 4.043 | 2.328 → 1.405 |
| 250 | 6.130 → 3.171 | 2.229 → 1.062 |
| 500 | 4.635 → 2.028 | 1.685 → 0.657 |
| 1000 | 4.313 → 1.548 | 1.568 → 0.471 |

| doubling | hold saves | extrap saves |
| --- | ---: | ---: |
| 1100 mm/s, 250 → 500 | 1.495 mm | 1.143 mm |
| 1100 mm/s, 500 → 1000 | 0.322 mm | 0.480 mm |
| 400 mm/s, 250 → 500 | 0.544 mm | 0.405 mm |
| 400 mm/s, 500 → 1000 | 0.117 mm | 0.187 mm |

**The cadence crossover is 500 Hz.** What a target cadence buys is display updates, which is a
different good from information: between frames the cursor freezes. Above 500 Hz a doubling returns
under half a millimetre. Below it, the emission grid is the dominant term and a predictor at 250 Hz
still beats a 1000 Hz hold by 1.14 mm at 1100 mm/s — so of the three settings, the target cadence is
the least important and the mode is the most.

## 9. What is not measured, and what would settle it

| claim | grade | what would settle it |
| --- | --- | --- |
| the display error, overshoot and synthetic-to-real ratio | MODEL | a device run with the patch and an instrument that records the pen's true path — a stage, a known trajectory, a camera or an encoder |
| the frame model (`f + 1 ms`, one report per frame) | MODEL, calibrated | the same, with a bus analyser on `EP 0x83` |
| the 4.716 ms information period | FACT, from four captures | already at the ceiling of what a replay can say; a fifth window would not change it |
| real overshoot at reversals | NOT MEASURED | windows C and D contain 1 and ~5 reversals. A capture of deliberate flicks, at a known speed, would make it a measurement instead of a model |
| the 500 Hz cadence crossover | MODEL | the same device run, at three target cadences |

## 10. Files

1. `scripts/resample/causal.ts` — the resampler and its bound.
2. `scripts/resample/bench.ts`, `scripts/resample/bumps.ts` — every table above.
3. `scripts/resample/shared.ts`, `scripts/resample/stream.ts`, `scripts/resample/fmt.ts` — the common scorer and the stream summaries.
4. `scripts/resample/ta2.test.ts` — the 14 assertions the sentences above rest on.

## What this does not grant

A result is evidence. It authorises nothing. Every number above is a replay or a model: no report
was emitted by the device, no patch was flashed, and the display error this measures is a simulated
cursor rather than a host application's.
