---
id: XPD-RES-2026-12-06-p7-sensing-coupling-03
kind: research
title: "Documented coupling regimes: decimation, 1:1, and continuous vs on-change"
scope: [emr, aes, report-rate, architecture]
lifecycle: active
reviewed: 2026-12-06
date: 2026-12-06
baseline: "78005ce"
evidence:
  - "static: specs/results/2026-12-06-hwcampaign-w11-emr/README.md"
  - "static: specs/results/2026-12-06-p1-stock-baseline/README.md"
  - "static: specs/hypotheses/XH-02-reported-exceeds-sampled.md"
  - "external: EP0967566A2 (Wacom, 1999) — retrieved 2026-12-06"
---

# Documented coupling regimes

Part 3 of `XPD-RES-2026-12-06-p7-sensing-coupling`. Cases are grouped by whether the controller
senses faster than it emits, emits every sample, or emits continuously.

## 1. The decisive case — measured decimation of position rate by telemetry payload

**FACT** (`EP0967566A2`, shipping product, identical hardware):

| ID payload scheduled into the frame | Rate | Loss vs no-ID |
| --- | --- | --- |
| none | `203 pps` | — |
| 8-bit | `164 pps` | `19 %` |
| 10-bit | `137 pps` | `33 %` |
| 16-bit | `104 pps` | `49 %` |

**FACT** — the stated remedy:

> "I considered an ID detecting method which would not decrease the sampling speed ... ID information
> may be transmitted intermittently or alternatively only when requested by the tablet ... Pen pressure
> information changes in real time, but it can be thought that ID information is a value unique to the
> pointer and thus does not change."

Slow channel out of band, fast channel keeps its rate. **The coupling was a scheduling contract, and
the vendor broke it by rescheduling.** Applied in 1999, in a shipping product.

## 2. Regime (a) — sense faster than transmit; output rate as a policy

| Case | Figure | What it establishes | Standing |
| --- | --- | --- | --- |
| Wacom `SD-510C` | `100` or `205 pps` selectable | Output cadence exposed as a mode, not a consequence | documented spec |
| USI `1.0/2.0` | position polling `40–300 Hz`, pressure `≥60 Hz` | two channels, two rates, one sensor | spec summary |
| Himax `HX85200` TDDI | `240 Hz` max stylus | panel pollable slower on request | IC brief |
| Huion `L310` | `233 Hz` native → **`467 Hz` output** | output is *not* a 1:1 image of sensing — decoupled upward by interpolation | `W11`, external |
| XP-Pen `G640` Rev A / Rev B | `~250 Hz` / `~200 Hz` | same product, firmware throttle across revisions | `W11`, external |

`L310` is the strongest single data point in this class: the emitted stream contains twice as many
coordinate frames as the sensor produced positions. Whatever couples the two, it is not the sensor.

## 3. Regime (b) — transmit every sample

| Case | Figure | What it establishes | Standing |
| --- | --- | --- | --- |
| Wacom GD (`EP0967566A2`) | `203 / 164 / 137 / 104 pps` | 1:1, with the rate *derived* from the frame budget | FACT |
| `gaomon-s620-cfw`, `h420xfirmware` | `1 kHz` scan, `1 kHz` USB | 1:1 at 1 kHz, bought by shrinking the window and dropping telemetry | `W11`, external |
| `XHW-01` stock | `~211 Hz` on a `213.33` line, `98.9 %` | 1:1 **at the wire**, no visible idle | FACT (repo) |

1:1 is real, but in every documented case it is the *result* of a design that chose to spend the whole
link on coordinates — not a property of EMR.

## 4. Regime (c) — continuous vs on-change

| Case | Behaviour | Coupling effect |
| --- | --- | --- |
| Wacom EMR in range | continuous; the level check gates *computation*, not transmission | rate = frame rate |
| `ic901_firmware_tool` `smoothingDeadzone` | stationary coordinates frozen | reported rate unchanged, novel-information rate collapses |
| Huion `H420X` EMA `0.23–0.25`; Veikk `S640 V2` → `40 Hz` | continuous scan, filtered output | same |

**INFERENCE.** Regime (c) is where report-counting measurement goes wrong: a device can emit `211`
frames/s, contain `0 %` new information at rest, and `97.5 %` distinct payloads in motion (the
`XHW-01` P1 figure). Counting frames measures the transport; counting distinct positions measures the
sensor; neither measures both.

## 5. What the three regimes together establish

1. **Decoupling is normal, not exotic.** Two documented vendors do it in opposite directions — Wacom
   by cutting telemetry out of the frame, Huion by adding frames that carry no new position.
2. **Coupling appears only where the design has no buffer and no timer.** `XHW-01` is in exactly that
   state: no `osDelay`, no `osTimer`, no hardware timer at the frame period; the path is event-driven
   end to end (`XH-01` pass 3). A device with no scheduler cannot decouple, so its cadence is whatever
   its producer emits — or whatever its wire forces.
3. **The distinguishing measurement is always the same:** hold the load constant, change one rate
   authority, watch whether the other moves.

## What this does not grant

Literature and repo synthesis. No device access, no probing, no write of any kind.
