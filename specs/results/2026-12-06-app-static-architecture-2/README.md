---
id: XPD-RES-2026-12-06-app-static-architecture-2
kind: research
title: "IT850B application, pass 2: USB OTG FS register map, USART2/USART3 topology, 12 MHz HSE clock tree, pen float transform — and one large open question"
scope: [firmware, report-rate, firmware-acquisition]
lifecycle: active
reviewed: 2026-12-06
date: 2026-12-06
baseline: XA-f6e8eb565043
evidence:
  - "static: artifacts/manifests/XA-366727b52228-deco-mw-app-facts.md"
  - "static: artifacts/manifests/XA-533566435270-deco-mw-app-callgraph.md"
  - "static: artifacts/manifests/XA-f6e8eb565043-deco-mw-main-flash-second.md"
  - "static: specs/results/2026-12-06-app-static-architecture/README.md"
---

# Application static architecture, pass 2 — the transport, the clock, the pen path

**Record:** XPD-RES-2026-12-06-app-static-architecture-2
**Subject:** `XA-f6e8eb565043` (dump 2), application region `0x08003800..0x0800AB07`
**Method:** IDA Pro 9.1 headless, raw ARM Thumb at base `0x08000000`; `scripts/fw/idaAnalyze.py`,
`scripts/fw/callGraph.ts`, `scripts/fw/appFacts.ts`. Working copies under `.scratch/fw/work/`.
Archive untouched.
**Date:** 2026-12-06

Every claim below carries its grade: **verified** (read directly from disassembly, arithmetic
closed), **inference** (follows from verified facts but not observed end-to-end), **unknown**.
Nothing here is graded on plausibility.

---

## 0. Two conclusions overturned, including one of mine

Pass 1 recorded "no USB peripheral is programmed anywhere; `0x50000000` is unidentified." That was
wrong, and it was wrong because the search was wrong: the pass-1 scan looked for the literal
`0x50000000` in `LDR =…` instruction form, found nothing, and concluded absence. The value is built
with `MOV.W R1,#0x50000000` followed by `ORR.W` — an instruction form the scan did not cover.

The second was the belief that `0x40004400` / `0x40004800` were USB endpoint completion handlers.
They are **USART2 and USART3 receive interrupts**.

Both are recorded at source because the pass-1 dossier still says otherwise and a later reader will
otherwise inherit the error.

---

## 1. The USB peripheral, register-level — **verified**

`0x50000000` is the OTG FS controller. The identification does not rest on the base address alone;
it rests on the *offsets the firmware itself builds*, in `sub_800646A` (`0x0800646A`):

| Object field | Value stored | OTG FS meaning |
|---|---|---|
| `+0x0C` | `0x50000000` | core registers |
| `+0x10` | `0x50000800` | device global block (`DCFG`/`DCTL`/`DSTS`) |
| `+0x14` | `0x50000400` | host block |
| `+0xCC` | `0x50000440` | host channel area |
| `+0x18 + 4n`, n=0..3 | `0x50000900 + 0x20n` | **IN endpoint registers** |
| `+0x54 + 4n`, n=0..3 | `0x50000B00 + 0x20n` | **OUT endpoint registers** |
| `+0x90 + 4n`, n=0..7 | `0x50000500 + 0x20n` | endpoint/FIFO sizing block |
| `+0xD0 + 4n`, n=0..7 | `0x50001000 + 0x1000n` | **FIFO access windows** |
| `+0x10C` | `0x50000E00` | — |

The `0x900 / 0xB00 / 0x20-stride` triple is the STM32-family OTG FS device register layout, and the
AT32F415 is that family. **The 0x20 stride is the giveaway**: OTG IN/OUT endpoint register blocks are
exactly `0x20` apart, and nothing else in the peripheral map is.

**The transmit routine is `sub_800624C`** (`0x0800624C`, 264 bytes). It sets `DIEPCTL` with
`0x84000000` (`EPENA` = bit 31, `SETD1PID` = bit 26) and `0x10000000` (`SD0PID` = bit 28) — the
precise bit pattern the ST OTG device middleware writes to start an IN transfer, with the low 11
bits carrying the transfer length. There is no other plausible reading of this constant.

**The FIFO push is `sub_800652E`** (`0x0800652E`):

```
R2 = (len + 3) >> 2          ; word count — the buffer is DWORD-granular
R0 = obj[0xD0 + 4*ep]        ; FIFO window for this endpoint
loop: R3 = *buf++ ; *R0 = R3 ; while (--R2)
```

Every word is written to the **same address** — a FIFO pop port. **Consequence: transfers are
rounded up to 4 bytes and the final word's trailing bytes are pushed whether or not they are data.**
For a 10-byte report that is 3 words, of which the last 2 bytes are padding; for a 12-byte report it
is exactly 3 words with no padding. This is not a bottleneck but it is a correctness constraint on
anyone reasoning about packet boundaries.

**The interrupt is IRQ 67** — `sub_80052A4` (`0x080052A4`, 1140 bytes), reached through vector slot
83 (`0x080050E9`). It walks endpoints, reads status, and calls `sub_800624C` for IN transfers and
`sub_80063C4` as a per-endpoint callback. OTG_FS is IRQ 67 on this family. **verified**

**Descriptor construction is `sub_8008834`** (`0x08008834`, 652 bytes) — a `bmRequestType`/`bRequest`
dispatcher. Case 1 emits the **device descriptor** with VID:PID bytes `BD 28 36 09` = **`0x28BD:0x0936`**,
matching `XHW-01` exactly. Case 3 emits the manufacturer string `Deco MW`. The reply buffer is
`byte_200004AC`.

---

## 2. The transport topology — **one large unknown opened here**

This is the honest centre of the pass, and it is a problem, not a result.

- The USB standard-request handler `sub_8008834` has **exactly one caller**: `0x08009D24`, inside
  `sub_8009BC4`. **verified**
- `sub_8009BC4` is the parser for `0x55 0x56`-framed packets (`[0]==0x55`, `[1]==0x56` when length is
  2, command byte at `[2]`, length at `[3]`, checksum at the tail). **verified**
- Its input arrives from `sub_80098A6` — the **USART3 receive callback**. Its only caller is that
  callback. **verified**
- Its responses leave through `sub_8009D44` → `sub_80087BC` into the ring at `unk_200003CC`, and that
  ring is drained by `sub_80098D4` onto **USART3 channel 2**. **verified**
- Separately, `sub_800990C` parses the **pen** protocol arriving on **USART2 channel 1**. **verified**

So the XP-Pen command layer — GetDescriptor included — is fully wired to **USART3**, and the pen
stream is wired to **USART2**, while a complete register-level OTG device stack also exists and
enumerates as `28BD:0936`.

**Three readings survive, and the evidence does not currently separate them:**

| Reading | What it predicts | Status |
|---|---|---|
| (a) The PC link is USB; USART3 is a second host-side port or an internal bridge, and the shared handler is reached because the two transports were unified in source | one of the two paths is dead code in this build | **unknown** |
| (b) The MCU is the digitizer/touch controller; a bridge chip terminates USB and speaks this command layer to it over USART3, while the OTG block drives the pen interface | the OTG stack serves a non-PC endpoint | **unknown** |
| (c) The OTG block *is* the PC link and the USART3 route is a service/debug port using the same handler | both live | **unknown** |

**This matters more than any report-rate constant.** It determines which transport the ~211 Hz
measurement was actually taken over. `XQ-05` is opened for it.

What can be said without resolving it: **the command layer is transport-agnostic.** `sub_8008834`,
`sub_8009D44`, `sub_80087BC` and the descriptor builders take an object handle and do not touch
hardware addresses. That is good design and it is why the ambiguity exists.

---

## 3. Interrupt and peripheral topology — **verified unless noted**

| IRQ | Handler | Peripheral | Evidence |
|---|---|---|---|
| 38 | `snip 0x08004EC4` | USART2 RX → ring `0x200010C0` (256 B) | literal `0x40004400` |
| 39 | `0x08004EF8` | USART3 RX → ring `0x200012C0` (256 B) | literal `0x40004800` |
| 40 | `0x08003E8C` | EXINT line, posts msg id 15 | EXINT regs |
| 23 | `0x08003FDC` | EXINT line, posts msg id 9 | EXINT regs |
| 67 | `0x080052A4` | **USB OTG FS** | register offsets, §1 |

GPIO: `0x40010800` = GPIOA, `0x40010C00` = GPIOB. EXINT configuration via `sub_8006E78`/`sub_8006EDA`.

**Confirmed absent as programmed peripherals:** TMR1–5, ADC1/2, SPI1–3, I2C1–3, DMA1/2. No reload
register is written for any timer. **There is no hardware timer pacing anything in this application.**

UARTs: USART1 `0x40013800`, USART2 `0x40004400`, USART3 `0x40004800`, UART4 `0x40004C00`,
UART5 `0x40005000`. `sub_8004FAC` computes a baud divisor (`×1000` then `÷16`), and `sub_8005048`
reads one byte. Channel abstraction: `sub_8006FD4(ch)` returns the buffer, `sub_8006FE8(ch)` the
count, `sub_8007108(ch)` clears + zeroes it.

---

## 4. The digitizer protocol — **verified structure, unknown semantics**

`sub_800990C` (604 bytes) is the pen-frame parser on USART2. Structure:

- Frame lengths accepted: **≥9** for the short form, **≥13** for the extended form.
- Discriminator: `LDRSB` on byte 0 — a negative value (≥0x80) marks a header byte.
- `0xA0` is handled specially: copy 10 bytes, then `sub_8008C3C` over the payload — a checksum.
- All other packets dispatch on `firstByte − 0xC0`, a **58-case** jump table (`0xC0..0xF9`).
- The firmware **transmits** `02 B2 02 01` and `02 B2 02 02` to the digitizer
  (`0x0800995E`, `0x08009980`) — a two-byte-opcode command with a start marker `0x02` and length `0x0A`.

Decoded frame fields written into `byte_200004F0` (offsets are object-relative):

| Field | Source | Reading |
|---|---|---|
| `+0x0E / +0x0F` | `[9]>>2`, `[2]>>6` | pressure or secondary coordinate |
| `+0x10 / +0x11` | `[4]>>6`, `[3]` | coordinate pair |
| `+0x12 / +0x13` | `[5]<<7|[6]&0x7F` | 15-bit absolute coordinate |
| `+0x14 / +0x15` | `[7]`, `[8]` | tilt, clamped to `±0x3C` with the `0x7F` centre offset removed |

The `±0x3C` (±60) clamp and the `EOR 0x7F` centring are the standard tilt encoding: raw byte
offset from 0x7F, clamped to ±60 degrees. **inference** — the arithmetic is verified, the unit
name is conventional.

**One report per frame is NOT established.** The parser writes a shared struct; nothing in the
parser itself emits a packet. Emission is downstream and the link is not traced. **unknown**

---

## 5. The pen coordinate transform — **verified**

`sub_800A1B8` (`0x0800A1B8`, 214 bytes) is a **floating-point** routine — the only one found, and it
confirms Cortex-M4F use. It reads a 16-bit X from `[R11]` and a 16-bit Y from `[R10]`, and applies:

```
X' = (0x3692 - X) · k1       0x3692 = 13970
Y' = (0x5750 - Y) · k2       0x5750 = 22352
```

with constants `0x3FE40000` (1.78125f), `0x3FF9B645` (≈1.9498f) and `0xA1CAC083` (≈ −1.5e−8f as a
sign/magnitude pair with `0x3FF9B645`). Three branches select which axes get the float path
(0 = both, 2 = X only, 3 = Y only, 4 = neither), then it writes back the top two bytes of each result.

**This is a per-sample float transform on the hot path.** At 1 kHz it is nothing; on a per-report
basis it is two multiplies. Its existence means the pipeline is not a pure memcpy — the coordinate
pair is rescaled and mirrored before it leaves. **inference on the purpose; verified on the arithmetic.**

---

## 6. Clock tree — **partly verified, one number genuinely unknown**

`sub_8004CCC` is `SystemInit`. CRM (`0x40021000`) sequence, verified step by step:

1. Enable HSION, clear PLL/clock-source fields (`CFG &= 0xE8FF000C`, `CFG &= 0x1700FFFF`).
2. Clear all clock interrupt flags (`CLKINT = 0x9F0000`).
3. **Enable HSE and wait for ready**, bounded to `0x3000` poll iterations.
4. If HSE ready: FLASH ACR (`0x40022000`) `= 0x12`; APB2 divider cleared (`~0x3800`); APB1 divider
   cleared and set to `0x400` (**SYSCLK/2**); PLL source and multiplier set via `CFG |= 0x110000`
   under a `0x1FC0FFFF` mask; PLL enabled, ready polled.
5. Switch SYSCLK to PLL (`CFG = (CFG & ~3) | 2`), poll `(CFG & 0xC) == 8`.
6. `VTOR = 0x08000000`.

**HSE is 12 MHz** — `0xB71B00` = 12,000,000 is passed to the delay routine, and it is the only
crystal constant in the image. **verified**

**`SystemCoreClock` is computed at runtime into `dword_200001BC` and cannot be read statically.**
What *can* be established is the set of values the firmware accepts: `sub_800A084` compares that word
against exactly five constants —

| Literal | Value | Plausible part tier |
|---|---|---|
| `0x2DC6C00` | 48,000,000 | AT32F415 entry |
| `0x44AA200` | 72,000,000 | |
| `0x5B8D800` | 96,000,000 | |
| `0x7270E00` | 120,000,000 | |
| `0x8954400` | 144,000,000 | |

and selects a matching divider. **The actual selected tier is unknown** and is not inferable from
the image. It is the correct target for a future device cycle (`XQ-06`), and it is required before any
SysTick reload can be turned into a wall-clock number.

The consequence for the report rate: **the SysTick reload is `SystemCoreClock/1000`, so the tick's
quantisation is exactly 1 ms regardless of tier** — only the absolute headroom changes.

---

## 7. RTOS — **verified**

Keil **RTX5 `V5.5.3`** (`0x0800A804`). Config block at `0x0800A4D0`:

| Offset | Value | Meaning |
|---|---|---|
| `0x0800A4D4` | `0x3E8` | **tick = 1000 Hz** |
| `0x0800A4D8` | `5` | round-robin slice |
| `0x0800A524` | `0x200` | main-thread stack = 512 B |
| `0x0800A528` | `dword_800A75C` | thread list head |
| `0x0800A530/534` | `sub_8008430+1`, `sub_8008410+1` | idle / timer thread bodies |

Timer definitions at `0x0800A7B0`–`0x0800A7C4`: callback + argument pairs for `sub_80095B0`
(the 10 ms shortcut scan), `sub_8009750`, `loc_800985C`.

**RTX memory pools** are statically laid out at `0x20003630` (0x44) and `0x200036B8` (0x800) — the
thread/queue pool. **verified as addresses; object counts not enumerated.**

**Thread inventory: NOT established.** The call-graph pass found only RTX's own internal thread
creator (`sub_8008410` installing `sub_8008450`, the timeout daemon). The application's threads are
created before `osKernelStart` and the creation path was not resolved in this pass. This is a real
hole, and pass 1 flagged it as "possibly incomplete due to indirect calls" — the graph now shows the
indirect calls are `BLX R1/R2/R3` through struct fields, i.e. callback tables, which the resolver
cannot follow statically. **unknown**

---

## 8. Bottleneck taxonomy

Ordered by how much of the observed ceiling each could plausibly own, with the evidence for and
against. This is the section that answers the actual question.

**B1 — The digitizer's own event rate. Highest prior, least evidence against.**
Nothing in the firmware asks the digitizer to sample faster. The only periodic stimulus is a **10 ms**
`osTimer`. The USART2 command set (`02 B2 02 01`) is the only outbound configuration, and its
semantics are unknown. If the panel controller emits on its own schedule, no firmware change moves
the ceiling. **Cannot be tested offline.** Needs either the digitizer's datasheet or a device cycle
that changes the commanded rate.

**B2 — USB FS frame pacing, 1 ms. Verified mechanically, unquantified in effect.**
USB Full Speed delivers one transaction opportunity per endpoint per 1 ms frame, and `bInterval`
governs how many frames a host waits between polls. The host was measured offering ~1 ms. The device
answered ~211 Hz. At 1 ms pacing the *transport* ceiling is 1000 reports/s, not 211 — so **frame
pacing alone cannot explain the ceiling** unless the endpoint is not the one being measured or
`bInterval` is not 1. **This is the strongest available refutation of a transport-bound floor.**

**B3 — FIFO/DWORD granularity. Real, small.**
`sub_800652E` rounds to words and pushes a padded final word. Cost is at most 3 words per report.
At 1000 reports/s that is 3000 word writes/s — trivial for a 48 MHz+ core. **Cannot be the ceiling.**

**B4 — The float transform. Real, small, but it is per-report work.**
`sub_800A1B8` does two multiplies plus range branching per coordinate pair. On an M4F with hardware
FPU these are single-cycle-class instructions. **Cannot be the ceiling** at 211 Hz; could matter at
several kHz.

**B5 — The 256-byte UART ring buffers and the 0xFF flush protocol. Structural, unquantified.**
The receive rings are 256 bytes and the byte callback flushes on `0xFF`. A **9-byte minimum frame**
means a full ring holds 28 frames. If the ring drains slower than the digitizer fills it, the
overflow behaviour is `sub_8007108` clearing the buffer — **silent data loss, not backpressure.**
This is the one candidate that can produce a *hard* ceiling without any timer: a producer/consumer
imbalance resolved by dropping. **Verified mechanism; rate unknown. This is the highest-value target
left.** It is testable offline only if the drain path's timing can be bounded.

**B6 — RTX tick quantisation. Verified, bounded at 1 ms.**
A 1 kHz tick means any `osDelay`-based pacing is a whole millisecond. The shortest `osDelay` in the
application is **50 ms**, so no delay-based path contributes to a ~4.74 ms period. **Refuted as a
cause of the measured figure**; it would only impose integer-ms granularity on a mechanism that
already has one.

**B7 — Interrupt-driven coalescing. Plausible, untraced.**
EXINT posts message IDs into a queue; a thread blocks on `osMessageQueueGet` with an infinite timeout.
If the consumer thread's priority is below the USB ISR's, or if it drains in batches, multiple
digitizer events could collapse into one report. **Unknown, and the most likely explanation that is
consistent with every verified fact so far.**

**Refuted outright:** a firmware timer at ~4.74 ms; a hardware timer of any kind; a 211 Hz constant;
DMA (no DMA is programmed); SPI or I2C digitizer interface.

---

## 9. XH-01, restated at real strength

The hypothesis as originally written predicted a **report-interval constant** in a delay, an
`osTimer`, or a hardware-timer reload. **No such constant exists.** That limb is refuted at high
confidence and remains refuted.

The hypothesis as a whole is **not refuted**, and pass 2 narrows it further than pass 1 could:

> The observed ~211 Hz report rate is not set by any firmware timer. The surviving candidates are
> the digitizer's own event rate (B1), a producer/consumer imbalance in the UART receive ring
> resolved by discarding (B5), or coalescing at the queue consumer (B7).

The three candidates are not equally supported. **B5 is the only one with a verified drop-on-overflow
mechanism in the firmware.** B7 is the only one consistent with the interrupt-driven design. B1 sits
outside the firmware entirely.

`XH-01` stays `testing`, confidence **`low`** — not because the work was shallow but because the
measured phenomenon has three live explanations and the firmware alone cannot separate them.

---

## 10. Method notes — what was wrong and how it was caught

- `sed -n '/start/,/end/p'` with a non-existent end pattern silently dumps to EOF. Cost: one 7000-line
  output. Replaced with `scripts/fw/rng.ts`, an address-range tool.
- `awk` on 8-digit hex strings coerces to decimal and silently returns the wrong function for
  addresses containing `e`/`f`. It reported `0x08006302` as being inside `0x080074E0`, which is
  impossible. Replaced with `scripts/fw/at.ts`, which does numeric comparison in TypeScript.
- The listing has CRLF line endings, which broke every `$`-anchored regex. Normalised on read.
- IDA appends `; sym` comments to `BLX Rn` lines; operand parsing must strip them. Before the fix the
  indirect-call resolver resolved **0** edges. After, **12**.
- `callGraph.ts` covers **450 of the 660** rows in `funcs.tsv`. The missing 210 are vector-table
  stubs (`Reset_handler`, `SysTick_handler`, `IRQ_n_handler`) that `idaAnalyze.py` seeds but that have
  no listing body. This is expected, not a gap.

---

## What this does not grant

No device operation, no firmware write, no protection change, no hardware modification. All content
above is derived from a preserved artifact on disk. `XD-06` and `XD-07` remain `active` with
`grants: []`; every sensitive gate class remains ungranted. The stock archive at `artifacts/stock/`
is unmodified and its verifier still reports `0 findings`.
