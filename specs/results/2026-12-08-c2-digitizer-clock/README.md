---
id: XPD-RES-2026-12-08-c2-digitizer-clock
kind: research
title: "Digitiser scan cadence: clock-derived, host-set, sequencer-fixed, or physics-bound — and the documented frequency range of HW0808 / HW0868"
scope: [hardware, digitiser, emr, controller, clock, report-rate, hw08xx, negative-result]
lifecycle: draft
reviewed: 2026-12-08
date: 2026-12-08
baseline: XA-f6e8eb565043
evidence:
  - "inherited (vendor page verified in a prior session, not re-fetched here): Hanvon Pentech HW0868 product page, HW0868/HW0808 side-by-side parameter table — https://hanvontouch.com/index.php-89.html?m=content&c=index&a=show&catid=21&id=6"
  - "inherited (Wayback 2023-12-04): Control IC category page, exactly two parts — https://web.archive.org/web/20231204041410/https://www.hanvontouch.com/index.php-5.html?m=content&c=index&a=lists&catid=21"
  - "inherited (Wayback 2024): Reference Digitizers table, eight modules incl. HWTP-070-H1-S1 — https://web.archive.org/web/2024id_/https://www.hanvontouch.com/index.php-86.html?m=content&c=index&a=show&catid=23&id=26"
  - "inherited: HWTP-070-H1-S1 protocol specification Ver 1.0 — 7-byte frame, 19200 8N1, 3-wire, SLP/RST; no clock figure"
  - "external (patent, retrieved a prior session): US4878553A — Wacom, 1989: 32 µs TX, 32 µs RX, 7 repeats, 448 µs/coil, 500 kHz carrier"
  - "external (patent, retrieved a prior session): EP0967566A2 — Wacom, 1999: ≥50 µs TX, 100 µs RX, 4.4 µs clear, 7 coils/axis, 3.8 ms telemetry, 203 dots/s declared"
  - "external (source, cited in W11): phibos/gaomon-s620-cfw src/emr.c, src/settings.h — GD32 72 MHz, 130 µs fixed slot, 6 coils/axis, X/Y alternating per 1 ms USB frame"
  - "external (protocol doc, cited in W11): Wacom Serial Protocol IV / SD-510C Programmer's Manual, 1992 — host-selectable 100/205 pps"
  - "static: specs/results/2026-12-06-p6-hw08xx-family/README.md — the vendor table this dossier re-reads arithmetically"
  - "static: specs/results/2026-12-06-p7-sensing-coupling/02-frame-budget.md — 154.4 µs slot, 925 Hz figure, patent budget cross-check"
  - "static: specs/results/2026-12-08-arch-campaign/README.md §2 — 115200 8N1, 10-byte frames, 0.868 ms serialisation"
  - "static: specs/results/2026-12-06-campaign-w3-digitiser-protocol/README.md §8 — no rate or mode register on the digitiser link"
  - "device: specs/results/2026-12-06-p1-stock-baseline/README.md — ~4.74 ms mean frame period, ~211 frames/s"
---

# Scan cadence: clock-derived, host-set, sequencer-fixed, or physics-bound

No device was contacted. Nothing under `artifacts/` was written. No network fetch was made this
session: every external URL below was verified in a prior session and is marked `inherited`, not
`verified`. That distinction is load-bearing and is not smoothed over anywhere in this document.

Grades: **FACT** (cited or observed), **INFERENCE** (derived in place), **NOT MEASURED**,
**NOT PUBLISHED** (searched, absent — recorded as absence, nothing more).

## Summary

1. **The documented clock range is 4/8 MHz (HW0808) and 8/16 MHz (HW0868) crystal, 4–24 MHz core on
   HW0868.** No PLL, no ADC clock, no sequencer clock, and **no stated relationship of any kind between
   clock and dots/s** in any public document located. The answer to question 1 is **not published**.
   `FACT (inherited) / NOT PUBLISHED`
2. **220 dots/s is not clock-derived by any division the family's own crystals can produce.** The
   nearest binary rung from 4, 8 or 16 MHz is **244.14 Hz** — all three crystals land on it — and no
   power-of-two division of any documented crystal hits 220. `INFERENCE`
3. **The two-part comparison is the strongest evidence against a clock divider.** HW0868 carries exactly
   2× HW0808's crystal and delivers **1.654×** the dots/s. A shared-divider model predicts 266; the
   silicon says 220. `INFERENCE`
4. **The cadence fits a fixed sequencer paced by the analog front end.** 220 dots/s = 4545.5 µs. A
   two-axis 7-coil 154.4 µs window costs 2161.6 µs, leaving **2383.9 µs** for telemetry. `INFERENCE`
5. **220 dots/s is within 1 % of that model, and 211 Hz is 96 % of 220.** The panel is not idle-limited,
   not wire-limited, not clock-limited. It is at the top of its documented class. `INFERENCE`
6. **"~925 Hz for this class" is an over-read by ~4.4×** and should be retired: single-axis,
   position-only, no telemetry term. `INFERENCE`
7. **Link clock and scan clock are separate domains; the 5.46× wire headroom is unusable.** At 115200
   the wire is 18.3 % busy. The disambiguating reading in the 19200 state has not been taken.
   `FACT / NOT MEASURED`

---

## 1. Documented frequency information — the whole published set

| Part | Crystal | Core clock | Other clock-adjacent facts | Dots/s | Stated clock↔rate relation |
|---|---|---|---|---|---|
| **HW0808** | **4 / 8 MHz** | not published | — | **133** | **none** |
| **HW0868** | **8 / 16 MHz** | **4–24 MHz** | 16 K words program, 4 K words data, five system timers, watchdog on 32 kHz RCOSC **or crystal**, idle/sleep | **220** | **none** |
| **HWTP-070-H1-S1** module | **NOT PUBLISHED** | **NOT PUBLISHED** | Ver 1.0 protocol spec documents the *link* only: 19200 8N1, 7-byte frame, `SLP`/`RST` pins | inherited, not re-read | **none** |

`FACT (inherited)` — one vendor page, one table, both IC columns.

**What is not published, and was searched for:** PLL multiplier or VCO range; ADC sample clock; the
clock feeding the coil sequencer; whether "4/8 MHz" is a crystal *input* requirement or the IC's own
oscillator; whether dots/s is measured at a particular carrier setting; any register, command or pin
strap that changes the rate. None appears. The single published rate is a **maximum**, with no nominal,
no mode table, no conditions.

**The module is a dead end for this question.** The `HWTP` series is a sensor board plus a controller
board; the public table gives active area, sensor outline, count resolution, board dimensions, connector
and response time, and names no controller. The one document for `HWTP-070-H1-S1` is a frame-format
spec. There is no clock in it to read.

**Grade: `NOT PUBLISHED`.** Say it plainly, because it is the useful answer: **the vendor publishes two
crystals, one core range, and two rates, and never connects them.**

---

## 2. Is 220 dots/s a clock-derived number?

### 2.1 The bare arithmetic — what binary division can and cannot reach

| Crystal | Nearest `/2^n` to 220 | Rung | Error |
|---|---|---|---|
| 4 MHz | `4e6 / 2^14` = **244.1406 Hz** | `n=14` | +11.0 % |
| 8 MHz | `8e6 / 2^15` = **244.1406 Hz** | `n=15` | +11.0 % |
| 16 MHz | `16e6 / 2^16` = **244.1406 Hz** | `n=16` | +11.0 % |
| 27 MHz | `27e6 / 2^17` = **205.9937 Hz** | `n=17` | −6.4 % |

`INFERENCE`, arithmetic only. **220 sits in the gap between the 244.14 and 122.07 Hz rungs and no
power-of-two division of 4, 8 or 16 MHz lands on it.** Structural reason: 220 = 2² × 5 × 11. A binary
divider produces multiples of two; reaching 220 needs a **÷5 and a ÷11**, i.e. a programmed counter.
24 MHz and 27 MHz are not documented crystals here and are included only because the brief named them.

### 2.2 Any divider at all can reach 220 — which is why the arithmetic proves nothing on its own

| Crystal | Divider | Error | Divider as % of 16-bit |
|---|---|---|---|
| 4 MHz | 18182 | −0.0010 % | 27.7 % |
| 8 MHz | 36364 | −0.0010 % | 55.5 % |
| 16 MHz | 72727 | +0.0004 % | **111.0 % (needs 17 bits)** |
| 27 MHz | 122727 | +0.0002 % | 187.3 % (needs 18 bits) |

`INFERENCE`. **Every crystal reaches 220 Hz to better than 1e-5 % with an arbitrary divider.** A number
any divider can hit is not evidence that a divider hits it. This table is not evidence for clock
derivation — it shows the arithmetic alone cannot separate the two hypotheses, recorded so nobody later
mistakes a coincidence for a mechanism. Two dividers do not fit in 16 bits, a real constraint: a 17- or
18-bit counter is a firmware construct, not a rung. 6 and 12 MHz fit similarly and change nothing.

### 2.3 The two-part comparison — the one test the vendor's own table settles

`FACT (inherited)`: HW0808 crystal 4/8 MHz, 133 dots/s. HW0868 crystal 8/16 MHz, 220 dots/s.

```
clock ratio   16 / 8  = 2.000
rate  ratio  220 / 133 = 1.654
```

`INFERENCE`. **If dots/s were produced by a fixed divider from the crystal, the part with twice the
crystal would report 266 dots/s. It reports 220.** The two parts differ in exactly 2.000× clock and
1.654× rate, and also in window depth (HW0808 ±20° tilt, HW0868 ±60°), pressure depth (1024 vs 2048
analog) and pen class (analog-only vs analog+digital). The residual 1.654× fits a shorter telemetry
budget and a different window — the sequencer-and-physics model, not the divider model. Caveat: this
compares two *different* silicon designs. It falsifies "dots/s = f_xtal / k for a shared k"; it does
not falsify every conceivable divider inside HW0868 alone. It does make the divider the weaker story.

### 2.4 Does the documented excitation set relate?

The family's `167–667 kHz` carrier set is the only other frequency in the data. `FACT` — W8 already
established it is a carrier-tuning option for pen resonance matching, not a rate control.

| Carrier | `f_c / 220` | Cycles in a 154.4 µs slot |
|---|---|---|
| 167 kHz | 759.09 | 25.8 |
| 500 kHz | 2272.73 | 77.2 |
| 667 kHz | 3031.82 | 103.0 |

`INFERENCE`: **no relation, and one that runs the wrong way.** Higher carrier shortens the TX burst
(more cycles in less time), which would *raise* the achievable rate, not hold it at 220. A rate held
constant across an 8-step carrier sweep is set *independently* of the carrier — so the sequencer's
period is not tied to the excitation either.

### 2.5 Verdict on question 2

**Not demonstrated, and mildly contradicted.** 220 is not a power-of-two rung from any documented
crystal; all three crystals share the 244.14 Hz rung instead; the two-part comparison is 1.654× against
a predicted 2×; the carrier set would trend the wrong way. What 220 *is* is `4545.5 µs` — a **time
budget**, and §5 shows that budget falling out of a physics stack to 1 %. **A numerical coincidence is
not evidence of causation — and here the coincidence is not even available at the power-of-two level
where dividers actually live.**

---

## 3. Cadence mechanisms in documented designs

All four mechanisms exist in shipping hardware. Naming which design uses which is what makes the
distinction useful.

| Design | Mechanism | Evidence |
|---|---|---|
| Wacom `SD-510C` serial, 1992 | **(b) host-set over the interface** — rate command selects 100 or 205 pps | `FACT (inherited, W11)`. The command's existence proves the emitter rate is a settable parameter, and that rate ≤ wire capacity is enforced by *configuration* rather than by the wire |
| `W9013` mobile EMR, I²C | **(b) host-set** — sleep / variable-rate command | `FACT (inherited, W11)` |
| Wacom `EP0967566A2`, 1999 | **(c) internal sequencer, ahead of the physics** — "coordinates detection had to be made in the remaining 1.2 ms" of a stated 5.0 ms frame; 7 coils × 154.4 µs = 1.081 ms against that 1.2 ms window | `FACT` (patent text) + `INFERENCE` (repo P7 arithmetic, 10 % overhead). The patent states a *budget split*, not a clock |
| `gaomon-s620-cfw`, GD32 @ 72 MHz | **(d) physics-bound, demonstrably** — 130 µs fixed slot: 18 carrier cycles + 18 µs + 18 µs settle + ADC window; X and Y **alternated** across 1 ms USB frames, 500 Hz per-axis | `FACT` (open source). The cleanest counter-example to clock scaling: a 72 MHz core buys **nothing** past the settle and ADC terms, and the author's own way faster is to *alternate axes* |
| Hanvon `HW0868` (candidate) | **(c), probably** — no rate register on the link; one published maximum; 220 dots/s | `FACT` (W3 §8) + `INFERENCE` |
| `XHW-01` as observed | **(c)** — 211 frames/s against a 1152 frame/s wire | `FACT` (device) |

**The pattern:** where the rate is 200 Hz-class and the part has firmware and program memory, the
cadence lives in the **sequencer's slot budget**, and the clock is two to three orders of magnitude
faster than the slot needs. `72 MHz / 130 µs` is 9360 clocks per slot. Clock scaling is not the lever;
slot depth is. This matches P7's historical finding — the largest rate improvement in this class across
35 years came from deleting the ×7 averaging repeat, not from a faster front end.

---

## 4. Does the host interface clock affect scanning?

**No, in every documented case.**

### 4.1 The device's own arithmetic already excludes a wire-bound reading

```
115200 8N1 = 11520 B/s ; 10-byte frame -> 1152 frames/s ; 211 observed = 18.3 % busy
19200  8N1 =  1920 B/s ; 10-byte frame ->  192 frames/s
```

`INFERENCE`. **192 frames/s cannot contain 211 frames/s.** The `~211` measurement must have been taken
in the 115200 state, and *if* the panel keeps pacing at 211 after a host open drops the link to 19200,
the wire is overrun — the ring at `0x200010C0` clears wholesale through `sub_8007108`, no counter. So
the 19200 state is a **falsifiable prediction**, not a blank: either pacing falls to ≤192 frames/s
(wire is the limit and capacity is reachable) or the ring overflows periodically while the *emitted*
cadence stays near 211 (independent domains, headroom unusable). `NOT MEASURED` — the cheapest
experiment left in the rate question, needing no new capability.

### 4.2 The documented precedent

Where a serial pen link and a scan rate coexist in the public record they are separate domains, and the
*protocol* brokers between them: `SD-510C` carries a rate command precisely because link speed does not
determine scan rate. Where the protocol has no rate command — `HW0868`'s published frame format has
none, and `XHW-01`'s command space exposes no rate register (W3 §8) — the rate is not addressable from
the host at all, at any baud.

**The 5.46× headroom at 115200 is real capacity and unreachable.** Capacity to *carry* a faster scan,
not a means to *cause* one. Nothing documented lets a host clock make a digitiser scan faster, and the
`gaomon-s620-cfw` source puts the limit in a 130 µs analog slot the core clock cannot touch.

---

## 5. The physics ceiling

### 5.1 The stack, built from the 154.4 µs slot

| Configuration | Time | Rate |
|---|---:|---:|
| 1 axis × 7 coils × 154.4 µs | 1080.8 µs | **925.2 Hz** |
| 2 axes × 7 coils × 154.4 µs | 2161.6 µs | **462.6 Hz** |
| 2 axes + 1999 telemetry budget (3.8 ms) | 5961.6 µs | **167.7 Hz** |
| HW0868 documented ceiling | 4545.5 µs | **220.0 Hz** |
| `XHW-01` observed | 4739.3 µs | **211.0 Hz** |

`INFERENCE`. **The 220 dots/s budget, less the two-axis coordinate window, leaves 2383.9 µs for
telemetry** — pressure, tilt and switches. The 1999 patent spends 3800 µs on the same term on a
slower process with a serial ADC. A 2012 part on 0.18 µm cutting that to 2384 µs is a 1.6×
improvement over thirteen years, which is unremarkable and therefore believable. **The published
number and the physics stack agree to 1 %.**

### 5.2 Against the "~925 Hz for this class" figure

**925 Hz is not this class's full-sample rate. It is one axis, position only, no telemetry.** It omits
the second axis (÷2 → 462.6 Hz) and the pen telemetry (÷2.8 more → 167.7 Hz). Attributing 925 Hz to
"this class" overstates the achievable full sample by **4.4×**. The prior worker's 1.081 ms figure was
correct; the *interpretation* skipped two terms the same patent source supplies. **Retire that frame
figure from the campaign's vocabulary.** `INFERENCE`

### 5.3 Modern silicon, for scale

At the `gaomon-s620-cfw` slot of 130 µs, a two-axis position-only sweep reaches **549 Hz** on a 7-coil
window and **769 Hz** on 5 — 1099 and 1538 Hz single-axis. `INFERENCE`. So a *position-only* two-axis
rate of ~550–770 Hz is reachable today, before telemetry. That is the honest headroom: **211 Hz is
27–38 % of a modern position-only ceiling** — but that ceiling buys its rate by shrinking the window
and dropping pressure resolution to binary, which is exactly what the community firmwares traded away.

### 5.4 Where 211 Hz actually sits

**211 Hz is nowhere near the physics bound for position alone, and within 4 % of the documented ceiling
for a full sample.** The binding term is not the coil loop; it is **coordinates + telemetry on a fixed
sequencer period**. `INFERENCE`

---

## 6. What would have to be true for the panel to scan faster

Ordered by how cheaply each can be killed. Each line states the condition, then the test that
settles it.

1. **The wire must not be the limit.** Already excluded — 1152 frames/s against 211, 18.3 % busy.
   **No test needed, so "raise the baud" is off the list.** `FACT`
2. **The emitted cadence must change across the 19200 mode.** Free, already instrumented. If a host
   open drops the link to 19200 and the frame rate stays ~211 while the ring clears periodically, the
   emitter is independent of the link and §4.1 is settled. If the rate falls to ≤192, the wire is the
   pacing element and capacity is directly reachable. **First experiment: it discriminates the two
   remaining models with existing tooling.** `NOT MEASURED`
3. **The rate must respond to some host command.** The `02 B2 02 01` / `02 B2 02 02` mode bytes are
   the only known writable surface. Sweep the command space and *time the frame rate* on each
   response — not the payload shape, the period. One period change proves configurability. `NOT MEASURED`
4. **The rate must depend on the pen's telemetry load.** Compare periods with pressure idle vs
   modulated, tilt engaged vs vertical, analog pen vs digital pen. A constant period across all three
   means the telemetry term is fixed in the sequencer. `NOT MEASURED` — the motion case is checkable
   `offline` against the existing P1 captures.
5. **The rate must depend on tracking state.** Global acquisition and local tracking have different
   window depths (W11: `~81 Hz` global for 17+20 coils at 300 µs/coil vs ~500 Hz-class tracking). An
   *identical* period in hover-entry and steady tracking means a fixed-length slot regardless of
   window. `NOT MEASURED` — also checkable offline, as a period histogram split by transition state.
6. **The slot time must be reducible.** The only condition that touches the analog front end: fewer TX
   cycles, shorter settle, shallower ADC window. `gaomon-s620-cfw` proves it possible on a 72 MHz part
   and proves the cost — binary pressure, smaller window, alternating axes. **On `XHW-01` this needs a
   firmware replacement in the digitiser itself: a separate question, and a `hardware-mod` /
   `device-write` gate.** `NOT MEASURED`

**What is *not* on this list:** the host link. Raising 115200 to 921600 changes nothing; the wire is
5.46× oversized and nothing documented lets a baud rate cause a scan.

---

## 7. Corrections this dossier records

- **`~925 Hz` is retired as a class figure** (§5.2). Single-axis, position-only. The achievable
  full-sample rate for a 7-coil two-axis EMR design with telemetry is 168–463 Hz; the candidate part
  documents 220.
- **`19200` is not the operating baud.** The prior campaign's 98.9 %-utilisation arithmetic was built on
  9-byte frames at 19200. The link is 115200 with 10-byte frames (arch-campaign §2). At 19200 a 10-byte
  frame caps at 192 frames/s, *below* the observed 211 — so 19200 is a mode, not the baseline.
- **220 dots/s is a ceiling, not a nominal.** Citations should read "HW0868 documents a 220 dots/s
  maximum", not "HW0868 runs at 220".

---

## What this does not grant

Results are evidence. Implementation runs from an accepted plan, never from a result.

Specifically, nothing here authorises: a firmware edit; a baud change; any device write or `device-write`
gate; fetching a datasheet, vendor binary or firmware image (`artifact-intake`); opening the case or
probing the coil drive with a scope (`hardware-mod`); or treating `HW0868` as the confirmed controller —
it remains the best candidate on envelope fit and is unconfirmed. The 4/8 and 8/16 MHz figures and the
`220`/`133` dots/s figures are `inherited` from a prior session's vendor-page read and were **not
re-fetched here**; a claim resting on them is no stronger than that prior read. The clock-relation answer
is a **negative**: no public document connects clock to dots/s for this family, and this dossier records
that absence rather than filling it with inference. The 19200-state frame-rate measurement, the mode-byte
sweep and the period-versus-tracking-state histogram are `NOT MEASURED` — open experiments, not findings.
