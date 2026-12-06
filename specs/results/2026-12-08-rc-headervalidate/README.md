---
id: XPD-RES-2026-12-08-rc-headervalidate
kind: research
title: "Build E — header-validated acceptance in sub_800990C: the 58-case table consulted at gate A, 46 changed bytes, and the one behaviour it changes"
scope: [firmware, usart2, parser, framing, binary-patch]
lifecycle: active
reviewed: 2026-12-08
date: 2026-12-08
baseline: XA-f6e8eb565043
author: implementation sub-agent, brief E (header-validated parser)
method: "the parse site is re-read from artifacts/blobs/ and the listing, the decision rule is derived from the 58-case table as scripts/parser/geometry.ts reads it, the cave is assembled by scripts/build/thumb.ts and declared as {addr, bytes} ops, applied in memory, built by scripts/build/build.ts, disassembled with Capstone 5.0.7 in both images, and executed over all 256 possible byte0 values by scripts/patches/thumbSim.ts. The report-level outcome is re-measured by bun run scripts/parser/run.ts against the four P1 captures. Zero device I/O."
evidence:
  - "static: artifacts/blobs/deco-mw/ic902-main-f6e8eb565043.bin — 131072 bytes, sha256 f6e8eb5650433c5fb9589d985b1989c0181dbd65c37b0250d865e3aaaaf4c850, file offset = address − 0x08000000; every address here was re-read from the raw Thumb bytes at that offset"
  - "static: .scratch/fw/work/listing.txt — IDA 9.1, ARM Thumb. sub_800990C at 0x0800990C, the 0xA0 arm at 0x080099A0, gate B at 0x080099D8, the flush at 0x08009920, `TBB.W [PC,R2]` at 0x080099EC with its table at 0x080099F0"
  - "static: artifacts/builds/headervalidate-90ac48058131.bin + .manifest.json — the built image, sha256 90ac48058131c63a73929b2a8506c2fe0cde36fc518cf991095ee59a8325bece, CRC-16/CCITT-FALSE 0xCBDF, 46 changed bytes, seven verifier checks passing"
  - "offline: capstone 5.0.7 — both changed regions disassembled from the built image and every branch target decoded, not trusted from the encoder; the log is §4"
  - "offline: bun test scripts/patches — 27 tests, including the cave executed over all 256 possible byte0 values and the decision compared to scripts/parser/geometry.ts"
  - "offline: bun run scripts/parser/run.ts drop — the report outcome of the same rule against all 21 830 byte positions of window C, both don't-care fills (§7)"
  - "static: specs/results/2026-12-08-a2-parser-recovery/README.md — the P2 measurement this build implements, §4 and §10"
---

Grades: **FACT** observed in the cited artifact; **INFERENCE** follows from facts plus a stated
assumption; **NOT MEASURED** the instrument cannot see it.

---

## 0. What was built

A 46-byte patch of `sub_800990C` in two pieces: one four-byte branch at the parse site and one
42-byte code cave in free flash. It makes the parser consult the 58-case table *before* the ten-byte
gate instead of after it, so a byte0 with bit 7 set that the table cannot resolve is discarded
instead of being buffered for another byte first.

| | address | stock bytes | patched bytes |
| --- | --- | --- | --- |
| parse hook | `0x080099A0` | `28 78 a0 28` | `01 f0 de b8` |
| header cave | `0x0800AB60`..`0x0800AB89` | 42 × `ff` | see §3 |

`LDRB R0,[R5] ; CMP R0,#0xA0` becomes `B.W 0x0800AB60`. The cave reproduces both stock
instructions, and then either falls through to gate B, takes the 0xA0 arm, or takes stock's own
discard. Nothing else is written: 46 changed bytes, all declared, all inside the application region
or the free-flash cave.

Built image: `artifacts/builds/headervalidate-90ac48058131.bin`,
sha256 `90ac48058131c63a73929b2a8506c2fe0cde36fc518cf991095ee59a8325bece`,
CRC-16/CCITT-FALSE `0xCBDF` (stock `0xD425`). All seven checks in `scripts/build/verify.ts` pass:
size, vector table, bootloader identical, settings identical, changed bytes accounted, writes inside
a writable region, stock identity.

```
$ bun run scripts/build/build.ts headervalidate
ok   size                       131072 bytes (expected 131072)
ok   vector-table               SP=0x200046c0 reset=0x08003985 (stock values)
ok   bootloader-identical       0x08000000..0x08003420 identical
ok   settings-identical         0x0801c000..0x0801c7ff identical
ok   changed-bytes-accounted    46 changed byte(s), all declared by patch headervalidate
ok   writable-region            all writes inside 0x08003800..0x0800ab07 or a declared cave
ok   stock-identity             stock sha256 f6e8eb5650433c5fb9589d985b1989c0181dbd65c37b0250d865e3aaaaf4c850, crc16/ccitt-false 0xd425
verification ok
```

## 1. The site stock decides at, and the site it should

`sub_800990C` decides "this is a frame" twice. The first test is bit 7 of byte0, read signed at
`0x08009914`; the second is the 58-case table at `0x080099F0`, reached only after gate B asks for ten
buffered bytes at `0x080099D8`. Between the two the parser has paid for nine payload bytes it will
throw away.

**FACT — the replaced region, from the built image's own stock counterpart.**

```
  0x080099a0  28 78          ldrb     r0, [r5]
  0x080099a2  a0 28          cmp      r0, #0xa0
  0x080099a4  18 d1          bne      #0x80099d8           -> 0x080099d8
  0x080099a6  01 20          movs     r0, #1
```

`0x080099A4` is the 0xA0 arm's own test and stays: only a byte0 that is not 0xA0 falls through to
`0x080099D8`. Reaching `0x080099A0` at all already proves three things, and the hook depends on all
three:

| established at | condition |
| --- | --- |
| `0x0800991C` `bmi` | bit 7 of byte0 is set (or the state is non-zero, which `0x0800992E` excludes) |
| `0x0800992C` `bcc` | at least 9 bytes are buffered — gate A |
| `0x0800992E` `cbz r0` | the parser state is 0 — the ready state, not the 13-byte handshake |

So the hook site is exactly the set of bytes the study's P2 setting validates, and nothing wider.
The handshake path, the data-byte flush at `0x08009920` and the 0xA0 arm never reach it.

## 2. The decision rule, derived from the table

**FACT — which byte0 the table resolves.** `scripts/parser/geometry.ts` transcribes the 58-entry
table; 32 entries resolve to a kind, 26 hold `0x1D` and land on `b 0x08009920`. The 32 are

```
C0 C1 C2 C3 C4 C5 C8 C9   D0 D1 D2 D3 D4 D5 D8 D9
E0 E1 E2 E3 E4 E5 E8 E9   F0 F1 F2 F3 F4 F5 F8 F9
```

0x80 is not a table entry: it lands on the default arm at `0x08009A50`, `cmp r0,#0x80`, and is
accepted as kind 0xC0 with `R1 = 1`. 0xA0 has its own arm and is not validated here at all.

**INFERENCE — one mask covers all four rows.** The live low nibbles are {0, 1, 2, 3, 4, 5, 8, 9} and
the dead ones {6, 7, A..F}, identically in the C, D, E and F rows. Dropping bit 0 (`& 0x0E`) maps
{0..5} onto {0, 2, 4} and {8, 9} onto 8, and maps every dead nibble onto 6, 10, 12 or 14. So for a
byte0 with bit 7 set:

```
byte0 == 0xA0                                    -> the 0xA0 arm
byte0 == 0x80                                    -> gate B (the default arm resolves it)
byte0 & 0xC0 == 0xC0  and  (byte0 & 0x0E) in {0,2,4,8}   -> gate B
otherwise                                        -> stock discard
```

An upper bound is not needed: `0xFA..0xFF` all carry a refused pattern. The rule accepts 33 headers
(the 32 table codes and 0x80) plus the 0xA0 arm, and rejects the other 94 byte0 values that bit 7
alone would have admitted.

## 3. The cave

```
  0x0800ab60  28 78          ldrb     r0, [r5]           ; byte0, zero-extended — stock's instruction
  0x0800ab62  a0 28          cmp      r0, #0xa0
  0x0800ab64  0b d0          beq      #0x800ab7e         ; -> 0x0800ab7e   0xA0: the arm's own path
  0x0800ab66  c0 28          cmp      r0, #0xc0
  0x0800ab68  06 d3          blo      #0x800ab78         ; -> 0x0800ab78   0x80..0xBF
  0x0800ab6a  00 f0 0e 02    and      r2, r0, #0xe
  0x0800ab6e  06 2a          cmp      r2, #6
  0x0800ab70  09 d3          blo      #0x800ab86         ; -> 0x0800ab86   0, 2, 4: C0..C5 and siblings
  0x0800ab72  08 2a          cmp      r2, #8
  0x0800ab74  05 d1          bne      #0x800ab82         ; -> 0x0800ab82   6, 10, 12, 14: discard
  0x0800ab76  06 e0          b        #0x800ab86         ; -> 0x0800ab86   R2 == 8: C8, C9 and siblings
  0x0800ab78  80 28          cmp      r0, #0x80
  0x0800ab7a  02 d1          bne      #0x800ab82         ; -> 0x0800ab82
  0x0800ab7c  03 e0          b        #0x800ab86         ; -> 0x0800ab86
  0x0800ab7e  fe f7 12 bf    b.w      #0x80099a6         ; -> 0x080099a6   the 0xA0 arm's body
  0x0800ab82  fe f7 cd be    b.w      #0x8009920         ; -> 0x08009920   stock discard
  0x0800ab86  fe f7 27 bf    b.w      #0x80099d8         ; -> 0x080099d8   gate B, R0 = byte0
```

Three exits reproduce stock exactly. `0x080099A6` is `movs r0,#1 ; add.w r4,r7,#8`, the A0 arm's
first body instruction; `0x08009920` is `movs r0,#1 ; pop {r3-r7,lr} ; b.w sub_8007108`, the only
discard the parser has; `0x080099D8` is gate B, which expects byte0 in R0 and gets it, zero-extended,
from the cave's own `ldrb`.

Registers: R2 and R1 are dead at the hook and carry the test. R0 ends as byte0, R4 (count), R5
(buffer) and R7 (the context block) are untouched, so no stack save is needed and none is done.

## 4. Capstone, both regions, every branch target

Capstone 5.0.7, `CS_MODE_THUMB`, over the built image. The hook, in place:

```
PATCHED 0x080099A0
  0x080099a0  01 f0 de b8    b.w      #0x800ab60           -> 0x0800ab60
  0x080099a4  18 d1          bne      #0x80099d8           -> 0x080099d8
  0x080099a6  01 20          movs     r0, #1
```

All eleven branches, decoded from the instruction stream and asserted against the intended address:

| instruction | lands on | intended |
| --- | --- | --- |
| `0x080099A0` `b.w` | `0x0800AB60` | the cave |
| `0x0800AB64` `beq` | `0x0800AB7E` | `a0` |
| `0x0800AB68` `blo` | `0x0800AB78` | `low` |
| `0x0800AB70` `blo` | `0x0800AB86` | `cont` |
| `0x0800AB74` `bne` | `0x0800AB82` | `flush` |
| `0x0800AB76` `b` | `0x0800AB86` | `cont` |
| `0x0800AB7A` `bne` | `0x0800AB82` | `flush` |
| `0x0800AB7C` `b` | `0x0800AB86` | `cont` |
| `0x0800AB7E` `b.w` | `0x080099A6` | the 0xA0 arm body |
| `0x0800AB82` `b.w` | `0x08009920` | stock discard |
| `0x0800AB86` `b.w` | `0x080099D8` | gate B |

Each of these was also decoded by a second, independent decoder — the one in
`scripts/patches/headervalidate.test.ts`, not the encoder that wrote the bytes — because the failure
mode that matters is a branch into the middle of an instruction.

## 5. Placement, and the absence of overlap

**FACT — no byte is shared with Build A.** Build A's caves occupy `0x0800AB08..0x0800AB4B` (68 bytes)
and `0x0800AB4C..0x0800AB5F` (20 bytes); its hook sites are `0x08006A54` and `0x080098A2`. This cave
opens at `0x0800AB60`. The test asserts the two patches' byte sets are disjoint and, in the built
image, that all four of Build A's regions are byte-identical to stock.

**FACT — the changed bytes are the two declared spans and nothing else.**

| span | bytes | contents |
| --- | ---: | --- |
| `0x080099A0..0x080099A3` | 4 | the `b.w` |
| `0x0800AB60..0x0800AB89` | 42 | the cave |

`0x080099A4` (`bne 0x080099D8`) is left as stock wrote it. After the patch it is unreachable — the
only path into it was the fall-through of `0x080099A2`, which the `b.w` now occupies — and it is not
erased, because erasing it would change a byte for no behavioural reason.

## 6. What it costs

**FACT — instruction count, measured by the simulator on the built image.**

| byte0 class | instructions | exits at |
| --- | ---: | --- |
| live, `(byte0 & 0x0E)` in {0,2,4} — C0..C5, D0..D5, E0..E5, F0..F5 | 9 | gate B |
| live, `(byte0 & 0x0E)` == 8 — C8, C9, D8, D9, E8, E9, F8, F9 | 12 | gate B |
| 0x80 | 9 | gate B |
| dead high — C6, C7, CA..FF | 11 | discard |
| dead low — 81..9F, A1..BF | 8 | discard |

**INFERENCE — the added work is one cave entry per frame, not one per byte.** A payload byte at
offset 0 with bit 7 clear is flushed at `0x0800991E` and never reaches `0x080099A0`; a byte arriving
with fewer than nine buffered never reaches it either. At window C's 182 frames per second, 12
instructions per frame is 2 184 instructions per second — 0.003 % of a 72 MHz core, ignoring the
cave's being one branch longer than the two instructions it replaces.

**FACT — no RAM, no second buffer, no state.** The cave reads one byte from the receive buffer and
writes nothing (§ the simulator asserts no store executes). The 0x30-byte context block, the
256-byte ring and the vector table are unchanged; so is the report descriptor, the endpoint size and
the packet length.

## 7. What it buys, and the one behaviour it changes

**FACT — the patch changes exactly one timing decision: a dead header is discarded at nine buffered
bytes instead of at ten.** Every other path through `sub_800990C` is stock. At ten or more bytes both
versions discard; below nine both wait. The difference is the tenth byte, which stock appends to a
window it is about to throw away and the patch leaves to become byte 0 of the next window.

Re-measured by `bun run scripts/parser/run.ts drop` — one lost character at every one of the 21 830
byte positions of window C, the rule implemented in `scripts/parser/variants.ts` as P2:

| parser | quiet fill: lost / phantom per event | loud fill: lost / phantom per event | worst event |
| --- | ---: | ---: | ---: |
| P0 stock | 1.8919 / 0.8919 | 15.1315 / 1.3849 | 17 |
| **P2 header-validated** | **1.8919 / 0.8919** | **1.9048 / 0.9048** | **9** |

**Expected effect, stated as a range.** On a quiet wire the patch is report-for-report identical to
stock — the same 1.8919 reports lost and 0.8919 invented per lost character, at every byte position.
On a wire whose payload drives its eight don't-care bits high it loses 1.9048 instead of 15.1315 —
87.4 % fewer lost reports, 7.9× — and invents 0.9048 instead of 1.3849, 34.7 % fewer phantoms. The
worst single event falls from 17 lost reports to 9. It never recovers anything the other candidates
recover, and it is never worse than stock anywhere measured.

**INFERENCE — the service is probably near the quiet end** (a2 §3, from hole length), in which case
the patch is a no-op on report count and a 94-header narrowing of what the parser will accept. The
loud column is what it is for.

## 8. What is not claimed, and why

**NOT MEASURED — this image has not run on silicon.** Everything above is static disassembly and an
offline execution of the cave's decision against a transcription of the same table. The evidence
rung is `offline`; no rate, latency or jitter number is offered or implied, and none of Build A's
counters is in this image, so an instrumented run would need the two patches merged.

**NOT MEASURED — no phantom report has been observed.** A phantom is defined and counted by the
parser model in `scripts/parser/`, over frames reconstructed from the host's view of the wire. The
firmware patch is verified at the decision level; the report level is the model's, and the model is
the same rule.

**FACT — a corrupted payload byte is unaffected.** A bit-flip costs one lost report and one phantom
under every parser in the set, because the frame has no checksum and this patch adds none. The
recovery here is for lost characters only.

## What this does not grant

This dossier is evidence. It grants no device write, no flash, no release and no rate claim: the
image is built and disassembled, never pushed. Merging this cave with Build A's counters, or putting
either on the tablet, needs its own accepted plan and an owner gate — and any statement about what
the panel does after the write needs a device run, which has not happened.
