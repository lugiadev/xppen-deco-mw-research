---
id: XPD-RES-2026-12-06-campaign-w3-digitiser-protocol
kind: research
title: "USART2 digitiser wire protocol, full static reconstruction: 58-case type dispatch, the 0xA0 path, the vendor command surface, and the absence of any rate or mode register"
scope: [firmware, usart2, protocol, digitiser, report-rate]
lifecycle: active
reviewed: 2026-12-06
date: 2026-12-06
baseline: XA-f6e8eb565043
evidence:
  - "static: artifacts/manifests/XA-f6e8eb565043-deco-mw-main-flash-second.md (sha256 f6e8eb56…c850, 131072 bytes; file offset = address − 0x08000000)"
  - "static: .scratch/fw/work/listing.txt — IDA 9.1 listing, ARM Thumb, base 0x08000000, 11908 lines"
  - "static: .scratch/fw/work/funcs.tsv — 660 function extents used for every address→function claim below"
  - "static: .scratch/fw/work/dump2.bin — byte-level arbitration of the two places the listing's own text disagrees with itself (§3.1)"
---

Grades: **verified**, **inference**, **unknown**.

---

## Summary

`sub_800990C` is a byte-stream frame parser bound to port 1 of the firmware's serial table, and port 1
is USART2 on PA2/PA3 at 19200 8N1. It reads a **preface byte** (signed), a **type byte**, seven payload
bytes, and optionally three more. The type byte is normalised to a smaller set of report codes by a
58-entry dispatch table that is *not* 58 behaviours — it is 16 shared targets plus one default path, and
26 of the 58 type values are silently dropped.

Three things in the campaign brief do not survive contact with the artifact, and they matter:

1. **`sub_8008C3C` is not a checksum.** It performs six `LDRB`/`STRH` pairs and no arithmetic. The 0xA0
   path contains no integrity check of any kind. (The firmware *does* have a per-report additive
   checksum — `sub_80074CC`, 8-bit sum — but it belongs to the host-facing `55 56` report envelope,
   not to the digitiser link. §5.)
2. **The dispatch table is halfword-scaled.** `target = 0x080099F0 + 2 × slot`. Resolving it with a
   stride of one puts 56 of 58 targets *inside the table bytes*, which is impossible; `2 ×` lands every
   target on an instruction boundary, and it is the resolution IDA's own `jumptable … cases N`
   annotations used. (§3.1.)
3. **The length gates are gates on bytes buffered, not on frame length.** The parser is handed a ring
   pointer and an available-byte count. The 9 gate admits the 0xA0 path; the type dispatch needs 10;
   the session/handshake path needs 13.

The verdict the campaign asked for is §8: there is **one** baud value in the image, 19200, written once;
there is **no** operating-mode, sample-rate, resolution or area register anywhere in the digitiser path;
the only thing resembling a mode selector is a one-byte *output report format* index that the host can
set over HID. Digitiser configuration is a **fixed 31-byte blob written once at session open** (§6.1)
followed by two 4-byte commands whose argument byte is 1 or 2 (§6.2). The blob is a literal in flash; no
code path edits it and no host command reaches it.

---

## 1. Link, buffers, and the parser's caller

| Claim | Grade | Evidence |
| --- | --- | --- |
| Port 1 of the serial table is USART2 (`0x40004400`) on PA2/PA3 | verified | `sub_8006F58` case 1: `0x40004400`, `+0xC400` = GPIOA; `sub_8006E10` pin config for pins 2 and 3 |
| Port 2 is USART3 (`0x40004800`) on PB10/PB11 | verified | `sub_8006F8A`: `0x40004400+0x400`, `+0xC800` = GPIOB, pins 10/11 |
| The bit rate is set exactly once, and only by the pen-open routine | verified | `sub_8007604`: `sub_8006B28(1, 0x4B00)` at `0x08007618`, then `sub_8007000(1)` at `0x0800761E`; `sub_8006F58(1)` re-arms the port at `0x08007B02` but never restates a baud |
| Inbound pen data is read from USART2, and only from it | verified | `sub_800990C` is called from one place, `0x080098A2`, with port 1's ring pointer; port 2's reader calls `sub_8009BC4` instead |
| `0x4B00` = 19200 decimal is the only baud value in the image | verified | `sub_8006B28` has exactly one call site in the whole listing, at `0x08007618` |
| The parser is fed from a 256-byte ring at `0x200010C0` | verified | `sub_8006FD4` returns `0x200010C0` for port 1; `sub_80098D4`/`0x0800711A` clears 256 bytes of it |
| The parser's second argument is *bytes available*, not frame length | verified | `sub_8006FE8` returns `byte_2000054E`, the port-1 RX count; `0x08009878` passes it straight through to `sub_800990C` |
| The sentinel `0xFF` in that count means "resynchronise" | inference | `0x0800988C`: `CMP R4,#0xFF` → `sub_8007108(1)` (flush) and no parse. 0xFF is not a plausible byte count for a 256-byte ring |
| Port 2 runs a *different* parser, `sub_8009BC4`, framed `55 56` | verified | `0x080098D0`; `0x08009BC8` compares `[0]==0x55`, `[1]==0x56` |
| Pen-open opens the link, then writes 31 bytes from flash before any handshake | verified | `sub_8007604` tail-calls `sub_80075E4` at `0x08007650`; `sub_80075E4` is `sub_80071A8(1, 0x0800A728, 0x1F)`, a blocking byte loop |
| `sub_800715C(port, byte)` is the blocking USART2 data-register write | verified | `0x08007166` loads `0x40004400`, waits on the TX flag via `sub_80050E0`/`sub_8004F44`, and `sub_80048E0` feeds it one byte at a time from an incrementing pointer |
| The queued commands reach port 1 through the stream object at `0x20000024` | inference (weak) | `sub_8006934` → `sub_8006BD4` → `sub_80087BC` ring write on `0x20000024`; nothing in that ring carries a port index, so the drain target is assumed, not read (§6.5) |
| USART2's interrupt line number | unknown | `sub_80047D2(1,4)` and `sub_8004984(0x20000,1)` are the NVIC/EXTI enables at `0x0800702A..0x08007064`; the AT32F415 mapping was not resolved from this artifact |

`sub_800990C(R0 = ring pointer, R1 = count)` has no useful return value — the only thing it returns is
whatever `sub_8007108` returns on the paths that flush. Its observable effects are writes into the
context block at `0x200004F0` and bytes on port 1.

### 1.1 Context block `0x200004F0` (call it `ctx`)

| Off | Name | Meaning | Grade |
| --- | --- | --- | --- |
| `+0x00` | `ctx[0]` | session flag. Set to 1 by `sub_8007604` (pen open). Cleared when the handshake completes | verified |
| `+0x01` | `ctx[1]` | extended-frame flag; latched 1 the first time a 13-byte buffer is parsed mid-session | verified |
| `+0x02` | `ctx[2]` | handshake state: 0 → 1 (on first 13-byte buffer) → 2 (after `02 B2 02 01` is queued) | verified |
| `+0x03` | `ctx[3]` | handshake-locked flag, set with `02 B2 02 02`; gates the ready event at `0x08007AFA` | verified |
| `+0x04` | `ctx[4]` | busy flag written by the report task, cleared by the parser at `0x08009B62` | verified |
| `+0x05` | `ctx[5]` | "unclaimed 0xA0 frame" flag | verified |
| `+0x06` | `ctx[6]` | expected echo byte, 0..2; set by host command `02 B2 02 xx` | verified |
| `+0x07` | `ctx[7]` | last normalised report type | verified |
| `+0x08..0x11` | | 10-byte 0xA0 staging buffer | verified |
| `+0x12..0x1B` | | 10-byte outbound staging buffer (only 4 bytes ever written) | verified |
| `+0x1C..0x26` | | decoded packet / output report body (§3.4) | verified |

---

## 2. Frame forms

`0x08009914`: `LDRSB.W R1,[R5]` — the first byte is read **signed**.

```
if (buf[0] >= 0)  { if (ctx[0] == 0) { flush; return; } }   ; a data byte with no session → drop all
if (count < 9)    return;                                    ; gate A
if (ctx[0] == 0)  goto dispatch;                             ; steady state
... session / handshake path, which needs count >= 13 ...    ; gate B
dispatch:
  if (count < 10) return;                                    ; gate C
  if (buf[0] == 0xA0) → 0xA0 path
  else                → 58-case type dispatch
```

| Form | Trigger | Bytes consumed | Grade |
| --- | --- | --- | --- |
| **Header** | any `buf[0]` with bit 7 set: `0x80..0xFF` | — | verified |
| **Short** | `0xC0..0xF9` with 10..12 bytes buffered | 0..9 (10 bytes) | verified |
| **Extended** | same types with ≥13 bytes buffered, mid-session | 0..12 (13 bytes); bytes 10..12 are never inspected, only forwarded | verified |
| **0xA0** | `buf[0] == 0xA0`, ≥9 buffered | 0..9, but 10 bytes are copied (§5) | verified |
| **Ignored** | `0x81..0x9F`, `0xA1..0xBF` | — | verified |

The extended form adds **no new fields**. It is the same 10-byte field layout plus three pass-through
bytes, and it is the only form that carries the handshake echo in `buf[8]` (§2.1). Every parsed buffer is
followed by `sub_8007108(1)`, which drains the port-1 ring — one buffered chunk yields at most one frame.

### 2.1 The session handshake, `0x08009930..0x0800999E`

| Step | Condition | Action | Grade |
| --- | --- | --- | --- |
| 1 | `ctx[1] == 0` and count ≥ 13 | `ctx[1] = 1`, flush, `ctx[2]` unchanged | verified |
| 2 | `buf[8] == 0` and `ctx[2] == 1` | `sub_800765C()`: latch `ctx[6]` to `0x20000293`, set `ctx[2] = 2`, then queue `02 B2 02 01` | verified |
| 3 | `buf[8] == ctx[6]` and `ctx[2] == 2` | clear `ctx[0]`, clear `ctx[6]`, queue `02 B2 02 02`, set `ctx[3] = 1` | verified |
| 4 | always | flush the ring; fall through to the dispatch if `ctx[0]` is now 0 | verified |

Note that `buf[8]` is *simultaneously* the tilt-Y payload byte (§4). With `ctx[6] == 0` (host silent)
steps 2 and 3 fire on the same buffer and both commands go out back to back. With `ctx[6]` set to 1 or 2
by the host, step 2 fires alone and step 3 waits for a later buffer whose `buf[8]` equals the host's
argument. **Inference:** `02 B2 02 01` is a probe and `02 B2 02 02` is the commit; the digitiser is
expected to answer with the selected mode in `buf[8]`. **Unknown:** what the digitiser does with either
command — no reply parser and no state machine in this image distinguishes the two modes beyond that
byte comparison.

---

## 3. The 58-case type dispatch

`0x080099DE`: `SUB.W R2,R0,#0xC0`, `CMP R2,#0x39`, `BHI default`, `TBB.W [PC,R2]` at `0x080099EC`,
table at `0x080099F0`. `R0` is preloaded with `0xA0` and `R1` with `0` at `0x080099E8` — `0xA0` is the
default report type for cases that jump straight to the merge point, and `R1` is the "force mode 0"
flag.

### 3.1 Stride: the table is halfword-scaled

| Claim | Grade | Evidence |
| --- | --- | --- |
| Slot *i* holds a value `v`; the target is `0x080099F0 + 2·v` | verified | 56 of 58 slots agree exactly with IDA's own `jumptable 080099EC cases N` annotations; stride 1 puts the same 56 targets inside `0x080099F0..0x08009A29`, i.e. inside the table |
| Every slot value is even, which a byte-offset table would not need to be | verified | `42 26 28 2a 2c 2e 1d 1d 36 38 …` — the only odd value is `0x1D` |
| The listing prints `TBB.W`, which contradicts its own annotations | verified | listing line `080099ec TBB.W [PC,R2]` with case labels computed on the `2·v` rule |

The `1·v` reading is not merely unlikely, it is impossible: `v = 0x1D` would resolve to `0x08009A0D`,
which is the byte `0x1D` in the middle of the table. The `2·v` reading resolves it to `0x08009A2A`,
`B loc_8009920` — the drop path. Everything below uses `2·v`.

### 3.2 Full table

`type` is the value stored into `ctx[7]`; `mode` is the byte stored at `0x20000530` by `sub_8008B60`
(`1` when the type is even, `2` when odd, `0` when the `R1` flag was set).

| # | byte0 | slot | value | target | type → `ctx[7]` | mode |
| --- | --- | --- | --- | --- | --- | --- |
| 0 | 0xC0 | 0x080099F0 | 0x42 | 0x08009A74 | 0xA0 | 1 |
| 1 | 0xC1 | 0x080099F1 | 0x26 | 0x08009A3C | 0xA1 | 2 |
| 2 | 0xC2 | 0x080099F2 | 0x28 | 0x08009A40 | 0xA2 | 1 |
| 3 | 0xC3 | 0x080099F3 | 0x2A | 0x08009A44 | 0xA3 | 2 |
| 4 | 0xC4 | 0x080099F4 | 0x2C | 0x08009A48 | 0xA4 | 1 |
| 5 | 0xC5 | 0x080099F5 | 0x2E | 0x08009A4C | 0xA5 | 2 |
| 6 | 0xC6 | 0x080099F6 | 0x1D | 0x08009A2A | — dropped | — |
| 7 | 0xC7 | 0x080099F7 | 0x1D | 0x08009A2A | — dropped | — |
| 8 | 0xC8 | 0x080099F8 | 0x36 | 0x08009A5C | 0xA6 | 1 |
| 9 | 0xC9 | 0x080099F9 | 0x38 | 0x08009A60 | 0xA7 | 2 |
| 10 | 0xCA | 0x080099FA | 0x1D | 0x08009A2A | — dropped | — |
| 11 | 0xCB | 0x080099FB | 0x1D | 0x08009A2A | — dropped | — |
| 12 | 0xCC | 0x080099FC | 0x1D | 0x08009A2A | — dropped | — |
| 13 | 0xCD | 0x080099FD | 0x1D | 0x08009A2A | — dropped | — |
| 14 | 0xCE | 0x080099FE | 0x1D | 0x08009A2A | — dropped | — |
| 15 | 0xCF | 0x080099FF | 0x1D | 0x08009A2A | — dropped | — |
| 16 | 0xD0 | 0x08009A00 | 0x1E | 0x08009A2C | 0xE0 | 1 |
| 17 | 0xD1 | 0x08009A01 | 0x20 | 0x08009A30 | 0xE1 | 2 |
| 18 | 0xD2 | 0x08009A02 | 0x1E | 0x08009A2C | 0xE0 | 1 |
| 19 | 0xD3 | 0x08009A03 | 0x20 | 0x08009A30 | 0xE1 | 2 |
| 20 | 0xD4 | 0x08009A04 | 0x1E | 0x08009A2C | 0xE0 | 1 |
| 21 | 0xD5 | 0x08009A05 | 0x20 | 0x08009A30 | 0xE1 | 2 |
| 22 | 0xD6 | 0x08009A06 | 0x1D | 0x08009A2A | — dropped | — |
| 23 | 0xD7 | 0x08009A07 | 0x1D | 0x08009A2A | — dropped | — |
| 24 | 0xD8 | 0x08009A08 | 0x1E | 0x08009A2C | 0xE0 | 1 |
| 25 | 0xD9 | 0x08009A09 | 0x20 | 0x08009A30 | 0xE1 | 2 |
| 26 | 0xDA | 0x08009A0A | 0x1D | 0x08009A2A | — dropped | — |
| 27 | 0xDB | 0x08009A0B | 0x1D | 0x08009A2A | — dropped | — |
| 28 | 0xDC | 0x08009A0C | 0x1D | 0x08009A2A | — dropped | — |
| 29 | 0xDD | 0x08009A0D | 0x1D | 0x08009A2A | — dropped | — |
| 30 | 0xDE | 0x08009A0E | 0x1D | 0x08009A2A | — dropped | — |
| 31 | 0xDF | 0x08009A0F | 0x1D | 0x08009A2A | — dropped | — |
| 32 | 0xE0 | 0x08009A10 | 0x42 | 0x08009A74 | 0xA0 | 1 |
| 33 | 0xE1 | 0x08009A11 | 0x26 | 0x08009A3C | 0xA1 | 2 |
| 34 | 0xE2 | 0x08009A12 | 0x3A | 0x08009A64 | 0x22 | 1 |
| 35 | 0xE3 | 0x08009A13 | 0x3C | 0x08009A68 | 0x23 | 2 |
| 36 | 0xE4 | 0x08009A14 | 0x28 | 0x08009A40 | 0xA2 | 1 |
| 37 | 0xE5 | 0x08009A15 | 0x2A | 0x08009A44 | 0xA3 | 2 |
| 38 | 0xE6 | 0x08009A16 | 0x1D | 0x08009A2A | — dropped | — |
| 39 | 0xE7 | 0x08009A17 | 0x1D | 0x08009A2A | — dropped | — |
| 40 | 0xE8 | 0x08009A18 | 0x2C | 0x08009A48 | 0xA4 | 1 |
| 41 | 0xE9 | 0x08009A19 | 0x2E | 0x08009A4C | 0xA5 | 2 |
| 42 | 0xEA | 0x08009A1A | 0x1D | 0x08009A2A | — dropped | — |
| 43 | 0xEB | 0x08009A1B | 0x1D | 0x08009A2A | — dropped | — |
| 44 | 0xEC | 0x08009A1C | 0x1D | 0x08009A2A | — dropped | — |
| 45 | 0xED | 0x08009A1D | 0x1D | 0x08009A2A | — dropped | — |
| 46 | 0xEE | 0x08009A1E | 0x1D | 0x08009A2A | — dropped | — |
| 47 | 0xEF | 0x08009A1F | 0x1D | 0x08009A2A | — dropped | — |
| 48 | 0xF0 | 0x08009A20 | 0x3E | 0x08009A6C | 0xA8 | 1 |
| 49 | 0xF1 | 0x08009A21 | 0x40 | 0x08009A70 | 0xA9 | 2 |
| 50 | 0xF2 | 0x08009A22 | 0x22 | 0x08009A34 | 0x60 | 1 |
| 51 | 0xF3 | 0x08009A23 | 0x24 | 0x08009A38 | 0x61 | 2 |
| 52 | 0xF4 | 0x08009A24 | 0x22 | 0x08009A34 | 0x60 | 1 |
| 53 | 0xF5 | 0x08009A25 | 0x24 | 0x08009A38 | 0x61 | 2 |
| 54 | 0xF6 | 0x08009A26 | 0x1D | 0x08009A2A | — dropped | — |
| 55 | 0xF7 | 0x08009A27 | 0x1D | 0x08009A2A | — dropped | — |
| 56 | 0xF8 | 0x08009A28 | 0x22 | 0x08009A34 | 0x60 | 1 |
| 57 | 0xF9 | 0x08009A29 | 0x24 | 0x08009A38 | 0x61 | 2 |

### 3.3 The 16 shared targets and the default path

| Target | Cases | Effect | Grade |
| --- | --- | --- | --- |
| `0x08009A2A` | 26 of them | `B loc_8009920` → flush and return; nothing is written | verified |
| `0x08009A74` | 0xC0, 0xE0 | merge with `R0 = 0xA0` (preloaded), `R1 = 0` → type `0xA0`, mode 1 | verified |
| `0x08009A2C` | 0xD0, 0xD2, 0xD4, 0xD8 | `R0 = 0xE0` | verified |
| `0x08009A30` | 0xD1, 0xD3, 0xD5, 0xD9 | `R0 = 0xE1` | verified |
| `0x08009A3C` | 0xC1, 0xE1 | `R0 = 0xA1` | verified |
| `0x08009A40` | 0xC2, 0xE4 | `R0 = 0xA2` | verified |
| `0x08009A44` | 0xC3, 0xE5 | `R0 = 0xA3` | verified |
| `0x08009A48` | 0xC4, 0xE8 | `R0 = 0xA4` | verified |
| `0x08009A4C` | 0xC5, 0xE9 | `R0 = 0xA5` | verified |
| `0x08009A5C` | 0xC8 | `R0 = 0xA6` | verified |
| `0x08009A60` | 0xC9 | `R0 = 0xA7` | verified |
| `0x08009A64` | 0xE2 | `R0 = 0x22` | verified |
| `0x08009A68` | 0xE3 | `R0 = 0x23` | verified |
| `0x08009A6C` | 0xF0 | `R0 = 0xA8` | verified |
| `0x08009A70` | 0xF1 | `R0 = 0xA9` | verified |
| `0x08009A34` | 0xF2, 0xF4, 0xF8 | `R0 = 0x60` | verified |
| `0x08009A38` | 0xF3, 0xF5, 0xF9 | `R0 = 0x61` | verified |
| default | `0x80` and anything outside `0xC0..0xF9` | `CMP R0,#0x80`; if equal, `R0 = 0xC0`, `R1 = 1` → type `0xC0`, mode **0**; else drop | verified |

**Inference:** the 16 non-dropping, non-`0xA0` targets are report *classes*, not devices: `0xC1..0xC5`
and `0xE1/E4/E5/E8/E9` collapse onto the same `0xA1..0xA5` codes, `0xD0..0xD9` collapse onto `0xE0/0xE1`,
`0xF2..0xF9` onto `0x60/0x61`. **Unknown:** what distinguishes `0xA1..0xA9` from `0xE0/0xE1` or `0x22/0x23`
downstream — the port router re-remaps them again (§7.2) and no table in the image maps a type to a
physical control.

### 3.4 The merge block, `0x08009A74..0x08009B66`

| Store | Expression | Grade |
| --- | --- | --- |
| `ctx[7]` (0x200004F7) | `= type` | verified |
| `0x2000050D` | `= previous ctx[7]`, `AND 0xFE` if it was `0xC0` | verified |
| `0x20000530` | `sub_8008B60(mode)` — 1 if type even, 2 if odd, 0 if `R1` | verified |
| `0x2000050F` | `((buf[2] >> 6) & 1) \| ((buf[1] << 1) & 0xFE)` | verified |
| `0x2000050E` | `((buf[9] >> 2) & 3) \| ((buf[2] << 2) & 0xFC)` | verified |
| `0x20000511` | `((buf[4] >> 6) & 1) \| ((buf[3] << 1) & 0xFE)` | verified |
| `0x20000510` | `(buf[9] & 3) \| ((buf[4] << 2) & 0xFC)` | verified |
| `0x20000513` | `buf[5] >> 1` | verified |
| `0x20000512` | `((buf[5] & 1) << 7) \| (buf[6] & 0x7F)` | verified |
| `0x20000514` | `tilt(buf[7])` | verified |
| `0x20000515` | `tilt(buf[8])` | verified |
| `0x20000516` | contact: `0` when `(buf[9] & 0x70) == 0`; `1` when bit 4 of `buf[9]` is set; otherwise **left unchanged** | verified |
| `0x2000050C` | never written here; set to `2` by the port-4 router | verified |

`tilt(x)` (`0x08009AEA..0x08009B12`, duplicated at `0x08009B16` for `buf[8]`):

```
y = (x & 0x7F) ^ 0x7F
if (y < 0x40)  r = 0x3F - y            ; == x - 0x40 for x >= 0x40
else           r = (x & 0x7F) - 0x41   ; == x - 0x41 for x < 0x40
clamp r to [-60, +60]   (0xC4 / 0x3C)
```

So the neutral value is `0x40`, the scale is one count per unit, the range is ±60, and there is a
deliberate one-count asymmetry below neutral (`0x3F` → −2, not −1). Grade: verified. Bits 0..1 of
`buf[9]` feed the low two bits of `0x20000510`; bits 2..3 feed the low two bits of `0x2000050E`; bit 4 is
the contact flag; bits 5..6 only suppress a contact-flag update; bit 7 and `buf[2]`/`buf[4]` bit 7 are
never read. Grade: verified.

**Inference (medium confidence):** `buf[1..4]` are two packed 16-bit absolute coordinates rather than
four status bytes. The port-4 router (`sub_80069A8` case 4, `0x080069C0..0x08006A12`) reads
`0x2000050E..0x20000511` as two little-endian 16-bit values, multiplies each by a fixed ratio
(`×0x9EC0/0x5750` and `×0x6338/0x3692`, both ≈ ×1.818), and writes them back. Under that reading
`X = (buf[1] << 9) | ((buf[2] & 0x7F) << 2) | ((buf[9] >> 2) & 3)` and `Y` likewise from `buf[3]`,
`buf[4]`, `buf[9]`. The alternative — `buf[1..4]` as button/express-key bitfields — fits the same
shifts equally well and cannot be separated without device traffic. **This is the largest open question
in this dossier.**

---

## 4. The 0xA0 path, `0x080099A0..0x080099D6`

```
ctx[5] = 1
memcpy(ctx + 0x08, buf, 10)          ; sub_8003A9E, word-wise copy, 10 bytes
hex_encode(ctx + 0x08, buf + 6, 3)   ; sub_8007220 → 6 ASCII chars into ctx+0x08
ctx[0x0E] = 0                        ; 0x200004FE — the terminator, and also ctx+8+6
ctx[4]   = 0
len      = strlen(ctx + 0x08)        ; sub_8003AE6 → always 6
sub_8008C3C(ctx + 0x08, len)
flush and return
```

| Claim | Grade | Evidence |
| --- | --- | --- |
| `sub_8003A9E` is a memcpy (word loop with a byte tail) | verified | `0x08003A9E..0x08003AC0` |
| `sub_8007220` is an uppercase bin→hex encoder, 2 chars per byte, `+0x37` correction above `9` | verified | `0x08007220..0x0800726A` |
| The six characters are `hex(buf[6]), hex(buf[7]), hex(buf[8])` | verified | source argument is `buf+6`, length 3 |
| The string is NUL-terminated at index 6, so `strlen` is always 6 | verified | `0x080099C4` writes `0x200004FE`, which is `ctx+0x0E` and simultaneously `ctx+8+6` |
| A **9**-byte buffer passes gate A but the memcpy takes 10 bytes | verified | gate A is `count < 9` at `0x0800992A`; `MEMCPY` length is `0xA` at `0x080099AE` |
| That over-read stays inside the 256-byte ring | inference | the ring is a flat 256-byte array; only an over-read across a ring wrap would leave the array |
| The path never touches `ctx[7]` or any decoded field | verified | it branches to `loc_8009920` before the merge block |
| The raw frame is **not** forwarded; only the 6-char hex string survives | verified | the staging buffer at `ctx+0x08` is overwritten in place |

**Unknown:** what a `0xA0` frame *is*. The six characters land, as six `uint16` values, at
`0x20000170..0x2000017B` — `word_20000142 + 0x2E`, a slot inside a report buffer whose other fields are
built by `sub_8009FB0` with report-id/length prefixes (`0x0318`, `0x0310`, `0x0316`, `0x033A`, `0x0322`).
Nothing in the image names it. The shape — three bytes of device data rendered as text into a fixed
field — is what a firmware/serial-number *query response* looks like; that is an inference with no
second witness, and the campaign should not build on it.

---

## 5. `sub_8008C3C` is not a checksum

The campaign brief calls it one. It is 28 bytes and contains no arithmetic instruction:

```
08008C3C  LDRB R1,[R0]        ; byte 0
08008C3E  LDR  R2,=0x20000142
08008C40  STRH R1,[R2,#0x2E]  ; stored as a halfword
08008C42  LDRB R1,[R0,#1]
08008C44  STRH R1,[R2,#0x30]
...        six of them, stride 2 ...
08008C56  BX   LR
```

Six `LDRB`/`STRH` pairs, no loop, no accumulator, no table, no `EOR`, no `MUL`. It widens six bytes into
six 16-bit slots. Grade: **verified**.

The firmware does contain exactly one per-report checksum: `sub_80074CC` (`0x080074CC..0x080074DC`) is an
8-bit additive sum over `n` bytes, and `sub_8009B74` places its result at `report[len + 4]` in the
host-facing `55 56` envelope (`0x080089D8`, `0x08009BB0`). That is the HID/vendor report checksum, not a
digitiser-link checksum. **Verified.**

**The digitiser link carries no integrity field at all.** Neither the 58-case path, nor the `0xA0` path,
nor the session path reads a checksum, and no received byte is compared against a computed value
anywhere in `sub_800990C`. Grade: **verified** (by exhaustive read of the 604-byte function).

---

## 6. Outbound traffic — three shapes

### 6.1 The 31-byte init blob, `0x0800A728`

`sub_8007604` ends with a tail call to `sub_80075E4` (`0x08007650`), which is
`sub_80071A8(1, 0x0800A728, 0x1F)` — a **blocking** 31-byte write straight into USART2's data register —
followed by `ctx[2] = 1`. So the very first thing the link ever carries is this literal:

```
offset  0  1  2  3  4  5  6  7  8  9  a  b  c  d  e  f
0xA728 48 57 30 38 aa 55 55 aa 00 00 00 00 00 00 10 4b
0xA738 04 00 00 00 00 00 d8 00 00 45 44 00 00 00 00 05
```

(first 31 bytes; `0x05` at `0xA747` is the first byte *not* sent — the loop count is `0x1F`.)

| Claim | Grade |
| --- | --- |
| The 31 bytes are a flash literal with no writer, no checksum and no runtime variant | verified — one reference to `0x0800A728` in the whole image |
| `48 57 30 38` is ASCII `HW08` and `aa 55 55 aa` is a sync/magic pair | inference — the bytes are certain, the reading is not |
| `10 4b` at offsets 14..15 is `0x4B10` = 19216, sixteen above the configured bit rate | **inference, low confidence** — 16 counts of a 16×-oversampled divider would be exactly one bit rate step, but there is no second witness and no code that computes it |
| The blob sets anything on the digitiser | unknown |

The blob is the only place in the image where a multi-field device configuration could hide, and it is
immutable: changing it is a firmware patch, not a setting.

### 6.2 The two handshake commands

Two call sites, both in `sub_800990C`, both `sub_8006934(0x20000502, 0xA)`:

| Site | Bytes written | Frame queued | Grade |
| --- | --- | --- | --- |
| `0x0800995E` | `STR.W` of `0x0102B202` | `02 B2 02 01 00 00 00 00 00 00` | verified |
| `0x08009980` | `STR.W` of `0x0202B202` | `02 B2 02 02 00 00 00 00 00 00` | verified |
| The `0xA` is a byte count, the queue write is `sub_8006BD4` → `sub_80087BC` | | | verified |
| Bytes 4..9 are `.bss` zeros: nothing else ever writes `0x20000502..0x2000050B` | | | verified |
So the "four-byte frames" are ten bytes on the wire at 19200 8N1 — 5.21 ms each. Grade: **verified**.

### 6.3 Reading the command fields (all **inference**, labelled)

| Byte | Reading | Why |
| --- | --- | --- |
| `[0] = 0x02` | frame start / direction marker | it is the same value the host-facing OUT path requires in `[0]` (`0x0800A2A2`: `CMP R0,#2`), and it is a *positive* byte, i.e. it can never be mistaken for an inbound frame preface |
| `[1] = 0xB2` | command class "device control" | `sub_800A29C` dispatches the host's `[1]` over `0xB0..0xB8` and only `0xB2` is relayed to `sub_8008754` |
| `[2] = 0x02` | sub-command selector, **not** a length | `sub_8008754` tests `data[0]` as a selector (`==2`, `==0x20`) and `data[1]` as the argument; the `02 F2` frame of §6.4 puts a constant `0x01` in the same slot followed by two payload bytes, which no length byte would do |
| `[3] = 01 / 02` | mode argument | `sub_8008754` stores it into `ctx[6]`, and `ctx[6]` is compared against `buf[8]` of the returning frame |
| `[4..9] = 00` | padding to a fixed 10-byte frame | matches the 10-byte gate C |

### 6.4 A periodic `02 F2` frame

`0x080066D2` (the host/session task) calls `sub_8006910(sub_8007490(), sub_800759C())` whenever `0x2000056C`
exceeds `0x15` or a status flag is set. `sub_8006910` builds the 10 bytes
`02 F2 01 <a> <b> 00 00 00 00 00` on the stack — `a = 0x200042B8[3]`, `b = 0x200042B8[0]` — and queues
them on the same stream. Grade: verified for the bytes; **unknown** for what the pair means. This is the
only **periodic** frame with run-time content; the report router queues decoded packets on the same
stream (§7.2), but those carry pen data rather than status. `0x200042B8` is written by the HID OUT path
(`0x080066A0`, `0x08008B24`, `0x08008C68`), so the host influences the pair indirectly — through a status
byte, not through an addressed setting.

### 6.5 Where these ten-byte frames actually land

| Claim | Grade |
| --- | --- |
| The 31-byte blob provably reaches USART2's data register | verified — `sub_800715C(1, …)` reads and writes `0x40004400` directly |
| The `02 B2`, `02 F2` and routed report bytes go to `0x20000024` via `sub_80087BC` | verified |
| `0x20000024` is drained into USART2 TX | **inference** — nothing in the ring carries a port index, and `sub_8006934`'s readiness gate (`sub_8007550`) tests a downstream state, not port 1. The alternative reading — `0x20000024` is the host-facing stream and the digitiser only ever sees the blob — cannot be excluded from this image alone |
| The `02 B2 02 xx` shape is the digitiser handshake | inference, strong — the parser emits it only in response to an inbound frame, and `buf[8]` of the next inbound frame is compared against its argument |

This matters for how the campaign words its next dossier: "the firmware writes `02 B2 02 01` to the
digitiser" is an inference built on three consistent facts, not a read of a pointer.

---

## 7. The host-facing command surface, `sub_800A29C`

`sub_800A29C(R0 = report buffer, R1 = length)`. It requires `buf[0] == 2` (`CMP R0,#2` at `0x0800A2A2`),
then branches on `sub_800750C()`, which is a one-line accessor returning `ctx[6]`.

### 7.1 While `ctx[6] != 0` (handshake in progress)

| Condition | Action | Grade |
| --- | --- | --- |
| `buf[1] == 0xB2 && buf[2] == 2` | `sub_8008754(buf+2, len-2)` | verified |
| otherwise | `sub_8003A9E(sub_8007504(), buf+1, 0x20)` — copy 32 bytes to `0x20001565`; then `sub_80078F8(0x400)` | verified |
| `0x400` | an event bit, not a rate | inference |

### 7.2 While `ctx[6] == 0`

`SUB.W R0,R1,#0xB0`, 9 cases, table at `0x0800A2EC` (this one is also halfword-scaled: `2·v`).

| byte[1] | Target | Effect | Grade |
| --- | --- | --- | --- |
| `0xB0` | `0x0800A2F6` | `dword_20000288[0] = (int8)buf[2]`, and a negative value is mapped by `EOR 0x80` (so `0x80..0xFF` → `0x00..0x7F`). This byte is the **output report format selector**, read by `sub_8007534` | verified |
| `0xB1` | default | nothing | verified |
| `0xB2` | `0x0800A322` | `sub_8008754(buf+2, len-2)` | verified |
| `0xB3` | default | nothing | verified |
| `0xB4` | `0x0800A330` | `buf[2] == 0x20` → `sub_8008BF8(buf+8, 6)`, a 6-byte store to `0x2000011E`; `buf[2] == 0x10` → latch `buf[8..0xB]` to `0x20000578` and `buf[0xC..0xD]` to `0x2000057C`, build the 10-byte reply `02 B4 11 12 01 01 00 00 00 00`, `sub_8006B8C`, raise event `0x4000` | verified |
| `0xB5`, `0xB6`, `0xB7` | default | nothing | verified |
| `0xB8` | `0x0800A31C` | raise event `0x10000` | verified |
| `0xB9` | default | nothing | verified |
| `0xCC` | `0x0800A370` | `sub_8008B68(0)` — clears `ctx[6]`; raise event `0x20000000` | verified |
| `0xFE` | `0x0800A316` | raise event `0x40000000` | verified |
| anything else | `0x0800A36E` | return | verified |

**None of these writes a digitiser-side mode, rate, resolution or area.** `0xB0` selects which of three
*host report layouts* the decoded packet is emitted in (`sub_80069A8` dispatch: case 1 = report id 9,
case 2 = report id 7 with `0x60/0xE0 → 0x30` and `0x61/0xE1 → 0x34` remaps, case 4 = report id 2 with the
×1.818 scaling). Grade: verified for the mechanism, inference for the "three layouts, one device" reading.

**Unknown:** the payload semantics of `02 B4 20 xx xx xx xx xx xx` (the 6-byte store to `0x2000011E`) and
`02 B4 10 …` (the 2-byte + 4-byte latch at `0x20000578`). Both are host→tablet settings with no digitiser
write behind them.

---

## 8. Is there any rate, mode, or baud configuration? — the verdict

| Question | Answer | Grade |
| --- | --- | --- |
| Is there more than one baud rate in the image? | No. `0x4B00` (19200) at `0x08007618` is the only value ever handed to `sub_8006B28`, whose whole body stores its argument into the port descriptor | verified |
| Can the baud change at runtime? | No call site changes it after `sub_8007000(1)`. There is no baud value in any received frame and no branch on one | verified |
| Any write to a digitiser rate/period register? | None. The only hardware writes on the digitiser path are the 31-byte blocking blob (§6.1), the two 10-byte queue writes (§6.2), the periodic 10-byte `02 F2` frame (§6.4) and GPIOA7 toggles (§8.1) | verified |
| Any operating-mode enumeration? | One 3-valued quantity exists (`0x20000530` ∈ {0,1,2}) and it is derived from the *inbound report type's* parity, not chosen by the host | verified |
| Any resolution or area setting? | None. No scaling constant is applied on the USART2 side; the ×1.818 ratio is applied in the *port-4 report router*, downstream of the wire | verified |
| Is the 31-byte blob the only configuration the digitiser receives? | Yes, together with the two handshake bytes. The host-facing surface can select report layout and store two opaque blobs, but neither reaches USART2 | verified |
| Can any of it be changed without patching flash? | No. The blob is a literal, the two commands carry a hard-coded `0xB2 0x02` and one argument byte of 1 or 2, and the `02 F2` frame carries a status byte the host cannot address | verified |
| Do the two frames change a sample rate? | **Unknown.** The only observable consequence is that `ctx[6]`/`ctx[3]` gate the ready event and that `buf[8]` must echo the argument | unknown |
| Is the 31-byte blob addressed to the digitiser? | **Inference.** It is the only write that provably reaches `0x40004400` (blocking, one byte at a time, before any receive). The two queued commands are one hop further from proof (§6.5) | inference |

**Consequence for the campaign.** The 500–1000 Hz question cannot be answered, or even sharpened, by
reading this image. The firmware contains no rate register, no divider, no period and no mode table for
the digitiser; it is a bridge that decodes whatever arrives at 19200 and re-emits it as a HID report.
At 19200 8N1 a 10-byte frame costs 5.21 ms of wire time, so a *sustained* rate above ~192 frames/s is
impossible for this link regardless of what the blob or the two commands do. That is a wire bound, not a
sample bound: it says nothing about the pen's internal sampling or about duplicated reports (R10). Any
higher figure has to come from a device measurement, not from this dossier.

The one honest caveat: a 31-byte literal with an `HW08` magic is exactly where a device's mode or rate
would live if the vendor had one, so "no rate setting" is a statement about the *code*, not a proof
about the *device*. It is falsifiable by decoding those 31 bytes on the wire, which needs the panel.

### 8.1 GPIOA7

`sub_8006F28/38/48` drive GPIOA pin 7 (`0x40010800`, pin 7). `sub_8008C74` watches `0x20000530`:

- new mode `2` → pin 7 low (`0x08008C92`);
- new mode `0` → pin 7 high (`0x08008C8A`);
- new mode `1`, or no change into 1 → a pulse every 7 reports (`0x08008C9E..0x08008CB6`).

`sub_8008C74` is called from the periodic report task at `0x08009766`. Grade: verified for the
mechanism; **unknown** for what the pin drives (pen-present, panel power, or host-detect). It is the only
place where the mode byte derived from report *type* reaches a pin, and it is a strobe, not a clock.

### 8.2 What the two commands cannot be

An unqualified "the second command raises the rate" does not fit. `sub_800990C` emits both frames from
one basic block (`0x0800995E` and `0x08009980`), zero instructions apart after the first, and both are
gated on the *inbound* frame's `buf[8]`; there is no timing decision, no counter and no ack wait between
them. If the argument selected a rate, the second frame would overwrite the effect of the first within
microseconds. The blob in §6.1 is a far better candidate for any mode setting, and it is not tunable.

---

## 9. Controller identity

| Search | Result | Grade |
| --- | --- | --- |
| ASCII strings ≥ 6 printable bytes, whole image | `HID Config`, `HID Interface`, `ArteryTek`, `Custom HID` (twice each, descriptor blocks at `0x080015C4`/`0x08005778`), `Deco MW` (`0x08008B00` and `0x08009D24`), `0000000000` (`0x08008AF4`), `RTX V5.5.3` (`0x0800A804`), `1.15.20251111181243` (`0x0801C0A8`) | verified |
| UTF-16LE strings | none | verified |
| Any `0xC0..0xF9` type-table or register map shared with a documented controller | none found in this image | verified (search), unknown (whether one exists elsewhere) |
| Any Wacom/UC-Logic/Huion signature | none | verified |
| Any `crc`, `checksum`, `pen`, `tablet`, `firmware` substring | none in any printable run of ≥5 bytes | verified |

The only identity strings are the tablet's own USB identities (`ArteryTek` vendor string, `Custom HID`
product, `Deco MW`), the RTX kernel banner, and a build stamp. `1.15.20251111181243` is the firmware
version and build date. **Nothing in the image names the digitiser controller family, its register map,
or a protocol signature.** Grade: **verified** for "absent from this artifact"; nothing follows about the
part on the other end of the wire.

---

## 10. What would settle the open questions

| Question | Instrument |
| --- | --- |
| Are `buf[1..4]` coordinates or button bitfields? | Capture one inbound frame while moving the pen along one axis only; a coordinate packing moves two bytes, a bitfield moves at most one |
| Do `02 B2 02 01` / `02` change anything on the digitiser? | Logic-analyser capture on PA2/PA3 across a session open, with and without the host's `02 B2 02 01` |
| What is a `0xA0` frame? | One injected frame with `buf[6..8]` swept, and a read of the host report whose field lands at offset `0x2E` |
| What do the 31 init bytes ask for? | Capture PA2/PA3 at session open and compare against a panel whose rate is known by another instrument |
| Is the sustained report rate wire-bound in practice? | Count distinct `buf[5..6]` values per second in a capture — distinct, not total (R10) |

Each of those needs the device. None of them is answered here, and none of them should be written into
a plan until one of them is.

---

## What this does not grant

No device operation and no firmware modification were performed for this dossier. Everything above is
read from `XA-f6e8eb565043` — a preserved flash image — plus a disassembly listing derived from it. No
byte was written to the tablet, no UART traffic was generated, no firmware image was altered, and no
patch, offset or address in this document is a proposal to change anything. `XD-06`/`XD-07` remain
`active` with `grants: []`; every sensitive gate class is ungranted. Results are evidence; work runs
from an accepted plan, never from a result.
