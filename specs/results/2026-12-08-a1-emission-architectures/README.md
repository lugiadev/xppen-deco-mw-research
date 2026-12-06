---
id: XPD-RES-2026-12-08-a1-emission-architectures
kind: research
title: "Six USB report-emission architectures for the Deco MW firmware, implemented and benchmarked against stock: bounded prediction is freshest and wins the typical positional error, interpolation loses on both, and the two free bytes turn the whole trade into something measurable"
scope: [firmware, usb, report-rate, latency, resampling, emulation]
lifecycle: active
reviewed: 2026-12-08
date: 2026-12-08
baseline: 03a7f2c
evidence:
  - "offline: four P1 USBPcap windows, 9 677 frames replayed at their captured arrival instants (scripts/emit/streams.ts)"
  - "offline: scripts/emit/bench.ts — twelve inputs × ten architectures, every rate and age below"
  - "offline: scripts/emit/parity.test.ts — 61 comparisons, reference C vs model, byte for byte"
  - "static: scripts/emit/reference/*.c compiled gcc 15.2.0, -Wall -Wextra -Wconversion -Wsign-conversion clean"
  - "static: specs/results/2026-12-06-campaign-w5-reportpath — class slot +0x1C call path, IRQ 67"
  - "static: specs/devices/XHW-01-deco-mw.md — 203.2 × 127.0 mm, 5080 LPI = 200 units/mm"
  - "provisional: latency, jitter, positional error, overshoot and cycles are model outputs; no device was in the loop"
---

# Six USB report-emission architectures for the Deco MW firmware

Grades throughout: **verified** (read from a captured artifact or the image), **inference** (arithmetic
on verified quantities), **not measured** (a model output, named where it appears).

---

## 0. Summary

Five emission architectures were written for the AT32F415 as integer C with no FPU, mirrored
bit-for-bit in TypeScript, and run against the four captured windows and eight analytic trajectories
whose true position is known at every instant. Stock is the baseline in every table.

- **Freshness is minimised by D (bounded causal prediction) and by E (hybrid) at a declared age of
  0.00 ms**, against stock's 1.49 ms. Every other architecture is worse than stock: B at 3.44 ms and
  C at 4.83 ms. Holding a frame is not the same as being fresh; it is the same data, later.
- **Positional error is minimised by D** at 0.110 mm mean at the wire instant, against stock's
  0.561 mm, with E within 3 % of it. C, the interpolation architecture the brief asked to measure,
  is worse than stock on both freshness and mean error — its one-frame delay is not free and its
  accuracy gain lands on an instant that is already a frame old.
- **D and E beat stock on both axes on 6 of 8 trajectories, measured at p50.** They lose the 2 where
  the motion contains a discontinuity (a step, or a hard stop), and they lose every p95 contest that
  contains a reversal: a predictor's overshoot past a turning point is bounded by its clamp, and
  stock's overshoot is zero because stock never emits a position it did not measure.
- **The clamp is the design parameter, and the sweep is the design chart**: bound = 4 mm gives
  0.110 mm mean error with a 4.00 mm worst-case overshoot (D), or 0.113 mm with 3.26 mm (E). There is
  no bound that is small enough to make a reversal safe and large enough to cancel the lag at speed.
- **Turn detection is late by exactly one frame and blind to stops.** On a triangle wave, 22 apexes,
  22 detections, **0 before the apex**, lateness p50 4.87 ms (min 2.21, max 8.45). On a step-and-hold
  and on a hard flick: 9 and 1 apexes, **0 detections** — a stop is not a direction reversal and the
  dot-product test cannot see it.
- **F costs nothing and pays for everything.** Two bytes, a shift, a mask, two stores, 0 extra RAM.
  It makes a held report say it is a repeat: B+F emits 993 reports/s carrying **210 distinct
  instants/s**, which is the whole information content of that architecture made legible.

---

## 1. What was built

| Path | What it is |
| --- | --- |
| `scripts/emit/reference/emit.{c,h}`, `aStock.c` … `eHybrid.c` | the firmware implementation: integer only, no libc, no FPU, no allocation |
| `scripts/emit/reference/host.c` | host harness that feeds frames on the same 1 ms schedule the model uses |
| `scripts/emit/arch/*.ts` | the five architectures and the F wrapper, mirroring the C statement for statement |
| `scripts/emit/usb.ts` | one transfer descriptor, 1 ms poll grid, the shared +1 ms wire delay |
| `scripts/emit/truth.ts` | eight analytic trajectories, sampled by a modelled digitiser |
| `scripts/emit/metrics.ts` | the six quantities, kept apart |
| `scripts/emit/bench.ts` | the harness and every table in this document |
| `scripts/emit/arch.test.ts`, `parity.test.ts` | 72 assertions, including byte-for-byte C/TS parity |

`bun scripts/emit/bench.ts` regenerates every number here. `bun test scripts/emit` proves the model
and the firmware code agree on all twelve bytes of every report, for every architecture, over six
inputs including two real captures. A divergence is a defect in the model, and the test fails on it.

Every file named above is a working-tree addition: `03a7f2c` does not contain `scripts/emit/`. A
concurrent session committed a different tree at those paths during this work; the versions this
document describes are the ones on disk, and `bun test scripts/emit` is what distinguishes them.

Two rows of every table are worth knowing about before reading them:

- every architecture carries **the same +1 ms wire delay** — a report accepted at slot *s* completes
  at *s + 1 ms*. Stock pays it too. It cancels between architectures exactly, and it does not cancel
  absolutely: the ages below are 1 ms larger than the firmware-to-wire age.
- the real-stream ages carry a further **+0.86 ms constant** from the capture's sub-frame phase
  (USBPcap stamps at URB completion, which clusters near a fixed offset inside the 1 ms frame). That
  constant also cancels between architectures. The `Δlat vs A` column is the one to read.

---

## 2. Instruments and their limits

| Instrument | Establishes | Limit, stated |
| --- | --- | --- |
| `scripts/emit/capture.ts` | the four windows' payloads and host completion instants, 12 bytes each | USBPcap stamps below HidUsb, above the host stack; a completion is not a scan |
| `scripts/emit/usb.ts` | the 1 ms grid, the one-transfer endpoint, the busy gate's disappearance | assumes the emitter is re-armed from completion; stock is modelled that way too |
| `scripts/emit/truth.ts` | position at any instant, for the eight trajectories | synthetic. It is a source, not a claim about the digitiser's partner chip |
| `scripts/emit/reference/` | the actual decision logic, compiled | host build. Instruction counts are host x86-64, not Thumb-2 |
| `bun test scripts/emit` | model/C equivalence | equivalence, not correctness. Both can be wrong together |
| `scripts/sim/stats.ts` | quantiles, used unchanged on model output and on captures | one instrument, two feedstocks |

---

## 3. Six quantities that are not one quantity

These are separated everywhere in the code and must stay separated in any reading of it.

| Quantity | What it is | Value here | Class |
| --- | --- | --- | --- |
| physical acquisition rate | independent samples the digitiser takes per second | **unknown.** Bounded above by the frame rate; bounded below by the distinct-payload rate (205.5/s, window B) | not measured |
| UART frame rate | complete 10-byte frames arriving on USART2 | 211.9/s mean, 4.74 ms gap; wire 18.3 % of 115 200 bit/s | verified |
| distinct payload rate | reports whose 10 stock-format bytes differ from the previous one | 181.0–204.8/s in motion; 40.5/s stationary | verified |
| USB emission rate | transfers that left EP 0x83 | 181–211/s stock; 966–1000/s under B–E | verified (stock) / model (others) |
| data-freshness age | at the wire, how old the instant the payload describes is | 1.49–4.83 ms declared, by architecture | model |
| positional accuracy | distance from truth, at the wire instant and at the declared instant | 0.110–1.720 mm at p50, by architecture | model, synthetic truth only |

The stock link is 18.3 % utilised and the endpoint is 18 % occupied. **The wire is not the
constraint and neither is the bus**: 1000 reports/s of 12 bytes is 1.5 % of a full-speed USB frame's
capacity including protocol overhead. The constraint is that the emitter only answers when a frame
happens to arrive, and the endpoint NAKs the other 789 polls per second.

A consequence that matters for every table: **an architecture can raise the emission rate to 1000/s
while adding zero samples.** The `dist10/s` and `% synth` columns exist to make that impossible to
miss. C manufactures 851 distinct payloads/s from a 210/s source; D manufactures 954; neither is a
sample rate and neither is reported as one.

---

## 4. The architectures, and why C costs a frame

All five share one 3-deep sample history so that the RAM delta is the estimator's, not the buffer's.
All are fed frames at their arrival instant and asked for a report once per USB frame.

**A — stock.** One report per frame, latched from the parse path, sent at the next free endpoint
slot. Between frames the endpoint is unarmed. Emission rate equals frame rate by construction; the
age at the wire is the wait for the next slot plus the transfer.

**B — newest-sample hold.** Re-armed from the completion interrupt, so every free slot is used and
the payload is a verbatim copy of the newest frame. 993 reports/s, the same 40.6 distinct payloads/s
as stock on a stationary pen. **This is the architecture that looks like an upgrade and is not one:**
it moves the sawtooth of sample age from `[0, gap)` at the source to `[0, gap)` at the wire, raising
the mean age from 1.72 to 3.71 ms while adding no information.

**C — bracketed interpolation.** A value at instant *t* requires a frame on both sides of *t*, so a
report that describes the present cannot be built until the next frame lands. Any C that refuses to
lie about its sample time therefore emits at a fixed delay of one measured gap. **The added latency
is one full frame interval, ~4.7 ms, not half of one** — the measured `Δlat vs A` is +3.00 to +3.46 ms
because stock itself already carries ~1.5 ms. Its accuracy gain is real and lands on the wrong
instant: `err@claim p50` is 0.002–0.034 mm (the chord of a smooth path is very close to the path)
while `err@wire p50` is 2.475–3.795 mm, the worst of any architecture in the sweep.

**D — bounded causal prediction.** `s + v·(T − t_s)`, first-order, integer, with the per-axis
correction hard-clamped to ±B. The clamp is the safety mechanism: it bounds the error without needing
to know a turn is happening. A dot-product turn gate is also implemented and is measured in §8; it
fires one frame after the apex, which is the earliest any causal estimator can know.

**E — hybrid.** Predict while the correction has headroom; hold when it saturates or the velocity
estimate is inconsistent; retro-fill a hole once with the chord across it. The saturation gate is the
useful part: it gives up D's freshness exactly where D's guess is worst, which is why E matches D on
mean error with a 19 % smaller worst-case overshoot (3.26 mm vs 4.00 mm at B = 4 mm).

**F — timestamp.** A 16-bit millisecond field in bytes 10–11 carrying `claimUs / 1000`. Evaluated as
a wrapper, not a competitor, because it changes no cadence, no latency and no accuracy.

---

## 5. The four captured windows — REAL payloads, model cadence

Every emitted report here is either a verbatim copy of a captured payload (labelled REAL) or
arithmetic on captured payloads (labelled SYNTHETIC in `% synth`). The *input* is real; the schedule
of emissions after the first one is a model.

### real-A — window A: stationary, 79.3 % duplicate payloads (2534 frames, 12.01 s, 2 mm of travel, mean frame gap 4.74 ms)

| arch      | emit/s | dist10/s | % synth | sampleAge p50 | sampleAge p95 | declAge p50 | Δlat vs A | jit p50 | jit p95 | jit p99 | stable |
| --------- | ------ | -------- | ------- | ------------- | ------------- | ----------- | --------- | ------- | ------- | ------- | ------ |
| A-stock   | 210.1  | 40.5     | 0       | 1.82          | 1.86          | 1.82        | 0.00      | 5.00    | 6.00    | 6.00    | yes    |
| B-hold    | 993.0  | 40.6     | 0       | 3.81          | 5.86          | 3.81        | 1.99      | 1.00    | 1.00    | 1.00    | yes    |
| C-interp  | 995.9  | 133.4    | 15      | 3.81          | 5.86          | 4.83        | 3.00      | 1.00    | 1.00    | 1.00    | yes    |
| D-predict | 995.9  | 42.0     | 0       | 3.81          | 5.86          | 0.00        | -1.82     | 1.00    | 1.00    | 1.00    | yes    |
| E-hybrid  | 995.9  | 40.8     | 0       | 3.81          | 5.86          | 0.00        | -1.82     | 1.00    | 1.00    | 1.00    | yes    |

### real-B — window B: slow/medium sweep, 97.5 % distinct payloads (2531 frames, 12.00 s, 1078 mm of travel, mean frame gap 4.74 ms)

| arch      | emit/s | dist10/s | % synth | sampleAge p50 | sampleAge p95 | declAge p50 | Δlat vs A | jit p50 | jit p95 | jit p99 | stable |
| --------- | ------ | -------- | ------- | ------------- | ------------- | ----------- | --------- | ------- | ------- | ------- | ------ |
| A-stock   | 210.0  | 204.6    | 0       | 1.72          | 1.75          | 1.72        | 0.00      | 5.00    | 6.00    | 6.00    | yes    |
| B-hold    | 992.8  | 204.8    | 0       | 3.71          | 5.75          | 3.71        | 1.99      | 1.00    | 1.00    | 1.00    | yes    |
| C-interp  | 995.9  | 851.3    | 72      | 3.71          | 5.76          | 4.79        | 3.07      | 1.00    | 1.00    | 1.00    | yes    |
| D-predict | 995.9  | 954.3    | 96      | 3.71          | 5.75          | 0.00        | -1.72     | 1.00    | 1.00    | 1.00    | yes    |
| E-hybrid  | 995.9  | 849.6    | 83      | 3.71          | 5.75          | 0.00        | -1.72     | 1.00    | 1.00    | 1.00    | yes    |

### real-C — window C: fast sweep, 72 gaps > 12 ms, peak 2408 mm/s (2185 frames, 11.99 s, 7223 mm of travel, mean frame gap 5.49 ms)

| arch      | emit/s | dist10/s | % synth | sampleAge p50 | sampleAge p95 | declAge p50 | Δlat vs A | jit p50 | jit p95 | jit p99 | stable |
| --------- | ------ | -------- | ------- | ------------- | ------------- | ----------- | --------- | ------- | ------- | ------- | ------ |
| A-stock   | 181.4  | 181.0    | 0       | 1.63          | 1.66          | 1.63        | 0.00      | 5.00    | 10.00   | 19.17   | yes    |
| B-hold    | 966.2  | 182.8    | 0       | 3.64          | 9.65          | 3.64        | 2.01      | 1.00    | 1.00    | 1.00    | yes    |
| C-interp  | 995.9  | 809.2    | 73      | 3.66          | 13.63         | 5.09        | 3.46      | 1.00    | 1.00    | 1.00    | yes    |
| D-predict | 995.9  | 883.8    | 91      | 3.65          | 13.63         | 0.00        | -1.63     | 1.00    | 1.00    | 1.00    | yes    |
| E-hybrid  | 995.9  | 677.5    | 62      | 3.65          | 13.63         | 0.00        | -1.63     | 1.00    | 1.00    | 1.00    | yes    |

### real-D — window D: step-and-hold, 31.9 % duplicate payloads (2427 frames, 12.00 s, 610 mm of travel, mean frame gap 4.94 ms)

| arch      | emit/s | dist10/s | % synth | sampleAge p50 | sampleAge p95 | declAge p50 | Δlat vs A | jit p50 | jit p95 | jit p99 | stable |
| --------- | ------ | -------- | ------- | ------------- | ------------- | ----------- | --------- | ------- | ------- | ------- | ------ |
| A-stock   | 201.5  | 134.1    | 0       | 1.53          | 1.56          | 1.53        | 0.00      | 5.00    | 6.00    | 10.00   | yes    |
| B-hold    | 973.1  | 135.1    | 0       | 3.52          | 6.53          | 3.52        | 1.99      | 1.00    | 1.00    | 1.00    | yes    |
| C-interp  | 995.9  | 552.8    | 54      | 3.53          | 7.55          | 4.83        | 3.30      | 1.00    | 1.00    | 1.00    | yes    |
| D-predict | 995.9  | 469.9    | 44      | 3.52          | 7.52          | 0.00        | -1.53     | 1.00    | 1.00    | 1.00    | yes    |
| E-hybrid  | 995.9  | 374.7    | 32      | 3.52          | 7.52          | 0.00        | -1.53     | 1.00    | 1.00    | 1.00    | yes    |

**What the four windows say.**

1. **The jitter win is real and it belongs to B, not to D.** Stock's inter-emission jitter is
   p50 5.00 / p95 6.00 / **p99 19.17 ms** in window C because it emits only when a frame arrives.
   Every completion-driven architecture sits at 1.00 ms across the board, and no emission gap exceeds
   what the source itself did (`excessGap` ≤ 0.1 ms).
2. **The source is not the bottleneck and neither is the emitter.** 1000 reports/s is achievable with
   zero loss to the busy gate at 0x20000588, because a completion-driven emitter is re-armed inside
   the frame it was completed in. The gate is a stock-path artefact, not a hardware limit.
3. **Dating the reports is the only way to see the trade.** Without F, stock on window D is 33.5 %
   indistinguishable repeats; under B it is 86.1 %. §9.
4. **Nothing in these four tables is a positional claim.** There is no ground truth in a capture, so
   accuracy is measured in §6 only.

---

## 6. The eight trajectories — SYNTHETIC truth

Position is a closed-form function of time; the digitiser samples it at the captured cadence
(inter-frame gaps drawn from window B, so the synthetic cadence is the measured cadence, not a
tidier one). Every number in this section is SYNTHETIC. `err@wire` is the distance between the
payload and the truth at the instant the report left; `err@claim` is the distance at the instant the
payload asserts. Both matter and they are not the same question.

### All 8 trajectories — mean of per-trajectory statistics, worst case where marked

| arch      | declAge p50 | err@wire p50 | err@wire p95 | err max | err@claim p50 | jit p99 | emit/s | dist10/s | cyc/rpt | RAM B |
| --------- | ----------- | ------------ | ------------ | ------- | ------------- | ------- | ------ | -------- | ------- | ----- |
| A-stock   | 1.49        | 0.561        | 0.972        | 20.000  | 0.001         | 6.00    | 198    | 131      | 32      | 132   |
| B-hold    | 3.44        | 1.251        | 3.008        | 20.000  | 0.001         | 1.00    | 935    | 132      | 40      | 108   |
| C-interp  | 4.83        | 1.720        | 3.459        | 20.000  | 0.012         | 1.00    | 941    | 563      | 112     | 111   |
| D-predict | 0.00        | 0.110        | 1.271        | 20.000  | 0.108         | 1.00    | 941    | 586      | 91      | 132   |
| E-hybrid  | 0.00        | 0.113        | 2.560        | 20.000  | 0.068         | 1.00    | 941    | 547      | 117     | 132   |

The 20.000 mm `err max` in every row is the step trajectory: a 20 mm jump sampled at 4.74 ms means
some report is always wrong by the size of the step, whatever the emitter does. It is a property of
the sampled source, not of the architecture, and it is the reason `err max` is not the column to rank
on.

### The four trajectories that decide the ranking

**syn-lineFast — 500 mm/s straight line.** D 0.010 mm vs stock 0.525 mm at p50 (52×), E identical.
C is 4.7× worse than stock: it is accurate at an instant nobody is looking at.
`err@claim` shows C at 0.002 mm — the interpolation is not wrong, it is late.

**syn-arc — circle r = 30 mm at 800 mm/s, 21 333 mm/s² centripetal.** Stock 1.282, B 2.845, C 3.795,
D 0.299, E 0.299. Continuous curvature is where prediction pays and holding costs the most. E's p95
degrades to 4.536 because it holds whenever the correction saturates — a real cost, in a real column.

**syn-reversal — triangle wave, 22 exact 180° reversals.** D 0.020 mm at p50 (46× better than stock's
0.920) and 3.260 mm of overshoot at the apex. Stock's overshoot is 0.000 by construction: a measured
position is never past a turning point. **This is the row that answers "does anything beat stock on
both" with a no.**

**syn-steps — 20 mm jumps every 100 ms.** D overshoots 4.000 mm (its clamp), E 0.000 (it holds when
the velocity estimate swings past 50 %), everyone else 0.000. E's consistency test earns its keep
here and nowhere else.

### Beats stock on each axis, per trajectory

| arch      | fresher | acc p50 | acc p95 | both (p50) |
| --------- | ------- | ------- | ------- | ---------- |
| A-stock   | 0/8     | 0/8     | 0/8     | 0/8        |
| B-hold    | 0/8     | 1/8     | 0/8     | 0/8        |
| C-interp  | 0/8     | 1/8     | 1/8     | 0/8        |
| D-predict | 8/8     | 6/8     | 3/8     | 6/8        |
| E-hybrid  | 8/8     | 6/8     | 2/8     | 6/8        |

Freshness is D and E on all eight. Accuracy at the median is D and E on six, with the two losses
being `flick` and `hoverNoise`, where every architecture is within 4 µm of truth and "less than" is a
tie. At p95 the picture inverts: D wins three, because a single reversal in a trajectory sets its
p95. A ranking that quotes only one of these two rows is a ranking of the author's preference.

---

## 7. The clamp is the design parameter — sweep, 0.5 mm to 8 mm

| bound  | arch      | err@wire p50 | err max | overshoot max | declAge p50 | % extrap |
| ------ | --------- | ------------ | ------- | ------------- | ----------- | -------- |
| 0.5 mm | D-predict | 0.946        | 20.000  | 0.500         | 0.00        | 93.4     |
| 1.0 mm | D-predict | 0.669        | 20.000  | 1.000         | 0.00        | 93.4     |
| 2.0 mm | D-predict | 0.223        | 20.000  | 2.000         | 0.00        | 93.4     |
| 3.0 mm | D-predict | 0.118        | 20.000  | 3.000         | 0.00        | 93.4     |
| **4.0 mm** | **D-predict** | **0.110** | 20.000 | **4.000** | 0.00 | 93.4 |
| 6.0 mm | D-predict | 0.109        | 20.000  | 6.000         | 0.00        | 93.4     |
| 8.0 mm | D-predict | 0.109        | 20.000  | 8.000         | 0.00        | 93.4     |
| 1.0 mm | E-hybrid  | 1.225        | 20.000  | 0.915         | 1.72        | 46.3     |
| 2.0 mm | E-hybrid  | 1.038        | 20.000  | 1.930         | 1.34        | 61.2     |
| 3.0 mm | E-hybrid  | 0.219        | 20.000  | 2.675         | 0.13        | 76.9     |
| **4.0 mm** | **E-hybrid** | **0.113** | 20.000 | **3.260** | 0.00 | 84.6 |
| 8.0 mm | E-hybrid  | 0.111        | 20.000  | 3.260         | 0.00        | 89.4     |
| stock  | A-stock   | 0.561        | 20.000  | 0.000         | 1.49        | 0.0      |

Read across one architecture: **D's overshoot is exactly its bound, in every row.** That is not a
coincidence, it is the clamp doing its job — the worst case stops growing once the correction saturates.
Read down: error falls as the bound rises until the bound exceeds the largest lag distance the motion
produces (≈ v·h, 2.6 mm at 800 mm/s), and after that more bound buys nothing but more overshoot.

E is the same curve with the tail cut off: its overshoot stops at 3.26 mm because it refuses to
predict into a saturated correction, at the cost of falling back to hold (declared age 1.72 ms at
B = 1 mm). At B = 4 mm E is within 3 % of D on error with 19 % less worst-case overshoot.

**The bound is also a latency budget in disguise.** To cancel a lag of `v·h` you need B ≥ `v·h`; at
2408 mm/s (window C's peak) and h = 3.35 ms that is 8 mm, and 8 mm is what a wrong prediction may
travel past a turning point. There is no setting that cancels the lag at speed and stays safe at a
reversal. The choice is a policy, not a discovery, and it belongs to the owner.

---

## 8. Turn detection: measured, not argued

The gate is the obvious one — the dot product of consecutive frame deltas; negative means the path
turned more than 90°. It is implemented in D and E and instrumented.

| trajectory | apexes | detections | **fired before the apex** | lateness p50 | min | max |
| --- | --- | --- | --- | --- | --- | --- |
| `reversal` (22 × 180°) | 22 | 22 | **0** | 4.87 ms | 2.21 ms | 8.45 ms |
| `flick` (hard stop) | 1 | **0** | 0 | — | — | — |
| `steps` (20 mm jumps) | 9 | **0** | 0 | — | — | — |

Three findings, all structural rather than tuning:

1. **A local extremum is only visible in the delta that comes after it.** Detection latency is one
   frame by construction; 4.87 ms is the measured median, and it is the mean distance from the apex to
   the next frame. No threshold fixes this — the information does not exist until the next sample.
2. **The gate never fires early.** 0 of 32 apexes were detected before they happened. A causal
   detector cannot be earlier, and any claim that it can is claiming foreknowledge.
3. **A stop is not a reversal.** Both the hard flick and the step-and-hold produce zero detections:
   the direction of travel does not reverse, it ceases. A dot-product test is blind to it, and so is
   any test built on the direction of the last delta.

The design consequence is that the turn gate is not a safety mechanism and should not be sold as one.
The **bound** is the safety mechanism: it caps the damage at a known number without needing to detect
anything. What the gate buys is a shorter excursion after the apex — E's p95 on the reversal
trajectory is 2.811 mm against D's 3.120 mm — which is real but small, and it is not worth a code path
on its own.

---

## 9. Architecture F: the two bytes

| window | arch    | emit/s | dist10/s | dist12/s | unidentified % |
| ------ | ------- | ------ | -------- | -------- | -------------- |
| real-A | A-stock | 210.1  | 40.5     | 40.5     | 80.7           |
| real-A | A+F     | 210.1  | 40.5     | 210.1    | 0.0            |
| real-A | B-hold  | 993.0  | 40.6     | 40.6     | 95.9           |
| real-A | B+F     | 993.0  | 40.6     | 210.3    | 78.8           |
| real-B | A-stock | 210.0  | 204.6    | 204.6    | 2.6            |
| real-B | A+F     | 210.0  | 204.6    | 210.0    | 0.0            |
| real-B | B-hold  | 992.8  | 204.8    | 204.8    | 79.4           |
| real-B | B+F     | 992.8  | 204.8    | 210.2    | 78.8           |
| real-D | A-stock | 201.5  | 134.1    | 134.1    | 33.5           |
| real-D | A+F     | 201.5  | 134.1    | 201.5    | 0.0            |
| real-D | B-hold  | 973.1  | 135.1    | 135.1    | 86.1           |
| real-D | B+F     | 973.1  | 135.1    | 202.5    | 79.2           |

`dist12` counts distinct (payload, claim) pairs. Under A+F it equals the emission rate: every report
carries its own instant. Under **B+F it equals the frame rate, 210/s, while 993 reports/s leave the
endpoint.** That gap is the entire content of this section: a hold architecture is a 4.7× emitter and
a 1× measurer, and the timestamp is what says so out loud.

The remaining 78.8 % "unidentified" under B+F is not a defect in the stamp — it is the repeat count
being visible for the first time. A held report is byte-identical *and* instant-identical to its
predecessor; a receiver can now distinguish that (same tick, discard) from a genuinely new sample that
happens to carry the same coordinates (new tick, use). Without F those two cases are the same twelve
bytes.

What F enables for the other architectures, in decreasing order of importance:

1. **Retro-timed reports become legal.** E's hole retro-fill and C's interpolation both describe an
   instant in the past. With a stamp they are interpretable; without one they are a lie about the
   present. This is the only reason E's interp leg is defensible at all.
2. **Freshness becomes measurable at the receiver**, so a fix in the firmware becomes something a
   capture can confirm rather than something a model asserts.
3. **Reordering and drops become detectable** — a missing tick is a dropped transfer, not a
   duplicate.
4. **It costs nothing.** 7 cycles, 8 static instructions, 0 bytes of extra RAM (the flag rides in
   state the emitter already has), and no change to any cadence, latency or accuracy column in §5–§7.

---

## 10. Cost

| arch | cycles/report | µs at 72 MHz | share of a 1 ms frame | static instructions | RAM |
| --- | --- | --- | --- | --- | --- |
| A-stock | 32 | 0.44 | 0.044 % | 21 | 132 B |
| B-hold | 40 | 0.56 | 0.056 % | 35 | 108 B |
| C-interp | 112 | 1.56 | 0.156 % | 130 | 111 B |
| D-predict | 91 | 1.26 | 0.126 % | 97 | 132 B |
| E-hybrid | 117 | 1.63 | 0.163 % | 205 | 132 B |
| F-stamp | 7 | 0.10 | 0.010 % | 8 | 0 B |

The 72 000 cycles in a 1 ms frame are not the constraint and no architecture here comes within 0.2 %
of them. **Compute is not the reason to choose one of these over another**, and the FPU is not needed:
every multiply is a 32×32→64 SMULL and every divide is a truncating integer divide on a small operand.

Method, stated because the header says so: `cycles/report` is a hand count of the hot path from
`reference/*.c` costed with Cortex-M4 TRM figures (LDR/STR 2, ALU 1, MUL 1, SDIV/UDIV 2–12 with 6 as
the mean, branch 2); `static instructions` is the whole compiled function at `-Os` including cold
paths, counted from `gcc -S`; `RAM` is the sum of the bytes each architecture's fields occupy, printed
by `scripts/emit/reference/emit_ref ram`. The cycle figures are a static estimate (±20 %) and the
instruction count is x86-64, not Thumb-2. Both are there to show the magnitude, and the magnitude
settles it.

---

## 11. Failure modes the bench found before the device did

These were bugs in the first implementation, found by the harness, and each one would have shipped:

1. **A predictor with no stale guard extrapolated a 40 ms-old sample across a lift** and emitted a
   position 23.8 mm from truth. A hole is not an extrapolation opportunity. `xpd_stale()` now runs
   first in every architecture, and the invariant test asserts it.
2. **Scoring an out-of-range report's coordinates as a position** inflated every error column. An
   OOR report asserts no contact; it carries the last coordinates only so a receiver that ignores the
   type byte does not teleport to the origin. Excluded from all positional statistics.
3. **A step trajectory that wrapped across the active area** produced a 180 mm "overshoot" that was
   pure test-fixture error. The step now stays inside 203.2 × 127.0 mm.
4. **`err max` was contaminated by the drain tail** — every architecture keeps emitting for
   50 ms after the last frame, describing a pen that no longer exists. Emissions past the last frame
   are dropped from the metrics.
5. **A spiral whose angular rate was `v·t/r` instead of `∫v/r dt`** produced a discontinuous path and
   a 15 mm stock error. Fixed; the analytic integral is in `truth.ts`.
6. **`int16_t` coordinates.** The active area is 40 640 units wide; a 16-bit signed field silently
   wraps at 32 767. Caught by the real-capture parity run, which is why that run exists.

---

## 12. Answers, and what would settle them

**Which architecture minimises data-freshness age?** D and E, at 0.00 ms declared, against stock's
1.49 ms and B's 3.44 ms. They minimise it by describing the instant the report will be read, which is
a prediction — and the age is zero only in the sense the payload claims.

**Which architecture minimises positional error?** D, at 0.110 mm mean `err@wire` p50 against stock's
0.561 mm; E is within 3 %. At p95, stock wins three of eight trajectories outright and D wins three,
because the reversal in a trajectory sets its p95 and stock cannot overshoot a turning point.

**Does anything beat stock on both?** Yes, conditionally, and the condition is not observable:
D and E beat stock on both on 6 of 8 trajectories at p50 and on 3 of 8 at p95. They win wherever the
motion is smooth relative to the frame interval — ½a·h² < v·h_A — and they lose wherever it is not.
A bound large enough to help at 2400 mm/s is a bound large enough to overshoot a reversal by 8 mm.
The honest statement is a threshold, not a winner: prediction is a net win above roughly 300–500 mm/s
of sustained smooth motion and a net loss at every hard stop.

**What would settle it** — every latency and accuracy number here is provisional because no device
was in the loop. The three measurements that would move a `provisional:` to `device:`:

1. **A device-run of A+F alone.** The smallest change in this document: two bytes of a stamp on the
   stock path, no cadence change, no estimator. It confirms the timestamp transport and produces the
   first ground-truth-able capture.
2. **A ground-truth capture.** A robot arm or a stepper with a known trajectory, captured through
   USBPcap, converts every `err@wire` column in §6 from model to measurement.
3. **A device-run of D at B = 4 mm**, instrumented with the turn-gate counter, to confirm that the
   one-frame detection lateness measured here is the hardware's and not the model's.

---

## What this does not grant

This dossier is evidence. It does not grant `device-write`, `artifact-intake`, `hardware-mod` or
`release`, and it authorises no firmware patch. Nothing here was run on a tablet: no descriptor was
written, no flash was touched, no capture was taken for this work. Every rate, age, error, overshoot,
cycle and RAM figure is a model output over captured or synthetic input unless it is explicitly
labelled verified, and the positional numbers have no device ground truth behind them at all.
Implementation runs from an accepted plan and an owner decision, never from a result.
