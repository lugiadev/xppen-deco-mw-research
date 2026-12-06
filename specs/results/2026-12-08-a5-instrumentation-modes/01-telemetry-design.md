---
id: XPD-RES-2026-12-08-a5-instrumentation-modes-telemetry
kind: research
title: "Telemetry design: what fits in two bytes, what each scheme is blind to, and the exact patch site"
scope: [firmware, telemetry, report-format, usart2, patch-spec]
lifecycle: draft
reviewed: 2026-12-08
date: 2026-12-08
part: telemetry-design
baseline: XA-f6e8eb565043
evidence:
  - "static: .scratch/fw/work/data0x20000000.bin @0x4C..0x6F — MI_02 report descriptor: report ID 2, eleven 8-bit input fields"
  - "static: XA-f6e8eb565043 — sub_80069A8 @0x080069C0, sub_8007108, sub_8009878, sub_800990C"
  - "offline: scripts/a5/freebytes — 9677 reports, bytes 10 and 11 zero in all of them"
  - "offline: scripts/telemetry/run.ts — horizons and detection"
---

# What fits in two bytes

## 1. The problem, stated exactly

The host observes a report stream. Four questions it cannot currently answer, in increasing order of
difficulty:

| # | Question | Why the host cannot answer it |
| --- | --- | --- |
| Q1 | Did the firmware build a report the host never received? | A missing report and a report that was never built both appear as a longer gap |
| Q2 | Did bytes arrive that the firmware discarded? | Nothing in the report says how much traffic the UART carried |
| Q3 | Did the panel emit at all during a gap? | Same symptom as Q2 |
| Q4 | Is the panel paced, or is the line saturated? | USB completion timestamps are quantised to 1 ms, which is 21 % of a frame period |

Two bytes, sixteen bits. The design constraint is not bandwidth, it is arithmetic: a counter that
wraps must wrap further apart than the worst gap the analysis needs to resolve, or the host must be
able to detect that it wrapped.

**FACT — the two bytes are already on the wire.** The report descriptor at `0x2000004C` is

```
06 0a ff 09 01 a1 01 85 02 09 02 75 08 95 0b 15 00 26 ff 00 81 02 09 03 75 08 95 20 ... c0
```

Usage page `0xFF0A`, usage 1, collection, **report ID 2**, usage 2, report size 8, **report count
0x0B = 11**, logical 0..255, input. Eleven declared one-byte fields, twelve bytes on the wire. The
firmware uses nine of them. Bytes 10 and 11 are declared, transmitted, and constant zero.

**FACT — they cost nothing.** At 211 reports/s the firmware already sends 12 bytes per report on an
endpoint whose `wMaxPacketSize` is 12 and whose `bInterval` is 1. Writing two more values into two
already-transmitted bytes adds zero bytes, zero transactions, zero polls and zero thousandths of a
millisecond of latency. Any design that adds a report instead pays for it; this one does not.

## 2. The three classes the host needs to separate

Every candidate scheme is scored against these, and only these, because they are what the campaign's
open question decomposes into:

| Class | Meaning | What the host can do about it |
| --- | --- | --- |
| **PANEL** | the panel emitted nothing for at least one slot | nothing host-side; it is a digitiser property |
| **BRIDGE** | the panel emitted, and the bytes died inside the MCU (rejected frame, ring clear, framing shift) | a firmware fix is conceivable; a host fix is not |
| **HOST** | the firmware built a report and the host never saw it | endpoint, cable, driver — all host-side |

A scheme that merges any two of these is a scheme that leaves the campaign where it is.

## 3. The five candidates

### S1 — monotonic count of parsed frames (one byte, one spare)

*Measures:* how many reports the firmware built. `BUILD` = one increment at the report builder.
*Cannot measure:* anything about bytes. A frame the parser rejected never reaches the builder, so
S1 cannot distinguish "the panel was silent" from "the panel spoke and I discarded it".
*Wrap:* `seq mod 256` is 1.21 s at 211 Hz, 256 ms at 1000 Hz.
*Host decode:* `built = (seq₂ − seq₁) mod 256`; `hostLost = built − reportsReceived`.
*Separates:* HOST from everything else. No panel/bridge split.
*Compatibility:* none — bytes 10 and 11 are declared and unused.

### S2 — count of parser resynchronisations (one byte)

*Measures:* ring clears caused by the count sentinel (`sub_8009878` turning `0xFF` into
`sub_8007108(1)`).
*Cannot measure:* the loss you actually have. **The ring is cleared on every parse attempt**, so a
flush counter that counts clears is a frame counter in disguise, and a flush counter that counts only
sentinel clears fires only when the consumer stalls for 22 ms — the time 255 bytes take at 115200,
which is not the failure mode in any capture. The simulator confirms it: `flush8` detects 0 of 5
rejected-frame events and 0 of 5 panel skips. This scheme is the trap of the five.
*Wrap:* 256 events; unbounded in time.
*Separates:* overruns from everything else, and nothing else.

### S3 — timestamp of the last parsed frame (two bytes)

*Measures:* the device-side instant of a parse on the 1 kHz RTX tick, or a free-running counter.
*Cannot measure:* loss of any kind. It is a clock reading, not a count.
*Wrap at 1 µs:* 65.5 ms — shorter than the 120 ms worst observed gap, so the wrap is inside the
range of interest. At 4 µs: 262 ms. Resolution is the whole design: 1 µs resolves the 868 µs
intra-frame byte time and the 3.9 ms idle gap; 100 µs does not.
*Host decode:* `deviceGap = (ts₂ − ts₁) mod 65536`. Compare against the host's quantised gap.
*Separates:* nothing. It answers Q4 — is the panel paced or is the line saturated — which is a
different question and a real one (P19 §7 could not answer it).
*Verdict:* correct instrument, wrong slot. It belongs in the side channel, where 32 bits make the
wrap irrelevant.

### S4 — packed pair: sequence + discarded bytes (two bytes)

*Measures:* both halves of Q1–Q3 in one report.

*Definition.* `waste` is **bytes received and then discarded without producing a report**. It is
computed from two events, both of which already exist in the firmware:

- at the ring clear (`sub_8007108(1)`): `waste += count`, the byte count about to be destroyed;
- at the report build: `waste -= 10`, the ten bytes that did become a report.

A clean frame nets zero. A frame the parser rejected nets +10. A byte that arrived during the parse
window nets +1. Nothing else moves it.

*Cannot measure:* whether the panel or the UART lost a byte — a byte that never arrived is invisible
to a counter of bytes that arrived. It also cannot see a report the endpoint refused (that needs the
sequence half).

*Wrap:* the sequence half is time-bounded; the waste half is **not**, because waste only grows when
the firmware misbehaves. Eight bits cover 25 whole frames of continuous discarding, which is
twenty-five times the largest single event the captures contain.

*Host decode, and the whole argument in five lines:*

```
slots    = round(hostGap / nominalPeriod)      // nominalPeriod from a quiet stretch
built    = (seq2 - seq1) mod 256
received = 1                                    // between consecutive reports, by definition
hostLost = built > received
bridge   = (waste2 - waste1) mod 256 > 0
panel    = slots > built && !bridge
```

*Separates:* all three. `slots > built` is the panel's silence — a report lost downstream still
occupies its slot, so it cannot inflate this count. `waste > 0` is the bridge's signature.

*Compatibility:* none, for the same reason as S1.

### S5 — a separate low-rate channel (different report ID, or the vendor interface)

Three transports are available, and they are not equivalent:

| Transport | Cost | Availability | Compatibility |
| --- | --- | --- | --- |
| a new report ID on EP 0x83 | descriptor patch (`Report Count`/`Report ID`), endpoint already 12 B | always | **breaks** stock parsers that dispatch on report ID; needs a host-side change |
| a vendor OUT command that queues a tagged 12-byte report | ~40 bytes of firmware, modelled on the existing `B4 10` handler | **dead while the handshake is pending** — `sub_800A29C` forwards everything that is not `B2 02` | free if the tag is `0xB4`, which the stock host parser already discards ("the tablet throws inits back at us") |
| EP0 control IN | new class-request case | always | free, but a bigger patch than reusing `0xB4` |

*Measures:* 32-bit counters, no wrap, any rate the host asks for.
*Cannot measure:* per-frame resolution. At 1 Hz it cannot attribute a hole to a specific report.
*Verdict:* the right place for the wide counters and the timestamp, and the wrong place for the
per-frame pair — and it is **unavailable during an `M` probe**, which is the one moment the campaign
most wants an instrument.

## 4. Wrap horizons, computed

`bun run scripts/telemetry/run.ts` prints this table from `codec.ts`; the numbers below are its
output, not a hand calculation.

| Scheme | Sequence | Waste | Timestamp |
| --- | --- | --- | --- |
| `seq8` | 1212 ms @211 Hz, 256 ms @1000 Hz | — | — |
| `waste8` | — | 26 frames, any rate | — |
| `flush8` | — | — | — |
| `ts16` | — | — | 65.5 ms |
| `pair88` | 1212 ms @211 Hz, 256 ms @1000 Hz | 26 frames, any rate | — |
| `pair79` | 606 ms @211 Hz, 128 ms @1000 Hz | 51 frames, any rate | — |

The waste column is deliberately not in milliseconds. Waste is produced by a fault, not by a clock,
so its horizon is "how much garbage can accumulate between two delivered reports" — and a rate
increase to 1000 Hz does not change it at all. That is the property that makes this pair survive the
rate the campaign is actually chasing, while a raw byte counter would not: at 1000 Hz a mod-256 byte
counter wraps every 25.6 ms.

`pair79` spends a sequence bit to widen the waste field and loses half its sequence horizon. The
simulator finds no case in the observed fault set where the extra waste bit is needed and every case
where a longer sequence is free. **Recommendation: `pair88`.**

## 5. The patch, precisely

### 5.1 Two counters in RAM

`tl` is a four-byte aligned pair in `.bss`: `tl.seq` (u32), `tl.waste` (u32). `FILL:` the address —
it must come from the same literal scan that W1 §2 used, and no address in this dossier is a
proposal until that scan names a hole. The two hooks below write only through one literal.

### 5.2 Hook A — count what the clear destroys

At entry to `sub_8007108`, before the 256-byte fill:

```
LDR   R12, =tl          ; 4 B   literal pool
LDR   R3,  [R12,#4]     ; 2 B   tl.waste
LDR   R2,  =byte_2000054E ; 4 B  the port-1 available-byte count
LDRB  R2,  [R2]         ; 2 B
ADD   R3,  R2           ; 2 B
STR   R3,  [R12,#4]     ; 2 B
```

This is also the honest place for a second increment if the sentinel path fires — the same routine
is reached from both, so the side channel's `flush` count needs one extra compare, not a second hook.
`R2`/`R3`/`R12` are caller-saved and dead at that point in the two callers; verify against the caller
list before flashing.

### 5.3 Hook B — the publish, at the exact site the firmware already uses

The mode-4 arm of `sub_80069A8` currently contains

```
080069c4  2300   MOVS R3,#0
080069c8  72a3   STRB R3,[R4,#0xA]     ; report byte 10 = 0
```

Two instructions, four bytes. Replace both with a `BL` into a stub (four bytes exactly) and let the
stub do the increment and the publish. `R3` is dead there — it is reloaded with `0x6338` two
instructions later — and `R12` is not used anywhere in `sub_80069A8`. `R0`, `R1` and `R2` are live
and must survive: `R1` holds the pressure high byte until `0x080069DA`, `R2` holds the contact flag
until `0x080069D2`.

```
stub:
  LDR   R12, =tl          ; 4 B
  LDR   R3,  [R12]        ; 2 B   tl.seq
  ADDS  R3,  #1           ; 2 B
  STR   R3,  [R12]        ; 2 B
  STRB  R3,  [R4,#0xA]    ; 2 B   report byte 10
  LDR   R3,  [R12,#4]     ; 2 B   tl.waste
  STRB  R3,  [R4,#0xB]    ; 2 B   report byte 11
  BX    LR                ; 2 B
  .word tl                ; 4 B
```

18 bytes plus a literal. `BL` does not touch the flags, so the `CMP R0,#0x60` chain at `0x080069FE`
is unaffected; `LR` is safe because the function's prologue is `PUSH {R4,R5,R7,LR}`.
`FILL:` the stub address and the literal base — both come from the flash-map scan, not from this
document. The instrument is `bun run scripts/acq/mapFirmware.ts` plus the assembler already in
`scripts/build/`.

### 5.4 The rule that keeps the counters honest

`waste` must be updated in exactly the two places above and nowhere else. If a third site ever
subtracts ten, the identity `received = 10·built + waste` stops holding and every derived number
silently shifts. That identity is the whole contract: it is what makes the host's arithmetic valid
without the host knowing how many bytes the panel sent.

## 6. The side channel

Add one case to the `sub_800A29C` table: `bRequest = 0xB4`, `wValue` low `0x7E`. Copy the `B4 10`
pattern — build a 12-byte report, queue it, raise the event. Payload:

| Offset | Field |
| --- | --- |
| 0 | `0x02` report ID |
| 1 | `0xB4` — the tag the stock host parser discards |
| 2 | `0x7E` — telemetry selector |
| 3–6 | `tl.seq`, 32-bit |
| 7–8 | `tl.waste`, 16-bit |
| 9 | ring-resync count, 8-bit saturating |
| 10 | UART overrun (ORE) count, 8-bit saturating |
| 11 | build id |

The `0xB4` tag is not a guess. Both the OpenTabletDriver `XP_PenOffsetPressureReportParser` and the
kernel's `hid-uclogic` path treat `report[1] == 0xB4` as device chatter and discard the frame, so a
host that has not been taught about the side channel sees exactly what it sees today.

## 7. Compatibility impact, scheme by scheme

| Design | Descriptor | Stock host parser | Extra wire time | Extra latency | Silent on failure |
| --- | --- | --- | --- | --- | --- |
| S1 seq only | none | unaffected (unused fields) | 0 | 0 | yes |
| S2 flush only | none | unaffected | 0 | 0 | yes |
| S3 timestamp | none | unaffected | 0 | 0 | yes |
| S4 pair88 **← recommended** | none | unaffected | 0 | 0 | yes |
| S5a new report ID | **required** | breaks | +1 report per poll | up to 1 ms | no |
| S5b vendor command + `0xB4` tag | none | unaffected (tag already discarded) | 12 B per request | none | **no — dead during the handshake** |

The single hard constraint is that no scheme may consume a byte the host parses as data. S1–S4 use
bytes the descriptor declares but no parser reads; S5a would change the report identity and is
therefore the only design with a real compatibility cost.

## What this does not grant

This is a specification and a model, not a patch and not a measurement. No byte was written to the
tablet, no flash image was modified, no vendor request was issued. The two hook sites are read off
`XA-f6e8eb565043`; their byte encodings, the stub address and the RAM address are `FILL` until the
flash-map scan and the assembler name them. Writing either patch needs `device-write`, and a bad
write to the report builder risks a device that enumerates and streams nothing — recovery is a
reflash, not a replug. Results are evidence; work runs from an accepted plan, never from a result.
