---
id: XPD-RES-2026-12-06-p7-sensing-coupling-01
kind: research
title: "The EMR acquisition cycle: slot sequence, tracking window, tilt geometry, pen telemetry"
scope: [emr, sensing, architecture]
lifecycle: active
reviewed: 2026-12-06
date: 2026-12-06
baseline: "78005ce"
evidence:
  - "external: US4878553A (Wacom, 1989) — retrieved 2026-12-06, quoted verbatim"
  - "external: EP0967566A2 (Wacom, 1999) — retrieved 2026-12-06, quoted verbatim"
---

# The acquisition cycle

Part 1 of `XPD-RES-2026-12-06-p7-sensing-coupling`. Grades: **FACT** (quoted), **INFERENCE**
(derivation shown), **NOT MEASURED**.

## 1. The marker and the array

**FACT.** The pen is a passive parallel LC tank tuned to the controller's carrier. `US4878553A` uses
`500 kHz`; `EP0967566A2` uses `460.8 kHz`, and states the derivation:

> "460.8 kHz ... was selected from the frequencies obtained by dividing 3.686 MHz which is the baud
> rate clock of the RS232C, being close to the well-proven 500 kHz."

Note the direction: **the acquisition carrier is derived from the link clock**. `460800 = 19200 × 24`
exactly. In this class the analog front end and the serial link frequently share one crystal domain,
which makes "decouple them" a board question before it is a firmware question.

**FACT.** Two orthogonal arrays of multi-turn loops at `6.4–10.4 mm` pitch (`EP0967566A2`), `48`
loops per axis in the 1989 design, multiplexed one at a time into a shared front end.

## 2. One slot: excite, settle, integrate, discharge

| Phase | `US4878553A` (1989) | `EP0967566A2` (1999) |
| --- | --- | --- |
| Transmit | `32 µs` = 16 pulses at `500 kHz` | `≥50 µs`: "it takes at least 50 µsec for the resonance signal to become saturated ... depends on Q" |
| Settle / ringdown | inside the `32 µs` receive period | `100 µs`: "about 100 µsec for the signal induced in the resonance circuit to attenuate to a sufficiently low level" |
| Integrate | phase detectors 52/53 into RC low-pass 54/55 | synchronous detection, `RCK1`/`RCK2` offset `90°`, 4-channel A/D after each T/R |
| Clear | — | `4.4 µs` DC discharge "so signals detected in the subsequent period are accumulated from zero"; `2.2 µs` MUTE overlap for switching noise |

**FACT — the repeater.** The 1989 design takes seven T/R cycles per coil and averages in analog:

> "The switching between the transmission and receiving is repeated seven times for each loop coil
> ... The total period of seven cycles ... corresponds to the period (448 μsec) over which each coil
> is selected."

`7 × 64 µs = 448 µs = 7 × (32 TX + 32 RX)`. That repeat count is **averaging depth** — the largest
single term in the 1989 budget, and pure policy.

**INFERENCE — what the `100 µs` window says about `Q`.** With `ω = 2π × 460800 = 2.895e6 rad/s` and
`Q = ωτ/2`: a window buying one time constant → `τ = 100 µs, Q ≈ 145`; buying `3τ` (decay to 5 %) →
`τ = 33 µs, Q ≈ 48`; buying `4.6τ` (1 %) → `τ = 22 µs, Q ≈ 31`. So `Q ≈ 30–150` under ordinary decay
criteria. **The `100 µs` belongs to the pen, not the controller.** A harvesting digital pen loads the
tank through its rectifier and shortens it.

## 3. The tracking window

**FACT — three sizes, three reasons.**

- **Global.** `US4878553A` scans all `48` per axis before computing anything. The step down is
  explicit: "select only a predetermined number of loop coils, e.g., 10 loop coils, around the loop
  coil which has produced the maximum detection voltage."
- **Tracking, 1989.** `10` loops per axis, **axes alternated** → two sequential scans per 2D estimate.
- **Tracking, 1999.** `7` loops per axis, **both axes in parallel**. The size 7 is tilt geometry:

  > "a coil pitch of 10.4 mm was employed ... a pitch at which exactly both side lobes are included
  > upon scanning seven coils."

**FACT — axis parallelism is a mode switch, not an increment.**

> "Conventional scanning ... is performed by sequentially switching a coil to perform transmitting and
> receiving ... On the other hand, with the transmitting coil fixed scan, the coil closest to the
> pointer always transmits, and only the receiving coil is scanned."

Holding TX fixed also serves the pen: a harvesting pen's rectifier clips the tank for the three
nearest coils, which destroys the amplitude distribution needed for interpolation. Fixed TX keeps
excitation constant. **The speedup and the linearity fix are the same change.**

**FACT — interpolation uses 3 coils.** `US4878553A` eq. (8):

```
xp = x2 + (Δx/2) · (3V2 − 4V3 + V4) / (V2 − 2V3 + V4)
```

**FACT — the level check gates computation, not transmission.** "If the level of the maximum detection
voltage is below the detection level, the processing device 70 stops the computation of the
coordinate values." Out of range: no coordinate, so no output.

## 4. Pressure and tilt

**Tilt is free; pressure is not.**

- **Tilt** is the asymmetry of the amplitude distribution across the side lobes. It costs **window
  width** (see §3), and width costs time — but it adds no phase to the slot and no bytes to the frame.
- **Analog pressure** is a resonant-frequency shift read in the same slot as position: `US4878553A`
  runs a second phase detector on a `90°`-offset reference and takes `Vθ = atan(VJ/VH)`.
- **Digital pressure** is converted inside the pen and returned as a bit stream, and it is charged by
  the bit. `EP0967566A2`: 1024-step resolution needs "at least 512 waves to be counted", hence "a
  burst period of at least 2 mS"; "150 µS x 12, necessitating 1.8 mS"; total **3.8 ms**.

**Which mechanism a given stylus uses is a fact about the pen, and it sets the entire frame budget.**
`Deco MW`'s `X3` stylus family does not settle it in the static record — NOT MEASURED.

## What this does not grant

Read-only literature synthesis. No device access, no probe, no configuration write.
