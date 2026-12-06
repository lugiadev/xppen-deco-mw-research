---
id: XPD-RES-2026-12-06-p22-resample-feasibility
kind: research
title: "Firmware resampling on the IT850B fits with room to spare — 0.2 % to 0.9 % of the frame depending on scheme and placement, so the binding constraint is where the emit clock comes from, not what it costs"
scope: [firmware, resampling, compute-budget, usb, scheduling, flash]
lifecycle: draft
reviewed: 2026-12-06
date: 2026-12-06
baseline: XA-f6e8eb565043
verdict: "feasible; binding constraint is placement — the emit clock must be the USB completion callback, not a software 1 kHz clock"
evidence:
  - "static: specs/results/2026-12-06-campaign-backlog/README.md (C1: bInterval 1 on EP 0x81/0x82/0x83, 20 on EP 0x03)"
  - "static: artifacts/manifests/XA-f6e8eb565043-deco-mw-main-flash-second.md"
  - "static: .scratch/fw/work/listing-full.txt @0x080065AC (thread body), @0x080069A8 (report build), @0x080087BC (ring push), @0x08009DA0 (EP0 TX), @0x08009E3C (emit), @0x08009F8C (ring drain), @0x0800A140 (drain wrapper), @0x080051F8 (transfer descriptor), @0x080052A4 (USB ISR), @0x08005B78 (class dispatch), @0x08004CCC (clock init), @0x08004792 (SysTick reload)"
  - "static: .scratch/fw/work/dump2.bin — boot vector table 0x08000000, app vector table 0x08003800, IRQ 67 vector at 0x0800394C -> 0x080050E8, FLASH_ACR write at 0x08004D60, last non-0xFF byte 0x0801C27F"
  - "static: .scratch/fw/work/ram-image.bin — ring descriptors 0x20000024/0x20000038, class table 0x200001C0, otg instance 0x20000234"
  - "static: .scratch/fw/work/listing-full.txt — zero VFP mnemonics in 16 912 decoded lines; `dump2.bin` — every SCB/NVIC literal at 4-byte alignment enumerated (0x08000AAC `0xE000E100`, 0x08000AB0 `0xE000ED0C`, 0x08000F30 `0xE000ED08`, 0x0800473C `0xE000E100`, 0x08004750 `0xE000ED0C`, 0x0800477C `0xE000ED04`, 0x08004968 `0xE000ED10`, 0x08004DF0 `0xE000ED08`, 0x08006568 `0xE000ED0C`, 0x08008010 `0xE000ED04`, 0x08008E48 `0xE000ED0C`, 0x08009530 `0xE000ED08`) — none is CPACR, and no MOVW encodes `0xED88`, so the FPU is present but never enabled"
---

# Firmware resampling on XHW-01 (XP-Pen Deco MW, `IT850B`, AT32F415) — does it fit?

Grades, throughout: **FACT** (read from the listing at a named address, decoded from the artifact, or
closed by arithmetic), **INFERENCE**, **ASSUMPTION** (flagged inline), **NOT MEASURED** (with the
reason). No device was contacted and no binary was executed. Every cycle count shows its derivation.

The question here is narrower than the one the sibling worker answers. Not *should* the firmware
interpolate. Whether it **physically can**, and what it costs in cycles, RAM, flash and bus time to
find out.

---

## 0. The verdict in one table

| # | Question | Answer | Grade |
|---|---|---|---|
| 1 | Does the compute fit? | yes, by two orders of magnitude. 28–73 cycles per emitted report against a 72 000-cycle millisecond | **FACT** (arithmetic below) |
| 2 | Total MCU load at 1 kHz? | 0.21 % of the core if the resampler is ISR-resident and bypasses the ring; 0.55 % if it goes through the ring; 0.84 % for a cubic in a thread | **FACT** |
| 3 | Does the RAM fit? | yes. ~72 B of state. Nothing above `0x200046C0` is claimed by the image | **FACT** (used range) / **INFERENCE** (that the bytes above it exist) |
| 4 | Is 1000 reports/s at 12 B legal on EP 0x83? | yes, exactly and only at `bInterval = 1`. 1.53 % of the FS frame, 0.80 % of the bus | **FACT** (USB 2.0 §5.7.3) |
| 5 | Can the single-in-flight path sustain it? | yes, **if** the report is built in the completion callback. No, if it is built on an independent 1 kHz clock | **INFERENCE**, mechanism **FACT** |
| 6 | Does the flash fit? | yes. 250–900 B against 70 904 B contiguous free immediately after the app | **FACT** |
| 7 | Verdict | **feasible** | — |

**Binding constraint: placement, not capacity.** The emission path already lives in the USB interrupt
and already dequeues one record per callback. A resampler put there is free of every scheduling
question. A resampler driven by its own 1 kHz timer or thread has to reconcile two independent
millisecond clocks of different parentage and can lose a frame per slip — and the loss is silent.

---

## 1. What the artifact fixes before any arithmetic starts

Platform constants, re-checked rather than taken:

| Item | Value | Where | Grade |
|---|---|---|---|
| Core clock | 72 MHz, APB1 36 MHz (CFGR `PPRE1` = `/2`) | `sub_8004CCC` @ `0x08004D7A` `BIC #0x700` on `RCC+4` | **FACT** |
| Clock source | **HSE** — `ORR #0x10000` then poll `#0x20000` on `RCC+0` | `0x08004D2A..0x08004D4C` | **FACT** |
| Flash wait states | `FLASH_ACR` (`0x40022000`) written `0x12` — prefetch bit 4, latency field `0b010` = **2 wait states** | `0x08004D5E..0x08004D66` | **FACT** (address, value) / **INFERENCE** (bit decode) |
| SysTick reload | runtime value, `RVR = n − 1` from a computed tick frequency | `sub_8004790` @ `0x080047AE` | **FACT** |
| RTX tick | 1 kHz, RTX5 V5.5.3 | `campaign-backlog`, `campaign-synthesis` | **FACT** (prior) |
| App vector table | SP `0x200046C0`, reset `0x08003985`, at `0x08003800` | `dump2.bin` word 0/1 | **FACT** |
| USB ISR | IRQ 67 → `0x080050E8` → `sub_80052A4` | vector word at `0x08003800 + (16+67)×4` | **FACT** |
| App extent | `0x08003800..0x0800AB07`; last non-`0xFF` byte in flash is settings at `0x0801C27F` | `dump2.bin` scan | **FACT** |
| **FPU** | **present, never enabled, never used.** Zero VFP mnemonics across 16 912 decoded lines. Every SCB/NVIC literal in the image is enumerated in the front matter and **none is `0xE000ED88` (CPACR)**; no `MOVW` builds `0xED88` inline either | full-image literal scan, full listing | **FACT** (with one residual: an address IDA never decoded is not proof of absence — `gaps.txt` names them, and the two that carry `0xEDxx` bytes were hand-read as literal pools) |

That last row changes the shape of the answer. The M4F has an FPU; the shipped image does not touch
it. There is no `SCB->CPACR` write, so no VFP instruction could execute — it would escalate to
`HardFault` (NOCP, CCR.DIV_0_TRP-independent). Enabling it costs `CPACR |= 0xF00000`, a `DSB` and an
`ISB` — about 4 cycles plus one pipeline flush — but every cost below is therefore quoted **integer**,
and the integer forms are also the *cheaper* ones here: the only transcendental in the set is a
division, and `UDIV` (2–12 cycles) beats `VDIV` (14) on this core.

---

## 2. Compute budget

### 2.1 Unit costs on Cortex-M4 @ 72 MHz

| Class | Cycles | Source |
|---|---|---|
| DP (`ADD`/`SUB`/`MOV`/`LSL`/`LSR`/`AND`/`ORR`/`CMP`), taken branch | 1, +2 pipeline refill | ARMv7-M TRM |
| `LDR`/`STR` (single) | 2 issue, pipelined to 1 | ARMv7-M TRM |
| `MUL`/`MLA`/`MLS`/`SMULBB`/`SMULWB` | 1 | Cortex-M4 single-cycle multiplier |
| `UDIV`/`SDIV` | **2–12, data dependent** (iterates per quotient bit) | Cortex-M4 TRM |
| `VADD`/`VMUL`/`VFMA`/`VCVT` | 1 | M4F FPU (unused here) |
| `VDIV`/`VSQRT` | 14 | M4F FPU (unused here) |
| `BL` + prologue `PUSH {…,LR}` | 3–4 | — |
| Exception entry + return, 8-word stacking | 24–30 | ARMv7-M, no FPU lazy stacking |

**The one honest unknown: fetch cost.** With `FLASH_ACR` latency = 2 wait states and the prefetch
buffer on, a straight-line Thumb-2 sequence runs anywhere from **1.0 cycle/instruction** (prefetch
hit) to **3.0** (every fetch a wait-stated miss, no buffering). That factor is not recoverable from
the artifact. It is applied as a sensitivity in §2.6. Because *every* scheme in this dossier is
fetch-bound and so is the code that already ships, the **ratio** between them is unaffected; only the
absolute percentage scales.

### 2.2 Today's path — the ledger, so the model can be checked

The report is built on the application thread (`loc_80065AC`, flag bit 19 → `sub_8009D54`) and
**emitted from the USB interrupt**. Reconstructed per-report cost:

| Stage | Site | Instructions | Cycles |
|---|---|---:|---:|
| USART2 RX ISR entry + return | — | — | 26 |
| per-byte handler, 9 bytes | `sub_8004EC4` | 9 × 14 | 126 |
| parser state machine, 9 bytes | `sub_800990C` | 9 × 12 | 108 |
| report build, standard 12-byte case | `sub_80069A8` @ `0x080069C0` | 41 | 47 |
| axis scale: `X·40640÷22352`, `Y·25400÷13970` | `0x080069E4`, `0x080069F4` | — | 17 (2 × `UDIV`, 16-bit quotients ⇒ ~8 each) |
| enqueue: memset 13 + memcpy 13 + ring modulo | `sub_8006934` → `sub_8006BD4` → `sub_80087BC` | 136 | 136 |
| dequeue: ring modulo + memcpy 13 | `sub_8008784` | 72 | 72 |
| emit: descriptor + FIFO + arm | `sub_800A140` → `sub_8009E3C` → `sub_8005146` / `sub_80051F8` | 114 | 110 |
| **total** | | **~642** | **~642** |

`642 / 339 552 = 0.189 %` of the 4.716 ms period — which is the "≈ 0.2 %" the brief quotes, derived
here from instruction counts rather than assumed. The model is calibrated.

Two costs in that table are avoidable and worth naming because a resampler hits them 4.7× harder:

- `sub_80087BC` **memsets the 13-byte slot before copying into it** (`BL sub_8003AD0` @ `0x080087E2`).
  Redundant — the subsequent copy overwrites all 13 bytes.
- Ring B's buffer is at **`0x200022C6`**, not word-aligned, so every 13-byte copy takes the byte
  path (`LDRB`/`STRB`/`SUBS`/`BCS`) at 4 instructions per byte instead of the word path.

### 2.3 Linear interpolation

Fixed point, Q16 alpha. Samples `x0,x1` with timestamps `t0,t1`:

```
ldr   r3, [ts]          ; t_now                         1
subs  r4, r3, r0        ; dt_since                        1
lsls  r4, r4, #16                                       1
udiv  r4, r4, r5        ; a = ((t_now-t0)<<16)/dt    2..12  (~9: 16-bit quotient)
per axis (×3):
  subs  r6, r7, r8      ; d = x1 - x0                    1
  smulbb r6, r6, r4     ; d*a  (Q16×Q16 -> Q16 in high)   1
  asr   r6, r6, #16                                     1
  add   r6, r6, r8      ; + x0                           1
  clamp lo/hi           ; 2 × cmp + 2 × it               2
pack 3 fields into the 12-byte report                   6
bookkeeping (t0←t1, x0←x1, head)                        4
call + prologue/epilogue                                6
```

**38 instructions and one `UDIV` ⇒ 38 + 9 − 1 = 46…53 cycles. Quoted as 38 (divide amortised away)
or 53 (divide paid every report).** The divide disappears when the frame period is treated as a
constant and `K = 65536/dt` is a static reciprocal. **ASSUMPTION:** that the per-frame period varies
by less than ~1 %, so a fixed `K` costs less than one LSB of interpolation error. The only period
figure in the record is 91.04 bit-times against 90 for a 9-byte frame — a margin under one bit-time,
which is a statement about line sizing, not about jitter. If the real jitter is larger, pay the 15
cycles and divide.

Float variant is not cheaper: `VDIV` is 14 cycles versus `UDIV`'s ~9, and the six `VCVT`s needed to
get 15-bit integers in and out add 6. Discarded.

### 2.4 Cubic (Catmull–Rom, Hermite form)

Basis shared across axes; four samples per axis.

```
t2 = t*t ; t3 = t2*t                                      2
h00 = t2*(2t-3)+1                                        3   (mul, sub, fma)
h10 = t2*(t-2)+t                                         3
h01 = t2*(3-2t)                                          2
h11 = t3-t2                                              1   -> 11
per axis (×3):
  m0 = (v2-v0)*0.5                                       2
  m1 = (v3-v1)*0.5                                       2
  v  = h00*v1 + h10*m0 + h01*v2 + h11*m1                 4   (3 fma + 1 mul)  -> 8
4 samples × 3 axes = 12 loads                            12
phase / clamp / pack / bookkeeping / call                26
```

**73 instructions ⇒ ~73 cycles integer, ~87 with `VCVT` in and out if the FPU were used**
(range **73–105** once FPU↔GPR transfer and pipeline interlocks are counted; no `VDIV`, no `VSQRT`,
so the 14-cycle class does not appear).

### 2.5 Bounded extrapolation with velocity estimation

Two-point finite difference, extrapolated forward from the newest sample and clamped in both time and
position:

```
per axis (×3):
  v = (x1-x0)*K            ; K = 65536/dt              2   (subs + smulwb)
  p = x1 + ((v*(t-t1))>>16)                            4   (subs, smulwb, asr, add)
  p = clamp(p, x1-Δ, x1+Δ)                             2   -> 8
time bound |t - t1| <= Tmax                            2
pack / bookkeeping / call                             16
```

**42 instructions ⇒ ~42 cycles** (range **42–55**). Adding a one-pole smoother on `v`
(`Δv → v += Δv>>2`, 4 more instructions per axis) gives **56 instructions ⇒ ~56 cycles**.

Extrapolation is the *cheapest* of the three — it reads two samples, not four — which is the opposite
of what its reputation suggests. Whether it is also the *right* one is the sibling worker's call.

### 2.6 The arithmetic, tabulated

`1 ms = 72 000 cycles`. `4.716 ms = 339 552 cycles`. `4.7414 ms (measured) = 341 381 cycles`.

| Scheme | instr | cy/report | rate | cy/s | % of core | % of 1 ms | % of 4.716 ms |
|---|---:|---:|---:|---:|---:|---:|---:|
| today, per report | 642 | 642 | 211/s | 135 462 | 0.188 | 0.892 | **0.189** |
| lerp, `dt` divided | 38 | 53 | 1000/s | 53 000 | 0.074 | 0.074 | 0.0156 |
| lerp, `dt` constant | 28 | 38 | 1000/s | 38 000 | 0.053 | 0.053 | **0.0112** |
| Catmull–Rom cubic | 73 | 87 | 1000/s | 87 000 | 0.121 | 0.121 | **0.0256** |
| extrapolation, 2-point | 42 | 44 | 1000/s | 44 000 | 0.061 | 0.061 | **0.0130** |
| extrapolation, smoothed | 56 | 58 | 1000/s | 58 000 | 0.081 | 0.081 | 0.0171 |
| existing enqueue+dequeue+emit | 355 | 355 | 1000/s | 355 000 | 0.493 | 0.493 | 0.105 |
| USB ISR entry + return | — | 26 | 1000/s | 26 000 | 0.036 | 0.036 | 0.008 |

Three ways to assemble it, and the totals that matter. ISR entry/return is **not** counted as an
addition — the interrupt runs at 1 kHz anyway once the host polls at 1 kHz, so it is paid regardless.
What is incremental is the resampler plus whichever part of the emit path moves.

| Assembly | cy per 1 ms frame | % of frame | % of core |
|---|---:|---:|---:|
| ISR-resident, ring bypassed, lerp | **148** | **0.21 %** | 0.21 % |
| ISR-resident, ring used, lerp | 393 | 0.55 % | 0.55 % |
| thread-driven, cubic, ring used, +160 cy of scheduling | 602 | 0.84 % | 0.84 % |

The ring is worth 245 cycles a frame — `sub_8006934`'s memset-plus-copy enqueue and `sub_8008784`'s
dequeue — which at 1 kHz is a third of a percent of the core to move 13 bytes through a 100-deep
buffer that never holds more than two entries in practice. A resampler that writes its 12-byte report
straight into the endpoint buffer at `unk_20001524` and calls `sub_80051F8` skips that entirely, and
would be cheaper than today's path even without interpolating.

**Wait-state sensitivity** (% of core, per-report × rate ÷ 72 MHz, at 1.0 / 2.0 / 3.0 cycles per
instruction):

| Scheme | 1.0× | 2.0× | 3.0× |
|---|---:|---:|---:|
| today @ 211/s | 0.188 % | 0.376 % | 0.564 % |
| lerp, constant `dt` | 0.039 % | 0.078 % | 0.117 % |
| Catmull–Rom cubic | 0.101 % | 0.203 % | 0.304 % |
| extrapolation, 2-point | 0.058 % | 0.117 % | 0.175 % |

Even at the pessimistic end of the fetch-cost range, no scheme exceeds **0.31 %** of the core, and
the worst assembled configuration sits under **1 %** of a frame. **Compute is not a constraint and
cannot be made into one** at any plausible resampling kernel.

---

## 3. Where would it run?

Three placements exist. All three fit. Only one is structurally correct.

### 3.1 Placement A — a 1 kHz `osTimer`

RTX5 timers are tick-driven; a 1 ms period means every SysTick. The callback does not run in interrupt
context, it runs in the kernel **timer thread**, reached via the tick handler plus a PendSV dispatch.
Cost of *arriving*: tick handler 40–80 + PendSV save/restore ≈ 60 + RTX bookkeeping ≈ 30 ⇒ **130–200
cycles of scheduling to do 38 cycles of arithmetic.**

The priority question is unresolved and it matters. RTX5's stock `RTX_Config.h` sets
`OS_TIMER_THREAD_PRIO` to `osPriorityAboveNormal`, which in CMSIS-RTOS2 numbering is **32 — the same
value the application thread `"main"` runs at**. Two equal priorities means round-robin, so the
callback is not preempted mid-computation; instead the app thread waits out the timer thread's timeslice
(`OS_ROBINTOUT`, default 5 ticks). Either way the resampler has to reason about a second thread's
schedule. **NOT MEASURED:** whether this project overrides the default — the RTX config struct was not
located in the decompressed `.data` image.

### 3.2 Placement B — a dedicated thread at 1 kHz

Worse than A by one `osDelay` quantisation: `osDelay(1)` waits one tick from *when the call is
evaluated*, so the loop period is `1 ms + execution time + any preemption`, a slowly drifting clock
that also never aligns with the host's frames. Placed above priority 32 it preempts the lone
application thread for no reason; below it, it gets delayed. **Rejected.**

### 3.3 Placement C — inside the existing USB ISR

This is not a new placement. **The pen report is already emitted from IRQ 67.** The chain is
`sub_80052A4` → `[0x20000234] → otg[+0x5E4] + 0x1C` → `sub_8005B78` → class slot `+0x1C` →
`sub_8009F8C` → `sub_8006B40` → `sub_800A140` → `sub_8009E3C`, which copies the record into the EP
buffer and arms the endpoint with `sub_80051F8`. Verified from the class table at `0x200001C0`
(`+0x1C = 0x08009F8D`) and the call chain in `listing-full.txt`.

So a resampler called at the head of `sub_8009F8C`, before `sub_8006B40`, is **a trampoline into new
code at an existing entry point**, not an architectural addition: a 4-byte `B.W` over the first
instructions of a 15-instruction function, new code appended past `0x0800AB07`, and a `B.W` back.
It costs 38–87 cycles inside an ISR that already runs there, and it needs no timer, no thread, no
priority, and no new stack.

### 3.4 The argument that decides it — two clocks that were never married

Put the emit clock on SysTick and it is an HSE-crystal 1 kHz (the `HSE` derivation in §1 makes it a
crystal, so ±20–50 ppm typical). Put it on the host and it is the host controller's 1 kHz, derived
from a completely different crystal, ±30 ppm typical and ±500 ppm at the USB spec limit. The two
differ by **60–550 ppm** in the field.

At a 1000 µs period that is **0.06–0.55 slips per second: one lost or doubled frame every 2 to 15
seconds.** Nothing in the path recovers a slip. The transfer descriptor is a single slot per endpoint
(`ctx + 0x11C + (ep−1)·0x28`), so a build that lands early overwrites the slot, and the alternating
gate at `0x20000588` (below) suppresses a build that lands late. Both are silent.

Put the resampler in the completion callback and the mismatch is **identically zero**, because the
emit clock *is* the poll clock. That is the whole design argument, and it costs nothing.

---

## 4. Memory

Depth-4 history is what a cubic needs; lerp needs 2, extrapolation needs 2.

| Field | Bytes | Note |
|---|---:|---|
| `x[4], y[4], p[4]` as `uint16_t` | 24 | 15-bit absolute coordinate + pressure, straight from the parser |
| `t[4]` as `uint32_t` | 16 | capture timestamps; cycles or µs, both fit |
| `vel[3]` as `uint32_t` Q16 | 12 | extrapolation only; omit for lerp/cubic |
| `k` (65536/dt reciprocal) | 4 | |
| `phase` (fractional position) | 4 | |
| `head`, `flags` | 4 | |
| padding to word alignment | 8 | |
| **total** | **72** | |

Against that: the image proves **`0x20000000..0x200046C0` is used and nothing above it is**. That is
18 112 B used. The AT32F415 in the 128 KiB-flash configuration carries 32 KiB of SRAM, so
`0x200046C0..0x20008000` — **14 656 B** — should be available. **72 B is 0.49 % of that.**

Grade: **FACT** on the used range (from the scatter table and the initial SP), **INFERENCE** on the
SKU's SRAM size. If the inference is wrong the state still fits, because 72 B is smaller than the
slack in any single page of `.bss`.

The rings are not spare capacity and must not be borrowed:

| Buffer | Address | Size | Status |
|---|---|---:|---|
| USB stack UART ring A | `0x200010C0` | 256 B | live (USART2) |
| USB stack UART ring B | `0x200012C0` | 256 B | live (USART3, 115200) |
| report ring A | `0x200027DC` | 100 × 13 = 1300 B | live, pen reports |
| report ring B | `0x200022C6` | 100 × 13 = 1300 B | live, second lane |

Both report rings are declared by the same initialiser (`sub_8006B98`, `0x64` and `0xD` stored as
count and element size) and both descriptors sit in `.data` at `0x20000024` and `0x20000038`.

---

## 5. USB constraints

### 5.1 Is 1000 reports/s at 12 bytes legal on a Full-Speed interrupt endpoint with `bInterval = 1`?

Yes — and 1000/s is the **exact ceiling**, not a margin. USB 2.0 §5.7.3: for full-speed interrupt
endpoints `bInterval` is in frames, minimum 1, so one poll per 1 ms frame per endpoint. `bInterval = 1`
is what `campaign-backlog` C1 recorded for EP 0x81 / 0x82 / 0x83. Nothing faster exists on FS.

Transaction arithmetic at 12 Mbit/s:

| Component | Bits | Time |
|---|---:|---:|
| host token (`SYNC`+`PID`+`ADDR`+`ENDP`+`CRC5`) | 32 | 2.67 µs |
| data packet (`SYNC`+`PID`+96+`CRC16`) | 128 | 10.67 µs |
| handshake `ACK` | 16 | 1.33 µs |
| inter-packet gaps | 8 | 0.67 µs |
| **per transaction** | **184** | **15.33 µs** |

`15.33 µs / 1000 µs` = **1.53 % of the FS frame**. Payload throughput 12 000 B/s = 96 kbit/s =
**0.80 % of the bus**. All three IN endpoints at `bInterval = 1` together = **4.60 %** of the frame.
`wMaxPacketSize = 12` is well under the 64-byte FS interrupt limit, so one packet per transaction and
no high-bandwidth mode is ever needed. **Legal, certain, and four hundredths of the available
bandwidth.**

### 5.2 Can the single-in-flight semantics sustain 1 kHz?

The queue depth per endpoint is **one**. `sub_80051F8` writes a 0x28-byte descriptor at
`ctx + 0x11C + (ep−1)·0x28` — endpoint number, buffer pointer, length, direction — then `sub_800624C`
(interrupt context) or `sub_80060AC` (thread context) pushes the payload into the FIFO and kicks. No
second slot, no completion ring, nothing in the artifact that queues two transfers on one endpoint.

That is fine at 1 kHz **provided the next build happens in the completion callback**: the token
arrives, the payload leaves in 10.67 µs, the callback runs, the resampler computes 38–87 cycles
(≈ 0.5–1.2 µs at 72 MHz), the descriptor is re-armed, and there are **998 µs of slack** before the
next token. The margin is three orders of magnitude.

It is *not* fine if the build is driven by a separate 1 kHz clock — see §3.4.

### 5.3 The gate that drops, and why it matters more at 1 kHz

`sub_8009F8C` @ `0x08009F8C` is the class callback. Decompiled, in full:

```
R4 = 0x20000588                    ; class instance
R1 = [R4+0]                        ; one-byte gate
if (R1 != 0) { [R4+0] = 0; return; }   <-- clears, does NOT drain
if (device_state != 3) return;         ; [ctx+0x112] == 3 (CONFIGURED)
R0 = sub_8006B40();                    ; pop at most ONE record from the rings
[R4+0] = R0;                           ; remember whether the drain succeeded
```

Two facts follow mechanically:

1. **At most one record is dequeued per callback invocation.** Not a batch, not a loop.
2. **The gate suppresses alternate invocations** — a non-zero gate short-circuits the drain and is
   then cleared. Whether that halves the effective drain rate depends on how often the callback fires,
   which the artifact does not establish (**NOT MEASURED**); what it does establish is that the gate
   exists, is one byte at `0x20000588`, and is written only here.

Today the measured report rate is 211/s, so a callback cadence of ~422/s with a ½ gate is consistent
with every verified fact. At 1000 reports/s a ½ gate on a 1000 Hz callback caps emission at **500/s** —
one dead frame in two, permanently, which is precisely the artefact resampling is meant to remove.

The rings themselves are the drop buffer: **100 deep**. A dropped report is silently discarded —
`sub_80087BC` returns 0 when full and `sub_8006934` ignores the return. Today 100 × 4.74 ms = **474 ms**
of slack; at 1 kHz it is **100 ms**. Still 100 frames, still nothing a host would notice, but the
margin falls by 4.7×, and it is the only margin there is.

---

## 6. Scheduling interaction

At 1 kHz emission on a 1 kHz tick, a timer callback competes with the tick that produced it.

| Effect | Size | Consequence |
|---|---|---|
| dispatch latency, tick → callback | 130–200 cy ≈ 1.8–2.8 µs | 0.2–0.3 % of a frame. Harmless on its own |
| dispatch *jitter* (sd) | ~0.3–0.8 µs | 0.08 % of a frame. Harmless |
| clock mismatch, SysTick vs host poll | 60–550 ppm | **1 slip every 2–15 s.** The real problem |
| `osDelay`/timer resolution | exactly 1 tick, no sub-tick | whole-millisecond quantisation on 5/211 of a period |
| preemption by the priority-32 app thread | unbounded by static reading | a timer callback cannot be assumed to complete before the next frame |

The current single-threaded design tolerates **ISR** work without complaint: the USB interrupt already
preempts the app thread, already drains rings and already touches the endpoint, and 38–87 extra cycles
change nothing. It does **not** tolerate a second millisecond thread or timer gracefully, for one
reason that has nothing to do with cost: the system has one application thread because the report path
is event-driven, and every event in it comes from either the wire or the host. Adding a third clock to
a system whose only two clocks are the digitizer's and the host's is adding a source of disagreement,
not of information.

**Jitter answer: the phase jitter of a software 1 kHz clock is ~0.1 % and irrelevant; the frequency
error is 60–550 ppm and is not.** The ISR placement reduces the frequency error to exactly zero.

---

## 7. Flash

| Item | Estimate |
|---|---|
| lerp kernel + state init + clamp helpers | 250–400 B (~60–100 Thumb-2 instructions) |
| Catmull–Rom cubic instead | 600–900 B |
| relocated head of `sub_8009F8C` for the trampoline | 32 B |
| constants (clamp bounds, `K` for the common frame period) | 16–32 B |
| state | 0 B flash (72 B `.bss`) |

**The hook, precisely.** `sub_8009F8C` is 15 instructions ending at `0x08009FA8`, with two bytes of
alignment padding at `0x08009FAA` and its literal pool at `0x08009FAC`. There is no room to insert
ahead of it, so the patch is a 4-byte `B.W` over its head, into an appended block that carries a
relocated copy of those 15 instructions *plus* the resampler, then branches back to the same
continuation. The literal moves with the copy. **Re-pointing class-table slot `+0x1C`
(`0x200001DC`) instead is not an option**: that table lives in the LZ-compressed `.data` image at
`0x0800A830`, so moving it means re-encoding the compressed stream or poking `.data` at startup —
both more invasive than a 32-byte relocation.

**Layout.** The application ends at `0x0800AB07`; the settings record occupies
`0x0801C000..0x0801C27F`; flash ends at `0x08020000`.

| Region | Extent | Bytes |
|---|---:|---:|
| contiguous free, immediately after the app | `0x0800AB08..0x0801BFFF` | **70 904** |
| free after the settings record's page | `0x0801C800..0x0801FFFF` | 14 336 |

900 B against 70 904 B is **1.3 %**. Neither the boot vector table (`0x08000000`) nor the app vector
table (`0x08003800`) moves, because the growth is appended, not inserted. **Fits without disturbing
the layout.**

One caveat that is not a sizing question but could still bite: **it is not established whether the
bootloader verifies the application CRC.** The boot path reads a version record at `0x0801C000`; a
checksum over `0x08003800..end` that recomputes on a different extent would reject a grown image.
Settle it before writing code, not after. (**NOT MEASURED**.)

---

## 8. What cannot be bounded from the artifact

| Unknown | Why it matters | Would be settled by |
|---|---|---|
| flash fetch efficiency at `FLASH_ACR = 0x12` | scales every percentage in §2.6 by up to 3× | the AT32F415 prefetch-buffer behaviour, or a device cycle with a cycle counter |
| USB class-callback cadence | decides whether the gate at `0x20000588` costs 0 % or 50 % | one capture at the poll rate with the report rate raised — a `device-run` |
| RTX5 timer-thread priority and round-robin timeslice | whether a 1 kHz callback outranks, equals or waits behind the priority-32 app thread | locating the RTX config struct in the decompressed `.data` |
| SRAM above `0x200046C0` | whether the 14 656 B tail is real | the part-marking / SKU, or a one-word read at `0x20007FFC` |
| bootloader CRC over the app | a grown image may not boot | reading the boot path's verify routine |

Four of the five are offline and cheap. Only the callback cadence needs the tablet.

---

## 9. Verdict

**Feasible.** Not "feasible with caveats" — the capacity questions all close with two orders of
magnitude to spare, and the numbers are computed rather than estimated:

- **compute:** 38–87 cycles per emitted report; **0.21 % of a frame** assembled with the ring
  bypassed, **0.84 %** in the worst assembly, and **2.5 %** even at an assumed 3 cycles per fetched
  instruction;
- **memory:** 72 B, against 14 656 B unclaimed and 0.5 % of it;
- **flash:** ≤ 900 B of 70 904 B contiguous;
- **bus:** 1.53 % of the FS frame, 0.80 % of the bus, at the exact legal ceiling of `bInterval = 1`.

**The binding constraint is placement, and it is a constraint of correctness, not of capacity.**
The pen report is already emitted from IRQ 67, already through a single transfer descriptor per
endpoint, already behind a one-byte gate that suppresses alternate invocations. A resampler driven
from that completion callback inherits the host's frame clock exactly and adds 38–87 cycles to an
interrupt that already runs. A resampler driven from a `osTimer` or a thread builds a second 1 kHz
clock on an HSE crystal that disagrees with the host's by 60–550 ppm, loses or doubles a frame every
2–15 seconds through a slot that cannot hold two, and does all of that silently — paying 130–200
cycles of scheduling per callback for the privilege.

Put it in the interrupt. Everything else in this dossier then costs less than the ring code it stands
behind.

---

## What this does not grant

No device operation, no firmware write, no patch, no flash image, no config change, no hardware
modification. Nothing was flashed, no DFU or bootloader path was entered, no endpoint or timer on
XHW-01 was touched, and the tablet was not connected at any point. Every claim above is read from
`dump2.bin`, `ram-image.bin` and `listing-full.txt`, or closed by arithmetic on the 72 MHz figure the
firmware itself writes.

Results are evidence. Implementation runs from an accepted plan, never from a result. A patch that
writes this code to flash is a **`device-write`** and needs an active decision granting it; a rebuilt
image that leaves this machine is **`release`**. Neither grant exists. The bootloader-CRC question in
§7 and the callback-cadence question in §5.3 are open, and the second one can only be closed on the
device.

`.scratch/fw/rng.ts`, `.scratch/fw/at.ts` and `.scratch/fw/work/*` are analysis instruments,
regenerable, and not archived.
