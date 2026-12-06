---
id: XPD-RES-2026-12-06-p18-mode-channel
kind: research
title: "The M mode-negotiation channel: bRequest 0xB2 sub-command 0x02 sets it, the cursor is blob byte 8, and the whole handshake is a two-frame re-open with no timeout"
scope: [firmware, usart2, panel-link, vendor-commands, mode-channel]
lifecycle: active
reviewed: 2026-12-06
date: 2026-12-06
baseline: XA-f6e8eb565043
evidence:
  - "static: artifacts/manifests/XA-f6e8eb565043-deco-mw-main-flash-second.md (sha256 f6e8eb565043…4c850, 131072 bytes; file offset = address − 0x08000000; the two campaign reads agree on 100% of boot and application bytes)"
  - "static: .scratch/fw/work/listing-full.txt — IDA 9.1 listing, ARM Thumb, base 0x08000000, 16912 lines; .scratch/fw/work/dump2.bin arbitrates every disputed instruction"
  - "static: .scratch/fw/work/funcs.tsv — function extents for every address→function claim"
  - "static: .scratch/fw/work/data0x20000000.bin — decompressed init image; holds the 31-byte record that carries M at 0x2000028B, and holds the HID report descriptor at 0x200002AB which matches flash 0x0800A9FF, corroborating the region"
  - "static: linear BL decode over all 131072 bytes of dump2.bin, used to enumerate the four writers to USART2 and the literal pools for 0x20000288 / 0x2000028B / 0x200004F0 / 0x20001565 / 0x0800A728"
---

Grades: **FACT** (read from the artifact, address cited), **INFERENCE**, **UNKNOWN**.

Everything below is static. No device was touched, no blob was edited, no capture was replayed.

---

## Summary

**The command that sets `M` is vendor request `bRequest = 0xB2`, `wValue = 0x02MM`, i.e. `wValue` low byte
`0x02` and `M` in the high byte.** It is not a mode-flag poke: it runs the *entire* panel open sequence
again — power-toggle, USART2 re-arm, the 31-byte flash record, then the 31-byte RAM record with `M`
written into byte 8 — and it is the only command in the image that touches the panel's configuration
record. `0xCC` is the same sequence with `M = 0` forced.

`M` is validated **nowhere**. It is a raw byte, `0..255`, copied verbatim into one field and cleared on
success. The firmware defines exactly one value with meaning inside itself: `0`, which is a no-op and
completes the handshake in one panel frame instead of two.

**The handshake is two 13-byte panel frames, not one.** The first frame is consumed with the receive
buffer already wiped, so its byte 8 always reads `0x00`; that frame only triggers the `M`-bearing record.
The second frame's byte 8 is compared against `M`. No timeout exists anywhere in the image: if the panel
never replies with a match, the device stays in the handshake state, emits **no HID input reports**, and
keeps the raw channel open until a soft reset (`B2 02 00`) or a power cycle.

**The raw pass-through is 32 bytes to USART2 with no framing, but they are not 32 free bytes.** The
handler copies from `&buf[1]` of a 64-byte block that is an 8-byte setup packet followed by payload, so
the 32 bytes are `[bRequest, wValueLE, wIndexLE, wLengthLE, data0..data24]` — seven request fields plus
25 host bytes. Exactly one 2-byte prefix is unreachable: `bRequest = 0xB2` with `wValue` low `0x02`,
because that is the command itself.

**Verdict on performance:** `M` cannot select a wire rate — the baud is written to `0x4B00` *before* the
record is sent and is never revisited by any code path, so the MCU has no way to follow a panel that
changed speed. It could select a panel-internal scan or report-format mode; the firmware neither knows
nor cares what the value means, because it branches on it zero times. `M` is a genuinely new lever and a
genuine hypothesis generator, and it is **not** established as a rate control in either direction.

---

## 1. The vendor OUT handler, end to end

`sub_800A29C` (`0x0800A29C`, 238 bytes) is the vendor request handler. It is registered into slot 3 of
the USB class table by `sub_8006BC8` (`0x08006BC8`: `LDR R1, =(sub_800A29C+1)` → `sub_800A398` with
`R0 = 3`), and it is invoked by the data-stage dispatcher `sub_8009DA0` at `0x08009DB2` as
`handler(0x2000059C, 0x40)`.

| Claim | Grade | Evidence |
| --- | --- | --- |
| Only `bmRequestType == 0x02` reaches any command | FACT | `0x0800A2A0` `LDRB R0,[R0]` / `CMP R0,#2` / `BNE` → return. `0x02` is OUT, vendor, **device** recipient |
| The handler's buffer is 64 bytes, not the report endpoint | FACT | `0x08009DAC` `ADD.W R0,R6,#0x14` (0x20000588+0x14) / `MOVS R1,#0x40` |
| The buffer is an 8-byte setup packet followed by a payload area | INFERENCE (strong) | the handler reads `buf[0]`/`buf[1]`/`buf[2]` as the request fields, and reads `buf[8..13]` as payload at `0x0800A340` and `0x0800A37C`. No code writes 0x2000059C in this image; the writer is the USB core, reached indirectly (no BL and no literal in the image resolves to it — UNKNOWN call site) |
| The second argument is a buffer size, not `wLength` | FACT | `0x08009DB0` passes `0x40`; the only use of that argument in `sub_8008754` is `CBZ R1`, a zero test that cannot fire for `0x3E` |
| `wLength` lives in `buf[6..7]` and is never range-checked | FACT | `sub_800A322` computes `wLength − 2` from `R5`, which was loaded from `R1` = `0x40`; the real `wLength` is only a field in the buffer |

### 1.1 `M == 0` — the command table

`R0 = sub_800750C()` reads `M`. When `M == 0` the handler switches on `bRequest` with a byte jump table
at `0x0800A2EC` (base `0x0800A2EC`, stride 1, `R0 = bRequest − 0xB0`, `0..8` live).

| `bRequest` | Argument | Effect | RAM touched |
| --- | --- | --- | --- |
| `0xB0` | `wValue` low | `cfg[0] = arg & 0x7F` | `0x20000288` |
| `0xB1` | — | none | — |
| `0xB2` | `wValue` low `0x02` | `M = wValue` high; **post event `0x20000000`** (panel re-open) | `0x200004F6`, then the whole open path |
| `0xB2` | `wValue` low `0x20`, high `0x01` | `cfg[2] = wIndex` low | `0x2000028A` |
| `0xB2` | anything else | none | — |
| `0xB3` | — | none | — |
| `0xB4` | `wValue` low `0x20` | copy 6 bytes `buf[8..13]` → `0x2000011E` (the version/serial block) | `0x2000011E..0x20000123` |
| `0xB4` | `wValue` low `0x10` | build a 10-byte host report from `buf[8..13]` (`… 02 B4 11 12`), queue it, post event `0x4000` | `0x20000578`, USB IN queue |
| `0xB5`–`0xB7` | — | none | — |
| `0xB8` | — | post event `0x10000` | `0x20000568` event mask |
| `0xB9`, and every other byte | — | the default arm only recognises `0xCC`, `0xF2`, `0xFE`; everything else returns | — |
| `0xCC` | — | `M = 0`; **post event `0x20000000`** (panel re-open) | `0x200004F6`, then the open path |
| `0xF2` | — | post event `0x10000` (same as `0xB8`) | event mask |
| `0xFE` | — | post event `0x400` — re-send the 32-byte raw buffer to USART2 | none |

The `0xB0` argument is masked, not validated: `0x0800A2F6` loads it signed, `0x0800A300` XORs `0x80` when
negative, and `0x0800A306` stores a byte. For every input the net result is `arg & 0x7F`. `0xB0` also has
no consumer that branches: the complete literal-reference set for `0x20000288` is `{0x08007598, 0x08008B50,
0x08008C64, 0x0800A394}`, and the only reader of `cfg[0]` in the image is `sub_8007534`, which does
`if (cfg[0] == 0) cfg[0] = 2`. **P11's "0xB0 selects one of three host report layouts" has no branch in
this artifact to stand on** — the value is stored, normalised once, and otherwise inert. If a layout is
selected, it is selected host-side and the device only carries the byte.

### 1.2 `M != 0` — the handler inverts

`0x0800A2B2` tests `M` *before* the command table. While `M` is non-zero only one request still works:

```
if (M == 0)                     -> jump table above
else if (bRequest == 0xB2 && buf[2] == 0x02)  -> sub_8008754(&buf[2])   // M = buf[3]
else                            -> raw 32-byte forward
```

So `0xCC`, `0xB0`, `0xB4`, `0xFE` and `0xF2` are **unreachable while the channel is open** — they are
swallowed by the forward. The one escape hatch is `B2 02 00`, which routes through `sub_8008754`,
sets `M = 0`, and re-opens. That is a deliberate and load-bearing property: the channel cannot be closed
by any command except the one that defines it.

---

## 2. `M`: every writer, every reader, every value

`M` is `byte_200004F6`, one byte in BSS inside the panel state block that begins at `0x200004F0`.

### 2.1 Writers — two call sites, one function

`sub_8008B68` (`0x08008B68`, 6 bytes) is `M = R0` and nothing else. Its complete caller set:

| Site | Path | Value |
| --- | --- | --- |
| `0x08008764` | `sub_8008754` case `buf[0] == 0x02`, called from `0xB2` | `wValue` high, `0..255` |
| `0x0800A372` | `0xCC` | `0` |

P9's "one writer, one call site" is **corrected**: one *function*, two call sites, and the second one
(`0xCC`) is the reset.

### 2.2 Readers — four, and none of them branch on the value

| Site | What it does |
| --- | --- |
| `0x0800750E` | getter `sub_800750C`, called once, at `0x0800A2A8` — the handler's `M == 0` test |
| `0x08007664` | `STRB M → 0x20000293`, i.e. byte 8 of the RAM record, before it is transmitted |
| `0x08009974` | `CMP buf[8], M` — the echo test |
| `0x08009984` | `M = 0` on success |

There is no table, no range check, no enum, no per-value constant. `M` is **not** preserved for later
use: it is zero by the time the link is up, so the firmware's steady-state behaviour is identical for
every value. Whatever `M` means, it means it to the panel.

### 2.3 Range

`0..255`, unvalidated, transmitted verbatim. The only firmware-defined value is `0`:

- `M = 0` leaves the RAM record's byte 8 at its initial `0x00`, i.e. byte-identical in that field to the
  record sent at open — "no change".
- `M = 0` also shortens the handshake by one frame (§3.3), because the wiped first frame already reads
  `0x00`.

`M = 0` also closes the raw channel, because the forward path is gated on `M != 0` at `0x0800A2B2`. A
host that wants the raw channel must keep `M` non-zero, which means it must keep the handshake
*incomplete*. That is the design tension in the whole mechanism and §5 returns to it.

---

## 3. The handshake

### 3.1 The state block

| Addr | Name | Set by | Meaning |
| --- | --- | --- | --- |
| `0x200004F0` | `F0` | `0x08007606` = 1, `0x08009982` = 0 | link negotiation pending |
| `0x200004F1` | `F1` | `0x0800993E` = 1 | "one 13-byte frame already consumed" latch, never cleared |
| `0x200004F2` | `F2` | `0x080075F4` = 1, `0x08007670` = 2, `0x08009984` = 0 | 0 idle, 1 default record sent, 2 `M` record sent |
| `0x200004F3` | `F3` | `0x08009994` = 1 | handshake complete; consumed once by the housekeeping task at `0x08007AFA` |
| `0x200004F4` | `F4` | `0x080075DE`++ / cleared | keepalive ping counter, threshold `0x0B` |
| `0x200004F5` | `F5` | `0x080099B0` = 1; cleared at `0x08007AF8` when the tick counter passes `0xC351` | "a version frame has been seen recently" |
| `0x200004F6` | `M` | above | the mode byte |

All seven are BSS: a power cycle returns the block to zero, so `F0 = 0`, `F2 = 0`, `M = 0` and the panel
link is in its post-success state from the first millisecond, without ever having negotiated.

### 3.2 The open sequence (`sub_8007604`, `0x08007604`)

Entered only from the event dispatcher arm at `0x08006648` (event bit `0x20000000` = `0xCC` or `0xB2 02`).

1. `F0 = 1`.
2. `sub_8006F58(1)` — tear down the USART2 TX interrupt path and reset GPIOA pins 2/3.
3. `sub_8006B28(1, 0x4B00)` — **the one and only baud write in the image** (`0x08007614`).
4. `sub_8007000(1)` — re-arm the port.
5. GPIOA `0x40010800`: pin 0 high, pin 1 low, wait 100, pin 1 high, wait 1000 — the panel reset pulse.
6. `sub_80075E4`: `sub_80071A8(1, 0x0800A728, 31)` — **the 31-byte flash record, verbatim**, then `F2 = 1`.

The flash record's byte 8 is `0x00`. `M` is **not** in it. This is the correction to the passing note
that the record is "re-sent with `M` in place of the constant at index 5": `M` is not substituted at open
and it does not replace index 5.

### 3.3 The two-frame negotiation (`sub_800990C`, `0x0800990C`)

The parser is called per poll as `sub_800990C(ring = 0x200010C0, count = bytes available)` from
`sub_8009878`. Handshake path in order:

```
0x08009914  if ((int8)buf[0] < 0)  goto HS      // bit 7 set = sync-framed byte
0x0800991e  if (F0 != 0)            goto HS      // ...or a negotiation is already pending
0x08009920  return sub_8007108(1)               // otherwise discard the ring
HS:
0x0800992A  if (count < 9)  return
0x0800992E  if (F0 == 0)    goto NORMAL_PARSE
0x08009930  if (F1 == 0) {
0x08009938      if (count < 13) return
0x0800993E      F1 = 1
0x08009942      sub_8007108(1)          // WIPE the 256-byte ring
0x08009946  }
0x08009948  if (count < 13) return
0x08009950  R1 = buf[8]; R0 = F2
0x08009954  if (buf[8] == 0 && F2 == 1) sub_800765C()      // send the M record
0x0800996E  if (buf[8] == M && F2 == 2) { F0 = 0; M = 0; F3 = 1; ack }
0x08009996  sub_8007108(1); if (F0 != 0) return
```

Two consequences that the earlier summary missed:

- **The first 13-byte frame's byte 8 is not read.** `sub_8007108(1)` memsets the ring
  (`0x08007114..0x0800712A`, 256 bytes at `0x200010C0`) and `buf[8]` is read from that same buffer three
  instructions later, so it is `0x00` by construction. The first frame is a liveness trigger, nothing
  more. `F1` is set at the same moment and never cleared, so it can only happen once per power cycle.
- **`M = 0` succeeds on the first frame.** The wiped buffer gives `buf[8] = 0 = M`, `F2` is already `2`
  after `sub_800765C`, and the success arm at `0x0800997E` fires immediately.

So the full sequence, with `M != 0`:

| # | Frame from panel | State in | Action | State out |
| --- | --- | --- | --- | --- |
| 1 | ≥ 13 bytes, any content | `F1=0, F2=1` | ring wiped; `buf[8]` reads 0; RAM record with `M` at byte 8 sent to USART2; `02 B2 02 01` queued to the host; `F2=2` | `F1=1, F2=2, F0=1` |
| 2 | ≥ 13 bytes, `buf[8] == M` | `F1=1, F2=2` | success: `F0=0`, `M=0`, `02 B2 02 02` queued, `F3=1` | `F0=0, M=0, F3=1` |
| 2′ | ≥ 13 bytes, `buf[8] != M` | `F1=1, F2=2` | ring wiped, nothing else changes — retry forever | unchanged |

On the 13-byte frame itself: the parser requires `count >= 13` twice (`0x08009938`, `0x08009948`) and
interprets **only** `buf[8]`. `buf[0]` has no constraint in the handshake path — the bit-7 test at
`0x08009914` falls through to the same block when `F0 != 0`. Byte 8 is the only byte the firmware reads.

The record actually transmitted in step 1 is the RAM copy at `0x2000028B`, prepared by `sub_800765C`
(`0x0800765C`: `STRB M,[0x20000293]` then `sub_80071A8(1, 0x2000028B, 31)`), and `F2 = 2` is set after the
send.

### 3.4 Timeout, retry, and what happens when the panel never answers

| Claim | Grade | Evidence |
| --- | --- | --- |
| No timeout exists | FACT | the complete literal set for `0x200004F0` is `{0x08007674, 0x08007C04, 0x08008B70, 0x08009B68}` — four references, all read; the only write of 0 is the success arm at `0x08009982`. No counter, no tick, no watchdog exists in the image (no `IWDG`/`WWDG`/`0x40003000` reference) |
| No retry of the record | FACT | `sub_800765C` has one caller, `0x0800995A` |
| The panel is not re-opened on failure | FACT | `sub_8007604` has one caller, the event arm at `0x08006648` |
| The device keeps talking to the panel while stuck | FACT | the keepalive `sub_80075C4` is gated on `(F0 \| F5) == 0`, so it is **suppressed** during negotiation; the raw channel is open instead |
| **The device stops emitting HID reports** | FACT | `0x0800992E` sends every frame to the handshake block while `F0 != 0`, and that block always ends at `0x08009996` with `if (F0 != 0) return` before the report parser at `0x080099A0` |
| Recovery is `B2 02 00` | INFERENCE | sets `M = 0` and re-opens; the panel then only has to reproduce the open behaviour, which is a byte-identical record in the negotiated field |
| Recovery is a replug | FACT | the state block is BSS |

This is the operational risk of exercising the channel: **an `M` the panel will not echo leaves the
tablet emitting no reports and any vendor request being forwarded to the panel, until it is reset in
software or unplugged.** The raw channel stays available throughout, which is what makes the state
diagnosable at all.

### 3.5 The 31-byte records

`sub_80071A8(1, ptr, 31)` is the blocking USART2 writer. Exactly two records are ever sent, and they are
two different tables, not one table patched:

| idx | flash `0x0800A728` (sent at open) | RAM `0x2000028B` (sent at negotiation) |
| ---: | --- | --- |
| 0–3 | `48 57 30 38` — `"HW08"` | `48 57 30 38` |
| 4–7 | `aa 55 55 aa` | `aa 55 55 aa` |
| 8 | `00` | `00` → **`M`** |
| 9–13 | `00 ×5` | `00 ×5` |
| 14 | `10` | `10` |
| 15 | `4b` | **`3a`** |
| 16 | `04` | `04` |
| 17–21 | `00 ×5` | `00 ×5` |
| 22 | `d8` | **`80`** |
| 23 | `00` | **`d0`** |
| 24 | `00` | `00` |
| 25–26 | `45 44` — `"ED"` | `45 44` |
| 27–30 | `00 ×4` | `00 ×4` |

Three bytes differ. Byte 15 of the flash copy is `0x4B`, which is also the high byte of the only baud
constant in the image (`0x4B00` = 19200), and byte 15 of the RAM copy is `0x3A`. The two bytes at 22–23
are `00 d8` in flash and `80 d0` in RAM. **The meaning of the three differing bytes is UNKNOWN**, and it
is not resolved by the firmware — it is panel-side data. Recorded because it is a second, independent
host-visible axis if a bench ever gets a wire capture: the panel accepts a record at open and a
*different* record milliseconds later, so it does not treat the whole 31 bytes as immutable identity.

The bytes immediately after the RAM record (`0x200002AB`) are the HID report descriptor, byte-identical
to flash `0x0800A9FF`; that is what corroborates `data0x20000000.bin` as the live init image for this
address range.

---

## 4. The raw pass-through, precisely

### 4.1 Enter conditions, all of them

1. `bmRequestType == 0x02` (`0x0800A2A2`).
2. `M != 0` (`0x0800A2B2`).
3. NOT (`bRequest == 0xB2` AND `buf[2] == 0x02`) (`0x0800A2B4`, `0x0800A2BC`).

Nothing else. `F0`, `F1`, `F2` and the length fields are not consulted — the channel forwards during the
negotiation and would forward outside it too if `M` could be non-zero outside it, which it cannot.

### 4.2 The transfer

```
0x0800A2C8  sub_8007504()                 -> R0 = 0x20001565
0x0800A2CC  sub_8003A9E(0x20001565, &buf[1], 0x20)      // memcpy, exactly 32 bytes
0x0800A2D4  sub_80078F8(0x400)                          // post event bit 10
```

The event arm at `0x08006650` (`BL sub_8007504` → `BL sub_8008B0C`) then runs:

```
sub_8008B0C(0x20001565):
    if ((F0 | F5) == 0) return          // link-liveness gate, NOT a mode gate
    sub_80071A8(1, 0x20001565, 32)      // blocking write of 32 bytes to USART2
```

| Property | Value | Grade |
| --- | --- | --- |
| Byte count | **32**, hard-coded (`MOVS R2,#0x20`) | FACT |
| Source | 32 bytes from `&buf[1]` of the 64-byte block | FACT |
| Buffer | one global, `0x20001565` | FACT |
| Destination | USART2 data register via `sub_80071A8(1,…)` → `sub_80048E0`, byte at a time | FACT |
| Framing | **none** — no sync, no length, no checksum, no escaping | FACT |
| Fragment length | no — one request is one 32-byte burst, and `wLength` has no influence on the split | FACT |
| Queue depth | **1**. The copy overwrites the buffer and posts a single event bit; two requests before the task runs lose the first | FACT |
| Exit | `M` becomes 0 — by handshake success (`0x08009984`) or `B2 02 00` | FACT |

### 4.3 What a host can actually put on the wire

The 32 bytes are, in order:

| Wire byte | Source field |
| ---: | --- |
| 0 | `bRequest` |
| 1–2 | `wValue`, little-endian |
| 3–4 | `wIndex`, little-endian |
| 5–6 | `wLength`, little-endian |
| 7–31 | `data[0..24]` of the control OUT transfer |

So the channel is 32 host-chosen bytes **except** for one 2-byte prefix: `bRequest = 0xB2` with `wValue`
low `0x02` is intercepted as the command. Every other value of every field forwards.

Two practical consequences a bench has to design around:

- The host must supply **at least 25 bytes of OUT data** to fill bytes 7–31. With `wLength = 0` the
  firmware still copies 25 bytes, but they are stale content from the previous transaction — it forwards
  garbage rather than refusing.
- Because `wLength` is also transmitted (bytes 5–6), a host that wants a clean `0x00 0x00` there must set
  `wLength = 0`, which contradicts the first point. The two fields are entangled; a raw frame that needs
  zeroes in bytes 5–6 and real data in 7–31 cannot use the plain forward.

### 4.4 The four and only four firmware→panel write paths

Enumerated by scanning every `BL` in the 131072-byte image:

| Site | Writer | Bytes | Purpose |
| --- | --- | --- | --- |
| `0x080075D6` | `sub_80075C4` → `sub_800715C(1, 0x5F)` | 1 | keepalive poll |
| `0x080075EE` | `sub_80075E4` → `sub_80071A8(1, 0x0800A728, 31)` | 31 | the flash record at open |
| `0x0800766A` | `sub_800765C` → `sub_80071A8(1, 0x2000028B, 31)` | 31 | the RAM record with `M` |
| `0x08008B1E` | `sub_8008B0C` → `sub_80071A8(1, 0x20001565, 32)` | 32 | the raw forward |

(`0x080098F8` is channel 2 = USART3 and does not reach the panel.) There is no fifth path. This is the
complete host-reachable surface to the digitiser, and three of the four are inside the `M` machinery.

---

## 5. Could `M` be a performance lever?

### 5.1 The case for

- It is the only firmware-implemented parameter that reaches the panel at all, and it is a *negotiated*
  one: the panel must return the value in a 13-byte frame before the link comes up. A byte that must be
  acknowledged is a byte the panel acts on.
- The negotiation frame the panel sends back is **13 bytes**, while the steady-state data frame is 10.
  Whatever the panel says during the exchange is not a position report, so the exchange is richer than a
  boolean.
- The value lives in a slot that sits between a model string (`"HW08"`), a magic (`aa 55 55 aa`) and two
  link-shaped fields (the `0x4B`/`0x3A` byte, and `00 d8`/`80 d0`). That is a device-profile record, and a
  profile record is exactly where a scan mode, a report format or a resolution setting would live.
- The panel is a second die with its own firmware. The MCU cannot constrain what it does with byte 8, and
  the firmware demonstrably does not try: it writes the byte and forgets it.

### 5.2 The case against

- **It cannot be a wire-rate control, and this is structural, not statistical.** `sub_8006B28(1, 0x4B00)`
  at `0x08007614` is the only baud write in the image, it happens *before* the record is sent, and no code
  path re-reads or re-derives it. If `M` made the panel speak faster, the firmware would be permanently
  unable to parse the reply. Any mode that changes the UART speed therefore self-destructs at the first
  frame.
- **Zero branches.** The complete `M` read set is four sites (§2.2) and none of them compares the value
  against anything. There is no table of allowed modes, no per-mode timing constant, no per-mode frame
  length — the parser's gates (`9`, `10`, `13`) are literals.
- **Any `M` that changed the frame layout would break parsing.** The steady-state parser dispatches on
  `buf[0] − 0xC0` over a 58-slot table and assumes a 10-byte frame. A mode that altered the frame shape
  would produce mis-parses, not faster reports. That is testable and it is a *negative* prediction.
- **The wire is the wall.** P9's arithmetic puts the emission rate at ~96% of a 9-byte-frame budget at
  19200 (a figure the frame-size contradiction of CL-61/CL-54 leaves open). A mode that raised the
  panel's frame rate would have to shorten frames, not just schedule them faster.
- **The vendor does not use it.** No capture in P11 contains any vendor OUT beyond `SET_CONFIGURATION`.
  The window for `B2 02` is the moment the driver opens the device, which is before every capture window
  started — so this is weak evidence, but it is the only evidence there is, and it points at a dormant
  code path rather than a tuning knob the stock driver exercises every session.

### 5.3 Verdict

**`M` is a panel-side parameter selector of unknown semantics. It is not a wire-rate control, and the
firmware cannot support one.** Beyond that, the honest position is that the firmware says nothing: the
byte is written, echoed and discarded, and every claim about what the panel does with it is a claim about
a die we have not read.

The productive reframing is that `M` is not a lever, it is an **oracle**. Three properties make it
measurable without any device modification beyond a host write:

1. Setting `M = x` and observing whether the success ack `02 B2 02 02` arrives is a **256-value test of
   panel byte 8 of the second 13-byte frame**. The firmware will tell you, one guess at a time, what the
   panel says in that byte, without ever exposing the byte directly.
2. Any `M` the panel accepts makes the link come up, so "accepted" vs "not accepted" partitions the value
   space with no interpretation of the protocol required.
3. The frame rate after a successful negotiation with a different `M` is measurable on the host side, with
   the P1 harness, subject to the lossy-bridge caveat of CL-56 (a faster panel is invisible behind a
   drained ring) — so a *negative* result is weak and a *positive* result would be strong.

That is a bench, not a conclusion. `specs/benches/` is where it belongs, and it is a device-write under
R4's definition the moment it sends a vendor request.

---

## 6. Every other host-settable value in the vendor surface

Ranked by whether it can reach the panel at all.

| Value | Command | Panel-reachable? | Why |
| --- | --- | --- | --- |
| `M`, `0..255` | `B2 02 MM` | **yes** | byte 8 of the record; §5 |
| `M = 0` + re-open | `0xCC` | **yes** | same path with the field at its default |
| 32 raw bytes | any other `bmRequestType==0x02` request while `M != 0` | **yes**, unframed | §4 |
| re-send the last 32 | `0xFE` | **yes** | posts the same event bit `0x400`; re-emits `0x20001565`. Harmless when `M == 0` because the buffer is stale and the liveness gate `(F0\|F5)` may still pass |
| `cfg[0]`, `0..127` | `B0` | no | stored at `0x20000288`, only consumer is `== 0 → 2` |
| `cfg[2]`, `0..255` | `B2 20 01 xx` | no | stored at `0x2000028A`; written also by `0x08008B4A`; read only by `sub_80074E0`, which normalises `0 → 1` |
| 6 bytes → version block | `B4 20` | no | written to `0x2000011E`; the host reads these back as the version/serial suffix |
| 6 bytes → 10-byte host report | `B4 10` | no | mirrored back to the host as `… 02 B4 11 12`; posts event `0x4000` |
| event `0x10000` | `0xB8`, `0xF2` | no | the arm at `0x0800666C` runs a flush path ending in `sub_8006910`, which builds a 10-byte `02 F2 …` host report; no USART call in it |
| event `0x4000` | `B4 10` | no | the arm at `0x080066FA` re-announces a 6-byte ID over USB and the `55 56`-framed port 2 |

The class-request side (`bmRequestType & 0x60 == 0x20`) is a separate dispatcher, `sub_8009E98`, and it
touches no panel state — it is where a HID `SET_REPORT` would land, and P11 established that none was
ever sent.

---

## 7. Corrections to the phase-3 record (CL-62)

| P9's wording | Status | Corrected statement |
| --- | --- | --- |
| "A host-settable mode byte `M` … one writer, one call site" | **partly wrong** | one setter function `sub_8008B68`, two call sites: `B2 02 MM` (`0x08008764`) and `0xCC` (`0x0800A372`) |
| "The 31-byte init blob at `0x0800A728` is re-sent with `M` in place of the constant `0x55` at index 5" | **wrong** | `M` lands at index **8**, which is `0x00` in both records. Index 5 and 6 are the constant `0x55`. The re-sent record is not the flash blob at all — it is the RAM copy at `0x2000028B`, which differs from the flash copy in three other bytes |
| "The panel must echo `M` in `buf[8]` of a 13-byte frame" | **right, but incomplete** | it must be the **second** 13-byte frame. The first is consumed after the receive buffer is wiped, so its byte 8 is discarded |
| "Any USB vendor request that is not `B2 02` copies 32 raw host bytes" | **right, with three corrections** | the copy starts at `buf[1]`, so the first seven wire bytes are the request fields, not payload; the write is deferred through an event bit and a single global buffer, so back-to-back requests are lossy; and `sub_8008B0C`'s own gate is `(F0 \| F5)`, a link-liveness test, not the mode |
| "`M` is cleared on success" | **right** | and that is also what closes the raw channel |
| "A raw USART2 pass-through exists, gated on a host-settable mode byte" | **right, and it is the campaign's only host-reachable path to the digitiser** | §4.4 enumerates all four write paths; three of them are inside this machinery |
| The implication that "`M` selects a mode" | **unsupported** | the firmware branches on `M` zero times; the semantics belong to the panel |

---

## 8. What would settle it

| Question | Instrument | Gate |
| --- | --- | --- |
| What byte 8 values does the panel echo? | the `B2 02 MM` oracle in §5.3, host-side, no capture needed | device-write (a vendor request is a device interaction) |
| Does `M` change the panel's frame timing? | logic analyser on PA2/PA3 across two sessions with different `M` | hardware-mod (probe) |
| Does the panel accept one record at open and a different one at negotiation? | the same line capture; the two records differ in three bytes (§3.5) | hardware-mod |
| Does a failed negotiation really kill the report stream? | send `B2 02 FF`, watch the HID endpoint go silent, recover with `B2 02 00` | device-write |
| Is `M` used by the stock driver at all? | capture from cold boot, before the driver's first `SET_CONFIGURATION` ack | none (passive capture) |

The last one is the cheapest and it should come first: if the Windows driver never issues `B2 02` or
`0xCC`, the whole subsystem is dormant in the shipped product and the campaign's framing of `M` as "the
lever" is a lever nobody has ever pulled — which makes it a research target, not a candidate patch.

---

## What this does not grant

No device operation, no firmware write, no vendor request, no hardware modification, no patch. Every
claim above is static, from `XA-f6e8eb565043` and from `.scratch/fw/work/data0x20000000.bin`; the stock
archive is unmodified and `artifacts/blobs/`, `artifacts/stock/` and `artifacts/captures/` were not
touched. `M` is **not** established as a performance lever and nothing here authorises sending it to a
tablet: the firmware contains no timeout, so an unaccepted value silences the report stream until a soft
reset, and that reset is itself a device write under R4.

Results are evidence. Implementation runs from an accepted plan, never from a result.
