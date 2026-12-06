---
id: XPD-RES-2026-12-06-p21-resample-algorithms
kind: research
title: "Firmware resampling is dominated by construction: interpolation cannot deliver the cadence it promises, extrapolation buys lag with overshoot at a wash, and the host already runs the same arithmetic at 1000 Hz on the same reports"
scope: [report-rate, resampling, latency, jitter, offline-analysis]
lifecycle: active
reviewed: 2026-12-06
date: 2026-12-06
baseline: "9c4619b"
evidence:
  - "offline: bun run scripts/resample/run.ts over artifacts/captures/p1-20261206T020502Z-usbpcap-win{A,B,C,D}.pcap"
  - "offline: scripts/resample/{series,algos,emitter,metrics,motion,synthetic,syntheticReport}.ts, 8 assertions in resample.test.ts"
  - "device: artifacts/manifests/XA-0f845c07784c-p1-a.md"
  - "device: artifacts/manifests/XA-3e8862e5299b-p1-b.md"
  - "device: artifacts/manifests/XA-283746d694ee-p1-c.md"
  - "device: artifacts/manifests/XA-d7dc6a04dd01-p1-d.md"
  - "static: specs/results/2026-12-06-p3-motion-degradation/README.md"
  - "static: specs/results/2026-12-06-p4-latency-decomposition/README.md"
  - "static: specs/results/2026-12-06-campaign-backlog/README.md §7 (Phase 3b, R1-R9)"
  - "owner: specs/benches/XB-01-report-rate.md (OTD 0.6.8.1 with HoverBridgeResampler at 1000 Hz on all four windows)"
---

# Firmware resampling is dominated by construction

Labels: **FACT** observed in a cited artifact; **INFERENCE** follows from facts plus a stated
assumption; **MODEL** produced by a synthetic trajectory with an exact ground truth;
**NOT MEASURED** the instrument cannot see it.

Reproduce every number below with one command:

```
bun run scripts/resample/run.ts
```

## 0. Answer

**FACT — the rule this whole branch lives under.** A resampled report is not an independent
physical sample. Every table here states the **information rate (212 Hz, measured)** next to the
**emission rate (the target, manufactured by choosing when to send)**. Nothing below claims a
measurement that was not made. The measured stream carries one physical sample per `4.716 ms` slot
in three of four windows and loses 14.1 % of its slots in the fourth; that is the entire
information budget, and resampling redistributes it.

**FACT — the best-performing algorithm at each target cadence.** "Best" is measured as mean
delivered-cursor error against an exact ground truth (§9), i.e. *where the cursor is versus where
the pen is*, which is the only metric that prices latency and accuracy together.

| target | information | best variant | mean cursor error | stock (report-and-hold) | delta |
| ---: | ---: | --- | ---: | ---: | ---: |
| 250 Hz | 212 Hz | bounded quadratic extrapolation | 2.524 mm at 1100 mm/s | 5.030 mm | **−2.51 mm** |
| 500 Hz | 212 Hz | bounded quadratic extrapolation | 1.268 mm at 1100 mm/s | 3.535 mm | **−2.27 mm** |
| 1000 Hz | 212 Hz | bounded quadratic extrapolation | 0.854 mm at 1100 mm/s | 3.213 mm | **−2.36 mm** |

(MODEL, `line 1100 mm/s`, window-B timing.) The winner is the same at every cadence and on every
trajectory tested: **bounded causal extrapolation, second order, with a 3 mm / one-period bound**.
Interpolation never wins at any cadence, any speed or any trajectory: it is `+0.008` to `+0.143 mm`
*worse* than stock in every row of §9.

**FACT — interpolation cannot deliver the cadence it promises.** Window C, `linear`/`catmullRom`/
`hermite`/`hybrid` at a 1000 Hz target: **182.0 reports/s emitted, 81.8 % of grid instants
superseded**. A bracketed value cannot exist before the report that closes its bracket lands, and
the firmware drains one record per USB frame, so a 1000 Hz interpolated stream is arithmetically
impossible. The emitted rate converges to the information rate from *below* and stops (§8).

**FACT — the crossover.** There is no speed at which bracketed interpolation beats stock; the
family's lag is entailed by the method, so the crossover is not a threshold, it is absent. For
causal extrapolation the crossover exists but is a **shape** exchange, not a threshold: at an
abrupt reversal it removes `v × 2.92 ms` of lag and adds a comparable overshoot.

| at a 4 ms-corner reversal | lag removed | overshoot added | verdict |
| --- | ---: | ---: | --- |
| 400 mm/s | 1.168 mm | 1.411 mm | net worse by 0.24 mm |
| 700 mm/s | 2.044 mm | 2.469 mm | net worse by 0.43 mm |
| 1000 mm/s | 2.921 mm | 2.750 mm | net better by 0.17 mm |

(MODEL, §6 and §9.) The crossovers we can actually defend are the *cadence* ceilings:

- **Bracketed family: 212 Hz.** Above the information rate the target adds nothing, and the 1000 Hz
  target delivers *fewer* reports (182.0/s) than a 212 Hz target does (173.0/s → 212.0/s for a plain
  hold). The honest ceiling is the information rate, which the device already meets.
- **Causal family: 1000 Hz**, because that is exactly one report per `bInterval = 1` frame, and
  because the residual lag after perfect prediction is half the dispatch grid — `v × 0.5 ms`, the
  floor of the whole branch (§11). Below that there is nothing left to win; the bus cannot go faster.

**FACT — stalls and steady motion have opposite answers.** Measured on real data (§10):

| | steady (window B) | across a stall (window C) |
| --- | ---: | ---: |
| stock (hold) | 0.428 mm | 4.974 mm |
| linear interpolation | 0.023 mm | 1.697 mm |
| quadratic extrapolation | 0.105 mm | 2.898 mm |

Interpolation recovers a real measurement **18×** better than stock in steady motion and **2.9×**
across a stall — it looks like a stall fix. It is not: across a stall, the delivered coordinate
advances **1.01 periods while 3.00 periods elapsed** (§5), so the chord the interpolator draws is
faithful to the *coordinate sequence* and wrong about the *pen path* by **8.54 mm at the median
stall run and 28.48 mm at p95**. You cannot interpolate information that was never sampled.

**Verdict: do not build it.** The one variant with a positive exchange rate is causal bounded
extrapolation, it is worth 0.10–2.36 mm of cursor error in smooth motion, it *loses* at hard
reversals, and the host already runs the same arithmetic on the same reports: the owner's
OpenTabletDriver profile has `HoverBridge.HoverBridgeResampler` at `1000.0 Hz`, and all four
captures were taken *below* it. Firmware would be a second implementation of a solved problem,
upstream, where it has strictly less information about host timing, for a `device-write` gate. The
one consumer that would benefit is a raw-HID reader that bypasses OTD entirely, and for that reader
the honest recommendation is a host-side predictor, not a firmware patch.

## 1. The scale, because the brief and the artifact disagree by 1.818×

**FACT.** The 12-byte `MI_02` report carries the coordinate **after** the port-4 router's
`floor(raw × 20/11)` multiply. So the integer on the wire is in the 5080 LPI / **200 counts/mm**
space, not the 110 counts/mm space, and a millimetre is `counts / 200` = `0.005 mm` per count.

Proof by arithmetic rather than by citation: window C reaches `X = 33078`. At 110 counts/mm that is
**300.7 mm** on a 203.2 mm panel — impossible. At 200 counts/mm it is **165.4 mm** — inside the
panel. Window B's maximum of 32776 gives 297.9 mm versus 163.9 mm; same verdict. The contradiction
ledger already resolved this in CL-20 ("any quantisation analysis built on 5080 LPI is off by
1.818×"); this dossier uses the wire scale and therefore cannot repeat that error.

The 110 counts/mm figure is still correct — **against native digitiser counts**, i.e. before the
multiply. `(c × 11/20) / 110 ≡ c / 200`, so both statements describe one scale. Every millimetre
below is `wire counts × 0.005`.

## 2. Instrument

**FACT.** `scripts/resample/` reads the four existing P1 captures through the repo's
`parsePcapUsbpcap` + `decodePenReport`, decodes `EP 0x83` pen reports, and fits its own nominal
period rather than importing the dossier's constant (`k = round(dt/b)`, `b = mean(dt/k)`, four
iterations). Zero device I/O, zero writes.

Two instrument families, and they answer different questions:

| family | truth | what it can price | grade |
| --- | --- | --- | --- |
| **leave-k-out on the real train** | a withheld **real device measurement** | reconstruction accuracy: can an estimator recover a sample it never saw | FACT |
| **controlled trajectory** | an exact analytic path | delivered-cursor error: where the cursor *is* at wall time `w` | MODEL |

The first family is the honest accuracy claim and needs no model. The second family is the honest
*aiming* claim and needs one. Neither is used to prop up the other.

**FACT — the leave-k-out design cannot leak.** The withheld report is removed from the train the
estimator sees, the query instant is the withheld report's own timestamp, and every exposed
neighbour is a real sample from elsewhere in the capture. `resample.test.ts` asserts both
properties, asserts that `hold`/`linear`/`catmullRom` pass through a real sample when queried at its
own time, and asserts that the emitter never exceeds one report per USB frame.

**FACT — the emitter models the real drain.** `EP 0x83` is `bInterval = 1`: one record per 1 ms
frame, because P4 §5 established the sender stages exactly one record per poll and no faster. The
emitter runs on that grid, keep-last, and drops superseded values. That is the only discipline that
does not grow a queue: at a 1000 Hz target, production is one grid value per millisecond and the
drain is one per millisecond, so a FIFO's depth never decays and its latency grows without bound.

**FACT — the emitter is verified against arithmetic that does not depend on it.** §11 predicts a
hold's cursor error as `v × mean latency` using only two independently measured quantities. Over
five speeds it reproduces the simulated error **to three decimal places** (0.175/0.175, 0.584/0.584,
1.168/1.168, 2.191/2.191, 3.213/3.213). That is what says the emission model is modelling the right
thing rather than a convenient one.

## 3. Timing and motion of the four captures

**FACT.** Reproduced here independently of P3, from the same four files.

| W | reports | period ms | missing slots | missing % | stall events | dt p50 / p95 / p99 ms | information Hz |
| --- | ---: | ---: | ---: | ---: | ---: | --- | ---: |
| A stationary | 2534 | 4.7154 | 14 | 0.55 | 2 | 4.99 / 6.01 / 6.01 | 210.91 |
| B slow sweep | 2531 | 4.7174 | 14 | 0.55 | 2 | 4.99 / 6.01 / 6.02 | 210.81 |
| C fast sweep | 2184 | 4.7184 | **359** | **14.12** | **181** | 5.00 / 10.00 / 20.00 | **182.01** |
| D step-and-hold | 2427 | 4.6728 | 141 | 5.49 | 49 | 4.99 / 6.01 / 10.01 | 202.25 |

| W | speed p50 / p95 / p99 mm/s | abs(accel) p50 / p95 / p99 mm/s² | reversals | still fraction |
| --- | --- | --- | ---: | ---: |
| A | 0 / 1 / 2 | 0 / 400 / 626 | 0.0 % | 100.0 % |
| B | 91 / 169 / 204 | 3754 / 11792 / 19055 | 0.0 % | 7.9 % |
| C | 629 / 1197 / 1572 | 44278 / 132554 / 206171 | 0.1 % | 1.1 % |
| D | 0 / 254 / 403 | 100 / 23250 / 57709 | 0.2 % | 62.8 % |

**FACT — the captures are a bad instrument for one of the required measurements.** Window C contains
**one** direction reversal and window D about five. Overshoot at a direction change therefore cannot
be measured on real data at all; §6 measures it on trajectories whose turning point is exact and says
so. Window D's `still fraction` of 62.8 % is why its p50 speed reads 0 mm/s.

## 4. Emission profile — what actually leaves the device

**FACT.** Every row carries information at 212 Hz. The emission rate is bought by choosing when to
send, not by measuring more often. Window B (steady), then the same table for window C, are in the
instrument output; the load-bearing rows:

| algo | target Hz | emitted/s | distinct positions/s | latency mean / p95 / max ms | interval p50 / p95 / p99 ms | superseded |
| --- | ---: | ---: | ---: | --- | --- | ---: |
| hold | 1000 | 1000.0 | 204.1 | 2.92 / 5.00 / 38.95 | 1.0 / 1.0 / 1.0 | 0.0 % |
| linear | 1000 | **210.8** | 205.6 | 1.00 / 1.00 / 1.00 | 5.0 / 6.0 / 6.0 | **78.9 %** |
| extrapQuad | 1000 | 1000.0 | 932.1 | 0.00 / 0.00 / 0.00 | 1.0 / 1.0 / 1.0 | 0.0 % |
| extrapQuad | 250 | 250.0 | 243.5 | 0.00 / 0.00 / 0.00 | 4.0 / 4.0 / 4.0 | 0.0 % |

Window C, the window with stalls:

| algo | target Hz | emitted/s | distinct/s | latency mean / p95 / max ms | interval p50 / p95 / p99 ms | superseded |
| --- | ---: | ---: | ---: | --- | --- | ---: |
| hold | 1000 | 1000.0 | 180.8 | 4.82 / 12.97 / 119.93 | 1.0 / 1.0 / 1.0 | 0.0 % |
| linear | 1000 | **182.0** | 181.6 | 1.00 / 1.00 / 1.00 | 5.0 / 10.0 / **20.0** | **81.8 %** |
| extrapQuad | 1000 | 1000.0 | 824.3 | 0.00 / 0.00 / 0.00 | 1.0 / 1.0 / 1.0 | 0.0 % |

Three readings that matter, and none of them is the one the marketing number would suggest:

1. **The bracketed family does not reach the target at any cadence.** 210.8/s at a 1000 Hz target
   in window B, 182.0/s in window C. The "1000 Hz interpolated stream" is a 182–211 Hz stream with a
   fabricated timestamp.
2. **Jitter is manufactured, not reduced.** A causal stream at 1000 Hz has a *perfectly regular*
   1.0 ms inter-report interval while the information behind it still arrives with 20.0 ms p99 gaps.
   A bracketed stream reproduces the source's stalls on the wire: 20.0 ms p99 interval. So the only
   thing a resampler does to jitter is decide whether to hide the stalls or expose them.
3. **The latency column is a claim, not a measurement.** A predictor reporting 0.00 ms latency is
   reporting that it describes *now* — it is a claim about the instant, not evidence that it is
   right. Its rightness is the error column in §9, which is why the two must be read together.

## 5. Can a window-C stall be reconstructed at all? No.

**FACT.** For every stall run of 3 or more slots in window C (77 runs), how many nominal periods
elapsed between the two reports that bracket it, and how many periods the delivered coordinate
actually advanced:

| quantity | p50 | p95 | max |
| --- | ---: | ---: | ---: |
| periods elapsed | 3.00 | 9.00 | 26.00 |
| periods the coordinate advanced | **1.01** | 7.28 | 11.83 |
| travel moved but never reported | **8.54 mm** | 28.48 mm | 85.11 mm |

This independently re-derives P3 §7's position-advance result (0.93–1.00 periods advanced across
stalls) on a different statistic, and it is the wall this whole branch runs into. During a stall the
coordinate advances about **one** period's worth of travel while three periods elapse. The pen moved
a median **8.54 mm** that the stream never recorded. An interpolator drawing a chord across that gap
produces a curve that is faithful to the coordinate sequence and wrong about the pen path by exactly
that deficit.

So the §10 numbers below must be read as *"how well does the estimator reproduce the coordinates the
device failed to send"*, not *"how well does it reproduce the pen"*. They are a lower bound on the
physical error, and the gap between the two is 8.54 mm at the median stall event.

## 6. Overshoot at a direction change — measured, on trajectories with an exact turning point

**MODEL.** The captures cannot answer this (§3), so this uses closed-form reversals: constant speed
`v`, linear deceleration through zero and back over a 4 ms corner, so `|a| = 2v / cornerMs`. Output is
how far past the exact turning point the cursor ever travelled in the direction it came from.

| trajectory | Hz | hold | linear | catmullRom | extrapQuad | extrapQuad, **no distance bound** |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 400 mm/s, 200k mm/s² | 250 | 0.000 | 0.000 | 0.000 | 1.038 | 1.038 |
| 400 mm/s, 200k mm/s² | 1000 | 0.000 | 0.000 | 0.000 | 1.411 | 1.411 |
| 700 mm/s, 350k mm/s² | 250 | 0.000 | 0.000 | 0.000 | 1.816 | 1.816 |
| 700 mm/s, 350k mm/s² | 1000 | 0.000 | 0.000 | 0.000 | 2.469 | 2.469 |
| 1000 mm/s, 500k mm/s² | 250 | 0.000 | 0.000 | 0.000 | 2.598 | 2.598 |
| 1000 mm/s, 500k mm/s² | 1000 | 0.000 | 0.000 | 0.000 | **2.750** | **3.534** |

**FACT (of the model).** Hold, linear and Catmull-Rom overshoot by exactly zero — they cannot, being
either lagging or bracketed. Only the predictor overshoots, and the 3 mm distance bound is
load-bearing above roughly 1000 mm/s: removing it turns 2.750 mm into 3.534 mm. Below that the
horizon and the accel cap bind first.

**FACT — the R4 direction-change gate is blind at exactly the sample where it is needed.** The gate
compares the step into the current report with the step before it, which is one slot of history:

| reversal | gate's turn cosine at the turning sample | one slot later |
| --- | ---: | ---: |
| 400 mm/s, 4 ms corner | **1.000** | −1.000 |
| 700 mm/s, 4 ms corner | **1.000** | −1.000 |
| 1000 mm/s, 4 ms corner | **1.000** | −1.000 |

At the turning sample the gate reads a *perfectly straight* line, every time, because neither of the
two steps it can see has turned yet. It closes one slot later — by which time the prediction that
mattered has already been emitted. `adaptive` therefore tracks `extrapQuad` to three decimals
everywhere, and is very slightly worse for the trouble (reversal 650 mm/s: 1.456 vs 1.414 mm mean
error at 250 Hz). **The gate as specified in R4 cannot be built to work; detecting a reversal from
the report stream costs at least one slot of latency, which is the whole budget.**

## 7. Behaviour with the pen still

**FACT.** Window A is a real 12 s stationary hold. The emitted step is how far the cursor jumps
between consecutive reports; at rest it should be zero and the quantisation floor is 0.005 mm.

| algo | target Hz | step p50 mm | p95 mm | p99 mm | max mm | steps > 0.02 mm |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| hold | 1000 | 0.0000 | 0.0000 | 0.0100 | 0.0934 | 0.0 % |
| linear | 1000 | 0.0000 | 0.0099 | 0.0111 | 0.0933 | 0.2 % |
| hermite | 1000 | 0.0000 | 0.0100 | 0.0112 | 0.0935 | 0.3 % |
| extrapQuad | 1000 | 0.0000 | 0.0028 | 0.0121 | 0.0958 | 0.2 % |
| extrapQuad | 250 | 0.0000 | 0.0127 | 0.0231 | 0.1037 | **1.7 %** |

**FACT — no variant is unstable at rest.** Nothing oscillates, nothing rings, nothing drifts: the
median emitted step is zero for every algorithm at every cadence. The worst case is a 250 Hz
predictor, whose p99 step is 0.023 mm and which manufactures a step above 0.02 mm on 1.7 % of frames
— 23 µm of cursor twitch on a still pen. That is below the noise floor of the device in window A
(p99 |ΔX| = 2 counts = 0.010 mm) plus one quantisation step, and it is not a disqualifier. **The
"predictors are noisy at rest" worry does not survive measurement here**, because the velocity a
predictor multiplies is zero when the pen is still.

## 8. The cadence ceiling

**FACT.** Window C, target cadence swept:

| target Hz | information Hz | hold emitted/s | linear emitted/s | linear superseded | extrapQuad emitted/s | extrapQuad distinct/s |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 212 | 212 | 212.0 | 173.0 | 18.4 % | 212.0 | 196.6 |
| 250 | 212 | 250.0 | 181.0 | 27.6 % | 250.0 | 226.9 |
| 300 | 212 | 300.0 | 181.7 | 39.5 % | 300.0 | 271.3 |
| 400 | 212 | 400.0 | 181.9 | 54.5 % | 400.0 | 355.6 |
| 500 | 212 | 500.0 | 181.8 | 63.6 % | 500.0 | 435.9 |
| 750 | 212 | 750.0 | 181.9 | 75.7 % | 750.0 | 657.3 |
| 1000 | 212 | 1000.0 | **182.0** | **81.8 %** | 1000.0 | 824.3 |

Two ceilings, and they are different in kind:

- **Bracketed: the information rate, 212 Hz.** The emitted rate is flat from 250 Hz upward. The target
  above 212 Hz is a budget nobody can spend, and 81.8 % of the work at a 1000 Hz target is thrown
  away after it has been computed.
- **Causal: 1000 Hz, and that is hard.** One record per `bInterval = 1` frame is the entire USB
  full-speed budget for this endpoint; there is no faster dispatch. Past 1000 Hz the target asks for
  two reports in one frame, which the transport will not do.

The marginal value of 250 → 1000 Hz for the winner, `line 1100 mm/s`: 2.524 → 0.854 mm, worth
**1.67 mm**. Of that, 250 → 500 Hz buys 1.26 mm and 500 → 1000 Hz buys 0.41 mm. Diminishing, but
real, and it is free in information terms because it costs only emissions.

## 9. Delivered-cursor error — the decisive table

**MODEL.** Sample instants are the measured inter-report intervals of window B; positions are
quantised to integer wire counts plus ±0.5 count of sensor noise. Truth is exact at every instant, so
this asks *where the cursor is at wall time `w`*, which is the only metric that prices latency and
accuracy together. `hold` is what the host receives today.

Excerpt, `extrapQuad` versus stock (full 51-row table in the instrument output):

| trajectory | Hz | stock mm | linear | catmullRom | extrapQuad | best delta |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| line 60 mm/s | 1000 | 0.175 | 0.183 | 0.183 | 0.015 | −0.160 |
| line 400 mm/s | 1000 | 1.168 | 1.219 | 1.220 | 0.074 | −1.094 |
| line 1100 mm/s | 1000 | 3.213 | 3.352 | 3.356 | 0.854 | −2.359 |
| accel 4000 mm/s² | 1000 | 2.625 | 2.732 | 2.736 | 0.468 | −2.158 |
| circle r=25 at 600 mm/s | 1000 | 1.751 | 1.826 | 1.828 | 0.180 | −1.570 |
| reversal 650 mm/s | 1000 | 1.943 | 2.024 | 2.027 | 0.525 | −1.419 |
| reversal 1000 mm/s, 4 ms corner | 1000 | 2.921 | 3.046 | 3.050 | 0.632 | −2.289 |
| step 18 mm / 120 ms | 1000 | 0.492 | 0.512 | 0.513 | 0.386 | −0.106 |
| stationary | any | 0.000 | 0.000 | 0.000 | 0.000 | 0.000 |

**FACT (of the model) — the three results that decide the branch.**

1. **Bounded quadratic extrapolation wins on all 51 rows, at all three cadences, on every
   trajectory.** Delta ranges from −0.105 mm to −2.506 mm.
2. **Interpolation loses on all 51 rows.** Every bracketed variant is worse than simply holding the
   newest report, by +0.008 mm at 60 mm/s and +0.143 mm at 1100 mm/s. This is structural, not an
   implementation artefact: a bracketed value describes an instant **earlier** than the report it
   replaced, so its lag error is larger before its accuracy advantage is counted at all. §4 shows the
   same thing from the emission side — the stream it manages to deliver is 182–211 Hz, not 1000 Hz.
3. **`adaptive` and `extrapQuad` are the same algorithm in practice**, because the gate never closes
   when it matters (§6).

## 10. Steady motion versus a stall

**FACT.** Window B steady probes (391) against window C probes that bracket a real gap of 2.5 or more
slots (300). Truth is the withheld real measurement in both columns.

| algo | B steady mean mm | B p95 | C across-stall mean mm | C p95 | C max |
| --- | ---: | ---: | ---: | ---: | ---: |
| hold | 0.428 | 0.770 | 4.974 | 9.151 | 70.815 |
| linear | **0.023** | 0.128 | 1.697 | 4.097 | 8.456 |
| catmullRom | 0.025 | 0.145 | 1.787 | 4.283 | 8.345 |
| hermite | 0.030 | 0.144 | **1.509** | 3.886 | 7.402 |
| extrapLinear | 0.095 | 0.205 | 2.868 | 6.693 | 70.815 |
| extrapQuad | 0.105 | 0.241 | 2.898 | 6.803 | 70.606 |

At k = 6 withheld slots (2160 events, the median window-C stall length):

| algo | mean mm | p50 | p95 | max |
| --- | ---: | ---: | ---: | ---: |
| hold | 3.328 | 3.119 | 6.172 | 70.815 |
| linear | 1.661 | 1.112 | 4.675 | 30.616 |
| hermite | **1.057** | 0.654 | **3.374** | 30.156 |
| extrapQuad | 1.249 | 0.739 | 3.725 | 70.606 |

**FACT — steady and stalled motion favour opposite families, and neither wins on stalls.**

- In **steady** motion, interpolation is the most accurate recovery: 0.023 mm against a real
  measurement, 18× better than stock. It is also the only family that cannot deliver it in time.
- **Across a stall**, interpolation degrades to 1.697 mm and extrapolation to 2.898 mm; both beat
  stock's 4.974 mm, but §5 shows the target being hit is a coordinate sequence that is itself 8.54 mm
  short of the pen at the median event. The apparent 2.9× improvement is an improvement in
  *plausibility of the missing reports*, not in *knowledge of where the pen went*.
- The extrapolation `max` column stays at 70.8 mm across stalls — the bound clamps the prediction but
  the *starting point* is up to 119 ms stale, so at the longest stall a predictor is 70 mm wrong.
  Nothing in the causal family degrades gracefully; it degrades to the bound.

## 11. The floor of the whole branch, as arithmetic

**FACT.** A hold displays a report of age `a`; at speed `v` its cursor error is exactly `v × a`. Using
only the independently measured mean hold latency at 1000 Hz (`2.921 ms`) and the trajectory speed:

| line speed mm/s | predicted v × latency | measured hold | measured extrapQuad |
| ---: | ---: | ---: | ---: |
| 60 | 0.175 | 0.175 | 0.015 |
| 200 | 0.584 | 0.584 | 0.039 |
| 400 | 1.168 | 1.168 | 0.074 |
| 750 | 2.191 | 2.191 | 0.218 |
| 1100 | 3.213 | 3.213 | 0.854 |

| term | value | source |
| --- | ---: | --- |
| error if the cursor froze on the newest report | `v × 2.92 ms` | measured hold latency |
| error with a *perfect* predictor at 1000 Hz | `v × 0.5 ms` | 1 ms dispatch grid |
| best possible improvement at 1100 mm/s | 2.66 mm | difference of the two |
| measured improvement at 1100 mm/s | 2.36 mm | §9, `extrapQuad` |

**INFERENCE.** The measured 2.36 mm is 89 % of the 2.66 mm ceiling. Bounded quadratic extrapolation is
already close to optimal for this architecture, and the remaining 0.30 mm is the prediction error
itself. That is the strongest possible statement in favour of the branch, and it is worth 2.4 mm of
cursor error at 1100 mm/s **in straight motion, which §6 shows is bought back at reversals.**

## 12. R8 — compute, memory, scheduling on the AT32F415

**INFERENCE (arithmetic on established facts).** The bound is not compute.

- A bounded quadratic extrapolation is about 40 single-precision multiply/adds across both axes
  including the gating tests. A Cortex-M4F at 72 MHz with the hardware FPU runs that in roughly
  **150 cycles ≈ 2.1 µs**, dominated by load/store rather than arithmetic.
- At 1000 reports/s that is **0.21 % of the CPU**. Even an unbounded Catmull-Rom (~300 cycles,
  4.2 µs) is under half a percent.
- State: three previous reports × 8 B + one 12 B staged record ≈ **36 B**. The rings are 100 deep ×
  13 B stride, already allocated.
- The synthesis has to run where the sender runs — `sub_8009F8C`, which today returns early when both
  rings are empty (P4 §1). Removing that early-return and staging a synthesised record is a change in
  **USB interrupt context at 1 kHz**, and 2 µs of an interrupt with a 1 ms budget is comfortable.

**FACT — R8 passes and it does not matter.** Compute was never the constraint; the wire frame, the
information rate and the entailed latency are. This is worth stating plainly because "could the MCU
afford it" is the question that makes the branch look viable, and it is the only question it passes
comfortably.

Note also that a synthesiser needs the drop-oldest discipline P4 §6.1 recommended, or the 100-deep
ring fills at 1000/s and never drains — the drain and the fill would be exactly equal.

## 13. R9 — the host already does this

**FACT.** `specs/benches/XB-01-report-rate.md` records the owner's live OpenTabletDriver `0.6.8.1`
profile: `XP-Pen Deco M`, `WinInkAbsoluteMode`, **`HoverBridge.HoverBridgeResampler` at `1000.0 Hz`**,
and states that all four P1 captures were taken with `USBPcapCMD.exe` on `EP 0x83` **directly below
OTD's filters**. The host is running a 1000 Hz resampler on this exact stream, and these captures are
what it is running it on.

**INFERENCE — and this is the argument that ends the branch.** A firmware resampler and a host
resampler consume **the same 212 Hz report train** and can therefore produce **the same set of
outputs**. There is no information advantage to being upstream: the firmware sees strictly less
about host timing, display refresh and application frame pacing, and nothing more about the pen. The
one thing firmware uniquely controls is *when the report is sent* — and §4 shows that lever is worth
exactly one thing, a regular dispatch grid, which is worth `v × 0.5 ms` and no more.

So the honest accounting is:

| | firmware resampler | host resampler (already present) |
| --- | --- | --- |
| input information | 212 Hz | 212 Hz |
| best achievable cursor error | `v × 0.5 ms` | `v × 0.5 ms` |
| cost | a `device-write` gate, ISR-context code, a second implementation to keep in sync | already built, already configured |
| reaches raw-HID consumers that bypass OTD | yes | no |

The last row is the **only** genuine advantage, and it is a narrow one. For that consumer the correct
recommendation is "implement the predictor in your reader", not "carry a firmware patch forever".

## 14. Per-item verdict, R1–R9

| ID | item | verdict | decisive number |
| --- | --- | --- | --- |
| R1 | Linear interpolation | **Rejected** | worse than stock on all 51 cursor-error rows (+0.008…+0.143 mm); 81.8 % of grid instants undeliverable at a 1000 Hz target |
| R2 | Cubic / Catmull-Rom / Hermite | **Rejected** | same as R1; more lookahead, no gain. `hermite` is the best bracketed recovery across stalls (1.509 mm) and still cannot be delivered in time |
| R3 | Bounded extrapolation, last 2–3 samples | **Best in class** | −0.10…−2.36 mm vs stock; the 3 mm bound is load-bearing above ~1000 mm/s (2.750 → 3.534 mm overshoot without it) |
| R4 | Adaptive prediction, gated on direction change | **Rejected as specified** | the gate reads turn cosine **1.000** at every turning sample and −1.000 one slot later; it is structurally blind where it matters |
| R5 | Hybrid interpolate-then-extrapolate | **Rejected** | it inherits the bracketed family's delivery ceiling (182.0/s at a 1000 Hz target) and its +0.139 mm penalty; identical to `linear` on every row |
| R6 | Missing-slot compensation for window C | **Rejected** | 8.54 mm of pen travel is absent at the median stall run; the coordinate advances 1.01 periods in 3.00, so the chord reconstructs the sequence and not the path |
| R7 | 250 / 500 / 1000 Hz | **Answered** | bracketed ceiling is the 212 Hz information rate; causal ceiling is 1000 Hz = one report per frame |
| R8 | Feasibility on AT32F415 | **Passes, and it is irrelevant** | ~2.1 µs per report, 0.21 % CPU, ~36 B RAM |
| R9 | Comparison against OTD-side resampling | **Decisive** | the host already runs `HoverBridgeResampler` at 1000 Hz on the same reports; the firmware has no informational advantage |

## 15. Not determined

- Whether a *better* predictor exists than bounded quadratic. Only first and second order, with one
  gate and one distance bound, were tested. A Kalman filter or a learned model might beat
  `v × 0.5 ms`; nothing here says it cannot.
- Whether converting lag into overshoot is subjectively better or worse for aiming. This instrument
  measures millimetres; it cannot measure whether a player prefers a cursor that is late or a cursor
  that flick-backs.
- What OTD's `HoverBridgeResampler` actually computes. The fact that it is configured and running at
  1000 Hz is recorded; its algorithm is **NOT MEASURED** here, and R9's conclusion rests on the
  information-theoretic argument (same input, same possible outputs), not on reading its source.
- Whether any of this transfers to a raw-HID consumer in practice. No such consumer was instrumented.
- Absolute latency. Every latency here is a difference of two timestamps on the same clock; P3 §1
  established that the capture cannot resolve sub-millisecond absolute timing.
- Whether the stall trigger is avoidable at all. That is P3's open question and this dossier does not
  move it: resampling cannot substitute for a sample, so the branch's ceiling is set by a problem it
  cannot touch.

## 16. Method notes

- Period is fitted per capture (`k = round(dt/b)`, `b = mean(dt/k)`, four iterations), never assumed.
  Fitted values 4.7154 / 4.7174 / 4.7184 / 4.6728 ms reproduce P3's 4.716 / 4.717 / 4.716 / 4.668.
- "Information rate" is `(n − 1) / (t_last − t_first)` over decoded pen reports. It is the only rate
  in this dossier that describes the device.
- "Emitted" is what a keep-last emitter on the `bInterval = 1` grid delivers. "Superseded" is grid
  instants that never got a frame. "Distinct positions" counts emitted reports whose coordinates
  differ from the previous one — an output-shape statistic, not an information statistic.
- Every bracketed estimator needs the report *after* the query instant. `NEEDS_BRACKET` in
  `metrics.ts` records that per algorithm, and the emitter enforces it by refusing to release a grid
  instant until its closing report has landed.
- `stallChord` reads the report that closes the gap it fills, so its fill is **retrodictive by
  construction** — the values only become computable when the stall ends. Its emission is therefore a
  hold's, and its accuracy is measured in the probe tables only.
- Window A's stationary test is a real 12 s hold, so the quantisation and sensor noise in it are the
  device's, not injected. No noise was added to any real capture.
- Synthetic trajectories use the measured window-B inter-report intervals as their sample instants,
  so the controlled tests inherit the real timing pathology rather than an idealised clock.

## What this does not grant

Evidence, not permission. This dossier grants no `device-write`, no `artifact-intake`, no
`hardware-mod` and no `release`. It does not raise the report rate, does not establish that a firmware
resampler would work on hardware, and does not authorise a patch. **Nothing here is a measurement of
a resampled stream from the device — no resampled stream has ever been produced by this device.** Every
resampled number is `offline` replay of real reports through code, or `MODEL` output from a synthetic
trajectory, and is labelled as such. Any implementation still needs an accepted plan, and on this
evidence the honest recommendation is to not write one.
