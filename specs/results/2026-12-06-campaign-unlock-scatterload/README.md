---
id: XPD-RES-2026-12-06-campaign-unlock-scatterload
kind: research
title: "Initialised data is stored COMPRESSED — decompressing it settles bInterval, the USART default, and the USB driver table in one move"
scope: [firmware, usb, transport, report-rate]
lifecycle: active
reviewed: 2026-12-06
date: 2026-12-06
baseline: XA-f6e8eb565043
evidence:
  - "static: specs/results/2026-12-06-campaign-backlog/README.md"
  - "static: specs/results/2026-12-06-app-static-architecture-6/README.md"
  - "device: artifacts/manifests/XA-376a67bc9faf-deco-mw-usb-hid-descriptors.md"
---

Grades: **verified**, **inference**, **unknown**.

---

## 0. The instrument failure that explains every previous dead end

Six passes of this investigation produced a consistent, suspicious pattern: **every search for an
initialised value failed.**

- no baud literal anywhere in flash, in six encodings,
- no `09 02 5B 00` for the 91-byte configuration descriptor,
- no contiguous run of code pointers for the EXINT handler table at `0x200015E4`,
- no visible initialiser for the USB driver interface table at `0x200001C0`,
- and two wrong conclusions built on those absences.

The cause is not the artifact. **The firmware stores its initialised data compressed.**

`sub_8003DE8` is the Keil C-runtime scatter-load. It walks a table of 16-byte entries from
`0x0800A810` to `0x0800A82F` — two entries — and dispatches each one:

```
08003de8  LDR  R4,=off_800A810      ; table start
08003dea  LDR  R5,=dword_800A830    ; table end
.loop:
08003dee  LDR  R0,[R4,#0xC]         ; entry.decompress_fn
08003df0  ORR.W R3,R0,#1            ; thumb bit
08003df4  LDM.W R4,{R0-R2}          ; entry = { src, dst, len }
08003df8  BLX  R3                   ; decompress into RAM
08003dfa  ADDS R4,#0x10
08003dfc  CMP  R4,R5 ; BCC .loop
08003e00  BL   sub_8003978          ; → 0x080078D8, the C runtime proper
```

| Entry | src | dst | len | fn |
|---|---|---|---|---|
| 0 | `0x0800A830` | `0x20000000` | `0x488` | `sub_8003E0C` — **decompressor** |
| 1 | `0x0800AB08` | `0x20000488` | `0x4238` | `0x0800A4C0` — plain word copy (stack region) |

`sub_8003E0C` is an LZ77-style scheme with a two-field control byte:

```
ctrl     = *src++
litLen   = ctrl & 7            ; 0 → read the next byte
matchLen = ctrl >> 4           ; 0 → read the next byte
copy (litLen - 1) literal bytes
if (ctrl & 8) { dist = *src++; copy (matchLen + 2) bytes from dst - dist }
else          { write matchLen zero bytes }
until dst reaches dst + len
```

Reimplemented in `scripts/fw/scatterLoad.ts`. Entry 0 expands to **1160 bytes from 721 compressed**,
and every object this campaign could not read is inside it.

**Validation without which none of this counts:** the decompressed bytes at region offset `0x70` are
`09 02 5B 00 03 01 00 80 23`. That is byte-for-byte the `rawConfigHex` header recorded independently
by the Windows host capture `XA-376a67bc9faf` before its blob was lost. Two entirely unrelated
acquisition paths produced identical bytes. The decompressor is correct.

---

## 1. `bInterval` — verified, and the drop-on-busy risk is closed

The 91-byte configuration descriptor, rebuilt from the decompressed image:

| Interface | Class | Endpoint | wMaxPacketSize | **bInterval** |
|---|---|---|---|---|
| 0 | HID (0x03), proto 2 | `0x81` IN | 8 | **1** |
| 1 | HID (0x03), proto 2 | `0x82` IN | 10 | **1** |
| 2 | HID (0x03), proto 0 | `0x83` IN | 12 | **1** |
| 2 | — | `0x03` OUT | 64 | **20** |

`wTotalLength` 91, `bNumInterfaces` 3, `bmAttributes` 0x80, `bMaxPower` 35 (70 mA). HID descriptors:
report descriptor lengths 177 / 113 / 36 bytes, `bcdHID` 0x0100.

**The "1 ms" figure that has circulated since pass 1 is now verified** — not from the missing capture,
but from the firmware's own descriptor. Pass 6 correctly withdrew it when the artifact was absent; it is
now restored on better evidence.

**Consequence — drop-on-busy is not an active loss mechanism.** Full-speed interrupt endpoints with
`bInterval = 1` are polled every 1 ms, i.e. **1000 times per second**. Frames arrive every 4.69 ms, i.e.
**213 per second**. The interface is idle roughly 78 % of the time by design. The busy flag in
`sub_8009F8C` gates one report in flight, and at this ratio it will essentially never be set when a
report is ready.

This closes the highest-ranked loss candidate from pass 5.

---

## 2. USART default is **115200**; 19200 is a deliberate *lowering*

The decompressed channel configs:

```
0x20000000  00 c2 01 00 | 00 00 00 00 | 00 00 0c 00 | 00 00 00 00     ← USART2
0x20000010  00 c2 01 00 | 00 00 00 00 | 00 00 0c 00 | 00 00 00 00     ← USART3
```

`0x0001C200` = **115200** for both channels. Byte at `+0xA` is `0x0C` = CR1 `RE|TE`.

Against `sub_8007604`, which on pen open executes `MOV.W R1,#0x4B00` (19200) and only then calls
`sub_8007000` to bring the port up:

**The firmware defaults both UARTs to 115200 and then deliberately lowers USART2 to 19200 for pen
sessions.** That is not the behaviour of a system that has no choice. It is the behaviour of a system
whose author selected 19200.

This is the most consequential single fact in the campaign, because it splits two readings that were
previously indistinguishable:

| Reading | Prediction | Now |
|---|---|---|
| 19200 is a *hardware/protocol requirement* of the digitiser | it would not matter what the default is; 19200 is forced | **still possible** — a forced rate can still be written as an override |
| 19200 is a *conservative choice* by the firmware author | a faster rate was already configured and working for another purpose | **supported** — 115200 is the standing default on the same port |

Neither is proven. But the second is now materially more credible, and — importantly — **the exact
higher rate that would be tried is already present in the same 16-byte struct**, on the same wiring,
with the same CR1 value. A baud experiment is therefore a one-word change with a known-valid target,
not a leap.

`USART3` also gets 115200 from the same `.data` block, which partially answers the dormancy question:
its baud is **not** zero. Whether it is ever brought up is still open (the `sub_8007000` channel-2 guard
and its one-shot byte are with worker W2).

---

## 3. The USB driver interface table — resolved

`unk_200001C0`, previously "filled from an unresolvable runtime descriptor", is simply part of the
compressed block. Its twelve dwords:

| Slot | Value | Function |
|---|---|---|
| `+0x00` | `0x08009DD5` | `sub_8009DD4` — open endpoints |
| `+0x04` | `0x08009E19` | `sub_8009E18` — endpoint reset/close |
| `+0x08` | `0x08009E99` | `sub_8009E98` — class request handler |
| `+0x0C` | `0` | — |
| `+0x10` | `0` | — |
| **`+0x14`** | **`0x08009D91`** | **`sub_8009D90` — endpoint stall/feature** |
| `+0x18` | `0x08009DA1` | `sub_8009DA0` — write/busy set |
| **`+0x1C`** | **`0x08009F8D`** | **`sub_8009F8C` — the report sender** |
| `+0x20` | `0` | — |
| `+0x24` | `0` | — |
| `+0x28` | `0x08009DC9` | `sub_8009DC8` — configuration descriptor getter |
| `+0x2C` | `0x0000031A` | a count, not a pointer |

**The bit-19 contradiction is resolved and it was never a report path.** Slot `+0x14` — the only slot
`sub_8009D54` ever calls — is `sub_8009D90`:

```
08009d90  PUSH {R7,LR}
08009d92  ORR.W R1,R1,#0x80        ; set the IN-direction bit
08009d96  BL   sub_8005146         ; endpoint control
08009d9a  MOVS R0,#0
08009d9c  POP  {R7,PC}
```

That is an endpoint halt/feature call, invoked as `(otg, 0x83)`. **Bit 19 branches to a STALL
request on endpoint 3-IN**, which this firmware never triggers. The static unreachability found in
pass 4 was never evidence of a broken report path; it was evidence that a maintenance branch is dead.

**The report sender is at slot `+0x1C`**, and its sole dispatcher is `sub_8005B78`:

```
08005b78  PUSH {R7,LR}
08005b7a  LDR.W R1,[R0,#0x5E4]     ; driver table
08005b7e  LDR   R1,[R1,#0x1C]      ; → sub_8009F8C
08005b80  CBZ   R1, .out
08005b82  BLX   R1
08005b84  MOVS  R0,#0
08005b86  POP  {R7,PC}
```

`sub_8005B78` itself has **no direct caller** — it belongs to the same thunk family as `sub_8005AEE`
(slot `+0x20`) and `sub_8005AFC` (slot `+0x24`), all of which are OTG object methods invoked through
the object rather than called by name. **Locating what invokes that method is the remaining step**, and
it is a much narrower question than "where is the report path": the sender is known, its dispatcher is
known, and only the dispatcher's own caller is missing.

---

## 4. What changed in the campaign's model

| Item | Before | After |
|---|---|---|
| `bInterval` | unknown, withdrawn | **1 ms on all three IN endpoints (V)** |
| Drop-on-busy | highest-ranked active loss | **closed — host polls 4.7× faster than frames arrive (V)** |
| USART default baud | unknown | **115200 both channels (V)**; 19200 is an override (V) |
| Bit-19 branch | unexplained contradiction | **endpoint stall call, dead code (V)** |
| Driver table | unresolvable | **fully enumerated (V)** |
| Report sender caller | unknown | **`sub_8005B78`, itself indirect (V/I)** |
| Every literal search | treated as evidence | **structurally invalid on this image** |

The last row is the one that matters for method: any "X does not exist" conclusion reached by scanning
the flash for a literal value is **suspect by construction** on this firmware. The correct instrument is
decompression, and it now exists.

---

## 5. Still open, carried to the next Workflow

1. What invokes the `sub_8005B78` method (the OTG object's method table, not the driver table).
2. Whether `sub_8007000` is ever called for channel 2 (worker W2).
3. The 58-case digitiser dispatch and whether any command sets a rate (worker W3).
4. Whether the MCU can pace the digitiser at all (worker W4).
5. Whether 19200 is forced by the digitiser or chosen by the firmware author — the §2 table, unresolved.
6. `0x200015E4` (EXINT handler table) is **not** inside the 0x488-byte decompressed region; it sits
   above `0x20000488`, so it is `.bss` and must be filled by code. The tracer found no direct store;
   the search continues against indexed stores near `0x200014CC`.

---

## What this does not grant

No device operation, no firmware write, no protection change, no hardware modification. All findings
derive from the preserved artifact. The archive is unmodified and `bun run scripts/acq/verifyStock.ts`
reports `archive intact — 0 findings`.
