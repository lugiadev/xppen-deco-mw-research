---
id: XPD-RES-2026-12-06-p7-sensing-coupling-02
kind: research
title: "Slot and frame arithmetic: what an EMR controller costs per coil and per position estimate"
scope: [emr, sensing, report-rate, transport]
lifecycle: active
reviewed: 2026-12-06
date: 2026-12-06
baseline: "78005ce"
evidence:
  - "external: US4878553A (Wacom, 1989) — retrieved 2026-12-06"
  - "external: EP0967566A2 (Wacom, 1999) — retrieved 2026-12-06"
  - "static: specs/results/2026-12-06-campaign-w3-digitiser-protocol/README.md"
  - "static: specs/hypotheses/XH-01-firmware-report-interval.md"
---

# Slot and frame arithmetic

Part 2 of `XPD-RES-2026-12-06-p7-sensing-coupling`. Every number below is either quoted (FACT) or
derived in place (INFERENCE). Nothing here was measured on hardware.

## 1. Slot cost

**FACT** — inputs:

- `US4878553A`: `32 µs` transmit = 16 pulses at `500 kHz`; `32 µs` receive; seven repeats; `448 µs`
  per coil selected; `48` coils per axis; `10` coils in the tracking window; X and Y alternated.
- `EP0967566A2`: `≥50 µs` transmit; `100 µs` receive; `4.4 µs` integrator discharge; `2.2 µs` MUTE
  (overlaps transmit, not additive); `7` RX coils per axis; X and Y simultaneous.

| Design | TX | RX | Clear | **Slot** | Repeats | **Per coil** |
| --- | --- | --- | --- | --- | --- | --- |
| 1989 analog, `500 kHz` | `32 µs` | `32 µs` | — | `64 µs` | `7` | **`448 µs`** |
| 1999 digital, `460.8 kHz` | `50 µs` | `100 µs` | `4.4 µs` | `154.4 µs` | `1` | **`154.4 µs`** |
| modern GD32-class (external, `W11`, unverified here) | `18` cycles | `36 µs` settle | ADC | `~130 µs` | `1` | `~130 µs` |

`448 → 154 → 130 µs` across 35 years. The transmit and ringdown terms did not move; the repeat count
did. **The per-coil floor is physical and flat; the averaging depth is not.**

## 2. Position estimate, 1999 design

**INFERENCE.**

```
t_position = 7 coils × 154.4 µs                  = 1.081 ms     → 925 Hz if that were all
```

Compare the patent's own statement of the coordinate window: "coordinates detection had to be made in
the remaining 1.2 mS". `1.081` against `1.2` — the model is `10 %` short of the stated window, which
is the overhead of A/D, multiplexer settling and firmware bookkeeping.

## 3. Frame budget and the model check

**FACT** — the patent's own breakdown:

```
pressure burst (≥512 waves for 10 bits)  2.0 ms
12 bits × 150 µs (10-bit pressure + 2-bit switch)  1.8 ms
                                        ------
telemetry                                3.8 ms
coordinates                              1.2 ms
                                        ------
frame                                    5.0 ms   → 200 Hz
```

**FACT** — declared output rate: "203 points per second where ID detection is not performed", i.e.
`1/203 = 4.926 ms`.

**INFERENCE** — run the slot model against the frame:

```
7 × 154.4 µs + 3.8 ms = 4.881 ms   → 204.9 Hz
declared                            203  Hz
error                                 0.9 %
```

Constants from three separate parts of the patent, never fitted to the rate, reproduce the shipping
product's cadence to under `1 %`. **The model is adequate to predict an EMR controller's sample rate
from its timing spec**, which is the question in miniature.

## 4. The 1989 cross-check

**INFERENCE.**

```
tracking, 2D:  2 axes × 10 coils × 448 µs =  8.96 ms  → 112 Hz
tracking, 1D:  1 axis  × 10 coils × 448 µs =  4.48 ms  → 223 Hz
global,   2D:  2 axes × 48 coils × 448 µs = 43.0  ms  →  23 Hz reacquire
```

`112 Hz` is consistent with the `UD`-series tablets of that generation, which `EP0967566A2` names as
the baseline it was built to match ("in order to achieve the same sampling speed as the UD Series").

**What the 1989 design spends on smoothing:** `448 µs` per coil against a `64 µs` slot is `7×`, all of
it analog averaging to buy SNR from an 8-bit-era converter. Digital averaging and a 10-bit A/D let the
1999 design delete that factor outright. **The single largest historical rate improvement in this class
was not a faster front end — it was spending less time per coil.**

## 5. The `4.6875 ms` line

`19200` baud 8N1 = `10 bits/byte` → `1920 B/s`.

| Frame | Bytes | Bits | Period | Ceiling |
| --- | --- | --- | --- | --- |
| 9-byte coordinate | 9 | 90 | `4.6875 ms` | **`213.33 /s`** |
| 10-byte | 10 | 100 | `5.2083 ms` | `192.00 /s` |
| 13-byte session path | 13 | 130 | `6.7708 ms` | `147.69 /s` |
| 9-byte @ `115200` | 9 | 90 | `0.78125 ms` | `1280 /s` |
| 9-byte @ `921600` | 9 | 90 | `0.09766 ms` | `10240 /s` |

**FACT (repo).** `XHW-01` measure: mean `4.74 ms` (`~211 Hz`). `4.74 ms × 19200 = 91.0 bits` against
`90` bits: **one bit of overhead, `98.9 %` line utilisation, back-to-back frames, no idle**. `USART2`
is the only baud site in the image, `0x4B00 = 19200`.

## 6. The crossover

**INFERENCE.** A 1999-class two-axis parallel scan produces `925` frames/s. At `90` bits per frame the
wire matches it at:

```
90 bits × 925 /s = 83 250 baud
```

- Below `83 kbaud`: the wire sets the output rate.
- Above `83 kbaud`: the sensing architecture sets it.
- `19200` sits `4.3×` below the crossover.

On wire capacity alone, `XHW-01` discards `~3.4×` of the output bandwidth that one bare position scan
of this class could feed — **if** the digitiser can produce it, which is unresolved.

## 7. Buffering, decimation, loss

**FACT (repo).** `XHW-01` has all three mechanisms and none of them meters:

| Mechanism | Site | Behaviour |
| --- | --- | --- |
| FIFO | `256`-byte USART2 ring at `0x200010C0` | `28` frames of headroom |
| Decimation | RTX sticky thread flags | N frames between wakeups → one service, no counter |
| Loss | `sub_8009F8C` drop-on-busy; `sub_8007108` wholesale ring clear | silent, no counter |

**INFERENCE — a FIFO hides bursts, never a sustained mismatch.** At digitiser rate `S` into a
`213.33/s` drain the ring fills after `28/(S − 213.33)` s — `150 ms` at `S = 400`, `37 ms` at `S = 950`.
Then `sub_8007108` clears it and the parser sees `0xFF` and resynchronises: a violent, unmistakable
signature. The measured stream is stable with clean framing and no clears, so **no sustained surplus
exists on the link.** Either the digitiser paces itself at or below `213.33`, or it is clocked by the
link. No third reading survives the absence of flushes.

**INFERENCE — the `19200` coincidence.** `9 bytes × 213.33 /s = 1920 B/s = 19200/10` exactly. A baud
rate landing within `1 %` of the digitiser's natural rate is the signature of a frame rate fixed first
and a wire sized to carry it. That favours "the digitiser sets the cadence" — but the reverse produces
an identical measurement, so it does not settle it. Only a baud change does.

## What this does not grant

Arithmetic on quoted constants. No device access and no measurement on `XHW-01`.
