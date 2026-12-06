---
id: XPD-RES-2026-12-06-app-static-architecture
kind: research
title: "IT850B application, static architecture: RTX5 at 1 kHz, 21 wired interrupts, no firmware timer at the measured report period"
scope: [firmware, report-rate, firmware-acquisition]
lifecycle: active
reviewed: 2026-12-06
date: 2026-12-06
baseline: XA-f6e8eb565043
evidence:
  - "static: artifacts/manifests/XA-366727b52228-deco-mw-app-facts.md"
  - "static: artifacts/manifests/XA-f6e8eb565043-deco-mw-main-flash-second.md"
  - "device: specs/results/2026-12-06-p1-stock-baseline/README.md"
  - "static: artifacts/manifests/XA-db6ccaeaae05-xppen-tools-windows.md"
---

# Static architecture of the IT850B application

Analysis of `XA-f6e8eb565043` (the verified second read), disassembled as raw ARM Thumb at base
`0x08000000` with IDA Pro 9.1 via `scripts/fw/idaAnalyze.py`. Working copies only; the archive is
untouched (`artifacts/stock/README.md`).

Scope: 660 recovered functions across the application region `0x08003970..0x0800AB07` (29448 bytes).

## The headline for XH-01

**No firmware timer runs at the measured report period.** Not an RTOS delay, not an RTOS timer, not
a hardware timer. The pen path is interrupt-driven from the digitizer's own event line, and the RTOS
tick (1000 Hz) is a scheduler heartbeat that no part of the report path waits on.

That does not settle XH-01. It kills one of its two candidate mechanisms and leaves a narrower
question standing. Section 5 says exactly how much weight this carries.

## 1. Three frequencies, separated

The project's central confusion has been to treat "report rate" as one number. It is three, and this
image speaks to only the middle one.

| Layer | What it is | Who sets it | Evidence from this image |
| --- | --- | --- | --- |
| **Physical sampling** | how often the digitizer's own front end converts a pen position | the digitizer controller, not the MCU | **Not visible.** The application has **no** TMR, ADC, SPI or I2C peripheral access anywhere (§3). It does not clock a converter and it does not programme a scan rate. Whatever the scan clock is, this firmware neither owns nor names it. |
| **Firmware report** | how often the application writes a report into the USB IN buffer | the application | **Event-driven, not periodic** (§4). No fixed interval exists at the measured period. |
| **USB polling** | how often the host asks for the next IN packet | the host, bounded by the endpoint descriptor's `bInterval` | The last recorded value is `bInterval = 1 ms` (`XA-376a67bc9faf`, whose capture blob is **absent from this machine** — treat as unconfirmed). At 1 ms the host offers 1000 opportunities/s. Observed completions were ~211 Hz. |

**The inference that matters:** the host was asking far more often than the device answered. The
~211 Hz figure is therefore not host-paced — it is what the device chose to deliver. That is
consistent with a device-side limit, and this analysis locates that limit's *shape* (event-driven,
not timer-driven) without locating its *value*.

Do not read ~211 Hz as a sampling rate. `R10` stands: a report is not a sample.

## 2. Kernel and scheduler

| Fact | Address | Confidence |
| --- | --- | --- |
| Keil RTX5, `RTX V5.5.3` | string at `0x0800A804` | **high** |
| RTOS tick = **1000 Hz** (`osRtxConfig.tick_freq = 0x03E8`) | `0x0800A4D4` | **high** |
| `OS_Tick_Setup(freq, handler)` — reload `(SystemCoreClock/freq)-1`, `SYST_CSR = 6` (CPU clock, interrupt enabled), `SHPR3 = 0xFF` (SysTick+PendSV lowest) | `0x08004788` | **high** |
| Called from `osKernelStart` with handler `0x08003A24` | `0x08008E0C` | **high** |
| `SVCall_handler` dispatches `SVC 0` to the kernel routine in `R12`, then runs the context switch | `0x080039A8` | **high** |
| `main()` = init → `osKernelInitialize` → `osKernelStart` → spin | `0x080078D8` | **high** |

The tick is 1 ms. **Every RTOS delay is therefore quantised to whole milliseconds** — which is
exactly the quantisation seen in the USB captures (4 / 5 / 6 ms completions). That quantisation is
evidence *about the scheduler*, not about pacing: a 1 ms tick can only ever produce integer-ms
wakes, whether or not anything uses it.

## 3. The interrupt map, and its silence about peripherals

The vector table at `0x08003800` holds **92 entries — 76 external IRQs** — then stops; past that the
flash holds code and literal pools, one of which (`0x080078D9` at slot 79) is `DCD main+1` and looks
like a vector if you are not careful. Of the 76 IRQs, **43 point at one shared infinite-loop stub**
(`0x0800399E`). Only **21 distinct handlers** are wired.

Which peripherals the application programmes at all, by literal-pool base address:

| Base | Peripheral | Occurrences |
| --- | --- | --- |
| `0x40010800` | GPIOA | 14 |
| `0x40010C00` | GPIOB | 12 |
| `0x40010400` | EXINT | 2 |
| `0x40021000` | CRM (clock) | 2 |
| `0x40022000` | FLASH | 2 |
| `0x40004400` / `0x40004800` / `0x40004C00` / `0x40005000` / `0x40013800` | USART2 / USART3 / UART4 / UART5 / USART1 | a 6-entry base table at `0x080050CC` |
| `0x50004000` | unidentified (USB-shaped, not a standard OTG base) | 1 |

**Absent, verified by whole-image scan for the base constants:** `TMR1..TMR5`, `SPI1..SPI3`,
`I2C1..I2C3`, `ADC1/2`, `DMA1/DMA2`, and the classic USB OTG base `0x50000000` as a word.

Two readings are available and both should be held:

- **Strong:** the application does not programme a timer, a serial converter, or a DMA engine. There
  is no hardware timer that could be pacing anything at 211 Hz. (Confidence: **high** for TMR/ADC/SPI/
  I2C absence.)
- **Weak, and flagged:** the USB register access path is **not identified**. `0x50004000` appears
  once, as a struct field rather than an obvious base. Until that is resolved, statements about what
  the USB stack does with its own pacing are inference, not measurement. (Confidence: **none**.)

## 4. The pen path is interrupt-driven

Two EXINT handlers are structural twins: test a status bit, clear it, and post a message with an ID.

```
0x08003E8C  (vector IRQ 40)         0x08003FDC  (vector IRQ 23)
  MOV.W R0,#0x8000                     MOV.W R0,#0x200
  BL    sub_8004080    ; test          BL    sub_8004080    ; test
  CBZ   R0, next_line                  CBZ   R0, next_line
  MOV.W R0,#0x8000                     MOV.W R0,#0x200
  BL    sub_8004074    ; clear         BL    sub_8004074    ; clear
  LDR   R0,=off_20001588               LDR   R0,=off_20001588
  LDR   R2,[R0]                        LDR   R2,[R0]
  MOVS  R0,#0 / R1,#0xF  ; post id 15  MOVS  R0,#0 / R1,#9   ; post id 9
```

Each line gets its own message ID. The consumer side is a thread blocked with **no timeout**:

```
0x080065E6  BL sub_800863C      ; osMessageQueueGet(&msg, timeout = 0xFFFFFFFF)
0x080065EA  LDR R0,[SP,#4]
0x080065EC  CMP R0,#8
0x080065EE  BNE 0x080065DE      ; not type 8 -> loop again
```

**What this establishes:** input arrives asynchronously, is latched by the EXINT hardware, and is
carried through the RTOS by an interrupt-to-thread handoff. There is no poll loop and no periodic
sampling task. If the digitizer asserts more slowly, fewer reports are produced; if faster, more —
subject only to whatever the downstream path does.

**What it does not establish:** that the report is emitted once per event. The filter at
`0x080065EE` discards every message except type 8, so the messages seen here are control traffic,
not necessarily the pen stream. The emit path itself is not yet traced.

## 5. What the timing evidence actually says about XH-01

`osDelay` call sites, with the tick count each passes (tick = 1 ms):

| Site | Ticks | ms | Site | Ticks | ms |
| --- | --- | --- | --- | --- | --- |
| `0x08006660` | `0x3E8` | 1000 | `0x0800679A` | `0x1F4` | 500 |
| `0x0800671E` | `0x7D0` | 2000 | `0x08007638` | `0x64` | 100 |
| `0x0800672C` | `0x32` | 50 | `0x08007648` | `0x3E8` | 1000 |
| `0x0800674A` | `0x64` | 100 | `0x08009502` | `0x64` | 100 |

**Shortest delay in the whole application: 50 ms.** Nothing within two orders of magnitude of
4.74 ms.

RTOS timers, both periodic:

| Timer | Callback | Period | Purpose |
| --- | --- | --- | --- |
| created `0x08006570`, started `0x08006596` | `0x080095B0` | **10 ticks = 10 ms** | scans 11 slots × 8-byte records with debounce counters — a shortcut-key matrix |
| `0x080065C4` | — | **100 ticks = 100 ms** | separate periodic job |
| `0x080065CC` | — | **10 ticks = 10 ms** | second 10 ms periodic |

Only **one** `osThreadNew` call exists in the application (`0x08008440`), and the thread body it
installs (`0x08008450`) is RTX's own timeout daemon, not application logic.

### Verdict on XH-01, stated at its real strength

The hypothesis has two limbs: *the interval is a firmware constant* **and** *not a hardware limit*.

**Limb one, as spelled out in its own prediction — "a constant consistent with ~4.74 ms exists in a
static read" — is refuted.** Confidence: **high**. The search was exhaustive over the delay and
timer mechanisms an RTOS application can use, and over hardware timer peripherals, and found nothing
at that period. There is no `211`, no `213`, no `"4.74 ms"` constant to change.

**The hypothesis is not thereby refuted as a whole**, and calling it refuted would be the tempting
error. What survives is a narrower and still-testable question:

> The cadence is event-driven, so what stops a faster event stream from producing faster reports?
> Three candidates remain, and this image rules none of them out: (a) the digitizer simply does not
> generate events faster; (b) the USB stack admits at most one report per frame or per some other
> transport-granted slot; (c) the processing path is compute-bound and drops or coalesces.

`XH-01` stays `testing` with `confidence: low`. Its `predicts` line was written against a mechanism
that does not exist and should not be read as standing.

## 6. The HID descriptor

At `0x0800A9FF`, immediately below the end of the application region, sits a 265-byte report
descriptor: `05 01 09 02 A1 01` — Generic Desktop / **Mouse** application collection, **Report ID 9**,
buttons, X/Y, wheel, plus consumer-page and keyboard-page collections.

Two things follow:

- This is the **mouse interface** (`MI_00`, `UP=0x0001/U=0x0002`, 8-byte IN). It is **not** the pen
  interface. Pen data leaves on `MI_01` (`UP=0x000D`) and the proprietary stream on `MI_02`
  (`UP=0xFF0A`, 12-byte IN) — the endpoint the P1 baseline actually captured.
- Anyone reasoning about "the report rate" from this descriptor is reasoning about the wrong
  interface. `XQ-04`'s measured stream is `MI_02`.

## 7. Open items, in the order they should be closed

1. **The USB register access path is unidentified.** This is the single biggest hole. It blocks any
   statement about whether the stack paces reports. Map `0x50004000` and the structures built around
   it at `0x08006470`.
2. **The `MI_02` report builder is not located.** Find the code that fills the 12-byte vendor report;
   its caller chain terminates at the pacing decision, whatever that turns out to be.
3. **The EXINT line assignment is unconfirmed.** Which of the 21 wired IRQs is the digitizer's data
   line, versus its touch/button line (report IDs 9 and 15 in the twins above).
4. **`bInterval` needs re-measurement.** The only recorded value rests on a capture blob that is not
   on this machine. It is load-bearing for the "host was asking more often" argument above.
5. **`SystemCoreClock` is still unread.** `dword_200001BC` is computed at runtime from the CRM
   registers; the static PLL configuration is present (`0x08004D00` region) but has not been decoded,
   so the SysTick reload value cannot be computed offline yet.

None of these need the device. All are further static work on the same image.

## Method and reproducibility

- Image: `artifacts/stock/mirrors/dec-mw-it850b-dump2-f6e8eb565043.bin`, sha256 `f6e8eb565043…a4c850`.
- Disassembler: IDA Pro 9.1, processor `ARM`, Thumb forced on the segment, load base `0x08000000`,
  vector table seeded as functions, 92 handlers + a sweep over unclaimed entries → 660 functions.
- Script: `scripts/fw/idaAnalyze.py`. Byte-level facts: `scripts/fw/appFacts.ts` →
  `XA-366727b52228`.
- The IDA database and full listing are regenerable and live under `.scratch/fw/work/`; they are not
  archived. Only the derived fact file is a registered artifact.

## Honesty notes

- Absence of a peripheral literal is evidence of absence only for code that would have to load that
  base. It is strong here because the base constants are 500+ occurrences' worth of commonality
  across a whole BSP — but "I did not find the USB stack" is the accurate form of that finding.
- The single `osThreadNew` call is surprising for a device this busy and may mean threads are also
  created through a path IDA did not resolve (indirect call through a table). It should be
  re-examined before anyone builds an argument on "there is only one thread".

## What this does not grant

Nothing. Static analysis of an image already in hand authorizes no device operation, no write, no
flash, no artifact intake and no release. `XD-06` and `XD-07` cycles are spent and carry
`grants: []`; all four sensitive gate classes (`device-write`, `artifact-intake`, `hardware-mod`,
`release`) are ungranted. Any device step this dossier proposes — re-measuring `bInterval`, for
instance — needs a fresh decision with an owner acceptance before it can run.
