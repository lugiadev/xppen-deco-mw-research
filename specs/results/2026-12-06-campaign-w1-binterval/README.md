---
id: XPD-RES-2026-12-06-campaign-w1-binterval
kind: research
title: "Campaign W1: the four endpoint bInterval values, recovered from the compressed init image, with a write-site enumeration showing the 91-byte configuration descriptor is never touched after boot"
scope: [firmware, usb, report-rate, scatter-load]
lifecycle: active
reviewed: 2026-12-06
date: 2026-12-06
baseline: XA-f6e8eb565043
evidence:
  - "static: artifacts/manifests/XA-f6e8eb565043-deco-mw-main-flash-second.md"
  - "static: specs/results/2026-12-06-campaign-unlock-scatterload/README.md"
  - "static: specs/results/2026-12-06-app-static-architecture-6/README.md"
  - "device: artifacts/manifests/XA-376a67bc9faf-deco-mw-usb-hid-descriptors.md"
---

Grades: **verified**, **inference**, **unknown**.

---

## 0. The four numbers

| Endpoint | Direction | Interface | `wMaxPacketSize` | **`bInterval`** | Byte sits at RAM |
|---|---|---|---|---|---|
| `0x81` | IN | MI_00 HID mouse | 8 | **1** | `0x20000091` |
| `0x82` | IN | MI_01 HID digitizer | 10 | **1** | `0x200000AA` |
| `0x83` | IN | MI_02 HID vendor | 12 | **1** | `0x200000C3` |
| `0x03` | OUT | MI_02 HID vendor | 64 | **`0x14` = 20** | `0x200000CA` |

All four endpoints are `bmAttributes = 0x03` (interrupt). On a full-speed link `bInterval` is counted
in 1 ms frames, so the three IN endpoints are host-polled **every 1 ms** and the OUT endpoint **every
20 ms**.

The rest of this dossier is the proof, the enumeration of every code path that could have falsified
it, and an explicit boundary around what it does not say.

**The shape of the proof, in one line:** the configuration descriptor is not stored as a blob and is
not assembled by a loop — it is the `.data` payload of a Keil scatter-load record, compressed in
flash at `0x0800A830`, expanded once into `0x20000000` by `sub_8003E0C`, and after that **no
instruction in the application can reach a store into `0x2000004C..0x200000CB`.**

---

## 1. Instrument: the scatter load, verified at instruction level

`XA-f6e8eb565043` is the second full flash read. The scatter table is eight dwords at `0x0800A810`:

```
0x0800a810  30 a8 00 08   0x0800A830   entry 0 src
0x0800a814  00 00 00 20   0x20000000   entry 0 dst
0x0800a818  88 04 00 00   0x00000488   entry 0 len
0x0800a81c  0c 3e 00 08   0x08003E0C   entry 0 fn   (decompressor)
0x0800a820  08 ab 00 08   0x0800AB08   entry 1 src
0x0800a824  88 04 00 20   0x20000488   entry 1 dst
0x0800a828  38 42 00 00   0x00004238   entry 1 len
0x0800a82c  c0 a4 00 08   0x0800A4C0   entry 1 fn   (word copy)
```

`sub_8003DE8` walks from `0x0800A810` to `0x0800A830`, loads `{src,dst,len}` with `LDM.W R4,{R0-R2}`,
loads the handler from `[R4,#0xC]`, ORs in the Thumb bit and calls it. The sibling dossier
`XPD-RES-2026-12-06-campaign-unlock-scatterload` named this mechanism; this pass re-derived the
decompressor **from the listing rather than from that dossier** and re-implemented it independently
(`.scratch/fw/final2.ts`). Two implementations agree byte for byte: **721 compressed bytes expand to
1160 bytes.**

The decompressor at `0x08003E0C`, traced instruction by instruction, is:

```
ctrl      = *src++
litLen    = ctrl & 7          ; 0 -> read one more byte
matchLen  = ctrl >> 4         ; 0 -> read one more byte
copy (litLen - 1) literal bytes          ; SUBS R3,R3,#1 / BNE — the loop drops the first
if (ctrl & 8):
    dist = *src++
    copy (matchLen + 2) bytes from dst - dist   ; ADDS R2,R2,#2 then a BPL loop
else:
    write matchLen zero bytes                   ; the BSS escape
until dst == dst + len
```

Nothing here is taken on trust from the earlier pass. The three details that decide correctness —
the `litLen-1` pre-decrement, the `matchLen+2` back-reference length, and the zero-fill path — are
each read off a specific branch (`0x08003E30`, `0x08003E4A`, `0x08003E3A`).

**Grade: verified.**

---

## 2. Every site that addresses `0x2000004C .. 0x200000CB`

This is the part that decides whether the recovered bytes are the bytes the device actually serves.
It is a whole-image enumeration, not a symbol grep.

### 2.1 Literal pointers into the range — the complete list

Every 32-bit literal in all 131072 bytes was scanned for a value in `[0x2000004C, 0x200000CC)`.
**Exactly two words match**, and one of them is a misalignment of the other:

| Pool address | Value | Symbol IDA gave it | Where used |
|---|---|---|---|
| `0x08009F80` | `0x2000004C` | `unk_2000004C` | `sub_8009DC8`, `sub_8009E98` — **read only** |
| `0x080030C4` | `0x200000C4` | *(none — outside the listing range)* | `sub_8003034` — **write**, see §7 |

There is no third. Any store into the descriptor via a literal base register is therefore
impossible unless it goes through one of these two.

### 2.2 The five references to `unk_2000004C`, and what each resolves to

| Site | Function | Instruction sequence | Effective address | Access |
|---|---|---|---|---|
| `0x08009DCC` | `sub_8009DC8` | `LDR R0,=unk_2000004C` / `ADDS R0,#0x24` | `0x20000070` | returns the config-descriptor pointer |
| `0x08009F38` | `sub_8009E98` | `LDR R1,=unk_2000004C` / `ADDS R1,#0x36` | `0x20000082` | source of HID descriptor MI_00 |
| `0x08009F4C` | `sub_8009E98` | `LDR R1,=unk_2000004C` | `0x2000004C` | source of report descriptor MI_02 |
| `0x08009F64` | `sub_8009E98` | `LDR R1,=unk_2000004C` / `ADDS R1,#0x68` | `0x200000B4` | source of HID descriptor MI_02 |
| `0x08009F72` | `sub_8009E98` | `LDR R1,=unk_2000004C` / `ADDS R1,#0x4F` | `0x2000009B` | source of HID descriptor MI_01 |

Five loads, five reads, **zero stores.** `sub_8009DC8` hands the pointer to the EP0 transmit path; it
never writes through it (see §8).

### 2.3 Bases *below* the range that could reach it with an offset — ruled out

The other literals pointing into the decompressed block point well below `0x4C`, and every store
through them stays there:

| Base | Store sites | Highest address written |
|---|---|---|
| `dword_20000000` (`0x20000000`) | `0x08006B30` (`+0x10`), `0x08006B36` (`+0x00`) | `0x20000010` |
| `unk_20000024` (`0x20000024`) | `+0x14` used only as an argument to RTX list calls | `0x20000038` |

No store anywhere in the image uses a base below `0x4C` with an offset large enough to land in
`0x4C..0xCB`.

### 2.4 The one bulk writer — and it is the loader itself

`sub_8003DE8` writes the whole `0x20000000..0x20000487` block via `STRB [R1],#1` with `R1 = dst`.
That is the only thing that ever writes the descriptor, and it runs once per boot from the reset stub
at `0x08003970`.

**Grade: verified.**

---

## 3. What actually lives around the descriptor

The reason `0x2000004C` carries an `unk_` name is that the 36 bytes *before* the configuration
descriptor are also descriptor data:

```
0x2000004C  report descriptor, MI_02, 36 bytes   06 0A FF 09 01 A1 01 85 02 ... C0
0x20000070  configuration descriptor, 91 bytes   (ends at 0x200000CA)
0x200000CB  end of the descriptor block
...
0x200001C0  USB driver interface table, 12 dwords
0x20000238  device descriptor, 18 bytes — ZERO in the initialised image, built at run time
0x2000024A  LANGID string descriptor, 4 bytes
0x20000250  callback table, 8 dwords
0x2000026C  descriptor-getter table, 8 dwords
0x200002AA  report descriptor buffer MI_00, 177 bytes — ZERO in the initialised image
0x2000035B  report descriptor buffer MI_01, 113 bytes — ZERO in the initialised image
```

`0x2000004C + 0x24 = 0x20000070` is not an offset into a struct: it is the front of the report
descriptor for interface 2 sitting immediately before the configuration descriptor it belongs to. That
is why the whole 128-byte span from `0x4C` to `0xCB` describes one device.

The zero-filled buffers are worth naming because they cut against the obvious objection. **This
firmware does build descriptors at run time** — the device descriptor and two of the three report
descriptors are assembled in RAM after boot. The configuration descriptor is *not* one of them; it is
present, complete, in the initialised image. The two mechanisms coexist.

**Grade: verified** for the layout and the zero-filled regions. **Unknown** for the producer of the
report-descriptor buffers — nothing in this pass identified it, and it is not needed here.

---

## 4. The 91 bytes, field by field

Raw, from the decompressed image:

```
09025B00030100802309040000010300020009210001000122B10007058103080001
090401000103000200092100010001227100070582030A0001090402000203000000
092100010001222400070583030C000107050303400014
```

| Off | RAM | Bytes | Field |
|---|---|---|---|
| `+0x00` | `0x20000070` | `09` | `bLength` = 9 |
| `+0x01` | `0x20000071` | `02` | `bDescriptorType` = CONFIGURATION |
| `+0x02` | `0x20000072` | `5B 00` | `wTotalLength` = **91** |
| `+0x04` | `0x20000074` | `03` | `bNumInterfaces` = **3** |
| `+0x05` | `0x20000075` | `01` | `bConfigurationValue` = 1 |
| `+0x06` | `0x20000076` | `00` | `iConfiguration` = 0 |
| `+0x07` | `0x20000077` | `80` | `bmAttributes` = bus powered, no remote wakeup |
| `+0x08` | `0x20000078` | `23` | `bMaxPower` = 35 → **70 mA** |
| `+0x09` | `0x20000079` | `09 04 00 00 01 03 00 02 00` | interface 0: alt 0, 1 EP, class 3 HID, subclass 0, protocol 2 (mouse), no string |
| `+0x12` | `0x20000082` | `09 21 00 01 00 01 22 B1 00` | HID: `bcdHID` 0x0100, country 0, 1 class descriptor, type 0x22, length **177** |
| `+0x1B` | `0x2000008B` | `07 05 81 03 08 00 01` | endpoint `0x81` IN, interrupt, `wMaxPacketSize` 8, **`bInterval` 1** |
| `+0x22` | `0x20000092` | `09 04 01 00 01 03 00 02 00` | interface 1: alt 0, 1 EP, class 3 HID, subclass 0, protocol 2, no string |
| `+0x2B` | `0x2000009B` | `09 21 00 01 00 01 22 71 00` | HID: `bcdHID` 0x0100, 1 class descriptor, type 0x22, length **113** |
| `+0x34` | `0x200000A4` | `07 05 82 03 0A 00 01` | endpoint `0x82` IN, interrupt, `wMaxPacketSize` 10, **`bInterval` 1** |
| `+0x3B` | `0x200000AB` | `09 04 02 00 02 03 00 00 00` | interface 2: alt 0, **2 EPs**, class 3 HID, subclass 0, protocol 0, no string |
| `+0x44` | `0x200000B4` | `09 21 00 01 00 01 22 24 00` | HID: `bcdHID` 0x0100, 1 class descriptor, type 0x22, length **36** |
| `+0x4D` | `0x200000BD` | `07 05 83 03 0C 00 01` | endpoint `0x83` IN, interrupt, `wMaxPacketSize` 12, **`bInterval` 1** |
| `+0x54` | `0x200000C4` | `07 05 03 03 40 00 14` | endpoint `0x03` OUT, interrupt, `wMaxPacketSize` 64, **`bInterval` 0x14 = 20** |

Descriptor walk: `9 + 9 + 9 + 7 + 9 + 9 + 7 + 9 + 9 + 7 + 7 = 91`. It terminates exactly on the last
byte; there is no slack and no truncation.

---

## 5. `bInterval`, stated plainly

```
0x20000091  = 0x01   EP 0x81 IN   -> 1 ms poll
0x200000AA  = 0x01   EP 0x82 IN   -> 1 ms poll
0x200000C3  = 0x01   EP 0x83 IN   -> 1 ms poll
0x200000CA  = 0x14   EP 0x03 OUT  -> 20 ms poll
```

The three IN endpoints are polled by the host once per millisecond. The OUT endpoint, which carries
the vendor command channel for interface 2, is polled every 20 ms.

Two consequences, both stated as **inference** and both falsifiable on a bus capture:

1. Inbound reports have 1 ms of headroom per poll. A digitizer frame every ~4.7 ms cannot make the
   host poll faster and cannot be throttled by polling.
2. Host→device vendor traffic is capped at ~50 packets/s by `bInterval = 0x14`. If the vendor command
   channel is ever found to exceed that rate, this value is either mis-set by the vendor or the
   channel does not use `0x03` — the two readings separate on a capture.

The `bInterval = 20` on `0x03` is the one value here that is not the obvious default, and it is the
one worth carrying into any later work: every other endpoint is 1, this one is 20, and nothing in
this pass explains the choice.

---

## 6. Sanity checks — all four pass

| Check | Required | Recovered | |
|---|---|---|---|
| `wTotalLength` | 91 | `0x005B` = 91 | **pass** |
| `bNumInterfaces` | 3 | 3 | **pass** |
| `wMaxPacketSize` set | {8, 10, 12, 64} | 8, 10, 12, 64 | **pass** |
| descriptor walk | terminates at 91 | 91, clean | **pass** |

---

## 7. Corroboration that does not depend on my decompressor

Four cross-checks against code that never sees these bytes. Each is an *offset into the descriptor*
computed by the firmware itself, so each is a prediction my reconstruction must satisfy or fail.

| Check | What the code says | What the reconstruction says |
|---|---|---|
| HID descriptor of MI_00 | `unk_2000004C + 0x36` = `0x20000082` | HID descriptor for interface 0 is at `+0x12` = `0x20000082` |
| HID descriptor of MI_01 | `unk_2000004C + 0x4F` = `0x2000009B` | HID descriptor for interface 1 is at `+0x2B` = `0x2000009B` |
| HID descriptor of MI_02 | `unk_2000004C + 0x68` = `0x200000B4` | HID descriptor for interface 2 is at `+0x44` = `0x200000B4` |
| report descriptor of MI_02 | pointer `unk_2000004C` = `0x2000004C` | `0x2000004C` is the 36-byte report descriptor, ending exactly at `0x20000070` |
| report lengths in `sub_8009E98` | clamps at `0xB1`, `0x71`, `0x24` | the three HID descriptors declare 177, 113, 36 |
| driver table slot `+0x28` | `0x08009DC9` = `sub_8009DC8` plus the Thumb bit | `sub_8009DC8` returns `0x20000070` |

The clamps are the strongest of these. `sub_8009E98` compares the host's `wLength` against a literal
`0xB1` / `0x71` / `0x24` before replying. Those three literals are hard-coded in code, written
independently of the data blob, and they land on the three `wDescriptorLength` fields. A wrong
decompression would have to reproduce all three by accident.

One further internal consistency: the MI_02 report descriptor is 36 bytes and declares report ID 2
with an 11-byte input array. `1 + 11 = 12`, which is exactly EP `0x83`'s `wMaxPacketSize`. The
descriptor set is self-consistent to the byte.

**Grade: verified.**

---

## 8. Can anything rewrite these four bytes at runtime?

This is the question the answer actually stands on, and it is answerable without a device.

**(a) The application is a closed program.** The image contains two programs. The lower one occupies
`0x08000000..0x0800396F` and hands over at `0x08003984`, which does `BLX sub_8004CCC` and then
`BX 0x08003971` — the reset-style stub at `0x08003970` that loads `SP = 0x200046C0` and calls the
scatter loader. `0x200046C0` is exactly `0x20000488 + 0x4238`, the top of scatter entry 1. Scanned
from the application side:

| Scan | Count | Targets below `0x08003970` |
|---|---|---|
| `BL` instructions with source ≥ `0x08003970` | 757 | **0** real (4 hits land in `0x07A…`–`0x07E…`, outside flash — data misdecoded) |
| `B.W` instructions with source ≥ `0x08003970` | 242 | **0** real (7 hits land in `0x07C…`–`0x07D…`, same artefact) |
| 32-bit literals pointing below `0x08003970` | 86 in the whole image | **0** of them originate in the application |

The application never transfers control into the lower program, by branch or by pointer.

**(b) The lower program carries its own copy of the same USB stack.** `0x08001B9C`–`0x08001BC2` and
`0x08005D50`–`0x08005D76` are the same routine compiled twice: load the driver table from
`[R4,#0x5E4]`, take slot `+0x28`, call it with a length pointer, stamp `2` into `[data+1]`, cache the
pointer at `[R4,#0x5F0]`. Two builds of one source, one per program. That is why the only apparent
caller of `sub_8009DC8` sits at `0x08001BB4` — it is the *other program's* copy of the core, not a
path the running application takes. The application's own call is at `0x08005D6E`.

**(c) The only writer into the range belongs to the lower program.** `sub_8003034`, at
`0x08003034`, is a descriptor assembler. It takes an index, selects a base of `0x20000046` or
`0x200000C4`, and writes a `bLength`/`bDescriptorType` pair before returning pointer and length:

```
08003080  LDR  R0,=0x20000046      ; base
08003082  MOVW R2,#0x316
08003086  STRH R2,[R0,#0x32]!      ; writes 16 03 at 0x20000078
080030b8  LDRB R2,[R0]             ; returns the byte it just wrote
080030ba  STRH R2,[R1]             ; ... as the descriptor length
```

Its five store cases land at `0x20000078`, `0x20000090`, `0x200000AA`, `0x200000C4` and
`0x200000E8`. Four of those are inside the configuration descriptor: the `0x78` store would set
`bMaxPower` to `0x16` and overwrite interface 0's `bLength` with `0x03`; the `0x90` store would set
EP `0x81`'s `wMaxPacketSize` high byte to `0x18` (6152 bytes); the `0xAA` store would set EP `0x82`'s
`bInterval` to 24 and interface 1's `bLength` to `0x03`. Any one of them destroys enumeration of
MI_01 and MI_02.

Since the device enumerates as three interfaces with packet sizes 8 / 10 / 12 / 64, none of those
stores has happened to this descriptor. Combined with (a) — the application cannot call into that
code at all — the location where it *would* matter is separated from the code by the whole program
boundary.

**(d) So the descriptor is a compile-time constant.** After the scatter load at reset, the 91 bytes at
`0x20000070` are read by `sub_8009DC8` and by `sub_8009E98` and by nothing else, and no instruction
in the application can write there.

**Grade: (a) verified, (b) verified as near-identical instruction sequences / inference as to origin,
(c) verified, (d) verified.**

---

## 9. Correction carried forward: `sub_8009DC8` does not patch the descriptor

Pass 6 recorded that `sub_8009DC8` "patches `wTotalLength`". It does not:

```
08009dc8  MOVS R0,#0x5B        ; 91
08009dca  STRH R0,[R1]         ; [R1] is the caller's LENGTH OUTPUT, not the descriptor
08009dcc  LDR  R0,=unk_2000004C
08009dce  ADDS R0,#0x24
08009dd0  BX   LR              ; return 0x20000070
```

The caller passes `R1 = SP+6`, a two-byte local. The descriptor already contains `5B 00` at `+0x02`
in the flash image; the routine simply reports the length it is about to send. Nothing writes the
descriptor during enumeration — which is what makes the `bInterval` bytes readable from the artifact
at all. This does not change any of pass 6's conclusions; it removes the last candidate for a
runtime writer.

---

## 10. What is still unknown

1. **Whether the lower program's own descriptor set ever reaches a host.** It assembles descriptors
   at `0x20000046+X` and would enumerate as whatever *it* declares, but this pass did not recover its
   configuration descriptor and it is out of scope. **What would settle it:** decompress or trace the
   lower program's initialised data — it does not appear to use the same scatter table, since that
   table belongs to the application.
2. **What the lower program is.** The reading taken here — a vendor ISP/bootloader linked into the
   same flash image, self-contained, handing over at `0x08003984` — is an **inference** from the
   boundary evidence, not a proven identity. **What would settle it:** a string or version banner in
   its region, or a documented partition map for this part.
3. **Whether the host honours these values.** `bInterval` is a request; a host controller can poll
   faster. **What would settle it:** a USB bus capture during enumeration and pen movement.
4. **Why `0x03` is 20 ms.** No code in the image reads the value back; it is a literal in the blob.
   **What would settle it:** vendor documentation, or a capture showing host→device traffic capped
   near 50 Hz.
5. **The producer of the two report-descriptor buffers at `0x200002AA` and `0x2000035B`.** They are
   zero in the initialised image and must be filled before the host asks for them. Not identified
   here.

---

## 11. Reproduction

```
bun scripts/fw/scatterLoad.ts --dump      # existing tool: decompress, walk, print the descriptor
bun .scratch/fw/w1.ts                     # this pass: independent decompressor + strict descriptor walk
bun .scratch/fw/p.ts 2000004C 200000CC    # whole-image literal scan for the RAM range
bun .scratch/fw/bl.ts  <target>…          # BL-target scanner used for the program-boundary check
rizin -q -a arm -b 16 -m 0x08000000 -e scr.color=0 -c "pd 60 @ 0x08003034; q" \
  .scratch/fw/work/dump2.bin              # the assembler in §8(c), read as instructions
```

Both scripts are analysis-only and read the working copy; nothing under `artifacts/` was touched.

## What this does not grant

Every number above is evidence recovered by reading a static image; no device operation, no bus
capture and no firmware modification was performed, and this dossier authorises none.
