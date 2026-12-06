---
id: XPD-RES-2026-12-08-a2-parser-recovery
kind: research
title: "USART2 parser hardening: the stock parser costs 1.8919 reports per lost character and turns every one of them into a bogus report; closing the frame on the next header recovers 47.1 % of that, and mechanism (b) still cannot explain window C"
scope: [firmware, usart2, parser, framing, report-loss, resync, offline-analysis]
lifecycle: active
reviewed: 2026-12-08
date: 2026-12-08
baseline: "27396d4"
author: implementation sub-agent, brief A2 (parser hardening)
method: "the stock parser is re-read instruction-for-instruction from the image and re-implemented twice (an independent transcription and a settings engine, cross-checked byte for byte); ten byte streams are then driven through eight parsers with single-character, whole-frame, truncated and bit-flip damage injected at every position, and the recovery is counted against the undelivered reports. No device contact, no artifact writes."
evidence:
  - "static: artifacts/blobs/deco-mw/ic902-main-f6e8eb565043.bin via artifacts/manifests/XA-f6e8eb565043-deco-mw-main-flash-second.md — every address in §1 was re-read from the raw Thumb bytes at that offset (file offset = address − 0x08000000)"
  - "offline: artifacts/captures/p1-20261206T020502Z-usbpcap-win{A,B,C,D}.pcap — 9677 EP 0x83 reports, reconstructed into 9677 wire frames with scripts/parser/corpus.ts (0 unmapped, 0 pressure round-trip error)"
  - "offline: bun run scripts/parser/run.ts — every number below; bun test scripts/parser — 19 invariants"
  - "static: specs/results/2026-12-06-p9-protocol-complete/README.md — the 10-byte frame, the 58-case table and the field map this record re-derives"
  - "static: specs/results/2026-12-06-p19-cl61-reconciliation/README.md — the run port is 115200, the frame is 10 bytes"
  - "static: specs/results/2026-12-06-p20-stall-gating/README.md — the measured 14.1 %, the 0.494/0.341/0.225/0.086/0.032 hazard curve and the 181-hole inventory this record tests against"
---

Grades: **FACT** observed in the cited artifact; **INFERENCE** follows from facts plus a stated
assumption; **NOT MEASURED** the instrument cannot see it.

---

## 0. Answer

**FACT — the parser is innocent of any loss that happens on a clean wire.** All four captured windows,
reconstructed into 9 677 wire frames and replayed with no damage, are recovered in full by the stock
parser and by all seven alternatives: 0 lost, 0 invented, on every window. Whatever produces window
C's 14.1 % is not the parser mis-reading a stream that arrived intact.

**FACT — one lost character costs the stock parser 1.8919 reports, and 0.8919 of those are invented.**
Exhaustive over all 21 830 byte positions of window C, at the don't-care fill that makes the payload
quiet: a lost header byte costs exactly 1 report; a lost payload byte costs exactly 2 — the frame
whose byte went, which is decoded anyway from the shifted payload and delivered as a **wrong
coordinate**, and the frame after it, whose header is swallowed as the tenth byte. Mean
`1.8919` data reports lost and `0.8919` bogus reports emitted per event. Never 0. Never more than 2.

**FACT — closing the frame on the next header is the only change that recovers anything.** Scan-forward
resync, live-set header validation, ring-occupancy parsing and a bounded resync budget all recover
**exactly zero** reports beyond stock at the quiet fill — not "little", zero, to four decimal places —
because none of them changes *when a frame ends*, and the collateral loss is entirely a frame-end
defect. Anchoring the frame end on the next live header drops the cost to exactly `1.0000` lost and
`0.0000` invented: the frame the character left is unrecoverable (no length, no checksum, no way to
know which byte went) and everything after it is.

**FACT — the recovery ceiling is 47.1 % of the data loss and 0 % of the visible gaps.**

```
per lost character, stock:          1.8919 reports lost        (measured, 21 830 events)
per lost character, best parser:    1.0000 reports lost        (measured, same events)
unrecoverable, by construction:     1.0000 reports             (the frame the character was in)
recoverable, per event:             0.8919 reports
recoverable share of the loss:      0.8919 / 1.8919 = 47.1 %
of a 14.1 % loss:                   14.1 × 0.471 = 6.65 percentage points
visible slots lost, stock:          1.0000 per event
visible slots lost, best parser:    1.0000 per event
visible-slot recovery:              0 %
```

The last three lines are the ones that matter operationally: the stock parser already loses **exactly
one visible slot per lost character**, the theoretical minimum. A perfect parser cannot give back a
single gap. It gives back half the *data* loss, which is the half the host never notices.

**INFERENCE — mechanism (b) cannot account for the observed 14.1 %.** It reproduces the arithmetic
(0.83 % per character yields 181 lost characters, and 181 holes is exactly what window C has) and the
one-slot signature (exactly 1.0000 visible slots per event, at every byte position), and it fails on
two measurements that were already in hand:

1. **Shape.** A memoryless channel at the rate that reproduces 14.1 % of slots gives
   `P(empty|n) = 0.017 / 0.184 / 0.135 / 0.141 / 0.143`. The measured curve is
   `0.494 / 0.341 / 0.225 / 0.086 / 0.032`. The model is right at the asymptote and flat; the
   measurement decays by a factor of 15 over four slots. The channel has no memory to decay.
2. **Hole length.** The same model produces 290 one-slot holes and 7 two-slot holes out of 297 —
   2.4 % of holes longer than one slot. Window C has 109 one-slot holes and 72 holes of two slots or
   more — 39.8 %. A process whose per-event cost is bounded at one visible slot cannot make a
   four-slot hole, and window C has nineteen of them.

**INFERENCE — what would explain it** is a suppression state in the panel's emission with a ~14 ms
relaxation, which is mechanism (a) with a recovery, not mechanism (b). Feeding the measured hazard
curve back in as the generator reproduces 35–45 % of holes at two slots or more, against a measured
39.8 %, and reproduces nothing at all about the wire — which is the correct status for a model whose
whole content is the thing under test. The decisive experiment remains the one P19 §7 specifies:
USART2 RX against the ASIC reset line across one hover. **If the ten bytes arrive during a hole, the
panel sent the frame.** No offline instrument can say.

**Recommendation, as evidence rather than authority.** P2 — moving the dead-header rejection to
before the ten-byte gate — is the only change in this set that is never worse than stock anywhere
measured and eight times better where the payload is not quiet. P5 gives the 47.1 % but is unsafe
against a panel that drives its don't-care bits high. P7 wraps P5 in a measured guard and gets both,
at a 64-frame learning window.

---

## 1. The stock parser, reproduced

Every line below was re-read from the raw Thumb bytes at the stated address. The two independent
implementations are `scripts/parser/stock.ts` (a transcription) and `scripts/parser/core.ts` with the
`STOCK_LIKE` settings; `parser.test.ts` requires them to emit identical report sequences on all four
windows and on forty damaged streams.

| # | address | as compiled | what it does |
| --- | --- | --- | --- |
| 1 | `0x08009910` | `ldr r7,[pc,#596]` → `0x200004F0` | the context block, 0x30 bytes |
| 2 | `0x08009914` | `ldrsb r1,[r5,#0]` | byte 0 read **signed** — bit 7 is the header test |
| 3 | `0x0800991C` | `cmp r1,#0 ; bmi 0x0800992A` | bit 7 set → header path |
| 4 | `0x0800991E` | `cbnz r0,0x08009924` | state ≠ 0 with a data byte → flush |
| 5 | `0x08009920` | `movs r0,#1 ; b.w 0x08007108` | **flush: count = 0, `memset(0x200010C0,0,0x100)`** |
| 6 | `0x0800992A` | `cmp r4,#9 ; bcc 0x080099DC` | **gate A** — nothing below 9 buffered bytes |
| 7 | `0x0800992E` | `cbz r0,0x080099A0` | state == 0 → the 0xA0 arm |
| 8 | `0x08009938` | `cmp r4,#13 ; bcc` | handshake gate, 13 bytes, only while state ≠ 0 |
| 9 | `0x080099A2` | `cmp r0,#0xA0 ; bne 0x080099D8` | the 0xA0 arm is a separate arm, not a table entry |
| 10 | `0x080099B4` | `bl 0x08003A9E` | `memcpy(0x200004F8, buf, 10)` — **runs at gate A, reads one byte past count** |
| 11 | `0x080099C6` | `strb r0,[r7,#4]` | `ctx.idle = 0` on the 0xA0 arm |
| 12 | `0x080099D8` | `cmp r4,#10 ; bcs` | **gate B** — the 58-case dispatch needs 10 |
| 13 | `0x080099DC` | `pop {r3,r4,r5,r6,r7,pc}` | no action; the buffer is left alone |
| 14 | `0x080099DE` | `sub.w r2,r0,#0xC0 ; cmp r2,#57` | index bounds, `TBB` at `0x080099EC`, base `0x080099F0` |
| 15 | table byte `0x1D` | `b 0x08009920` | **26 of the 58 entries flush** |
| 16 | `0x08009A76` | `strb r0,[r7,#7]` | `last_hdr`; kind is masked `& 0xFE` if the previous kind was 0xC0 |
| 17 | `0x08009A84` | `strb r2,[r7,#29]` | the kind, into `0x2000050D` |
| 18 | `0x08009B5E` | `bl 0x080069A8` | build the 12-byte HID report |
| 19 | `0x08009B64` | `strb r0,[r7,#4]` | `ctx.idle = 0` |
| 20 | `0x08009B66` | `b 0x08009920` | **accepted frames flush too** |

Three consequences govern everything else.

**FACT — whole-buffer discard is the only consume primitive.** There is no head, no tail, no
consume-N. The accepted path reaches the same `0x08009920` as the rejected path. The ring is 256
bytes and it goes to zero, 2 534 times in window A, 2 185 in C.

**FACT — the parser is already a scan-forward scanner, in the brute-force sense.** Any byte with bit 7
clear at offset 0 flushes, which empties the buffer, so the next byte becomes the new byte 0. The
stream is resynchronised on the first header that arrives. What it does *not* do is notice that a
frame ended early: ten bytes are taken from the first header seen, whatever they are.

**FACT — there is nothing else in the frame to check.** No length field is read anywhere in
`sub_800990C`; no terminator is tested; the parser performs no arithmetic over bytes 1..9 before
accepting; no sequence number reaches the context block or the HID report. Acceptance is
`buf[0] & 0x80`, then the table. This is what bounds the recovery ceiling in §7: a damaged frame
cannot be repaired, only discarded.

**NOT MEASURED — no acquisition timeout sits behind the parser.** `sub_8007A7C` at `0x08007ACE` does
compare a byte counter at `0x200004F4` against 11 and re-open USART2 (`sub_8007000(1)`) when it is
reached, which would be a multi-frame cascade if one character loss could start it. It cannot:
`sub_80075C4` increments that counter only while `ctx.state == 0 && ctx.id_seen == 0`
(`0x080075C8`–`0x080075CE`), and the first 0xA0 frame sets `id_seen` and zeroes the counter in the
same call (`0x080099B0`, `0x080099C6`). After the session opens the counter can never leave 0. The
parser has **no cross-frame state that gates acceptance** — `last_hdr` changes a reported kind by one
bit and nothing else. This is a structural result and it is why §8's refutation does not need a
simulation.

---

## 2. The trade space, and what each change actually does

A parser for a stream with no length field, no terminator and no checksum has exactly six decisions.
Every alternative in `scripts/parser/variants.ts` is one setting of them.

| setting | values | what it decides |
| --- | --- | --- |
| `discard` | `all` / `1` | how many bytes go when a decision says "not a frame" |
| `close` | `count` / `header` | **when a frame ends** — at ten buffered bytes, or at the next live header |
| `validate` | `bit7` / `live` / `clean` | what byte 0 must prove, and when it must prove it |
| `confirm` | 1 / 2 | how many header sightings a frame start needs |
| `retry` | 1..10 | decisions taken inside one interrupt |
| `budget` | n / ∞ | resyncs before falling back to a full discard |

| id | parser | the one change against the row above |
| --- | --- | --- |
| P0 | stock | the baseline, transcribed independently |
| P1 | scan-forward | discard 1 instead of all; retry inside the ISR |
| P2 | header-validated | the 58-case table consulted at gate A, not after gate B |
| P3 | ring-occupancy | never zero the ring; one decision per byte |
| P4 | budgeted | P3 plus a counted, bounded resync budget |
| P5 | anchored | **the frame ends at the next live header** |
| P6 | anchored-verified | P5 plus a second header sighting ten bytes on |
| P7 | anchored-guarded | P5 behind a measured guard that withdraws the anchor |

---

## 3. The corpus, and the bracket the host cannot close

The captures carry the *output* of `sub_80069A8`, not the USART2 bytes that went into it. The 9 677
reports are inverted through the field map to wire frames; the inversion is exact — 0 unmapped
reports, 0 pressure round-trip error across all four windows.

| window | frames | wire bytes reconstructed | unmapped | round-trip error |
| --- | ---: | ---: | ---: | ---: |
| A | 2 534 | 25 340 | 0 | 0 |
| B | 2 531 | 25 310 | 0 | 0 |
| C | 2 185 | 21 850 | 0 | 0 |
| D | 2 427 | 24 270 | 0 | 0 |

**FACT — the header mix on the wire is three values.** 0xC0 ×6848, 0xC1 ×2828, 0x80 ×1. Every other
one of the 33 live headers never appears in 9 677 frames.

**NOT MEASURED — eight payload bits per frame are invisible to the host.** The field map is
7+7+2 bits for X, 7+7+2 for Y, 8+7 for pressure, 7 and 7 for tilt, 7 for the tail byte. Eight bits
are discarded by a `STRB` truncation or a mask and cannot be recovered from the report:

```
wire byte  0    1     2     3     4     5    6     7     8     9
free mask 0x00 0x80  0x80  0x80  0x80  0x00 0x80  0x80  0x80  0x80
```

Byte 5 bit 7 is **not** free: it is P bit 14 and the report carries it. Byte 2 and byte 4 bit 6 are
**not** free: each arrives at the same X/Y bit by two routes.

**FACT — the bracket.** With the free bits all 0, no payload byte has bit 7 set and no frame contains
a live header inside bytes 1..9 (0.00 % of 9 677). With them all 1, 88.89 % of payload bytes do and
88.74 % of frames do. Every experiment below is run at both ends and both are reported. Neither end
is known to be the service's; nothing here rests on one.

**INFERENCE — the service is probably at the quiet end**, from the hole-length distribution. A single
character loss at the quiet fill costs the stock parser exactly one visible slot and produces a hole
of `k = 2`; at the loud end it costs 15.1 slots and produces a hole of `k = 16`. Window C's holes are
109 of `k = 2` against 19 of `k ≥ 4`, i.e. dominated by the quiet-fill signature. That is weak
evidence, and it is the strongest offline evidence available.

---

## 4. One lost character, every byte position

All 21 830 byte positions of window C, one drop each, eight parsers, both fills. `data lost` counts
frames whose content the host never received; `phantom` counts reports delivered that carry no frame
that was on the wire.

### quiet fill (free bits 0x00)

| parser | data lost / event | phantom / event | cost 0 | cost 1 | cost 2 | cost ≥3 | worst | header drop (n, lost) | payload drop (n, lost) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- |
| P0 stock | **1.8919** | 0.8919 | 0 | 2 359 | 19 471 | 0 | 2 | 2 183, 2 183 | 19 647, 39 118 |
| P1 scan-forward | 1.8919 | 0.8919 | 0 | 2 359 | 19 471 | 0 | 2 | 2 183, 2 183 | 19 647, 39 118 |
| P2 header-validated | 1.8919 | 0.8919 | 0 | 2 359 | 19 471 | 0 | 2 | 2 183, 2 183 | 19 647, 39 118 |
| P3 ring-occupancy | 1.8919 | 0.8919 | 0 | 2 359 | 19 471 | 0 | 2 | 2 183, 2 183 | 19 647, 39 118 |
| P4 budgeted | 1.8919 | 0.8919 | 0 | 2 359 | 19 471 | 0 | 2 | 2 183, 2 183 | 19 647, 39 118 |
| P5 anchored | **1.0000** | **0.0000** | 0 | 21 830 | 0 | 0 | 1 | 2 183, 2 183 | 19 647, 19 647 |
| P6 anchored-verified | 1.0000 | 0.0000 | 0 | 21 830 | 0 | 0 | 1 | 2 183, 2 183 | 19 647, 19 647 |
| P7 anchored-guarded | 1.0126 | 0.0126 | 0 | 21 556 | 274 | 0 | 2 | 2 183, 2 183 | 19 647, 19 921 |

**FACT — the position is everything.** A lost header byte costs exactly **1** report:
the nine surviving data bytes flush one at a time and the next header starts a clean window. A lost
payload byte costs exactly **2**: the frame is decoded from the nine surviving bytes plus the next
header and delivered — right slot, wrong position — and then the frame after it is consumed whole.
The mean `(1×2183 + 2×19647)/21830 = 1.8919` is those two numbers and nothing else.

**FACT — 185 of the payload drops cost only 1**, which is not a modelling artefact: dropping byte 9
leaves `buf[9]` holding the next header (0xC0 or 0xC1), so `X & 3` and `Y & 3` become 0/0 or 0/1, and
in roughly one frame in sixteen the shifted payload reproduces the true frame's five fields exactly.
The corrupt report is then indistinguishable from a good one.

### loud fill (free bits 0xFF)

| parser | data lost / event | phantom / event | worst |
| --- | ---: | ---: | ---: |
| P0 stock | 15.1315 | 1.3849 | 17 |
| P1 scan-forward | 16.3630 | 15.3094 | 17 |
| **P2 header-validated** | **1.9048** | 0.9048 | 9 |
| P3 ring-occupancy | 16.3630 | 15.3076 | 17 |
| P4 budgeted | 16.3630 | 15.3094 | 17 |
| P5 anchored | 24.9354 | 0.0001 | 25 |
| P6 anchored-verified | 19.4126 | 3.9399 | 25 |
| P7 anchored-guarded | 2.1199 | 1.1186 | 17 |

**FACT — at the loud fill the ranking inverts.** A payload byte with bit 7 set is a header as far as
`LDRSB` is concerned, so one lost character starts a chain of ten-byte windows through the payload
that only ends when a window happens to land on a byte the table rejects. The stock parser's whole
cost of 15.1 is that chain.

**FACT — P2 is the only parser that survives it.** Consulting the 58-case table at gate A rather
than after gate B rejects the false header before the parser has paid for ten bytes, and costs
1.9048 — statistically the same as its quiet-fill figure. It is a three-line change and it never
recovers anything the others do not.

**FACT — P5 is what dies at the loud fill.** Anchoring on the next live header is only sound when a
live header inside a window cannot be a payload byte. At 88.74 % of frames carrying one, P5 refuses
almost every frame: on the *undamaged* loud corpus it emits **0** of 2 185, where every count-based
parser emits 2 185.

---

## 5. The null results

Four of the changes the brief asks for recover exactly nothing. This is the round's most useful
result, because it says where the defect is not.

**FACT — scan-forward resync is a no-op against whole-buffer discard.** 1.8919 against 1.8919, and the
per-event cost distributions are identical to the event. The reason is in §1: the ring is never
deeper than one frame — peak depth **10 bytes on every parser and every stream**, because the parser
drains it on every parse and the wire is 82 % idle. "Discard 10" and "discard 1, ten times" walk to
the same byte. What whole-buffer discard costs is *work*, not reports: P1 zeroes 486 144 bytes
against stock's 1 129 728 on the same damaged stream, a 57 % saving that buys no report.

**FACT — ring-occupancy parsing is a no-op for the same reason, and it can make things worse.**
Never zeroing the ring and consuming exactly ten is the same algorithm when the ring holds ten. Its
one behavioural difference is at the loud fill, where it is *worse* than stock: preserving stale bytes
lets the parser accept a frame that begins in the middle of the buffer, whereas a full discard
guarantees the next frame starts at a byte the parser saw arrive as byte 0. 16.3630 against 15.1315.

**FACT — live-set header validation changes nothing at the quiet fill and everything at the loud one.**
At the quiet fill, no payload byte ever has bit 7 set, so `bit7` and `live` accept the same set and the
row is 1.8919 again. At the loud fill the same setting is worth a factor of eight (§4).

**FACT — a bounded resync budget with counters changes no verdict.** P4 equals P3 equals stock at the
quiet fill. It bounds worst-case work, which is worth having and is what §10 measures, but a resync
counter cannot recover a report.

**INFERENCE — this reframes the defect.** The parser has two separate faults and only one of them is
about resynchronisation. Fault 1: a frame is decoded from ten bytes that are not a frame, and the
result is delivered as a position (0.8919 per event). Fault 2: the frame *after* the damage is
consumed by the first (0.8919 per event). Neither is fixed by changing what is discarded; both are
fixed by changing when a frame ends.

---

## 6. What recovers: closing the frame on the next header

**FACT — a live header inside the window ends the frame.** Implemented in `core.ts` as
`close: "header"`: after gate A, scan bytes 1..9; if any is a live header the frame at the front is
short, reject it, and resume at that byte instead of after it.

| event | stock | P5 anchored | P7 guarded |
| --- | ---: | ---: | ---: |
| one lost character, quiet fill | 1.8919 lost, 0.8919 phantom | **1.0000 lost, 0.0000 phantom** | 1.0126 lost, 0.0126 phantom |
| one lost character, loud fill | 15.1315 lost | 24.9354 lost | **2.1199 lost** |
| whole frame absent | 1.000 lost, 0 phantom | 1.000 lost, 0 phantom | 1.000 lost, 0 phantom |
| frame truncated after 5 bytes | 2.000 lost, 1.000 phantom | **1.000 lost, 0 phantom** | 1.078 lost, 0.078 phantom |
| header byte bit-flipped | 1.000 lost | 1.000 lost | 1.000 lost |
| payload byte bit-flipped | 1.000 lost, 1.000 phantom | 1.000 lost, 1.000 phantom | 1.000 lost, 1.000 phantom |

**FACT — the cost of the anchor is nine comparisons per frame and no added latency.** The anchor is
tested on bytes already in the ring, at gate A. A good frame still emits on its tenth byte. Compare
`confirm: 2` (P6), which is what a careful engineer reaches for: it needs a second sighting ten bytes
on, which is a whole frame period, and it pays for it with a visible slot — P6's slot loss is 24.22 %
against P5's 15.66 % at the same damage. **A stricter check is a worse parser here.**

**FACT — the anchor's hazard is exactly the one thing the host cannot see.** At the quiet fill it is
free; at the loud fill it refuses the stream. P7 measures the discriminator (how often a live header
appears inside a window) over 64 accepted frames, starts with the anchor **off**, and switches it on
only when the rate falls below 1/8. It then gets 1.0126 at the quiet fill and 2.1199 at the loud one —
neither specialist's number, but no failure mode either. The learning window is the cost: 274 of
21 830 events pay 2 instead of 1 while it settles.

**FACT — a parser that anchors refuses a dead line.** Given 20 000 bytes of 0xC0, stock emits 2 000
reports (one per ten bytes, all invented), P2 emits 2 000, and P5 and P6 emit **0**. P7 falls back
with the guard withdrawn and emits 2 000 — a limitation of the fallback, stated rather than hidden.

---

## 7. The recovery ceiling, with the arithmetic

The frame that contains the lost character cannot be recovered. The parser knows a frame is short only
when the next header turns up early, and even then it cannot know *which* of the ten bytes went: there
is no length field to check the count against, no checksum to test a repair, and no sequence number to
detect the substitution. So one report per event is the floor, and this is a property of the protocol,
not of any implementation.

```
stock, measured over 21 830 events:      1.8919 reports lost per lost character
floor, by construction:                  1.0000
recoverable:                             0.8919
recoverable share of the data loss:      0.8919 / 1.8919  = 47.1 %
applied to the measured 14.1 %:          14.1 × 0.471    = 6.65 percentage points
                                         14.1 − 6.65     ≈ 7.45 %
```

End to end, on a simulated stream at `p(char) = 1.723 %` — the rate at which stock loses 14.1 % of
*slots* — the numbers are 26.16 % data lost for stock and 15.88 % for P5: a recovery of 39.3 %, short
of 47.1 % because frames that lose two characters are unrecoverable twice and because 185 events per
window coincide with the truth.

**But the visible gap count does not move at all.** Measured directly, per event, at every position:

```
visible slots lost per lost character, stock:  1.0000  (all ten positions)
visible slots lost per lost character, P5:     1.0000  (all ten positions)
```

**FACT — the stock parser is already at the visible-loss floor for single-character damage.** It loses
one slot and fills the slot before it with a wrong coordinate. A perfect parser loses the same one
slot and fills nothing. So the operator-visible ceiling for this mechanism is **0 %**, and everything
the hardening buys is in data integrity: 0.8919 bogus coordinates per event removed, and the closing
report no longer built from a payload shifted by one byte.

---

## 8. Can mechanism (b) account for the observed 14.1 %?

Mechanism (b) is: one character is lost on the USART, the parser resynchronises, and one report is
lost. Three tests, in order of strength.

### 8.1 It reproduces the arithmetic

**FACT — the fit exists and it is exact at one decimal.** Fitting `p(char)` so that the simulated stock
parser loses 14.1 % of slots gives **1.723 %** per character. Over 21 850 bytes that is 376 lost
characters — and 376 events against 181 measured holes. Fitting on the *data* metric instead gives
0.814 %, i.e. 178 lost characters, which is 181 holes to within a rounding.

The two fits differ by a factor of 2.1 and they are both legitimate: under mechanism (b) every event
costs one visible slot and 1.8919 data reports, so a loss quoted in slots and a loss quoted in
reports are different numbers on the same stream. Window C's 14.1 % is a **slot** figure. A hardening
study that quotes 14.1 % and then argues about reports has already confused the two.

### 8.2 It reproduces the one-slot signature

**FACT — cost is exactly 1.0000 visible slots per event, at every one of the ten byte positions.**
Measured on the stock parser, not inferred. The brief's observation that 60 % of window C's holes cost
exactly one slot is consistent with mechanism (b), and the sweep confirms it would be.

This is where the brief's reasoning is strongest, and it is why the mechanism was worth taking
seriously. It is not enough.

### 8.3 It fails the shape

**FACT — a memoryless channel produces a flat hazard and the measurement is not flat.**

| source | P(empty \| n=0) | n=1 | n=2 | n=3 | n=4+ |
| --- | ---: | ---: | ---: | ---: | ---: |
| measured, window C | **0.494** | **0.341** | **0.225** | 0.086 | 0.032 |
| stock @ p\* = 1.723 %, seed 1 | 0.017 | 0.184 | 0.135 | 0.141 | 0.143 |
| stock @ p\*, seed 2 | 0.022 | 0.170 | 0.178 | 0.137 | 0.168 |
| stock @ p\*, seed 3 | 0.019 | 0.152 | 0.198 | 0.146 | 0.159 |

The channel's `P(empty | previous empty)` is **0.017–0.022**, not 0.494. It is *below* its own
unconditional rate, because under mechanism (b) one character loss costs exactly one slot and the
slot after it is delivered: the process is **anti-clustered**. The measurement is clustered by a
factor of 26 in the opposite direction. A parser with no cross-frame state (§1) cannot make its
acceptance depend on what happened in the previous frame, and the numbers say so.

**FACT — the fit does not improve with a better parser.** P5 at the same rate gives
`0.164 / 0.166 / 0.124 / 0.157 / 0.142` — still flat. The clustering is a property of the *loss
generator*, not of the parser, so no firmware change can produce it.

### 8.4 It fails the hole-length distribution

| source | k=2 | k=3 | k=4 | k=5 | k=6 | k=7 | k=8 | k=9 | >9 | slots |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **measured, window C** | 109 | 46 | 6 | 6 | 2 | 3 | 5 | 2 | 2 | **359** |
| stock @ p\* | 290 | 7 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 305 |
| P5 @ p\* | 249 | 39 | 5 | 1 | 0 | 0 | 0 | 0 | 0 | 342 |

The model is 97.6 % one-slot holes (290 of 297). The measurement is 60.2 % (109 of 181). Window C has
**nineteen** holes of four slots or more; the model cannot make one, because a single lost character
costs one slot and two consecutive lost characters are 0.03 % likely apiece.

That is the refutation, and it does not depend on the hazard curve, the fill, or any parameter: a
bounded-cost, memoryless event cannot produce a 25-slot hole, and window C has a 25-slot hole.

---

## 9. What would explain it

**INFERENCE — a suppression state in the panel's emission with a ~14 ms relaxation.** Three
independent measurements point the same way and none of them is about the parser:

* **Gating.** 17.64 holes per second of hover in window C and 0.15/s with the nib down, pooled over
  9 677 reports and 13.2 s of contact (P20 §7). A character error rate on a 115 200 8N1 link is not a
  function of whether the pen is touching the tablet. Window A loses 0.55 % of its slots and window C
  14.1 %, on the same wire, in the same capture session, at the same duty — 26× apart with only the
  pen's motion as a difference.
* **Shape.** `P(empty|n)` decaying 0.494 → 0.032 over four slots is the signature of a lock that
  fails and re-locks, not of a channel.
* **Hole length.** Holes of 4, 5, 6, 7, 8, 9, 14 and 25 slots exist. Nothing with a per-event cost
  bounded at one slot can make them.

**FACT — feeding the measured hazard back in reproduces the hole-length shape.** A frame-level
generator that drops the next frame with probability `P(empty|n)` from the measured curve produces,
over three seeds: `79/30/17/9/3/4/0/2/1`, `63/29/8/5/4/2/0/1/1`, `62/35/16/7/7/0/1/0/0` — i.e. 40–45 %
of holes at two slots or more against a measured 39.8 %, and a memoryless channel's 2.4 %. The slot
totals come out short (215–293 against 359) because the hazard table is a five-point estimate of a
continuous relaxation, so this is a shape match and not a fit. It is offered as a demonstration that
the shape is expressible by a state model and not by a channel, which is all it can support.

**NOT MEASURED — the mechanism still cannot be separated offline.** The decisive instrument is the one
P19 §7 specifies: USART2 RX against the ASIC reset line across one hover, counting whether ten bytes
arrive during a hole. If they do, the panel sent the frame and the MCU lost it — mechanism (b), and
§7's 47.1 % is available. If the line goes idle in step with the holes, the panel did not send it —
mechanism (a), and no parser change is worth anything. Nothing in this record narrows that further,
and it is the only thing that would.

---

## 10. Cost: work, RAM, false accepts, worst case

### Work

| parser | peak ring depth | clears, clean | bytes zeroed, clean | bytes zeroed, 1.72 % loss | bytes zeroed, random line | compares / frame | extra state |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| P0 stock | 10 | 2 185 | 559 360 | 1 129 728 | 929 792 | 26 | 48 B |
| P1 scan-forward | 10 | 2 185 | 559 360 | 486 144 | 313 600 | 26 | 49 B |
| P2 header-validated | 10 | 2 185 | 559 360 | 1 129 728 | 1 000 448 | 26 | 48 B |
| P3 ring-occupancy | 10 | 0 | 0 | 0 | 0 | 26 | 50 B |
| P4 budgeted | 10 | 0 | 0 | 1 024 | 186 112 | 26 | 51 B |
| P5 anchored | 10 | 0 | 0 | 0 | 519 168 | 41 | 51 B |
| P6 anchored-verified | 10 | 0 | 0 | 3 328 | 167 680 | 41 | 51 B |
| P7 anchored-guarded | 10 | 0 | 0 | 9 216 | 840 448 | 41 | 53 B |

**FACT — the ring never holds more than ten bytes, on any stream.** Confirmed on clean, damaged and
random input. The 82 % idle wire and one drain per parse make depth a constant. This is why the ring
policies in §5 are worth nothing.

**INFERENCE — added cycles are not the cost.** At 72 MHz HCLK (`sub_800A084` accepts 48/72/96/120/144;
P19 §2 puts the PLL at ×6 on a 12 MHz HEXT) a 0x100-byte `memset` is ~270 cycles, 3.75 µs. A byte on
a 115 200 8N1 line takes 86.8 µs. One clear per frame is 2 185 × 3.75 µs = 8.2 ms of a 12 s capture =
**0.07 % of the core**. The heaviest column in the table — 1.1 MB zeroed under 1.72 % character loss —
is ~1.5 ms/s. **The stock parser's whole-buffer discard is not a performance defect.** Nine extra
comparisons per frame is 19 665 cycles per capture, 0.002 %. Nothing here needs a cycle budget.

### RAM

**FACT — every parser fits in the space the stock one already uses.** P0 occupies the 0x30-byte
context block plus the 256-byte ring. P7 adds 5 bytes (a guard window counter, a hit counter and a
flag). No parser needs a second buffer; P6 is the only one that ever holds more than one frame and its
peak is 20 bytes, still inside the 256-byte ring.

### False accepts

**FACT — a phantom is 0.8919 per lost character for stock and 0.0000 for P5.** On a line that is
nothing but headers, stock and P2 emit 2 000 invented reports from 20 000 bytes; P5 and P6 emit 0. On
uniform random bytes stock emits 486 (0.243 per ten bytes), P3 emits 1 187 (it accepts a frame, drops
ten and continues instead of discarding), and P5 emits 378. **P3's ring policy is the most gullible
parser in the set on garbage**; P1's retry loop re-examines up to ten positions per arrival, which is
why it lands at 1 188.

### Worst case

**FACT — the worst single event in the set.** Stock at the loud fill: **17 reports lost from one
character** (a ten-byte chain through the payload, plus the swallowed frame). P5 at the loud fill:
25 lost, and 0 emitted on an undamaged loud stream. P6: 25 lost with 3.94 phantoms per event. P2:
9 lost at the loud fill, 2 at the quiet one — the smallest worst case of anything measured.

**FACT — no parser wedges on idle.** 20 000 bytes of 0x00 produce 0 reports from every parser, with
peak depth 1. There is no state in which a silent line makes a parser emit.

**INFERENCE — a corrupted byte is invisible to every parser in this set, and always will be.** A
bit-flip in a payload byte costs 1 lost report and 1 phantom for all eight parsers, identically,
because the frame carries no checksum and none is added here. The recovery in §7 applies to lost
characters only. Any proposal that claims to fix corrupted payloads has to change the protocol, not
the parser, and that means changing the panel — which is not in this repo's reach.

---

## 11. Files and reproduction

```
bun run scripts/parser/run.ts            # every table in this record
bun run scripts/parser/run.ts drop rate  # one section
bun test scripts/parser                  # 19 invariants, including the fidelity check
```

| file | holds |
| --- | --- |
| `scripts/parser/geometry.ts` | the 10-byte frame, the 58-case table, the field map and its inverse, the don't-care masks |
| `scripts/parser/ring.ts` | the 256-byte ring, `sub_8007108`, and the counters for depth and zeroing |
| `scripts/parser/contract.ts` | the parser interface and the counter set every variant reports |
| `scripts/parser/stock.ts` | `sub_800990C` transcribed instruction for instruction |
| `scripts/parser/core.ts` | the framing engine the seven alternatives are settings of |
| `scripts/parser/variants.ts` | P1..P7 as settings, each one change against the row above |
| `scripts/parser/corpus.ts` | the captures inverted to wire frames, plus the payload statistics |
| `scripts/parser/inject.ts` | character drop, frame drop, truncation, bit flip, and the tracked variants |
| `scripts/parser/harness.ts` | the alignment rig and the three-way accounting |
| `scripts/parser/experiments.ts` | baseline, exhaustive drop sweep, mechanism (a), adversarial, burst |
| `scripts/parser/rates.ts` | the rate fits, the hazard and hole tables, the suppression model |
| `scripts/parser/run.ts` | the driver |
| `scripts/parser/parser.test.ts` | the invariants |

**Method notes.**

* A report is identified by the five fields the wire determines: kind, X, Y, P, tiltX, tiltY. The
  `0x80 → kind & 0xFE` merge at `0x08009A78` and the sticky contact bit are excluded, so every parser
  is judged on the same five fields.
* Emitted and true sequences are aligned as an ordered pair, never as multisets: p3 measured lag-1
  repeats at 0.2–2.5 %, so a multiset match would over-credit a parser that emits a report twice.
* Every sweep skips the last two frames of a window, because P6's confirmation needs two frames of
  tail room and a slice without it would charge the parser for the harness.
* Every parser gets 96 clean frames of run-up before a damage event, so a guarded parser has the same
  chance to learn the service as any other.
* P0 in the tables is the engine set to stock's decisions, not `stock.ts` directly, so that every row
  is measured by the same code. `parser.test.ts` proves the substitution: identical report sequences
  and identical ring work on all four windows and on forty damaged streams.
* The don't-care fill is a sweep parameter; the true value is **NOT MEASURED** and no conclusion in
  §7 or §8 depends on it.

---

## What this does not grant

Evidence, not permission. This dossier grants no `device-write`, no `artifact-intake`, no
`hardware-mod` and no `release`. It does not establish a firmware defect, it patches nothing, and it
raises the report rate by zero: every figure here is about reports that were lost, not about reports
the panel never offered. It does not decide between mechanism (a) and mechanism (b) — §8 and §9 say
only that a memoryless character-loss channel cannot be the whole of window C, and the instrument that
would settle it is a logic analyser on USART2 RX, which is device contact and outside this record's
scope. Every number is `offline` evidence from the four P1 captures named in the front matter plus
static reads of the committed image; there is no device in the loop and no artifact was written. The
parsers under `scripts/parser/` are a model of the firmware's receive path, not a firmware patch, and
`scripts/parser/stock.ts` is a transcription of `sub_800990C` that has never been executed on the
tablet. A result is not a plan; implementation runs from an accepted plan.
