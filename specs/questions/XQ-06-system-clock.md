---
id: XQ-06
kind: question
title: "What is the actual SystemCoreClock, and which SYSCLK tier is selected at runtime?"
scope: [firmware, clocks]
lifecycle: answered
reviewed: 2026-12-06
blocks: []
answeredBy: XPD-RES-2026-12-06-app-static-architecture-5
devices: [XHW-01]
evidence:
  - "static: specs/results/2026-12-06-app-static-architecture-2/README.md"
  - "static: artifacts/manifests/XA-366727b52228-deco-mw-app-facts.md"
  - "static: specs/results/2026-12-06-app-static-architecture-5/README.md"
---

# XQ-06 — SystemCoreClock and the SYSCLK tier

## Question

`SystemCoreClock` is written into `dword_200001BC` at runtime. What value does this unit actually
select, and what is the resulting SysTick reload?

## What is established (`verified`)

`sub_8004CCC` is `SystemInit`. It enables **HSE = 12 MHz** (`0xB71B00` is the only crystal constant in
the image), programs the PLL through CRM at `0x40021000`, sets APB1 to `/2` and APB2 to `/1`, sets
FLASH ACR (`0x40022000`) to `0x12`, switches SYSCLK to PLL, and sets `VTOR = 0x08000000`.

`sub_800A084` reads `dword_200001BC` and compares it against **exactly five** constants:

| Literal | Value |
|---|---|
| `0x2DC6C00` | 48 MHz |
| `0x44AA200` | 72 MHz |
| `0x5B8D800` | 96 MHz |
| `0x7270E00` | 120 MHz |
| `0x8954400` | 144 MHz |

and selects a matching divider. That set is the family's supported tier list, so it is evidence about
which parts the firmware was built for — **not** evidence about which tier this unit runs.

## Why it matters

The RTX5 tick is 1000 Hz, so the SysTick reload is `SystemCoreClock / 1000`. **The tick's
quantisation is 1 ms at every tier**, so no report-rate conclusion changes with the answer. What does
change is absolute headroom: the per-report compute budget (the float transform in `sub_800A1B8`, the
word-granular FIFO push, the frame parser) scales with core frequency. Bounding whether the pipeline
is compute-bound at all requires the number.

## Why it did not block

Left `blocks: []` deliberately. Every current bottleneck candidate is either bus-paced, event-paced,
or structural, and none of them turns on the core frequency. This is a completeness item, not a
gate.

## How it resolves

Device: read `dword_200001BC` over the bootloader read path, or read the CRM `CFG`/`CTRL` registers
directly. Both are read-only and both need an owner-accepted decision; `XD-06` and `XD-07` are spent
with `grants: []`, so no device path is currently open.

Offline: the PLL multiplier field is set from `CFG |= 0x110000` under a `0x1FC0FFFF` mask, which does
not narrow the multiplier to a single value on inspection. The AT32F415 reference manual would close
it if the field encoding can be confirmed against a primary document rather than inferred.


## Answer

**`SystemCoreClock = 72 MHz`**, `APB1 = 36 MHz`, `APB2 = 72 MHz`.

Derived statically by decoding the value `SystemInit` (`sub_8004CCC`) writes against the decoder in
`SystemCoreClockUpdate` (`sub_8004BD8`):

- `SystemInit` writes `CRM_CFG = (CFG & 0x1FC0FFFF) | 0x110000` → `PLLSRC`=1 (HSE), `PLLXTPRE`=0
  (HSE undivided), PLL multiplier field `[21:18] = 0b0100`.
- `SystemCoreClockUpdate` decodes multiplier as `field + 2` when the field is not `0xF` → **×6**.
- HSE is **12 MHz** (`0xB71B00`, the only crystal constant in the image; HSI is 8 MHz, `0x7A1200`).
- **12 MHz × 6 = 72 MHz.**

Corroborated independently: `sub_800A084` compares the runtime value against exactly five constants,
and `0x44AA200` = 72 MHz is one of them.

Consequences: the SysTick reload is `72e6/1000 = 72000`; tick quantisation is 1 ms as expected; the
per-report compute (two FP multiplies in `sub_800A1B8`, a 3-word FIFO push) is sub-microsecond and
**compute was never the constraint**. USART2/3 sit on APB1 and therefore run off a 36 MHz input clock,
which is what makes the BRR divisor for 19200 equal to `36e6/(16×19200) = 117.1875`.
