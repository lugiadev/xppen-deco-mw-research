---
id: XPD-RES-2026-12-08-a5-instrumentation-modes-simulator
kind: research
title: "Telemetry simulator: the fault taxonomy, the detection table, and the three things the counters cannot see"
scope: [telemetry, simulation, report-loss, usart2]
lifecycle: draft
reviewed: 2026-12-08
date: 2026-12-08
part: simulator
baseline: XA-f6e8eb565043
evidence:
  - "offline: scripts/telemetry/run.ts — every number in §4 and §6 is that program's output"
  - "offline: scripts/telemetry/freeBytes.ts — 9677 reports, bytes 10 and 11 constant 0x00"
  - "static: XA-f6e8eb565043 — sub_8009878 (per-byte callback), sub_8007108 (wholesale ring clear), sub_800990C (58-case dispatch)"
  - "device: artifacts/manifests/XA-0f845c07784c-p1-a.md and the three sibling windows — 211 Hz cadence, 4.77 ms mean, 1 ms quantised"
---

# The model, and what it refuses to conclude

## 1. What is modelled, and from where

| Stage | Model | Source |
| --- | --- | --- |
| panel | paced frames, 4.733 ms period, 10 bytes, optional ±300 µs jitter | 211 Hz capture cadence (P19 §6) |
| wire | 115200 8N1, 86.8 µs per byte | `0x0001C200` in the init image (P19 §2.1) |
| parser entry | called from the per-byte RX callback, so a parse starts the moment ten bytes are buffered | `sub_8009878`, W4 §3 |
| parse cost | 10.4 µs (~750 cycles at 72 MHz) | W4, P22 |
| ring clear | every parse attempt clears all 256 bytes; a byte arriving inside the 10.4 µs window is destroyed | `sub_8007108`, W3 |
| sentinel | a count of `0xFF` is a resync, not a parse | `sub_8009878`, W3 |
| dispatch | 58 slots, 32 reach the merge block, 26 fall to `loc_8009920` | W3 §3.2 |
| builder | one report per successful parse, `sub_80069A8` case 4 | P19 §5 |
| host | one completion per 1 ms USB frame | P1 captures |

This is a model of a *proposed* firmware running on a device we cannot interrogate. It is not a
measurement and it is not evidence about the panel. What it can do is make the counter design
falsifiable before anyone flashes a patch: if the pair cannot separate the mechanisms in a world
where the answer is known, it will not separate them in a world where it is not.

```
bun run scripts/telemetry/run.ts     # horizons, counters, detection table
bun run scripts/telemetry/freeBytes.ts   # the two bytes really are zero
bun test scripts/telemetry           # 9 invariants
```

## 2. The fault set

Each fault is injected at the physical stage where it would happen, so the counters see exactly what
a real one would produce.

| Fault | Where it happens | What a host-only measurement sees |
| --- | --- | --- |
| `panel-skip` | the panel does not sample or does not send a frame | one longer gap |
| `bad-type` | the panel sends a frame whose type byte is one of the 26 the dispatch drops | one longer gap, identical |
| `byte-loss` | one byte never arrives at the MCU | one longer gap, then the stream stops |
| `endpoint-busy` | the firmware builds a report and the endpoint refuses it | one longer gap, identical to the other three |
| `back-to-back` | the panel stops pacing and saturates its own UART | continuous random-looking loss |

Four of the five are indistinguishable from the host today. That is the campaign's problem stated
as a test fixture.

## 3. The result that changes the campaign's shortlist

**The parser does not hunt for a header.** It takes `ring[0]` as the header, dispatches on it, and
clears the entire ring on every attempt — including the attempts that build nothing. So a stream
shifted by one byte stays shifted: each window begins on a payload byte, which is below `0x80`, which
flushes, which advances the window by exactly the ten bytes it just discarded. The shift is
self-sustaining.

The model therefore predicts that **one lost character is not a one-slot hole; it is the end of the
stream.** Measured in the simulator: one byte dropped at frame 600 of 1200 leaves 601 reports built
out of 1200 frames, with 5980 bytes discarded and no recovery. Three dropped bytes out of 2532
frames leave 301 reports built out of 2532.

That has a direct consequence for the campaign's two surviving mechanisms. "A lost character plus a
parser resync" cannot produce the 14.1 % of missing slots seen in window C, because it would produce
100 % and then silence. The survivor is the *rejected frame*: a frame arrives intact and the parser
declines it, which costs exactly one slot and leaves the stream aligned. The counters see that as
ten wasted bytes. The panel's silence sees zero.

**Falsifier:** if a byte is lost in a real capture and the stream survives, the transcription is
wrong somewhere — most likely a resync path the listing did not show. The telemetry distinguishes the
two in one session either way, which is the point of building it.

## 4. Detection table

`caught/total` over episodes; an episode is a maximal run of adjacent intervals in which something
went wrong, which is the unit an operator reads.

```
scenario        kind  seq8      waste8    flush8    ts16      pair88    pair79
panel-skip x5   P     0/5       0/5       0/5       0/5       5/5       5/5
bad-type x5     B     0/5       5/5       0/5       0/5       5/5       5/5
byte-loss x3    B     0/1       0/1       0/1       0/1       0/1       0/1
long stall x1   P     0/1       0/1       0/1       0/1       1/1       1/1
endpoint-busy   H     2/2       0/2       0/2       0/2       2/2       2/2
saturated       B     0/6       5/6       0/6       0/6       5/6       5/6
mixed           P     0/2       0/2       0/2       0/2       2/2       2/2
mixed           B     0/2       2/2       0/2       0/2       2/2       2/2
mixed           H     1/1       0/1       0/1       0/1       1/1       1/1
```

Three readings, and the third is the one worth the sixteen bits:

1. **The sequence counter alone detects host-side loss and nothing else** (2/2 on `H`, 0/5 on `P`).
   It cannot see a frame that was never built, because the builder is what increments it.
2. **The waste counter alone detects bridge loss and, with the host's own timing, panel silence, but
   never host-side loss** (0/2 on `H`). A report the endpoint refused was built successfully; waste
   has nothing to say about it.
3. **Together they decide all three classes** (5/5, 5/5, 2/2, 2/2 on the mixed window). Neither is
   padding. This is the entire argument for the pair.

`flush8` and `ts16` detect nothing at all here, and that is not a modelling artefact — a flush counter
counts clears, and the ring is cleared on every parse, so the counter that looks like a loss counter
is a frame counter with extra steps.

## 5. The two mechanisms, side by side

The same host symptom — one report missing, the gap roughly doubled — and opposite verdicts:

```
panel-skip  gap=9000us   dSeq=1  dWaste=0    decode[panel=true  bridge=false]
bad-type    gap=10000us  dSeq=1  dWaste=10   decode[panel=false bridge=true ]
```

The gap alone cannot separate them. Nine milliseconds versus ten is noise on a 1 ms quantised
timestamp. The waste byte separates them by a count that cannot be produced by timing: ten discarded
bytes means the panel spoke and the firmware did not listen.

## 6. What the counters still cannot see

Three blind spots, stated so nobody discovers them later as surprises.

1. **A byte that never arrives is invisible to a counter of bytes that arrive.** The lost-byte case
   scores 0/1 on every scheme. The host does see the consequence — one ambiguous hole, then silence —
   but the counters do not attribute it at the moment it happens. An overrun (ORE) flag counted in
   the side channel closes this, because ORE is the hardware saying "a byte was dropped".
2. **A misaligned stream that keeps happening to produce valid headers costs nothing.** If every
   shifted window lands on an accepted type byte, the firmware builds a report from garbage and waste
   stays zero. The payload is the only witness, and the payload is exactly what the campaign does not
   yet trust.
3. **The distinction between "the panel sent nine bytes" and "nine of ten bytes arrived" is outside
   these two counters.** Both are `waste`. Separating them needs a byte the MCU never sees, which
   means the ORE count or a logic analyser, not a report field.

## 7. What would invalidate the model

| Assumption | If wrong | Test |
| --- | --- | --- |
| the parser has no header hunt | a lost byte costs one frame instead of the stream | `byte-loss` scenario against a capture |
| the ring is cleared on every attempt | waste over-counts | one instrumented build, one 12 s capture |
| frames are 10 bytes at steady state | every waste multiple is wrong; it would be 13 | already settled: P19 §4 refutes a 9-byte frame by residue |
| the panel paces at 211 Hz with an idle gap | the parse window would overlap the byte stream and waste would move constantly | the `saturated` scenario is that world: 96 % loss, which no capture shows |

The last row is worth reading twice. If the panel were back-to-back rather than paced, the ring clear
would destroy a byte roughly every ninth frame and the stream would collapse within a second. The
captures do not show that, which is independent evidence that the panel paces — and it explains why
the vendor's crude parser was ever acceptable.

## What this does not grant

A simulator is not an instrument. Every number above is a prediction about a firmware that does not
exist yet, running on a device nobody has instrumented. No device was contacted, no firmware was
built, no capture was replayed through a modified parser. The one empirical claim — that bytes 10 and
11 are zero in 9677 of 9677 reports — is a read of four existing files. Results are evidence; work
runs from an accepted plan, never from a result.
