---
id: XPD-RES-2026-12-06-p7-sensing-coupling
kind: research
title: "EMR sensing cadence vs coordinate output cadence: where the coupling actually lives"
scope: [emr, sensing, report-rate, transport, architecture]
lifecycle: active
reviewed: 2026-12-06
date: 2026-12-06
baseline: "78005ce"
evidence:
  - "external: US4878553A (Wacom, 1989) — full text retrieved 2026-12-06; timings quoted verbatim"
  - "external: EP0967566A2 (Wacom, 1999) — full text retrieved 2026-12-06; frame budget quoted verbatim"
  - "static: specs/results/2026-12-06-campaign-w3-digitiser-protocol/README.md"
  - "static: specs/results/2026-12-06-p1-stock-baseline/README.md"
  - "static: specs/results/2026-12-06-hwcampaign-w11-emr/README.md"
  - "static: specs/hypotheses/XH-01-firmware-report-interval.md"
  - "static: specs/hypotheses/XH-02-reported-exceeds-sampled.md"
  - "static: specs/devices/XHW-01-deco-mw.md"
---

# EMR sensing cadence vs coordinate output cadence

Grades used throughout: **FACT** (quoted from a retrieved primary source or a repo artifact),
**INFERENCE** (arithmetic or deduction, derivation shown), **NOT MEASURED** (no instrument here).
Two Wacom patents were retrieved in full on 2026-12-06 and are quoted verbatim. Every external
figure without a quote carries its standing next to it.

## Summary

**Sensing cadence and output cadence are not inherently coupled in this class.** The physical floor
is per-coil — roughly `130–160 µs` per coil activation for a `460–500 kHz` digital pen, `50 µs` of
it tank saturation and `100 µs` ringdown, both `Q`- and coupling-bound. Everything above that is
scheduling: how many coils form one estimate, whether X and Y run in parallel, and how much of the
frame is spent on pressure and ID telemetry.

The proof is in the vendor's own numbers. `EP0967566A2` measures its shipping product losing position
rate to a **2-bit-per-byte telemetry field**:

> "the sampling speed is 203 points per second where ID detection is not performed, this is reduced
> to 164 points per second in the event that an 8-bit ID is attached, to 137 points per second in the
> event that a 10-bit ID is attached, and to 104 points per second in the event that a 16-bit ID is
> attached."

Same silicon, same panel, same pen, same physics: **`1.95×` in position rate, bought purely by what is
scheduled into the frame**. Wacom's stated remedy was to move ID out of the per-frame stream —
decimate the slow channel to protect the fast one.

So coupling exists, but it is **contractual** (a frame budget), not **physical**. It becomes a
transport problem only when the link is slower than the chosen frame rate, which is exactly the case
on `XHW-01`: `19200 8N1` carries `213.33` nine-byte frames/s, `4.3×` slower than one bare two-axis
position scan of the documented design class.

## 1. The three couplings, stated separately

The single question in the brief is really three, and they have different mechanisms and different
fixes. Conflating them is why the literature looks contradictory.

| Coupling | Mechanism | Physical? | Fix | Primary evidence |
| --- | --- | --- | --- | --- |
| **position ↔ pressure / ID** | frame serialisation | No — scheduling | move the slow channel out of band, decimate it | `EP0967566A2`, measured `203 → 104 pps` |
| **position ↔ tilt** | tracking-window width | No — geometry, but costs time | parallel RX front ends, or accept narrower tilt | `EP0967566A2` coil-pitch passage |
| **position ↔ output** | baud < frame rate | No — transport | raise the baud | §3 arithmetic |
| **per-coil slot** | tank saturation + ringdown | **Yes** | lower `Q`, higher carrier, better coupling | `EP0967566A2`: `50 µs` + `100 µs` |

Only the last row is physics. Read that way, the answer to "can a controller sense faster than it
emits frames" is **yes, and the documented ones do** — they sense at one rate, spend part of each
frame on telemetry, and emit at `1/frame`; and where the sensor outruns the link they either pace to
the link or interpolate upward (Huion `L310`, `233 Hz` native → `467 Hz` output — external, `W11`).

## 2. The budget, in numbers

**FACT — slot cost, two verified designs and one external analogue:**

| Design | TX | Settle / RX | Clear | Slot | Repeats | Per coil |
| --- | --- | --- | --- | --- | --- | --- |
| 1989 analog, `500 kHz` (`US4878553A`) | `32 µs` | `32 µs` | — | `64 µs` | `7` | **`448 µs`** |
| 1999 digital, `460.8 kHz` (`EP0967566A2`) | `50 µs` | `100 µs` | `4.4 µs` | `154.4 µs` | `1` | **`154.4 µs`** |
| modern GD32-class EMR (external, `W11`, unverified here) | `18` cycles | `36 µs` | ADC window | `~130 µs` | `1` | `~130 µs` |

Thirty-five years moved the slot from `448 µs` to `~130–155 µs`, and essentially all of that gain came
from **dropping the seven-fold analog average**. The transmit and ringdown terms barely moved, because
they are `Q` and coupling. That is the physics floor, and it is flat.

**INFERENCE — position estimate, and a closed-loop check on the model.** 1999 design, `7` RX coils per
axis with both axes in parallel:

```
t_position = 7 × 154.4 µs                      = 1.081 ms   → 925 Hz if that were all
t_frame    = 1.2 ms coordinates + 3.8 ms telemetry = 5.0 ms   → 200 Hz
1/203 pps                                       = 4.926 ms   (declared rate)
model: 7 × 154.4 µs + 3.8 ms                    = 4.881 ms   → 204.9 Hz
```

Predicted `204.9 Hz` against a declared `203 Hz`: **`0.9 %` agreement**, from constants that were
never fitted to the rate. The slot model is adequate to predict a product's cadence from its timing
spec, which is the whole question in miniature. Derivation and the 1989 cross-check:
`02-frame-budget.md`.

**INFERENCE — where the 1999 frame goes:** coordinates `1.2 ms` (`24 %`), pressure and switches
`3.8 ms` (`76 %`). Pressure spends `2 ms` (`40 %`) counting 512 waves for a 10-bit reading and
`1.8 ms` (`36 %`) shifting 12 bits at `150 µs/bit`. **There is no wire in that budget.**

## 3. The `4.6875 ms` line

`19200` baud 8N1 = `10 bits/byte` → `1920 B/s`.

| Frame | Bits | Period | Ceiling |
| --- | --- | --- | --- |
| 9-byte coordinate | 90 | `4.6875 ms` | **`213.33 /s`** |
| 10-byte | 100 | `5.2083 ms` | `192.00 /s` |
| 9-byte @ `115200` | 90 | `0.78125 ms` | `1280 /s` |
| 9-byte @ `921600` | 90 | `0.09766 ms` | `10240 /s` |

**FACT (repo).** `XHW-01` measures `~4.74 ms` (`~211 Hz`): `4.74 ms × 19200 = 91.0 bits` against `90`
bits of frame — **one bit of overhead, `98.9 %` utilisation, back-to-back frames** (`XH-01` pass 5;
`USART2` is the only baud site, `0x4B00 = 19200`, `W3` §8).

**INFERENCE — the crossover.** A 1999-class two-axis parallel scan costs `1.081 ms`, i.e. `925`
frames/s. At `90` bits per frame the wire matches that at `90 × 925 = 83 250 baud`. **Above roughly
`83 kbaud` sensing is the limit; below it the wire is.** `19200` sits `4.3×` below the crossover.

**INFERENCE — where surplus goes, and why the stock link shows none.** `XHW-01` has all three
mechanisms and none of them meters: a `256`-byte USART2 ring (`28` frames of headroom), RTX sticky
thread flags that merge N frames into one service, and silent loss (drop-on-busy, whole-ring clear on
overflow). A FIFO absorbs a burst, never a sustained mismatch — at `S = 400/s` into a `213.33/s`
drain the ring fills in `28/(400−213.33) = 150 ms` and then `sub_8007108` clears it, which the parser
sees as a `0xFF` resync. The measured stream is stable with clean framing and no clears, so **no
sustained surplus exists on the link**: either the digitiser paces itself at or below `213.33`, or it
is clocked by the link. No third reading survives.

**INFERENCE — why `19200` looks like a matched choice.** `9 × 213.33 = 1920 B/s = 19200/10` exactly.
A baud rate landing within `1 %` of the digitiser's natural rate is the signature of a frame rate
fixed first and a wire sized to carry it. That favours "the digitiser sets the cadence" — but the
reverse produces an identical measurement, so it does not settle it.

## 4. Pressure and tilt: the key, with a correction

**FACT.** The premise in the brief is **correct for pressure and wrong for tilt**.

- **Pressure** is serialised into the frame in digital-pen designs: `2 ms` charge burst plus
  `12 bits × 150 µs = 1.8 ms`, per `EP0967566A2`. `76 %` of the frame. Out of band, the position rate
  rises up to `4.1×` on that hardware (`4.881 ms → 1.081 ms`).
- **Tilt** costs no frame time. It is read from the side lobes of the same amplitude distribution,
  and it constrains the **window width**, not the budget: `EP0967566A2` sizes the window at 7 coils
  *because* "both side lobes are included upon scanning seven coils". Shrinking to 5 buys rate and
  loses tilt — the trade the community firmware makes (`W11` §5, external).

Analog pens carry pressure almost free: `US4878553A` reads it in the same slot via a `90°`-offset
phase detector, `Vθ = atan(VJ/VH)`. Digital pens pay `3.8 ms` for it. **Which mechanism the `Deco MW`
stylus uses is a fact about the pen, and it sets the whole budget.**

## 5. Conclusion, and what would settle it for `XHW-01`

1. **The physical ceiling is per-coil**, `~130–160 µs` per slot, `Q`-bound, flat since 1999.
2. **The frame ceiling is a design choice**, spanning `1.95×` on documented identical hardware and `7×`
   on averaging policy (`448 µs → 64 µs` per coil in 1989 by dropping the seven-fold average).
3. **The output ceiling is transport**, binding only when the link is slower than the chosen frame
   rate. On `XHW-01` it is: `213.33/s` against a class floor of `925/s`.

**For `XHW-01`:**

- **FACT.** Output ceiling `213.33` frames/s; device runs at `98.9 %` of it.
- **INFERENCE.** That line is `4.3×` slower than one bare position scan of this architecture class.
- **NOT MEASURED.** Whether the digitiser can feed a faster line. Two candidates survive, one
  experiment apart.

| Outcome of a baud change | Reading |
| --- | --- |
| frame rate rises, line stays saturated | digitiser has headroom; **the wire was binding** |
| frame rate unchanged, line occupancy falls | digitiser self-clocks; **the wire was matched, not binding**; ceiling is inside the chip |
| rate rises then plateaus at a non-baud value | both limits real; the plateau **is** the digitiser's rate |

This is one constant (`0x4B00`) and it is reversible; it is a `device-write` and runs only from an
accepted plan. A passive alternative — probing the digitiser's TX line — needs a `hardware-mod`,
and at `98.9 %` occupancy it yields the same answer the baud change gives for free.

**One prediction worth recording.** If the baud experiment shows headroom and the plateau lands on a
clean divisor of `72 MHz` or of the digitiser's own crystal, that divisor is the parameter to hunt for
in the `31`-byte session blob (`W3` §6.1) — the only writable configuration the firmware offers. If
the plateau lands at `220`, the `HW0868` datasheet ceiling that `W11` names as the best candidate part
is the wall, and no protocol or transport change reaches past it.

## 6. Standing of each claim

| Claim | Grade | Basis |
| --- | --- | --- |
| 1989 slot `448 µs`, 7 repeats, `48` coils, `10`-coil tracking, X/Y alternated | FACT | `US4878553A`, quoted |
| 1999 slot `50 + 100 + 4.4 µs`; 7 coils/axis; axes parallel; `1.2 ms` coordinates | FACT | `EP0967566A2`, quoted |
| 1999 telemetry `2 ms` + `1.8 ms` = `3.8 ms` | FACT | `EP0967566A2`, quoted |
| Rate falls `203 → 164 → 137 → 104 pps` with 8/10/16-bit ID | FACT | `EP0967566A2`, quoted |
| Carrier `460.8 kHz` derived from the `3.6864 MHz` RS-232 clock | FACT | `EP0967566A2`, quoted |
| Slot model predicts `204.9 Hz` vs declared `203 Hz` | INFERENCE | `0.9 %`, derivation in `02` |
| `Q ≈ 30–150` from the `100 µs` ringdown window | INFERENCE | `Q = ωτ/2`, decay criterion stated |
| `83 250` baud crossover | INFERENCE | `90 bits × 925/s` |
| `XHW-01` at `213.33/s`, `98.9 %` utilisation, `19200 8N1` | FACT (repo) | `XH-01` pass 5, `W3` §8 |
| No sustained digitiser surplus on the stock link | INFERENCE | absence of ring flushes, `XH-01` pass 6 |
| `HW0868` `220 dots/s` applies to `XHW-01` | unverified | `W11`, best candidate part only |
| Modern CFW slot `~130 µs`, 6 coils/axis, 1 kHz | unverified here | `W11` §1.2, external |
| Digitiser host-clocked vs self-clocked | NOT MEASURED | no schematic, no probe, no contact |

## Files

1. `01-acquisition-cycle.md` — the slot sequence, tracking window, tilt geometry, pen-telemetry
   mechanisms, with the patent passages quoted in full.
2. `02-frame-budget.md` — slot arithmetic, both designs worked out, the `0.9 %` model check, `Q` from
   the ringdown window, the `4.6875 ms` table and the crossover.
3. `03-coupling-regimes.md` — documented cases by regime (decimation, 1:1, continuous vs on-change),
   and what each one establishes.

## What this does not grant

Evidence only. No device access, no baud change, no configuration write, no hardware probe, no
firmware modification was performed or is authorised by this document. The baud experiment described
in §5 is a `device-write` and runs only from an accepted plan with an owner gate. Neither the
digitiser's native scan rate nor its output pacing has been measured on `XHW-01`.
