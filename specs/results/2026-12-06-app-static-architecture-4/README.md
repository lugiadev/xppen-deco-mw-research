---
id: XPD-RES-2026-12-06-app-static-architecture-4
kind: research
title: "IT850B application, pass 4: EXINT delivery chain resolved, the main loop is a flag wait not a queue, the complete flag-producer map, and a never-set bit that makes the report hook unreachable"
scope: [firmware, report-rate, transport, latency]
lifecycle: active
reviewed: 2026-12-06
date: 2026-12-06
baseline: XA-f6e8eb565043
evidence:
  - "static: artifacts/manifests/XA-533566435270-deco-mw-app-callgraph.md"
  - "static: artifacts/manifests/XA-366727b52228-deco-mw-app-facts.md"
  - "static: specs/results/2026-12-06-app-static-architecture-3/README.md"
  - "device: artifacts/manifests/XA-b9089ba167c4-deco-mw-identity.md"
---

Grades: **verified** (read from disassembly, arithmetic closed), **inference**, **unknown**.
Every correction of an earlier pass is stated as a correction, at the place the earlier pass got it
wrong.

---

## 0. Three corrections, two of them mine from pass 3

**Correction 1 — `off_20001588` *is* written.** Pass 3 said it was never written anywhere in the
image and that the interrupt→report linkage therefore could not be closed. Wrong. It is written at
`0x08006E26`:

```
sub_8006E20:                       ; first-wins registrar
  LDR  R2,=off_20001588
  LDR  R1,[R2]                     ; current
  CBNZ R1, .done                   ; already set → do not overwrite
  STR  R0,[R2]                     ; else install R0
.done:
  CLZ  R0,R1 ; LSRS R0,R0,#5       ; return 1 if it was free, 0 if occupied
```

The reason the grep missed it is that the write is `STR R0,[R2]` through a register, and the symbol
only appears on the `LDR`. Searching for the *symbol* found the loads and I read the loads as the whole
story. **The instrument was the problem, not the data.**

**Correction 2 — the main loop is a thread-flags wait, not a message queue.** Pass 3 called
`sub_800863C` a queue get and `CMP R0,#8` a message-type check. Both wrong:

```
sub_80084DC:                       ; the wait
  MOV  R2,R1                       ; timeout
  CBZ  R0, .useDefault
  ...
  BL   sub_800857C                 ; osThreadFlagsWait → R0 = flags
  MOV  R1,R0                       ; ← flags preserved in R1
  CMP  R0,#0
  BLE  .fail                       ; error path
  MOVS R0,#8                       ; ← status 8 on success
  POP  {R7,PC}
```

And `sub_800863C` does `STM R4!,{R0-R2}` — it stores **{status = 8, flags, timeout}**. So in the main
loop `[SP+4]` is a *status* and `[SP+8]` (`R5`) is the **RTX thread-flags word**. The eight in
`CMP R0,#8` was never a message type; it is `osOK`-shaped success.

Consequence: everything pass 3 said about "messages of other types are discarded" is wrong in
mechanism and right in effect — see §2.

**Correction 3 — three timers, not two.** `sub_8006570` creates a third (`off_800A7B0` → callback
`sub_80095B0`) and `sub_8006594` starts it at **10 ms**. Total: `sub_80095B0` @10 ms, `sub_8009750`
@100 ms, `loc_800985C` @10 ms.

---

## 1. The EXINT delivery chain — closed

```
IRQ40 sub_8003E8C / IRQ23 sub_8003FDC
  └─ per-flag: test via sub_8004080 → clear via sub_8004074
     └─ fn = *off_20001588            ; installed by sub_8006E20
        └─ sub_8006BE4(0, id)         ; the registered dispatcher
           └─ table[id]  at 0x200015E4..0x2000160C
              └─ BX R2                ; tail call, no return handling
```

`sub_8006BE4` is a plain 11-slot dispatch with **fallback chains**: ids 4 and 8 each try two slots
before giving up (`dword_200015EC` then `dword_200015F4` for id 8; `off_200015E4` then
`dword_20001604` for id 4). Slots held: ids **3, 4, 5, 6, 7, 8, 9, 15**.

**Registration site — `sub_8006C5C`.** It walks a descriptor table at `0x0800A64C`, stride `0x14`,
**11 entries**, configuring each EXINT line and then registering `sub_8006BE4`:

| idx | port | event id | pin | flag byte `+0xD` |
|---|---|---|---|---|
| 0 | GPIOA `0x40010800` | 4 | 4 | 2 |
| 1 | GPIOB `0x40010C00` | 15 | 8 | 2 |
| 2 | GPIOA | 8 | 4 | 2 |
| 3 | GPIOB | 9 | 8 | 1 |
| 4 | GPIOB | 8 | 8 | 1 |
| 5 | GPIOB | 7 | 8 | 1 |
| 6 | GPIOB | 6 | 8 | 1 |
| 7 | GPIOB | 5 | 8 | 1 |
| 8 | GPIOB | 4 | 8 | 1 |
| 9 | GPIOB | 3 | 8 | 1 |
| 10 | GPIOA | 15 | 4 | 1 |

**Two physical pins carry every external event in this device: PA4 and PB8.** Eleven registrations
exist because a (pin, edge/mode) pair is a distinct event id, not because there are eleven lines.
PA4 carries ids 4, 8, 15; PB8 carries 3, 4, 5, 6, 7, 8, 9, 15.

**Still unknown:** the table at `0x200015E4` is `.bss` — I scanned the whole image for a run of ≤11
contiguous code pointers and the only hits were the vector table. So the per-id handlers are installed
at runtime by code that writes through a computed base, and **I did not locate the installer.**
What is established is the chain up to `table[id]`; what is not is which function each id reaches.
That is the one remaining hole in priority 1 and it is stated, not papered.

---

## 2. Every producer of the main-loop flag word — priority 3 answered

`sub_80078F8(bit)` is the **only** setter. Proof: it forwards to `sub_800767C`, which `B.W`s into
`sub_80084C0`, and `sub_80084C0` has **exactly one caller**. `sub_80078F8`'s own address is never
stored as a function pointer, so there is no indirect dispatch to it either.

All 21 call sites, with the enclosing function and the bit:

| Producer | Sites | Bits |
|---|---|---|
| main loop itself (`0x080065B8`, `0x08006608`) | 2 | `0x20` |
| `sub_8007550` (USB device-state poller) | 1 | `0x20` |
| `sub_8007680` (USB bus-event handler) | 2 | `0x2`, `0x80` |
| `sub_80076A0` | 1 | `0x40000000` |
| `sub_8007A7C` | 1 | `0x10000000` |
| `sub_80086BC` | 1 | `0x800` |
| `sub_8008754` | 1 | `0x20000000` |
| `sub_8008834` (USB descriptor dispatcher) | 1 | `0x10000` |
| `sub_80094BC`, `sub_8009578` (timer callbacks) | 2 | `0x20` |
| `sub_8009750` (100 ms timer) | 3 | `0x10`, `0x40`, `0x40` |
| `sub_8009BC4` (USART3 `0x55 0x56` parser) | 1 | `0x10000` |
| `sub_8009FB0` | 1 | `0x400000` |
| `sub_800A164` | 2 | `0x20000` |
| `sub_800A29C` (vendor OUT-command handler) | 1 | `0x400` |

**Bits any producer can raise:** `0x2, 0x10, 0x20, 0x40, 0x80, 0x400, 0x800, 0x10000, 0x20000,
0x400000, 0x10000000, 0x20000000, 0x40000000`.

**Bits the main loop tests:** `0x10000` (b16), `0x20000` (b17), **`0x80000` (b19)**, `0x10000000`
(b28), `0x20000000` (b29), `0x400` (b10).

### The finding

**`0x80000` (bit 19) has no producer.** No `MOVS/MOV/MOVW R0,#0x80000` feeds any `sub_80078F8` site,
no `LDR R0,=0x80000` exists in the image, and there is no indirect route. The six other `#0x80000`
immediates in the image are all USB register bit-fields (`sub_80050A6`, `sub_80060E8`, `sub_800612E`,
`sub_80062C6`, `sub_8006312`) — OTG `STALL`/control bits, not thread flags.

Bit 19 is the branch that calls **`sub_8009D54`**, the driver hook `(*[unk_200001C0 + 0x14])(otg, 0x83)`.
So on the static evidence **the report-drive hook is unreachable from the main loop**.

This contradicts the device's observed behaviour — `MI_02` reports were captured on the wire. I am not
going to resolve that contradiction by assuming. Two readings survive:

- **(a)** the hook is invoked from somewhere I have not traced (a second driver-table reader, or the
  USB ISR calling the same slot through a different base);
- **(b)** the observed `MI_02` traffic was the **command-response** path (`sub_800A29C` →
  `sub_8008BF8`), not the periodic report path, and `sub_8009D54` really is dead in this build.

Reading (b) is consistent with `sub_800A29C` being reachable (it is registered at boot via
`sub_8006BC8`) while `sub_8009D54` is not. It would also mean the "12-byte vendor stream" in the P1
baseline was poll-response traffic. **That is a testable claim against the existing capture and I have
not tested it.**

### Merge, overwrite, discard — what the flag mechanism does

RTX thread flags are **sticky and OR-accumulated** per thread. Options = 0 means "wait for any", and
the wait clears exactly the bits it returns. Therefore:

| Scenario | Outcome |
|---|---|
| Two events raise the **same** bit before the loop wakes | **Merged.** One service, one report. The count is lost — there is no counter anywhere. |
| Two events raise **different** bits | Both survive; both serviced in one iteration, in the loop's fixed order. |
| An event raises a bit while the loop is already running a handler | The bit stays set and is picked up next iteration. Delayed, not lost. |
| An event raises a bit the loop **never tests** | Lost permanently. |

That last row is not hypothetical: `0x2, 0x10, 0x20, 0x40, 0x80, 0x800, 0x400000, 0x40000000` are all
raised and **none is tested by the top-level dispatcher**. They must be consumed by the subroutines
reached from the tested bits, or they are dead. Not established which.

**This is the genuine coalescing mechanism the earlier passes kept looking for, and it is not a rate
limiter — it is a counter that does not exist.** Two pen events arriving inside one loop iteration
become one report. Whether that is what produces ~211 Hz cannot be determined without the pen bit.

---

## 3. USB endpoint busy handling and silent report loss — priority 4

`sub_8009F8C` is the guard in front of every report send:

```
  LDRB R1,[byte_20000588]      ; busy flag
  CBZ  R1, .proceed            ; busy → return 0, DROP
  LDRB R0,[otg,#0x112]         ; device state
  CMP  R0,#3                   ; configured?
  BNE  .skip
  BL   sub_8006B40             ; build + queue the report
```

**A send attempted while `byte_20000588` is non-zero is dropped and reported as success (0).** That is
a verified silent-loss path, independent of the flag coalescing in §2.

Busy is set by `sub_8009DA0` (`off_20000598` callback slot) and cleared in `sub_8009E98` case 10
(`LDRB R2,=byte_20000588; MOVS R0,#0; STRB R0,[R2]`) — i.e. the driver is busy from queueing until the
transfer completes, and **only one report can be in flight per interface**.

FIFO behaviour, `sub_800652E`:

```
  R2 = (len + 3) >> 2          ; DWORD granularity
  R0 = obj[0xD0 + 4*ep]        ; FIFO window
  loop: R3 = *buf++ ; *R0 = R3 ; while (--R2)
```

Word-rounded, every word to the same address. A 12-byte report is exactly 3 words; a 10-byte report
is 3 words with 2 padding bytes. Transfer start, `sub_800624C`, sets `DIEPCTL` with `EPENA` (bit 31) +
`SETD1PID` (bit 26) and the length in the low 11 bits.

Endpoint completion callbacks are registered through `sub_8006B28(ch, fn)` into `0x20000000` (ch 1) and
`0x20000000 + 0x10` (ch 2) — **two callback slots for four endpoints**, so the two IN endpoints of a
channel share a completion handler.

**On the "non-blocking ≠ unlimited throughput" point:** correct and now evidenced. Each interface has a
single in-flight slot plus a busy flag that drops. Throughput per interface is therefore
`1 / (queue→complete latency)`, and the drop is silent. Nothing here meters the rate; it truncates it.

---

## 4. UART subsystem — priority 2, partially reconstructed

| Item | Value | Grade |
|---|---|---|
| USART2 base | `0x40004400` | verified |
| USART3 base | `0x40004800` | verified |
| USART2 RX ring | `0x200010C0`, **256 B** | verified (`sub_8007108` clears `0x100`) |
| USART3 RX ring | `0x200012C0`, **256 B** | verified |
| Flush marker | byte `0xFF` closes the current index and wraps to 0 | verified |
| Overflow | `sub_8007108` **clears and zeroes the whole ring** | verified |
| Baud divisor | `round((uartclk/16)/baud)`, computed as `(clk*1000)/16/baud` | verified (`sub_8004FAC`) |
| APB1 divider | `/2` (`CFG` bit pattern `0x400`), set in `SystemInit` | verified |
| Baud **value** | read from a runtime-initialised struct at `0x20000000` (USART2) / `+0x10` (USART3) | **unknown** |

The overflow behaviour is the one that matters: **on overflow the buffer is discarded wholesale, not
truncated and not back-pressured.** There is no drop counter. A sustained producer faster than the
consumer produces total loss of a window, not graceful degradation.

The baud rate is not statically readable — the config object is in RAM and only written at runtime.
Bounding it requires either the `.data` initialiser (not found; the object appears to be
`.bss`-like and filled by `sub_8006B28`-class calls) or a device read of the `BAUD` register. This
blocks a numeric bound on the UART ceiling and therefore on B5.

---

## 5. Clock and headroom — priority 5, partially closed

`SystemInit` (`sub_8004CCC`): HSE **12 MHz** (`0xB71B00` is the only crystal constant in the image),
APB1 `/2`, APB2 `/1`, FLASH ACR `0x12`, PLL → SYSCLK, `VTOR = 0x08000000`.

`sub_800A084` compares the runtime `SystemCoreClock` against exactly five values —
**48, 72, 96, 120, 144 MHz** — and picks a matching divider. Which tier this unit selects is **not
statically determinable**; it is written by a startup path that reads the hardware. `XQ-06` stays open.

What can be said without the number: the RTX tick is 1000 Hz, so the SysTick reload is
`core/1000` and **quantisation is 1 ms at every tier**. Headroom scales with core frequency; the
per-report work is two float multiplies (`sub_800A1B8`), a 3-word FIFO push, and a struct copy.

**The headroom question is therefore not answerable and also not currently the binding constraint** —
§3 shows the interface admits one report in flight at a time, so the ceiling is set by
queue→complete latency, not by instruction throughput, until that latency drops below the compute
time. At 211 Hz there is no plausible compute pressure.

---

## 6. Digitizer protocol — priority 6

On USART2. Parser `sub_800990C` (604 bytes), callback `sub_80098D4`.

- Short frames **≥ 9 bytes**, extended frames **≥ 13**.
- `LDRSB` on byte 0: a negative value (≥ `0x80`) marks a header.
- `0xA0` is a distinct frame type: 10-byte copy then `sub_8008C3C` over the payload (checksum).
- Everything else dispatches on `first − 0xC0` through a **58-case** jump table (`0xC0..0xF9`).
- Decoded fields land in `byte_200004F0`: pressure/secondary at `+0x0E/+0x0F`, coordinates at
  `+0x10..+0x13` (15-bit packing `[5]<<7|[6]&0x7F`), tilt at `+0x14/+0x15` clamped to `±0x3C` after
  `EOR 0x7F` centring.

**Outbound configuration — this is the cadence question.** Exactly two frames are ever written to the
digitizer: `02 B2 02 01` and `02 B2 02 02` (`0x0800995E`, `0x08009980`). Both are 4 bytes with a `0x02`
start marker and a `0x0A` length field. **Nothing re-sends them, nothing varies them, and no other
periodic traffic exists.** There is no firmware-visible sample-rate register, no mode table, and no
acknowledgement-gated re-request.

Three readings remain, and the firmware cannot separate them:

- the two frames set the mode and the digitizer then self-clocks (**externally imposed once, internally
  free-running**);
- the digitizer is free-running regardless and the frames do something else entirely;
- the rate is fixed in the digitizer and not addressable at all.

The `0x02`-marker framing suggests a command/reply protocol whose reply would be a `0xA0` frame — but
`0xA0` is handled as a data frame, not an ack. **Unknown, and it is the single most valuable unknown
left**, because it decides whether this project can ever move the ceiling without new hardware.

---

## 7. The causal chain, stated as far as evidence goes

```
digitizer → USART2 (baud unknown) → RX ISR sub_8004EC4 → ring 0x200010C0 (256 B, clear-on-overflow)
  → callback sub_80098D4 → parser sub_800990C
  → [ two hops NOT traced ] → sub_80078F8(bit) → main-thread flags
  → loop: bit test → handler → (bit 19 missing) → sub_8009D54 → driver hook
  → sub_8009F8C (busy-flag drop) → sub_8006B40 → sub_800A140 → sub_8009E3C
  → sub_80051F8 → FIFO (word-padded) → EP 0x82/0x83
```

Gaps, named: (i) the parser→flag hop, (ii) the identity of the bit the pen raises, (iii) the
`table[id]` installer at `0x200015E4`, (iv) why bit 19 is unreachable.

**No step in this chain is a rate limiter.** Every mechanism either passes events through, merges them
into a sticky bit, or drops them. There is no clock, no scheduler tick, no timer and no transport slot
setting a cadence. The only quantity that could impose ~211 Hz is the arrival rate at the RX ISR — which
is the digitizer, or the baud rate on USART2 if the digitizer is faster than the line.

**That reframes B1 and B5 as one question**: is the pen stream limited by the digitizer's own cadence,
or by USART2 serialisation? A baud rate of 115200 with 9-byte frames gives 1280 frames/s; at 9600 it
gives 106 frames/s, which would be *below* the observed 211. **So the baud rate is not just a number to
fill in — it can exclude one of the two candidates outright.** That makes it the highest-value single
measurement remaining, and it is cheap.

---

## 8. Hypotheses and their state

| Candidate | State after pass 4 |
|---|---|
| Firmware timer at the measured period | **Refuted** (fourth confirmation) |
| RTX tick quantisation | **Refuted** — 1 ms, shortest delay 50 ms |
| USB transport pacing as caller-side limit | **Refuted** — emit path never waits on a token |
| Consumer coalescing as a rate limiter | **Refuted as a limiter, confirmed as a counter-less merge** (§2) |
| Silent drop on busy | **Confirmed as a mechanism** (§3); contribution to the measured rate unknown |
| Silent clear-on-overflow in the UART ring | **Confirmed as a mechanism** (§4); contribution unknown |
| Bit 19 unreachable | **New, verified statically, contradicts observation** (§2) |
| Digitizer cadence (B1) | **Standing** |
| USART2 baud ceiling (B5) | **Standing, and now decisive** — a single register read would exclude one of the two |

`XH-01` stays `testing` / `low`. It has now survived four passes, which is itself informative: the
hypothesis keeps being survivable because the measurement lives outside the image I can read.

---

## What this does not grant

No device operation, no write, no protection change, no hardware modification. Everything above is
derived from a preserved artifact. `XD-06`/`XD-07` remain `active` with `grants: []`; all four sensitive
gate classes are ungranted. The stock archive is unmodified and
`bun run scripts/acq/verifyStock.ts` reports `archive intact — 0 findings`.
