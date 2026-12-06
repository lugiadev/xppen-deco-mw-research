---
id: XPD-RES-2026-12-08-rc-integrated
kind: research
title: "Integrated performance firmware release candidate: the SOF emitter, the header-validated parser and a bounded causal resampler in one image, with mode 0 proved to be the stock stream and every behavioural number labelled by the instrument that produced it"
scope: [firmware, report-rate, resampling, latency, usb, patch]
lifecycle: active
reviewed: 2026-12-08
date: 2026-12-08
baseline: XA-f6e8eb565043
evidence:
  - "auto: bun run scripts/build/build.ts rc — verification ok, 735 changed bytes, all declared"
  - "auto: py scripts/verify/capstone_verify.py artifacts/builds/rc-3924e81e52f6.bin artifacts/blobs/deco-mw/ic902-main-f6e8eb565043.bin — 247 checks, 0 failed"
  - "auto: py scripts/verify/capstone_verify.py --self-test (same pair) — every check shown to fail on a corrupted copy"
  - "auto: py scripts/patches/rc/assemble.py --check — 688 bytes across 3 caves, sources and rcBytes.ts agree"
  - "auto: bun test scripts — 396 pass, 0 fail (20 of them in scripts/patches/rc/rc.test.ts)"
  - "offline: bun run scripts/patches/rc/bench.ts over artifacts/captures/p1-20261206T020502Z-usbpcap-win{A,B,C,D}.pcap, eight selector values, four windows"
  - "static: artifacts/builds/rc-3924e81e52f6.bin @0x0800F4A0..0x0800FCDF — the four caves, disassembled in this dossier"
  - "static: artifacts/builds/rc-3924e81e52f6.manifest.json — op list, byte diff, seven pipeline checks"
  - "static: artifacts/blobs/deco-mw/ic902-main-f6e8eb565043.bin @0x08009FA0 and @0x080050EA — the two hook sites"
  - "provisional: every positional, overshoot and rate number outside §5.2 is a model; none is a device run"
---

# The integrated release candidate

Grades used throughout, as everywhere in this repo. **FACT** — read at a named address, closed by
arithmetic, or reported by a named tool on this disk. **MODEL** — produced by a simulation whose
arithmetic is pinned to the listing, against synthetic truth, or against a capture with a stated
frame model. **UNVERIFIED** — nothing on this machine can settle it. **No tablet was touched**, no
firmware was written, and nothing here is a measurement of the device.

---

## 0. The answer

One image, three features, four selector values, and one build.

| | |
|---|---|
| Artifact | `artifacts/builds/rc-3924e81e52f6.bin` |
| sha256 | `3924e81e52f69e70cbbd9fb631c5113b17106aa058bf47a8c9bcc6fa1dc2551c` |
| Size / CRC16-CCITT | `131072` B / `0xc753` |
| Input | `artifacts/blobs/deco-mw/ic902-main-f6e8eb565043.bin`, sha256 `f6e8eb56…4c850` |
| Changed bytes | **735**, every one declared by the patch and accounted for |
| Patch id | `rc` — `bun run scripts/build/build.ts rc` |
| Capstone | **247 checks, 0 failed**; self-test catches every check on a corrupted copy |
| Model tests | **396 pass, 0 fail** (`scripts/patches/rc/rc.test.ts` is 20 of them) |
| Executed on silicon | **never** |
| Flashed | **never** |

The verdict in one line: **the release candidate is buildable and structurally verified, and its
performance claim is a model result — −0.835 mm mean displayed-cursor error against mode 0, and
−1.18 ms mean lag against a plain hold at the same 1 kHz cadence — on the four captured windows.**
The structural claim is verified. The performance claim is not, because it was not run on a tablet.

An earlier build of the same tree, `rc-07485ac507fc`, is superseded and kept for the record: it read
`bits 0..2` of the selector and therefore mapped selector 4 to a 125 Hz cadence instead of the stock
gate. `rc-3924e81e52f6` reads `bits 0..1` and tests bit 2 as a hold flag, which is what §2 documents.

---

## 1. What is in the image

Four caves and four branch sites. Nothing else, and in particular **no diagnostic counter**: the
`counters` caves at `0x0800F400`/`0x0800F460` are not in this build and `rc.test.ts` asserts that no
op touches `0x0800F400..0x0800F45F`. Instrumentation is not a performance feature.

| Address | Size | What it is |
| --- | ---: | --- |
| `0x080050EA` | 4 | IRQ67 vector body: `B.W sub_80052A4` → `BL sof_tick` |
| `0x08009FA0` | 4 | `sub_8009F8C`: `BL sub_8006B40` → `BL rc_emit`, the only call site of the gate |
| `0x080099A0` | 4 | parse site: `LDRB R0,[R5] ; CMP R0,#0xA0` → `B.W` header cave |
| `0x0800F4A0` | 42 | header cave (Build E, imported from `scripts/patches/headervalidate.ts` unchanged) |
| `0x0800F600` | 110 | `sof_tick` — **byte-identical to the emitter's**, asserted at assembly time |
| `0x0800F800` | 346 | `rc_emit` — the emitter plus the REAL/SYNTHETIC split |
| `0x0800FC00` | 232 | `rc_extrap` — the bounded causal resampler |

All of it inside `FREE_FLASH 0x0800ED40..0x0801BFFF`, clear of the scatter volumes, the settings
block and the bootloader. The bootloader and settings regions are byte-identical to stock in the
built image, the vector table still reads `SP=0x200046c0` / `reset=0x08003985`, and the verifier
checks all three on every build.

### State block, `0x200046E0..0x200046FF`

The emitter's layout, with three of its reserved bytes now carrying the resampler's history. **No
byte moves and the block does not grow**, so the RC costs exactly the RAM the emitter already cost.

| Offset | Width | Field | Owner |
| --- | --- | --- | --- |
| `+0x00` | u8 | selector: bits 0..1 cadence, bit 2 hold flag | emitter |
| `+0x01` | u8 | `prevDt` — ticks between the last two real samples, 0 = none | **resampler** |
| `+0x02` | u16 | `sofTick` | emitter |
| `+0x04` | u16 | `lastEmit` | emitter |
| `+0x06` | u8 | `cacheValid` | emitter |
| `+0x07` | u8 | reserved | — |
| `+0x08` | u16 | `cacheTick` | emitter |
| `+0x0A` | u16 | reserved | — |
| `+0x0C..+0x17` | 12 B | the cached report | emitter |
| `+0x18` | u16 | `prevX` — X of the sample before the cached one | **resampler** |
| `+0x1A` | u16 | `prevY` | **resampler** |
| `+0x1C` | u32 | magic `0x31504458`; a mismatch zeroes `+0x00..+0x1B` | emitter |

`prevDt`, `prevX` and `prevY` are zeroed by the same magic-guard reset, so a cold boot cannot
present the extrapolator with a stale velocity.

---

## 2. The mode table

Selector: **one byte at `0x200046E0`**, read on every emit opportunity. Bits 0..1 pick the cadence,
bit 2 disables extrapolation, bits 3..7 are not read. There is no other switch and no host command:
writing the byte is the entire interface.

| Selector | Cadence | Period | Extrapolation | What it is for |
| ---: | --- | ---: | --- | --- |
| **0** | native | — | **off** | **Stock behaviour.** `sub_8006B40` and nothing else: the panel's own report, on the frame it is popped, byte for byte |
| **1** | 250 Hz | 4 ticks | on | Lowest cadence at which the extrapolator still has a live sample; the cadence A2 measured |
| **2** | 500 Hz | 2 ticks | on | The knee. Past it a doubling returns under half a millimetre |
| **3** | 1000 Hz | 1 tick | on | Every USB frame carries a report; the best measured accuracy and lag. **This is the performance mode** |
| 4 | native | — | off | Identical to 0. Bit 2 with a native cadence has nowhere to act |
| 5 | 250 Hz | 4 ticks | off | **A/B control.** The shipped emitter's output at 250 Hz, inside this image |
| 6 | 500 Hz | 2 ticks | off | A/B control at 500 Hz |
| 7 | 1000 Hz | 1 tick | off | A/B control at 1000 Hz — a plain hold at 1 kHz |

**How to select it.** The byte is ordinary RAM at `0x200046E0`, above the initial stack pointer and
outside `.bss`, so nothing zeroes it after the magic guard has run. It is written with whatever the
operator already has (SWD, or a debug build of the emitter's arming path); the RC adds no writer of
its own. Selector `1..3` is the performance configuration; selector `0` is the safe one and is the
state after a magic-guard reset, because the guard zeroes `+0x00`.

Bit 2 exists so that an A/B run on the tablet never needs two images. Selector 3 and selector 7
differ by one RAM byte and produce, respectively, an extrapolating and a holding 1 kHz stream.

The divider is `period = 1 << (3 - (selector & 3))`, counted in 1 ms SOF ticks against `lastEmit`.
It does not drift, because the SOF *is* the host's frame clock.

---

## 3. Mode 0 is stock — the proof, split by what actually proves it

There are three separate claims hiding inside "mode 0 is stock", and they have three different
grades. Collapsing them would be the dishonest move.

**FACT — mode 0 takes stock's code path and no other.** In `rc_emit` the selector is masked with
`#3` and a zero result branches to `native`, whose entire body is
`mov r0,r6 ; bl sub_8006B40 ; cbz r0,out ; bl capture ; movs r0,#1 ; b out`. `sub_8006B40` is stock's
own one-report-per-frame gate and drain. The only thing added is `capture`, which reads
`0x200015D4` and writes `0x200046E0..` — it never writes the report buffer, the endpoint or the
busy byte.

**FACT — the extrapolator is unreachable from mode 0.** `0x0800FC00` is called from exactly one
place in the image, and `assemble.py` asserts that count. That call sits in the `synthetic` arm of
`cadence`, and `cadence` is entered only after `ands r0,r0,#3 ; beq.w native` has failed. There is no
path from `native` to `synthetic`.

**FACT — the SOF hook does not arm the endpoint in mode 0.** `sof_tick` tests the selector byte and
`beq done` before the class-slot pulse, so with selector 0 the endpoint is only ever armed by stock's
own path.

**OFFLINE — the emitted stream is byte-identical to stock, on all four windows.** The model drives
the panel's own captured reports through the transcribed machine and compares every emitted 12-byte
payload against the input record it corresponds to:

| Window | Result |
| --- | --- |
| A | **identical** — 2534 reports, all 12 bytes identical, none manufactured |
| B | **identical** — 2531 reports, all 12 bytes identical, none manufactured |
| C | **identical** — 2185 reports, all 12 bytes identical, none manufactured |
| D | **identical** — 2427 reports, all 12 bytes identical, none manufactured |

Selector 4 produces the identical stream, as it must: same branch, same code.

**What this does not claim.** Mode 0 is not *free*. `sof_tick` still runs at the top of every SOF
interrupt — the magic check, the `GINTSTS` read and the tick — and `capture` still runs on every
popped report. Mode 0 is byte-identical **in what leaves the device**, not zero-cost. Nobody has
measured the added interrupt time, and this dossier does not price it.

---

## 4. The resampler, as implemented

`rc_extrap`, 232 bytes at `0x0800FC00`, reached only from the synthetic arm of `rc_emit` with the
report buffer already holding a copy of the cached report.

**The estimator.** `now + d · min(age,5) / dt`, first order, where `d` is the step between the last
two real samples and `age`/`dt` are in 1 ms ticks. No acceleration term and no direction gate: the
turn cosine reads 1.000 at the sample *before* a reversal and only flips a slot later, so a gate
fires after the overshoot it was meant to prevent. Suppression is a distance bound instead.

**The gates, in order, and there is no fourth.** Each one is a branch in the listing.

| Gate | Test | Why |
| --- | --- | --- |
| no history | `prevDt == 0` → hold | no previous sample, no velocity |
| stall | `prevDt > 7` → hold | 1.6 × 4.716 ms = 7.5 ms; a step across a stall is a pause averaged with a jerk |
| motion floor | `L1(d)·5 < dt·8` → hold | 8 mm/s at 200 counts/mm; quantisation noise on a resting pen is not motion |
| horizon | `tau = min(age, 5)` | one nominal period; past it the pen may have stopped and nothing has said so |

**The bound.** The predicted offset is capped so that `|eX| + |eY| ≤ 800` counts, then rescaled by
`(800 << 8) / m`. 800 counts is 4 mm at 200 counts/mm. Because `L1 ≥ L2`, this is a radial cap that
can only be tighter than 4 mm: 4 mm on an axis, 2.83 mm on a 45° diagonal. It binds above roughly
848 mm/s on an axis and is inert below that, which is the same knee the A2 sweep found.

**The arithmetic is integer throughout.** `q = (tau << 8) / dt` is Q8, the two multiplies are
followed by an arithmetic shift, and the two divides are `UDIV`. See §6 for why that last sentence is
the one unverified thing in this section.

**Byte discipline.** Only bytes 2..5 are ever written — X and Y, little-endian u16, unchanged
encoding, clamped to `0..40640` and `0..25400`. Pressure (13-bit payload `+8192`, bytes 6..7), tilt
(i8, clamped by the panel to ±0x3C; measured range in the captures was −18..59), the report class in
byte 1 and bytes 10..11 are whatever the panel sent. `rc.test.ts` asserts that bytes
`0,1,6,7,8,9,10,11` are untouched by a successful prediction.

**A note on the field widths in the brief.** The brief names X 15-bit and Y 14-bit. Those are the
*digitiser's* native widths at 110 counts/mm (203.2 × 110 = 22,352; 127 × 110 = 13,970). After the
port-4 router's `floor(raw × 20/11)` the value on the wire is in the 200 counts/mm space, where the
domain is 0..40,640 and 0..25,400 — and the captures contain `X = 33,078`, which a 15-bit field
cannot hold. So the shipped clamp is the wire domain, not the native one: clamping to 32,767 would
truncate measured data. The **byte encoding is identical either way**, which is what "the same field
encoding" buys.

**No interpolation.** On a frame-locked emitter the closing report of a bracket can never have
arrived by the frame the value must leave on, so a bracketed estimator degenerates to an exact hold
at every cadence. That was measured in A2 and it is not revisited here.

---

## 5. The benchmark

`bun run scripts/patches/rc/bench.ts`. Eight selector values × four windows, over the panel's own
captured report trains. The instrument is `scripts/patches/rc/fwModel.ts`, a transcription of the
listing — the tests in §7 pin it with hand-computed vectors, so the tables below measure the
algorithm that is in the binary and not a neighbour of it.

### 5.1 Stream shape

Every row is a **model of the emitter over a real capture**. `REAL` = the panel's own 12 bytes;
`SYNTHETIC` = a report manufactured on that frame, whether extrapolated or held; `STALE` = a report
whose contact bit was cleared after 64 ticks.

| mode | window | emitted/s | REAL | SYNTHETIC | STALE | extrapolated | lag mean ms | lag p95 ms |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| m0 native | A | 210.9 | 2534 | 0 | 0 | 0 | 1.00 | 1.00 |
| m0 native | B | 210.8 | 2531 | 0 | 0 | 0 | 1.00 | 1.00 |
| m0 native | C | 182.1 | 2185 | 0 | 0 | 0 | 1.00 | 1.00 |
| m0 native | D | 202.3 | 2427 | 0 | 0 | 0 | 1.00 | 1.00 |
| m1 250 Hz | A | 250.0 | 631 | 2371 | 0 | 0 | 3.20 | 5.00 |
| m1 250 Hz | B | 250.0 | 643 | 2357 | 0 | 2252 | 1.18 | 1.00 |
| m1 250 Hz | C | 250.0 | 562 | 2422 | 14 | 2085 | 2.97 | 11.00 |
| m1 250 Hz | D | 250.0 | 1175 | 1823 | 0 | 795 | 2.49 | 5.00 |
| m2 500 Hz | A | 500.0 | 1844 | 4161 | 0 | 0 | 2.80 | 5.00 |
| m2 500 Hz | B | 500.0 | 693 | 5307 | 0 | 5070 | 1.19 | 1.00 |
| m2 500 Hz | C | 500.0 | 1626 | 4344 | 27 | 3724 | 2.87 | 11.00 |
| m2 500 Hz | D | 500.0 | 1772 | 4225 | 0 | 1818 | 2.76 | 5.00 |
| **m3 1000 Hz** | A | 1000.0 | 2533 | 9477 | 0 | 0 | 3.03 | 5.00 |
| **m3 1000 Hz** | B | 1000.0 | 2530 | 9471 | 0 | 9049 | **1.18** | 1.00 |
| **m3 1000 Hz** | C | 1000.0 | 2184 | 9755 | 55 | 8404 | **2.93** | 11.00 |
| **m3 1000 Hz** | D | 1000.0 | 2426 | 9569 | 0 | 4097 | **2.91** | 6.00 |
| m7 1000 Hz hold | A | 1000.0 | 2533 | 9477 | 0 | 0 | 3.03 | 5.00 |
| m7 1000 Hz hold | B | 1000.0 | 2530 | 9471 | 0 | 0 | 3.04 | 5.00 |
| m7 1000 Hz hold | C | 1000.0 | 2184 | 9755 | 55 | 0 | 4.86 | 13.00 |
| m7 1000 Hz hold | D | 1000.0 | 2426 | 9569 | 0 | 0 | 3.84 | 7.00 |

Modes 4, 5 and 6 are row-for-row identical to 0, 1 and 2 on every count and are omitted.

**Reading it.**

- **At 1000 Hz every real sample is emitted verbatim** — mode 3 window A emits 2533 REAL reports from
  2534 captured samples. The cadence is now longer than the sample interval, so nothing is lost to
  the grid. That is the whole reason 1000 Hz is the performance mode.
- **`REAL` fraction is not the quality measure.** At 250 Hz only 21 % of emissions coincide with a
  sample arrival — 631 of 2534 samples land on a 250 Hz tick — so 79 % of the stream is
  manufactured. That sentence would read as a scandal if it stopped there. It is the information
  budget: 212 Hz of independent samples cannot become 250 Hz of measurements, and the manufactured
  majority is where the extrapolator earns its keep (§5.2, §5.3).
- **The `extrapolated` column is 0 % in window A for every mode, and that is correct.** Window A is
  the near-stationary capture (80.7 % duplicate payloads, longest identical run 283): the step
  between samples is below the 8 mm/s floor, so the extrapolator holds. A hold and a zero-distance
  prediction are the same number, so no accuracy is lost by refusing.
- **Lag is `arrival − claim`, and on its own it flatters mode 0.** A stock report is emitted on the
  frame it was popped, so its claim is that frame and its lag is the 1 ms of wire. A 1 kHz hold
  re-sends an *old* sample every frame and claims that sample's instant, so its lag is the sample's
  age. Mode 0 and mode 7 therefore show 1.00 and 3.03 ms lag while displaying **exactly the same
  position at every instant** (§5.3, where their error is identical). Lag measures what the emitter
  says about itself; §5.3 measures what the host shows. Both are printed because neither is
  sufficient.

### 5.2 Error at the sample instants — real truth

One withheld report at a time, over every interior report of every window (9,673 probes in total,
none synthetic). The withheld report is the truth. The value compared against it is whatever the host
was displaying at the instant it would have landed.

| mode | A | B | C | D | pooled mean |
| --- | ---: | ---: | ---: | ---: | ---: |
| m0 native | 0.001 / 0.010 | 0.426 / 0.774 | 3.307 / 6.147 | 0.251 / 1.303 | **0.996** |
| m1 250 Hz | 0.001 / 0.010 | 0.130 / 0.347 | 1.659 / 4.511 | 0.115 / 0.601 | **0.476** |
| m2 500 Hz | 0.001 / 0.010 | 0.116 / 0.278 | 1.366 / 4.501 | 0.099 / 0.460 | **0.395** |
| m3 1000 Hz | 0.001 / 0.010 | 0.085 / 0.210 | 1.323 / 4.501 | 0.095 / 0.408 | **0.376** |
| m4..m7 (hold) | 0.001 / 0.010 | 0.426 / 0.774 | 3.307 / 6.147 | 0.251 / 1.303 | **0.996** |

Mean / p95 millimetres. All four hold modes return the identical number because a hold re-sends the
same bytes: *which* tick it re-sends them on changes the lag, never the position. That row is the
control that says the extrapolating rows are doing work and not bookkeeping.

**What this table is and is not.** It asks "when a real measurement exists, how far is the cursor
from it". By construction the hold is one sample behind at that instant and the predictor is one step
ahead, so the predictor wins — that is a statement about *display* error measured at sample instants,
which is the question a player asks. It is **not** the A2 sample-instant result, which scored every
value at its own claim instant and found a hold exact there by definition. Both statements are true
and they are answers to different questions; quoting either as the other would be the error.

Window C dominates every row (it is the stall-heavy window, 14.1 % missing slots), and it is where
the extrapolator buys most: 3.307 → 1.323 mm.

### 5.3 Error at every display instant — MODEL

Six analytic trajectories — straight lines at 60, 200, 400, 750 and 1100 mm/s, and a 400 mm/s
reversal — each sampled on the window's own real arrival times, ±0.5 count of sensor noise, compared
against closed-form truth at every millisecond of wall clock.

**Every number in this table is MODEL.** The truth is synthetic by construction; a capture only knows
where the pen was when it reported.

| mode | A | B | C | D | pooled mean | vs m0 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| m0 native | 1.431 | 1.437 | 2.226 | 1.782 | **1.719** | — |
| m1 250 Hz | 1.302 | 1.316 | 2.124 | 1.610 | **1.588** | −0.131 |
| m2 500 Hz | 0.812 | 0.853 | 1.599 | 1.164 | **1.107** | −0.612 |
| m3 1000 Hz | 0.589 | 0.596 | 1.403 | 0.949 | **0.884** | **−0.835** |
| m5 250 Hz hold | 2.222 | 2.224 | 3.003 | 2.180 | **2.407** | +0.688 |
| m6 500 Hz hold | 1.560 | 1.784 | 2.343 | 1.906 | **1.898** | +0.179 |
| m7 1000 Hz hold | 1.432 | 1.437 | 2.227 | 1.782 | **1.719** | **0.000** |

**The two findings that matter, and one that is easy to miss.**

1. **The resampler is what makes a raised cadence worth having.** A plain hold at 1 kHz (mode 7) is
   *exactly* mode 0 — 1.719 mm, to three decimals, on every window. Raising the emission rate without
   predicting anything changes nothing the player can see; it only adds 47 k reports per window of
   bus traffic — 9,476 extra reports per window. With the resampler, 1 kHz is the best mode on all
   four windows.
2. **A raised cadence without the resampler is worse than stock, not neutral** at 250 and 500 Hz
   (2.407 and 1.898 mm against 1.719). The divider does not delay the *cache*, but it does delay the
   *emission*, and a hold at a divider is a staleness multiplier. This is the argument against ever
   shipping the divider alone.
3. **500 Hz is the knee.** 250 → 500 Hz buys 0.481 mm; 500 → 1000 Hz buys 0.223. Both are real; the
   first is worth twice the second and costs half the bus traffic.
4. **Lag, compared like for like.** Against the same 1 kHz cadence, the resampler cuts mean lag from
   **3.69 ms (mode 7) to 2.51 ms (mode 3)** — pooled over the four windows. Against mode 0 the lag
   numbers are not comparable at all: mode 0 emits only fresh reports, so its 1.00 ms is the wire and
   nothing else. The honest comparison against mode 0 is the error column, and there mode 3 wins by
   0.835 mm.

### 5.4 Stale reports

The 64-tick bound fired **more often the higher the cadence**, because a higher cadence emits more
reports per unit of silence: 0 at native, 14 at 250 Hz, 27 at 500 Hz and **55 at 1000 Hz**, all in
window C, which is the only window with gaps longer than 64 ms. Each one is the cached report with
byte 1 bit 0 cleared — a release, not a frozen contact frame — and none is ever extrapolated. The
count is identical for mode 3 and mode 7, because the stale gate runs before the extrapolation gate.

---

## 6. What is verified by what

### 6.1 Verified by Capstone 5.0.7 — a decoder this project did not write

`py scripts/verify/capstone_verify.py artifacts/builds/rc-3924e81e52f6.bin
artifacts/blobs/deco-mw/ic902-main-f6e8eb565043.bin` → **247 checks, 0 failed**.

- every changed byte region decodes to valid Thumb with no undefined instruction;
- every branch target is inside the image, halfword-aligned, lands on a decodable instruction, and —
  when it lands in free flash — on bytes **this build wrote**;
- every PC-relative literal holds a RAM or flash address;
- bootloader `0x08000000..0x08003420` and settings `0x0801C000..0x0801C7FF` byte-identical to stock;
- vector table `SP`/`reset` unchanged; no changed byte inside a declared scatter span.

The verifier's own self-test (`--self-test`) is run against this image; it catches all ten named
corruptions. That required a fix, disclosed in §6.4.

### 6.2 Verified by Keystone 0.9.2 + Capstone at assembly time

`py scripts/patches/rc/assemble.py`:

- the cave contains only mnemonics on an explicit allow-list, starts with a prologue, makes no
  PC-relative load, and calls nothing outside a declared set of stock addresses;
- `0x0800FC00` has exactly one call site in `rc_emit`;
- the RC's `sof_tick` is **byte-identical** to `scripts/patches/emitter/emitterBytes.ts` — the SOF
  cave is the shipped one, not a re-derived copy;
- `--check` fails if `rcBytes.ts` drifts from the sources, and passes now (688 bytes, 3 caves).

### 6.3 Verified by the patch pipeline

`bun run scripts/build/build.ts rc`: 735 changed bytes, all declared, all inside the application
region or a declared cave, no overlap, stock hash pinned.

### 6.4 Verified by model and test only — **not** on silicon

Deliberately listed as one block so it cannot be mistaken for a measurement:

- every behavioural number in §5;
- the mode-0 stream identity in §3;
- `fwModel.ts`'s arithmetic, pinned by 20 hand-computed vectors in `rc.test.ts` (gate boundaries,
  UDIV truncation, the Q8 rescale, the diagonal bound, both clamps, the stale bound, the divider);
- the state-block layout, by assertion.

**A fix to the verifier, disclosed.** `capstone_verify.py`'s self-test hard-coded its three
code-shaped corruptions to the `counters` caves at `0x0800F400`. On any build that does not use those
caves — including the already-shipped `headervalidate-19e6b093b171`, and this one — one of them
silently stopped proving anything, and the self-test reported `SELF-TEST FAILED: 1 check(s) cannot
fail`. It now derives the cave address from the first changed run in free flash and plants a real
literal pool rather than corrupting a word that may not be one. All five built images now pass 10/10,
including the two that previously failed. This strengthens the instrument; it does not change any
check it makes.

### 6.5 Unverified — nothing on this machine can settle it

1. **`UDIV` on this silicon.** The stock image contains **zero** `udiv`/`sdiv` instructions and no
   `__aeabi_idiv` helper. `rc_extrap` adds a class of instruction that has never executed on this
   device. It is architecturally mandatory on ARMv7E-M, and XHW-01 records the MCU as an AT32F415
   (Cortex-M4F), and Keystone encodes it in V8 mode while Capstone decodes the word back to
   `udiv rD, rN, rM`. That is three converging lines, not an execution. **This is the single largest
   unverified risk in the image**, and it is why `rc.test.ts` pins the arithmetic against integer
   division rather than against the instruction.
2. **Everything about the device.** Enumeration, host HID parsing, pressure, tilt, hover, buttons,
   sleep/wake, reconnect. No compatibility claim beyond byte-identity is made anywhere in this repo
   and none is made here.
3. **Timing cost.** The ISR additions (SOF hook, one divide pair per emitted report) are unpriced.
   The emitter dossier's ~642 cy/report figure is stock; +0 is not claimed.
4. **The ring model.** The benchmark models one FIFO popped at most once per tick. Stock pops ring A
   then ring B; a tick in which both hold a record drains one of them. That never happens at
   212 Hz against 1 kHz, but it is a modelling assumption, not a verified fact.
5. **`sub_8008784`'s return convention.** 1 = a record landed. Taken from the shipped emitter, not
   from a decompilation of that function.
6. **Recovery.** Unchanged from `XPD-RES-2026-12-08-rc-release-readiness`: the program command
   verifies nothing, there is no watchdog, and `HardFault` is `B .`. A build that is verified here
   is still a one-way door on a device whose recovery is not established.

---

## 7. Reproduce

```
py scripts/patches/rc/assemble.py --check                      # sources == rcBytes.ts
bun run scripts/build/build.ts rc                              # artifacts/builds/rc-<sha12>.bin
py scripts/verify/capstone_verify.py artifacts/builds/rc-3924e81e52f6.bin \
   artifacts/blobs/deco-mw/ic902-main-f6e8eb565043.bin         # 247 checks, 0 failed
py scripts/verify/capstone_verify.py --self-test <same pair>   # every check shown to fail
bun test scripts/patches/rc                                    # the arithmetic, 20 vectors
bun run scripts/patches/rc/bench.ts                            # §5, ~7 s
```

## What this does not grant

No device interaction, no firmware write, no flashing, no DFU, no protection change, no clock change,
no hardware modification, no publication of a patch or firmware outside this machine. It is a build,
a verification record and a set of offline benchmarks. It is not an authorization, and the recovery
gate that blocked the previous release candidate is still open.
