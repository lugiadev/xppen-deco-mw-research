---
id: XPD-RES-2026-12-06-campaign-w2-usart3
kind: research
title: "IT850B application, campaign W2: USART3 is live — the scatter-load table hands channel 2 a 115200 baud out of compressed flash, and sub_8007000(2) runs unconditionally at boot"
scope: [firmware, transport, usart3, scatter-load]
lifecycle: active
reviewed: 2026-12-06
date: 2026-12-06
baseline: XA-f6e8eb565043
evidence:
  - "static: artifacts/manifests/XA-f6e8eb565043-deco-mw-main-flash-second.md"
  - "static: specs/results/2026-12-06-app-static-architecture-6/README.md"
  - "static: specs/results/2026-12-06-app-static-architecture-5/README.md"
  - "static: specs/results/2026-12-06-campaign-unlock-scatterload/README.md"
  - "static: specs/results/2026-12-06-campaign-backlog/README.md"
---

Grades: **verified**, **inference**, **unknown**.

---

## 0. The answer, and the hypothesis it falsifies

Pass 6 §7 left one falsifiable hypothesis: channel 2's baud field at `0x20000010` is whatever the
RAM init leaves, and *if it is zero* then `sub_8004FAC`'s divide produces no valid BRR and **USART3
is dead code carried over from the vendor SDK**. That hypothesis is **refuted**.

- `0x20000010` is **not** zero. It is `0x0001C200` = **115200**. **verified**
- It is not `.bss` at all. `0x20000000..0x20000487` is a **compressed `.data` image** decoded at boot
  by a two-entry scatter table at `0x0800A810`. The 115200 is inside the blob, which is why six
  byte-shape searches for a baud literal found nothing. **verified** (§1, §2)
- `sub_8007000(2)` **is** called, exactly once, at `0x080067CE`, with `R0 = 2`, uninterruptedly in
  `sub_80067A4`'s straight-line prologue. **verified** (§5)
- Every piece of the channel-2 path is present and wired: APB1 clock, GPIOB pins 10/11, NVIC IRQ 39 at
  priority 5, RX ring, RX callback, frame parser, polled TX driven from a timer callback. (§6, §8)

Verdict against the three options in the ticket: **(a), operational with a valid baud — and driven.**
Not (b), not (c). C2 in the campaign backlog closes.

---

## 1. How RAM gets its initial contents: the scatter table

The application's own vector table sits at `0x08003800`; `VTOR` is pointed at it by `sub_8009528`,
called first thing in `sub_80078D8`. **verified**

```
08003800  DCD 0x200046C0      ; initial SP
08003804  DCD 0x08003985      ; reset -> sub_8003984
```

Reset path, in order: **verified**

```
08003984  LDR R0,=(sub_8004CCC+1)
08003986  BLX R0              ; sub_8004CCC = SystemInit (clock tree, pass 5)
08003988  LDR R0,=(loc_8003970+1)
0800398a  BX  R0              ; -> 0x08003970
08003970  LDR.W SP,=0x200046C0
08003974  BL  sub_8003DE8     ; *** scatter-load dispatcher ***
08003978  LDR R0,=(sub_80078D8+1)
0800397a  BX  R0              ; application init
```

`sub_8003DE8` is the C-runtime scatter dispatcher. It walks a table of 16-byte load descriptors from
`0x0800A810` to `0x0800A830` and calls each descriptor's routine with `{src, dst, len}` in `R0-R2`:

```
08003de8  LDR R4,=off_800A810
08003dea  LDR R5,=dword_800A830
08003dfc  CMP R4,R5 / BCC loop
08003dee  LDR  R0,[R4,#0xC]   ; per-descriptor routine
08003df0  ORR.W R3,R0,#1      ; Thumb bit
08003df4  LDM.W R4,{R0-R2}    ; src, dst, len
08003df8  BLX  R3
```

The table, decoded from the image (CRLF listing lines `0800a810`-`0800a82c`):

| # | `src` | `dst` | `len` | routine | meaning |
|---|---|---|---|---|---|
| A | `0x0800A830` | `0x20000000` | `0x488` | `sub_8003E0C` | decompress `.data` |
| B | `0x0800AB08` (in erased flash, **unused**) | `0x20000488` | `0x4238` | `0x0800A4C0` | zero-fill `.bss` |

**Descriptor B's routine is a `memset`, not a copy.** `0x0800A4C0` disassembles to
`MOVS R0,#0 / STMIA R1!,{R0} / SUBS R2,#4 / BNE`, i.e. word stores of zero, `len/4` times. The `src`
field points at erased `0xFF` flash at `0x0800AB08` and is never read. **verified**
Interestingly `0x0800AB08` is exactly *one past* the last byte of blob A plus its padding, i.e. the
"end of the initialised load region" marker — consistent with a linker-generated pair. **inference**

### 1.1 The decompressor `sub_8003E0C` — format, and how the decode was checked

Token byte, then optional extension bytes:

- `bits[2:0]` = literal run length; `0` means "read one extension byte". The literal count actually
  copied is **field − 1** (the loop is `SUBS R3,R3,#1 / BNE copy`, so the check precedes the store).
- `bit[3]` = match kind. Set: back-reference; clear: zero-fill.
- `bits[6:4]` = match/zero-run length; `0` means "read one extension byte".
- back-reference: one distance byte follows, bytes are copied from `out − distance`, count = `len + 2`.
- zero-fill: `len` zero bytes.

The decode was run offline against `dump2.bin` (script: `.scratch/fw/lz.ts`, output written to
`.scratch/fw/work/data0x20000000.bin`). Three independent checks agree, which is why the result is
graded **verified** rather than inference:

1. output length is exactly `0x488` — the descriptor's own `len`;
2. the last byte decoded is the last byte of the blob: the stream ends exactly at `0x0800AB00`,
   721 bytes from `0x0800A830`;
3. the seven bytes `0x0800AB01..0x0800AB07` are `00` padding and `0xFF` erased flash begins at
   `0x0800AB08`, the marker descriptor B carries.

The wrong literal-count variant (`field`, not `field − 1`) fails immediately with an invalid
back-distance at output offset 1004 — the format is not ambiguous. **verified**

The dispatcher's bound check is post-token (`CMP R1,R4 / BCC` after a token completes), so a token may
in principle overshoot `dst+len`; for this blob it does not — the final token lands exactly on
`0x20000488`. **verified for this image**

---

## 2. The initial RAM image, `0x20000000..0x20000030`

Decoded `.data` (little-endian; `+0x10` and `+0x20` rows are aligned to the channel boundaries):

```
0x20000000  00 c2 01 00  00 00 00 00  00 00 0c 00  00 00 00 00
0x20000010  00 c2 01 00  00 00 00 00  00 00 0c 00  00 00 00 00
0x20000020  01 00 01 00  dc 27 00 20  00 00 00 00  00 00 00 00
0x20000030  64 00 00 00  0d 00 00 00  c6 22 00 20  00 00 00 00
```

Both channel structs are **byte-identical copies of the same linker template**:

| struct offset | value | consumed by `sub_8004FAC` as |
|---|---|---|
| `+0x0` | `0x0001C200` = **115200** | `LDR R2,[r5]` → the baud divisor |
| `+0x4` | `0x0000` | OR'ed into `CR1` |
| `+0x6` | `0x0000` | OR'ed into `CR2` after masking `0x3000` |
| `+0x8` | `0x0000` | OR'ed into `CR1` |
| `+0xA` | `0x000C` | OR'ed into `CR1` → **TE | RE** |
| `+0xC` | `0x0000` | OR'ed into `CR3` after masking `0x300` |

Which bytes come from where, stated exactly: **verified**

- `0x20000000..0x20000487` — **initialised from flash** (compressed blob A at `0x0800A830`).
  Includes both 16-byte channel structs and the pointer table at `+0x20` (`0x200027DC`, `0x200022C6`).
- `0x20000488..0x200046BF` — **zeroed** by descriptor B. Every flag byte, ring index and callback
  slot named in this pass (`0x2000054C`..`0x20000558`, `0x200010C0`, `0x200012C0`, `0x200013C0`,
  `0x20001590`) lives here and is **0 at boot**. **verified**
- `0x200046C0` — first word of stack, written by hardware on the first push.

Cross-check that the template belongs to the UART channels and is not some other object that merely
looks like one: the only baud-shaped dwords in the whole `0x488`-byte image are exactly these two
(`0x1C200` at offsets `0x00` and `0x10`); the same template carries `TE|RE` where `sub_8004FAC`
expects a `CR1` mask; and the struct addresses/layout were established independently in pass 5 from
`sub_8006B28`. **verified** (addresses, values) / **inference** (that the vendor authored one template
for two channels and overrode one of them)

Note for the record: **"there is no baud literal in flash" was true of the raw bytes and false of the
image.** A byte-shape search cannot see inside a compressed `.data`. This is the same class of error
campaign item C12 exists to catch.

---

## 3. What `sub_8004FAC` actually receives for channel 2

Channel 2 branch of `sub_8007000` (`loc_8007018`), the two instructions that matter:

```
08007068  LDR R0,=dword_20000000   ; 0x20000000
0800706a  ADD.W R4,R6,#0x400       ; R6 = 0x40004400 -> R4 = 0x40004800
0800706e  ADD.W R1,R0,#0x10        ; R1 = 0x20000010   <-- channel 2 config
08007072  MOV  R0,R4               ; 0x40004800 = USART3
08007074  BL   sub_8004FAC
```

So `baud = *(uint32_t *)0x20000010 = 0x0001C200 = 115200`. **The divisor is not zero.** The `UDIV`
in the BRR chain is defined for both channels. **verified**

Consequences, computed by replaying `sub_8004FAC`'s arithmetic exactly:

| APB1 clock (struct `+8` from `sub_80049E4`) | BRR written to `USART+0x08` | effective baud | error |
|---|---|---|---|
| 36 MHz (pass 5: SYSCLK 72, APB1 /2) | `0x0138` | 115 384.6 | +0.16 % |
| 72 MHz (if APB1 were undivided) | `0x0271` | 115 200.0 | 0 |

`sub_8004FAC` special-cases only `0x40013800` (USART1) to read the struct's `+0xC` (APB2) field; every
other base, USART3 included, reads `+8`, i.e. **PCLK1**. **verified**
The clock itself is a runtime reading of `CRM_CFG`; 36 MHz is pass 5's derived value, so the specific
BRR is **inference** and the effective baud figure inherits that. Either divider yields a usable
115 200 (±0.16 %), so the conclusion is insensitive to which of the two is right.

Frame format for channel 2 is whatever the template holds: `CR2 = 0` (1 stop bit, no parity bits set),
`CR3 = 0` (no hardware flow control), `CR1 = 0x000C` (TE | RE). **8N1, no flow control. verified**
Then `sub_8004F7E(0x40004800, 0x525, 1)` sets `CR1` bit 5 (`RXNEIE`) — RX is interrupt-driven, nothing
else is enabled — and `sub_8004F30(0x40004800, 1)` sets `CR1` bit 13 (`UE`). **verified**

Ordering detail worth keeping: `RXNEIE` is enabled *before* the "channel up" flag is published
(`0x08007082` vs `0x0800708E`), so a byte arriving inside that window is discarded by the ISR's own
guard. A handful of cycles; recorded, not a defect claim. **verified** (sequence) / **inference**
(effect)

---

## 4. Every call site of `sub_8007000`, with `R0`

Four call sites exist in the whole image. **verified** (exhaustive: `grep sub_8007000` over the
listing returns exactly these plus the definition)

| site | enclosing function | `R0` | channel | context |
|---|---|---|---|---|
| `0x080067CE` | `sub_80067A4` (boot) | `2` | **USART3** | `MOVS R0,#2` immediately before the `BL`; straight-line, no branch between `0x080067A4` and here |
| `0x08006806` | `sub_80067A4` (boot) | `1` | USART2 | after RTX objects exist, immediately before `sub_8006ECA(1,8,1)` |
| `0x0800761E` | `sub_8007604` | `1` | USART2 | host-command path: sets baud `0x4B00` (19200) then brings the channel up (pass 5) |
| `0x08007AEC` | `sub_8007A7C` | `1` | USART2 | retry after a failed TX/recovery branch |

The boot call is the whole question, and it is quieter than pass 6 assumed:

```
080067be  BL sub_80072E0
080067c2  BL sub_8006B08     ; register RX callbacks: ch1 sub_8009878, ch2 sub_80098A6
080067c6  BL sub_8006F00
080067ca  BL sub_8006C5C
080067ce  MOVS R0,#2         ; <-- channel 2
080067d0  BL sub_8007000     ; <-- USART3 bring-up, unconditional
```

`sub_80067A4` is entered once, from `sub_80078D8` at `0x080078EA`, after the scatter table has run.
Nothing gates this call: no comparison, no flag read, no early return before it. `sub_80078D8`'s six
calls are straight-line. **verified**

**Channel 2 is therefore brought up on every boot, before channel 1**, on a chip that also has a
USART3 ISR byte registered in its vector table.

The one-shot guard is worth a note because it is *not* what it looks like. `byte_2000054F` is `.bss`
(0), so the first call always proceeds. The flag is then written from `R8` — and the raw bytes are
`85 f8 03 80` = `STRB.W R8,[R5,#3]`, with `sub_8007000` never initialising `R8`. So the published
"channel is up" flag is whatever the caller left in `R8`. First bring-up: unaffected. Any later call
made from a context whose `R8` happens to be zero would re-run the init (re-enabling the clock,
re-writing the baud, re-clearing the RX ring). `0x08007AEC` is such a later call, for channel 1 only.
**verified** (instruction, uninitialised register) / **inference** (consequence on re-entry)

---

## 5. GPIO: what `sub_8006F58`, `sub_8006EA4`, `sub_8006ECA` do to the pins

Channel 2's branch performs, in this order: **verified** (arguments and order)

| address | call | effect |
|---|---|---|
| `0x08007020` | `sub_8006C94(0x27, 5)` | NVIC IRQ **39** (USART3) enabled, priority 5 |
| `0x0800702a` | `sub_80047D2(1, 8)` | reset/clock helper on APB2EN bit 3 — GPIOB |
| `0x08007034` | `sub_8006ECA(1, 8, 1)` | `APB2EN |= 0x08` → **GPIOB clock on** |
| `0x08007048` | `sub_8006EA4(0x40010C00, 0x0A, 0)` | **PB10** (USART3_TX) mode byte `0x18` |
| `0x08007052` | `sub_8006EA4(0x40010C00, 0x0B, 1)` | **PB11** (USART3_RX) mode byte `0x04` |
| `0x08007056` | `sub_80049B4(1, 1)` | `APB2EN |= 0x01` (the alternate-function I/O block) |
| `0x08007064` | `sub_8004984(0x40000, 1)` | `APB1EN |= 0x40000` → **USART3 clock on** |

Channel 1 does the mirror-image set on `GPIOA` (PA2 = arg 0, PA3 = arg 1, `APB2EN |= 0x04`),
`APB1EN |= 0x20000`. **verified** Same two mode bytes, same TX-first/RX-second order, so whatever
`0x18` and `0x04` encode, **USART3's pins are treated identically to USART2's**. **verified** (pattern)

`sub_8006EA4(gpio, pin, arg)` builds a three-field descriptor `{pins = 1<<pin, kind = 2, mode}` where
`mode = 0x18` when `arg == 0` and `0x04` when `arg != 0`, and calls `sub_8004268`, which does a
per-pin 4-bit field replacement in `GPIOx+0x00` (and, for mode bytes `0x28`/`0x48`, writes the pin
mask to `GPIOx+0x14` instead of `GPIOx+0x10`). The nibble actually placed for the two bytes above is
`0x8` and `0x4`, with `0x18` additionally carrying an extension bit that ORs in the descriptor's
`kind` field. **The AT32F415 encoding of these mode bytes is not in the image, and this pass does not
claim it: `unknown`.** What is claimed: both USARTs' TX pins get `0x18`, both RX pins get `0x04`, and
the pins are claimed (pull/mode written) before the UART is enabled.

`sub_8006F58(2)` is the teardown, guarded on `byte_2000054F`: **verified**

```
08006f8c  LDRB R0,[R5,#byte_2000054F] / CBZ -> return
08006f92  ADD.W R0,R4,#0x400          ; 0x40004400+0x400 = 0x40004800 = USART3
08006f96  BL  sub_8005050             ; APB1RST: assert 0x40000, then release  <- UART reset
08006f9a  ADD.W R4,R4,#0xC800         ; 0x40010C00 = GPIOB
08006fa2  BL  sub_8006E10(GPIOB, 10)  ; pin bit mask write, PB10
08006faa  BL  sub_8006E10(GPIOB, 11)  ; pin bit mask write, PB11
08006fb0  STRB R0,[R5,#byte_2000054F] ; flag cleared
```

`sub_8006ECA` is a two-form wrapper: non-zero first argument → `sub_80049B4` (APB2EN set/clear),
zero → `sub_800496C` (AHBEN set/clear). It touches **clocks**, not pins. **verified**
`sub_8006F58(2)` is called once, at `0x08006750`, from the feature-flag init — which runs *before* the
boot bring-up at `0x080067CE`, so it returns immediately (flag still 0). It is a teardown that is never
reached for an already-up channel 2 in the boot path. **verified**

---

## 6. Verdict

**(a) Operational with a valid baud.** Stated precisely, because "operational" is doing work here:

- Configured: `UE`, `TE`, `RE`, `RXNEIE`, 8N1, no flow control, BRR from 115200. **verified**
- Clocked: `APB1EN |= 0x40000` before any register write. **verified**
- Wired to the interrupt controller: NVIC IRQ 39, priority 5, vector `0x08004EF9`. **verified**
- Pins claimed: PB10/PB11, same mode bytes as USART2's PA2/PA3. **verified** (calls) / **unknown**
  (electrical mode encoding)
- Driven: RX → ISR → ring → callback → parser; TX → polled put from a timer-installed callback (§7).
  **verified** (call graph) / **unknown** (whether bytes appear on the pin — not offline testable)

Two consequences for the campaign:

1. Pass 6's tidy explanation — "the descriptor dispatcher is reachable only from a UART, therefore the
   UART is dead, therefore the branch is dormant SDK code" — **is no longer available.** The branch is
   live; why a `0x55 0x56` command parser and a descriptor dispatcher exist on a working second serial
   port is once again **open** (pass 2's XQ-05 readings (a)/(b)/(c) all survive).
2. The two ports are not symmetric. USART2, the pen link, runs at **19200**. USART3, the command port,
   runs at **115200** — six times the line rate, chosen by the vendor template and never overridden.
   Whatever the second port is for, it was given headroom the digitizer port was not. **verified**
   (both values) / **inference** (that the asymmetry is deliberate)

---

## 7. Other consumers of `0x20000010` and `0x40004800`

**`uint 0x20000010`** — the address appears nowhere in the listing as a named datum; every access is
through a computed pointer. Exhaustive list of paths that touch it: **verified**

| path | access |
|---|---|
| `sub_8007000` ch2 branch (`0x0800706E` → `0x08007074`) | passes it to `sub_8004FAC`, which reads `+0`, `+4`, `+6`, `+8`, `+0xA`, `+0xC` |
| `sub_8006B28(2, value)` (`0x08006B30` `ADD R0,#0x10`) | the only writer — **never called with 2** |
| everything else | — |

No host command, no parser and no recovery path writes channel 2's baud. **verified**

Adjacent-address trap: `0x20000020` looks like "channel 2 cfg + 0x10" and is **not**. It is a separate
object (a soft-timer word and a pointer pair) used by `sub_8007A7C`, `sub_8007A9C` and `sub_8007714`.
Do not fold it into the UART map. **verified**

**`0x40004800`** (USART3) — five distinct sites: **verified**

| site | reader |
|---|---|
| `0x08004EF8` | IRQ 39 handler: tests `STS` bit 5, drains `DT`, pushes into ring `0x200012C0` (idx `0x20000551`), calls the registered callback at `0x20000558` |
| `0x08006F92` | `sub_8006F58(2)` teardown (§5) |
| `0x0800706A` | `sub_8007000` ch2 bring-up (`ADD R6,#0x400`) |
| `0x08005058` | `sub_8005050` base dispatcher: `0x40004800` → APB1RST bit `0x40000`, assert then release |
| `0x08004F30`, `0x08004F7E`, `0x08005048`, `0x080050E0` | generic register helpers reached with the base as an argument: `CR1` bit set, `CR1` bit 13 (`UE`), `DT` read, `DT` write |

Software layer above that, all confirmed by call sites: **verified**

- RX callback `sub_80098A6` (registered at boot by `sub_8006B08` at `0x080067C2`) → `sub_8009BC4`, the
  `0x55 0x56` frame parser. It reads bytes via `sub_8006FE8`/`sub_8006FD4`, and resets the ring with
  `sub_8007108(2)` on a `0xFF` byte.
- TX: `sub_80098D4` → `sub_80071A8(2, 0x20001590, len)` → polled `TXE` then `DT` write
  (`sub_800715C` → `sub_80050E0`, which is `STRH R1,[R0,#4]`). `sub_80071A8` refuses when
  `byte_2000054F` is zero — i.e. TX is gated on the same "channel up" flag. `sub_80098D4`'s only
  caller is `sub_8007A7C` at `0x08007B60`.
- `sub_8007A7C` is installed as an RTX timer callback by `sub_80082F8`
  (`LDR R0,=(sub_8007A7C+1)` → `sub_80091EC`). So USART3 transmission is **periodically serviced, not
  event-driven**: the main-loop/timer path is what puts bytes on channel 2. **verified** (installation
  and call) / **unknown** (the timer's period and one-shot/periodic type — the attribute block at
  `0x0800A75C` is all zeros and `sub_80091EC`'s argument roles are not pinned down here)
- Buffers: RX ring `0x200012C0` (256 B, cleared by `sub_8007108(2)`), TX staging `0x20001590`,
  TX fallback buffer `0x200013C0`. All `.bss`. **verified**

---

## 8. Grade table

| Claim | Grade |
|---|---|
| `0x20000000..0x20000487` is a compressed `.data` image decoded at boot; `0x488` bytes, blob `0x0800A830`-`0x0800AB00` | verified |
| `0x20000488..0x200046BF` is `.bss`, zero-filled by `0x0800A4C0`; descriptor B's `src` is unused | verified |
| `0x20000010` = `0x0001C200` = 115200 at load time | verified |
| Both channel structs are identical templates; `+0xA` = `TE|RE` | verified |
| `sub_8004FAC` receives `cfg = 0x20000010` for base `0x40004800` | verified |
| Baud divisor is non-zero, so the BRR arithmetic is defined | verified |
| BRR = `0x0138` (PCLK1 36 MHz) / `0x0271` (72 MHz); effective 115 200 ± 0.16 % | inference (clock from pass 5) |
| `sub_8007000(2)` runs unconditionally at boot, `0x080067CE`, before channel 1 | verified |
| Only four `sub_8007000` call sites; the other three pass `R0 = 1` | verified |
| NVIC IRQ 39 enabled at priority 5; vector `0x08004EF9` | verified |
| GPIOB pins 10/11 claimed with the same mode bytes as PA2/PA3 | verified |
| AT32F415 encoding of mode bytes `0x18` / `0x04` | unknown |
| `sub_8006F58(2)` resets USART3 and releases both pins; never reached in the boot path | verified |
| Channel 2's baud is never written after load | verified |
| USART3 is periodically transmitted on by `sub_8007A7C` via `sub_80098D4` | verified (call graph), unknown (timer cadence) |
| Bytes actually leave PB10 | unknown — not testable offline |

What would change the verdict: nothing in the image — the software path is complete and unconditional.
A device cycle observing PB10 would move `unknown` to `device:`, and one capture of channel-2 traffic
would settle what the command port is for.

---

## What this does not grant

No device operation and no firmware modification was performed or is authorised by this record. Every
result here is static, offline analysis of `XA-f6e8eb565043`; nothing was flashed, written, clocked or
probed, and no traffic on USART3 was observed on hardware even though this record argues such traffic
should exist. Nothing here grants a device write, a firmware patch, or an artifact intake.
