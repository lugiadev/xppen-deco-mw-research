---
id: XPD-RES-2026-12-08-i2-diagnostic-counter
kind: research
title: "Build A — two firmware counters published in report bytes 10-11, the split that separates a quiet panel from a lossy bridge, and the offline simulation that checks it"
scope: [firmware, usart2, report-path, telemetry, binary-patch]
lifecycle: active
reviewed: 2026-12-08
date: 2026-12-08
baseline: XA-f6e8eb565043
method: "static disassembly of .scratch/fw/work/listing.txt arbitrated against artifacts/blobs/deco-mw/ic902-main-f6e8eb565043.bin; Thumb-2 encoded by scripts/build/thumb.ts, declared as {addr, bytes} ops, applied in memory and executed by a purpose-built instruction-subset simulator; replayed against the four P1 captures. Zero device I/O. This is a simulation, not silicon."
evidence:
  - "static: artifacts/blobs/deco-mw/ic902-main-f6e8eb565043.bin — 131072 bytes, sha256 f6e8eb5650433c5fb9589d985b1989c0181dbd65c37b0250d865e3aaaaf4c850, file offset = address − 0x08000000"
  - "static: .scratch/fw/work/listing.txt — IDA 9.1, ARM Thumb. sub_80069A8 at 0x080069A8, its only call site at 0x08009B5E, the sender call at 0x08006A54, the parser tail call at 0x080098A2"
  - "static: artifacts/manifests/XA-376a67bc9faf-deco-mw-usb-hid-descriptors.md — MI_02 descriptor at 0x2000004C is 11 one-byte vendor input fields after Report ID 2, with no sub-structure"
  - "static: stock image 0x0800AB08..0x0801BFFF — 70,904 bytes, all 0xFF, re-counted here"
  - "offline: artifacts/captures/p1-20261206T020502Z-usbpcap-win{A,B,C,D}.pcap — 9,677 twelve-byte EP 0x83 reports; bytes 10 and 11 are 0x00 in every one"
  - "offline: bun test scripts/patches — 13 tests pass; the patched path is simulated against all four streams and against injected loss"
---

# Build A — a diagnostic counter in report bytes 10-11

## 0. What was built

A patch of 96 bytes at four sites, 95 of which differ from stock. It adds two 16-bit RAM
counters and two free-flash caves, and publishes their difference in the two report bytes stock
always writes as zero.

| | address | bytes |
| --- | --- | --- |
| send hook | `0x08006A54` | `ff f7 6e ff` → `04 f0 58 f8` |
| parser hook | `0x080098A2` | `00 f0 33 b8` → `01 f0 53 b9` |
| builder cave | `0x0800AB08` | 68 |
| receive cave | `0x0800AB4C` | 20 |

In-memory build: sha256 `96c774d410b9d74956ca6bab43b9334f42b0a337dce16e78d51e6a5e1a987a73`,
CRC-16/CCITT-FALSE `0x7DDE` (stock `0xD425`). `scripts/build/verify.ts` passes all seven checks:
size, vector table, bootloader identical, settings identical, 95 changed bytes all declared, all
writes inside a writable region, stock identity.

## 1. The builder, the buffer, and what stock does with the two bytes

`sub_80069A8(R0 = buffer, R1 = length)` is called from exactly one site, `0x08009B5E`, inside the
USART2 receive path. The buffer is `R7 + 0x1C` with `R7 = 0x200004F0` loaded at `0x08009910`, so
**the 12-byte report lives at `0x2000050C..0x20000517`**. Its fields are written one at a time by
the ISR: `[1]` tag at `0x08009A84`, `[3:2]` X at `0x08009AA4`, `[5:4]` Y at `0x08009AC0`, `[7:6]`
pressure at `0x08009AE6`/`0x08009AD6`, `[9:8]` tilt at `0x08009B12`/`0x08009B3E`. **FACT.**

Byte 10 is not free — it is a *staging* byte. The ISR writes the 0/1 tilt-valid flag to
`0x20000516` at `0x08009B54`; the builder then reads it (`LDRB R2,[R4,#0xA]` at `0x080069C2`),
folds it into `[7]` bit 5 (`ORR.W R1,R1,R2,LSL#5` at `0x080069D2`), and **clears it**
(`STRB R3,[R4,#0xA]` with `R3 = 0` at `0x080069C8`). Byte 11 (`0x20000517`) has no writer anywhere
in the image and no symbol in the listing. **FACT.**

Two consequences decide the patch:

1. A write to byte 10 must happen **after** `0x080069C8`, or it is zeroed.
2. The builder sends from *inside itself*: `0x08006A50` `UXTH R1,R5`, `0x08006A52` `MOV R0,R4`,
   `0x08006A54` `BL sub_8006934`, then the epilogue. `sub_8006934` copies the buffer into the USB
   queue via `sub_8006BD4` → `sub_80087BC(queue, buf, len)`. The hook therefore belongs at
   `0x08006A54`, on the call, not at the `.s` return to `0x08009B62` where the buffer has already
   been copied. **FACT.**

At `0x08006A54` the live registers are `R0 = R4 = buffer`, `R1 = UXTH(R5) = length`, and `R4`,
`R5`, `R7` are the builder's saved registers. The continuation at `0x08006A58` is
`POP.W {R4,R5,R7,LR}; B.W sub_80095A4`, so it reads nothing the cave can disturb.

## 2. The counter — three options, and what each can and cannot measure

The premise that forces the split: **no single counter at the builder can separate "the panel
stopped" from "a character was lost"**, because both are upstream of the counter and both leave it
unchanged. A counter at the builder observes exactly one thing — that a frame was parsed.

| option | measures | cannot measure |
| --- | --- | --- |
| (a) 16-bit frames built | reports built. A delta > 1 between two *delivered* reports is a report built and not delivered: the USB queue dropped it or the host stack did. | anything before the builder. A lost UART character, a rejected frame and a frame the panel never sent are all "counter did not advance". No second observation exists to compare against. |
| (b) `pair79`: 7-bit sequence, 9-bit discarded-byte count | both directions. `delta(seq) > 1` ⇒ built-but-not-delivered. `delta(waste) > 0` ⇒ bytes arrived at the MCU that no accepted frame accounts for. The two deltas are independent. | *which* byte was lost, or when. `waste` counts bytes: 10 could be one whole frame or ten stray bytes; a lost character mid-frame leaves 9 bytes buffered, discarded together with the next frame's 10, so `waste` jumps by 19. No clock. |
| (c) 16-bit timestamp | *when* the MCU built the report, without trusting the host's USB completion stamp. That is a latency instrument. | loss, entirely. It is a clock, not a count, and it needs a timebase whose epoch the host must be told. |

**Choice: (b), `pair79`** — already defined by `scripts/telemetry/codec.ts`, so there is one wire
definition rather than two. The two halves are what make the instrument useful:

| host sees | reading |
| --- | --- |
| no report for a while, `seq` and `waste` both unchanged across the gap | the panel stopped sending. Nothing was lost in the bridge. |
| `delta(seq) = k` for k > 1 | k−1 reports were built and never delivered. Bridge-side or host-side loss. |
| `delta(waste) = 10` | ten bytes arrived and were thrown away: one whole frame the bridge lost. |
| `delta(waste) = 19` | one character lost mid-frame, then resynchronisation. |
| `delta(waste)` anything else | misalignment of unknown shape; the magnitude is the only information. |

Horizons: `seq` repeats every 128 reports — 0.61 s at the measured 211 reports/s, and the host
receives ~211 reports/s, so a consecutive pair always differs by 1. `waste` repeats every 512
discarded bytes, i.e. 51 consecutively lost frames. The 16-bit RAM counters wrap at 65,536; the
packed fields are deltas, so wrapping is harmless (`10 × 65536 ≡ 0 (mod 2^16)` keeps
`waste = bytes − 10 × frames` exact through any number of wraps).

RAM: `frames` at `0x20007FF0`, `rx bytes` at `0x20007FF2` — the top of the 14,656-byte free region.
The application vector table sets `SP = 0x200046C0` and the stack descends, so the top of RAM is
the furthest point from every stack, and nothing zero-fills it. The first report after boot carries
an arbitrary offset; the host decodes deltas, never absolutes.

## 3. The patch

| offset from `0x08000000` | address | bytes | why |
| --- | --- | --- | --- |
| `0x0006A54` | `0x08006A54` | `04 f0 58 f8` | `BL sub_8006934` becomes `BL 0x0800AB08`. Same length, same return address (`0x08006A58`), same `R0`/`R1`. |
| `0x00098A2` | `0x080098A2` | `01 f0 53 b9` | `B.W sub_800990C` becomes `B.W 0x0800AB4C`. A branch, not a call: `LR` is already the caller's return address and must stay that way. |
| `0x000AB08` | `0x0800AB08` | 68 bytes | Builder cave: increment `frames`, compute `waste`, pack `pair79`, store `buffer[10..11]`, tail-call the sender. |
| `0x000AB4C` | `0x0800AB4C` | 20 bytes | Receive cave: increment the byte counter, tail-call the parser. |

Builder cave, `0x0800AB08` — uses `R2`, `R3`, `R12` only, so `R0`, `R1`, `R4`, `R5` are untouched and
no stack frame is needed:

```
0800AB08  df f8 38 20   LDR.W   R2,=0x20007FF2        ; &rx bytes
0800AB0C  13 88         LDRH    R3,[R2]              ; R3 = bytes
0800AB0E  df f8 38 20   LDR.W   R2,=0x20007FF0        ; &frames
0800AB12  b2 f8 00 c0   LDRH.W  R12,[R2]             ; R12 = frames
0800AB16  0c f1 01 0c   ADD.W   R12,R12,#1           ; frames + 1
0800AB1A  a2 f8 00 c0   STRH.W  R12,[R2]
0800AB1E  0c f1 00 02   ADD.W   R2,R12,#0            ; R2 = frames + 1
0800AB22  d2 00         LSLS    R2,R2,#3             ; 8x
0800AB24  62 44         ADD     R2,R12               ; 9x
0800AB26  62 44         ADD     R2,R12               ; 10x
0800AB28  9b 1a         SUBS    R3,R3,R2             ; R3 = waste (mod 2^16)
0800AB2A  0c f0 7f 0c   AND.W   R12,R12,#0x7F
0800AB2E  1a 0a         LSRS    R2,R3,#8
0800AB30  02 f0 01 02   AND.W   R2,R2,#1
0800AB34  d2 01         LSLS    R2,R2,#7
0800AB36  4c ea 02 0c   ORR.W   R12,R12,R2           ; report byte 10
0800AB3A  84 f8 0a c0   STRB.W  R12,[R4,#0x0A]
0800AB3E  e3 72         STRB    R3,[R4,#0x0B]        ; report byte 11
0800AB40  fb f7 f8 be   B.W     0x08006934           ; tail call, LR = 0x08006A58
0800AB44  f2 7f 00 20   .word   0x20007FF2
0800AB48  f0 7f 00 20   .word   0x20007FF0
```

The `8x + x + x` sequence stands in for `MULS`, because the shared encoder has no multiply.

Receive cave, `0x0800AB4C`:

```
0800AB4C  df f8 0c 20   LDR.W   R2,=0x20007FF2
0800AB50  13 88         LDRH    R3,[R2]
0800AB52  03 f1 01 03   ADD.W   R3,R3,#1
0800AB56  13 80         STRH    R3,[R2]
0800AB58  fe f7 d8 be   B.W     0x0800990C           ; tail call, LR untouched
0800AB5C  f2 7f 00 20   .word   0x20007FF2
```

`sub_8009878` is the USART2 callback and tail-calls the parser once per received byte; the
`count == 0xFF` early-out above it is unreachable because the ISR caps the ring counter at `0xFE`
(p9 §0). So the cave counts bytes, not parse attempts.

Cost: five instructions per received byte plus nineteen per report. At 211 reports/s that is
~14,600 instructions/s against a 72 MHz core — 0.02 %. No reordering, no added buffering, no change
to the endpoint size, the descriptor or the packet length.

## 4. The offline test, and what it is worth

`bun test scripts/patches` — 13 tests, all passing. **This is a simulation.** There is no ARM
execution on this machine; `scripts/patches/thumbSim.ts` decodes the encodings the encoder emits,
executes them against a flat 32 KiB model of `0x20000000..0x20007FFF`, and stops when control
leaves the cave. It proves arithmetic and store order. It proves nothing about timing, interrupt
masking or silicon.

| test | assertion |
| --- | --- |
| placement | every changed byte lies in one of the four spans; 95 bytes change; nothing else moves |
| disassembly | the cave executes exactly the instruction series printed above, at those addresses |
| codec agreement | 300 simulated reports match `pack("pair79", …)` byte for byte, including injected waste |
| containment | bytes 0..9 of the buffer are unchanged; only 10 and 11 move |
| wrap | `frames` 0xFFFF→0x0000 and `bytes` 0xFFFF→0x0009 give `waste = 9`, not a negative |
| premise | 9,677 captured twelve-byte reports, 0 with a non-zero byte 10 or 11 |
| **replay** | all 9,677 reports across the four windows, out-of-range `0xC0` included: `delta(seq) = 1` and `delta(waste) = 0` for every consecutive pair |
| bridge loss | three reports, the middle one built and not observed ⇒ `delta(seq) = 2`, `delta(waste) = 0` |
| panel loss | ten bytes discarded between two frames ⇒ `delta(waste) = 10`, `delta(seq) = 1` |
| determinism | two applications of the patch to stock hash identically and differ from stock |

The replay's limit is worth stating plainly: the captures carry no byte-level truth, so the replay
verifies the *encoding and the delivery* of the counters, not the count of panel frames the stock
device actually produced. That number does not exist anywhere yet — producing it is the point of
flashing this build.

## 5. A defect found in the shared encoder

`scripts/build/thumb.ts` computed the `B.W`/`BL` immediate from `|delta|`, which is correct for a
forward branch and wrong for a backward one: it drops the borrow out of bit 12. The consequence was
a cave that "returned" to `0x0700BDA8`. Fixed to mask the signed delta directly. The fix is
confirmed against the image, not against memory of the ARM ARM: `bl(0x08006A54, 0x08006934)`
reproduces the stock bytes `ff f7 6e ff` exactly. Any patch with a backward branch inherits this.

## What this does not grant

This dossier is evidence. It does not authorize flashing: a device write needs an active decision
granting `device-write`, and none is cited here. It does not claim the counters are correct on
silicon — they are correct in a simulator that shares its encoders with the patch. It does not claim
host compatibility beyond the HID descriptor, which gives these bytes no field of their own; a
driver that reads report bytes 10 or 11 as a coordinate high byte — this repository's own
`decodePenReport` does — will misread a patched stream and must mask them. And it does not claim
the build answers the framing question it was built to ask: that answer is a capture, and it does
not exist yet.
