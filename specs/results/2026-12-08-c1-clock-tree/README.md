---
id: XPD-RES-2026-12-08-c1-clock-tree
kind: research
title: "AT32F415 clock architecture, whole tree: 72 MHz SYSCLK from a 12 MHz HSE, the 48 MHz USB leg, and why the image never leaves the vendor's default tier"
scope: [firmware, clock-tree, crm, usb, uart, power, static-analysis]
lifecycle: active
reviewed: 2026-12-08
date: 2026-12-08
baseline: XA-f6e8eb565043
evidence:
  - "static: artifacts/manifests/XA-f6e8eb565043-deco-mw-main-flash-second.md"
  - "static: .scratch/fw/work/listing.txt (IDA ARM Thumb, base 0x08000000, app at 0x08003800)"
  - "static: .scratch/fw/work/listing-full.txt (bootloader + app, IDA full pass)"
  - "static: .scratch/fw/work/data0x20000000.bin (scatter-loaded init data 0x20000000..0x20000487)"
  - "static: specs/devices/XHW-01-deco-mw.md (AT32F415, Cortex-M4F, 128 KiB flash, USB FS device)"
  - "static: scripts/fw/memAccess.ts, scripts/fw/callGraph.ts (resolved-store and caller tooling)"
---

Grades: **FACT** (read from the image, arithmetic closed), **INFERENCE** (structure read, name or
documented limit not verified in this repo), **NOT MEASURED** (would need the device or the reference
manual). Everything below is `static:` evidence. No device was contacted; no blob was modified.

The one-line answer: **SYSCLK is 72 MHz = 12 MHz HSE × 6, AHB = 72, APB1 = 36, APB2 = 72, and the
only reason 72 is special is that it is the tier the vendor template falls out on — the same code
re-derives 48 MHz for USB at *every* legal tier, so the tier list is a USB artifact, not a
performance decision.**

---

## 0. What the image is, and what was read

The dump is 128 KiB of flash from `0x08000000`, sha256 `f6e8eb56…f4c850`
(`XA-f6e8eb565043`). It holds two programs:

| Region | What | Entry |
| --- | --- | --- |
| `0x08000000`–`0x080037FF` | Bootloader ("updater IC 904" path). Vectors at `0x08000000`, SP `0x20001E20`, reset `0x08000185` | `sub_8000E0C` = its `SystemInit` |
| `0x08003800`–`0x0801FFFF` | Application. Vectors at `0x08003800`, SP `0x200046C0`, reset `0x08003985` | `sub_8004CCC` = `SystemInit`, `sub_80078D8` = `main` |

Peripheral census over both images (every `LDR Rn,=0x4xxxxxxx` literal plus a raw little-endian
byte search for the bases that never appear as literals):

| Base | Present | Meaning |
| --- | --- | --- |
| `0x40021000` | yes | CRM (clock) |
| `0x40022000` | yes | FLASH interface (ACR, KEY, STS, CTRL2) |
| `0x40007000` | yes, one byte | PWR block (see §3) |
| `0x40004400 / 4800 / 4C00 / 5000 / 13800` | yes | USART2, USART3, UART4, UART5, USART1 |
| `0x40010800 / 10C00 / 10000 / 10400` | yes | GPIOA, GPIOB, pad-mux block, EXINT |
| `0x1FFFF7E8` | yes | 96-bit UID (serial string) |
| `0x40000000`–`0x400017FF` | **no** | no TMR1–TMR8 anywhere |
| `0x40012400`–`0x40013FFF` | **no** | no ADC, no SPI1 |
| `0x40002C00 / 0x40003000` | **no** | no WWDT, no IWDT |
| `0x40002800 / 0x40006C00` | **no** | no RTC, no backup domain, no LSE |
| `0x40005400 / 0x40005800 / 0x40003800` | **no** | no I2C1/2, no SPI2/3 |
| `0x40020000 / 0x40020400` | **no** | no DMA1, no DMA2 |
| `0x40005C00`, `0x40024000`, `0x50000000` | **no** | **no USB device/OTG register access at all** |

That census is the backbone of everything below: this firmware drives five UARTs, two GPIO ports,
one EXINT line and a flash controller. It has no timer, no ADC, no DMA, no watchdog and no RTC. Every
timing source it owns is either the core clock or a value computed from the core clock at runtime.

---

## 1. The full clock tree

### 1.1 FACT — the tree as configured at run time

| Domain | Source | Divider | Register and bit | Frequency |
| --- | --- | --- | --- | --- |
| HSE | external crystal | — | `CRM_CTRL` `0x40021000` b16 = 1 | **12.000 MHz** |
| HSI / HICK | internal RC | — | `CRM_CTRL` b0 = 1 (still on) | 8.000 MHz (`0x7A1200`) |
| PLL reference | HSE | ÷1 | `CRM_CFG` `0x40021004` b17 (`PLLHSEPRE`) = 0 | 12.000 MHz |
| PLL multiplier | reference | ×6 | `CRM_CFG` b21:18 = `0b0100` (=4, meaning 4+2) | 72.000 MHz |
| **SYSCLK** | PLL | ÷1 | `CRM_CFG` b1:0 = `0b10` | **72.000 MHz** |
| AHB / HCLK / FCLK | SYSCLK | ÷1 | `CRM_CFG` b7:4 = 0 (`AHBDIV`, shift table `0x0800A578`) | **72.000 MHz** |
| APB1 / PCLK1 | HCLK | ÷2 | `CRM_CFG` b10:8 = `0b100` | **36.000 MHz** |
| APB2 / PCLK2 | HCLK | ÷1 | `CRM_CFG` b13:11 = 0 | **72.000 MHz** |
| Cortex-M4 core, NVIC, SysTick, DWT | HCLK | ÷1 | `SYST_CSR` `0xE000E010` = 6 (CLKSOURCE=1) | 72.000 MHz |
| SysTick / RTX5 tick | HCLK | ÷72 000 | `SYST_RVR` = `SystemCoreClock/1000 − 1` = 71 999 | **1 kHz** |
| Flash interface | HCLK | — | `FLASH_ACR` `0x40022000` = `0x12` | 2 wait states + prefetch |
| USART2 (pen) | PCLK1 | ×16 over BRR | BRR `0x753`, computed at runtime | 19 200 Bd |
| USART3 (host) | PCLK1 | ×16 over BRR | BRR `0x138`, computed at runtime | 115 200 Bd |
| USART1, UART4, UART5 | PCLK2 / PCLK1 | — | clocked only through the generic dispatcher | idle |
| GPIOA, GPIOB, pad-mux, EXINT | PCLK2 | — | APB2-enable writes `0x080057A6`, `0x080057AE`, `0x080075AE` | 72 MHz |
| PWR block | PCLK1 | — | `CRM_APB1EN` `0x4002101C` b28, pulsed at `0x08004CD4`/`0x08004CEA` | 36 MHz |
| **USB 48 MHz domain** | PLL output | ÷1.5 | `CRM_CFG` b22, b23, b27 = 0 | **48.000 MHz** |
| PLL range field | reference clock | — | `CRM_CFG` b26 = 1 (band 4 of 6 for 12 MHz) | n/a |

`SystemCoreClock` (the global at `0x200001BC`) ends up holding **HCLK**, not SYSCLK:
`sub_8004BD8` stores SYSCLK at `0x08004C86` and then immediately overwrites the same word with
`SYSCLK >> AHBshift` at `0x08004C8A`–`0x08004C94`. With AHB ÷1 the two are equal, so the distinction
is invisible here and would become visible the moment anyone sets `AHBDIV`.

### 1.2 FACT — the boot sequence, register by register

`SystemInit` = `sub_8004CCC`, called from the application reset handler at `0x08003986`. The
bootloader carries a byte-identical copy at `sub_8000E0C` (`0x08000E0C`).

| Address | Write | Effect |
| --- | --- | --- |
| `0x08004CD4` | `CRM_APB1EN |= 0x10000000`, then `0x08004CEA` clears it | pulse the PWR block clock (b28) |
| `0x08004CD8`–`0x08004CE2` | byte `0x40007050` \|= 4 | see §3 |
| `0x08004CF6` | `CRM_CTRL |= 1` | HSI on (already the reset source) |
| `0x08004CFC` | `CRM_CFG &= 0xE8FF000C` | SCLKSEL→HSI, AHB÷1, APB1÷1, APB2÷1, PLLMUL→0 |
| `0x08004D04` | `CRM_CTRL &= 0xFEF6FFFF` | HSEON = 0, **CSSON = 0** |
| `0x08004D0C` | `CRM_CTRL &= ~0x40000` | HSEBYP = 0 (crystal, not clock input) |
| `0x08004D12`–`0x08004D18` | `CRM_CFG &= 0x1700FFFF` | clears PLL fields **and the three USB-divider bits** |
| `0x08004D1C` | `CRM_+0x30 &= 0xFEFEFF00` | clears the GPIO-range clock-gate word |
| `0x08004D24` | `CRM_+0x08 = 0x9F0000` | clock-ready interrupts all masked |
| `0x08004D2A`–`0x08004D30` | `CRM_CTRL |= 0x10000` | HSE on |
| `0x08004D32`–`0x08004D4A` | poll `CRM_CTRL` b17, counter `0x3000` | ~86 k cycles ≈ 10 ms at HSI 8 MHz, then **give up** |
| `0x08004D56`→`0x08004D5C` | branch | if HSE did not stabilise: skip to `0x08004DC4` (VTOR only) — **SYSCLK stays HSI 8 MHz** |
| `0x08004D66` | `FLASH_ACR = 0x12` | LAT = `0b010` = 2 wait states, prefetch on |
| `0x08004D6C`–`0x08004D72` | `CRM_CFG &= ~0x3800` | APB2 = ÷1 |
| `0x08004D74`–`0x08004D7E` | `CRM_CFG &= ~0x700` | APB1 = ÷1 |
| `0x08004D80`–`0x08004D86` | `CRM_CFG \|= 0x400` | APB1 = ÷2 |
| `0x08004D88`–`0x08004D94` | `CRM_CFG &= 0x1FC0FFFF; \|= 0x110000` | PLLSRC = HSE, PLLMUL = 4 → ×6 |
| `0x08004D96` | `sub_8004B28(0xB71B00)` | PLL range from the 12 MHz reference → `CRM_CFG` b26 = 1 |
| `0x08004D9C` | `CRM_CTRL |= 0x1000000` | PLL on |
| `0x08004DA4` | poll `CRM_CTRL` b25 | **unbounded loop** — a PLL that never locks hangs here |
| `0x08004DAA`–`0x08004DC2` | `CRM_CFG &= ~3; \|= 2`, poll b3:2 == `0b10` | SYSCLK = PLL, unbounded second spin |
| `0x08004DC4` | `SCB->VTOR = 0x08000000` | see §7 open thread 3 |

`main` (`sub_80078D8`) then does: scatter-load (`sub_8009528` sets VTOR from the image header word),
**`SystemCoreClockUpdate()` at `0x080078DE`**, GPIO/pad bring-up, RTX start. Everything downstream —
SysTick reload, UART BRR, RTX timeouts — reads `SystemCoreClock`, so the whole software stack is
tier-agnostic by construction.

### 1.3 FACT — how the two divisors are decoded

`SystemCoreClockUpdate` (`sub_8004BD8`) does the decoding and is the only place the code knows what
its own clock is:

```
0x08004BDA  R0 = 0x40021004          ; CRM_CFG
0x08004BDE  SCLKSEL = CFG & 0xC
   == 0b10 (8)  -> PLL path          ; 0x08004BFE
   == 0b01 (4)  -> HSE direct        ; 0x08004C82 with 12 MHz
   == 0b00                                      ; 0x08004BEE, HSI/HICK path
PLL path:
0x08004C0E  multLo = (CTRL >> 18) & 0xF        ; PLLMUL low nibble
0x08004C22  multHi = (CTRL & 0x60000000) >> 25 ; two high bits, LSR #25
0x08004C32  mult   = multLo | multHi
            if multLo != 0xF: mult += 2 (3 if PLLSRC clear)   ; field + 2
0x08004C60  SYSCLK = ref * mult
AHB:
0x08004C88  shift = table[CFG>>4 & 0xF] at 0x0800A578
0x08004C90  HCLK  = SYSCLK >> shift
```

`0x0800A578` = `00 00 00 00 00 00 00 00 01 02 03 04 06 07 08 09` — i.e. index 0–7 ⇒ ÷1, then ÷2, ÷4,
÷8, ÷16, ÷64, ÷128, ÷256, ÷512. That is a completed 4-bit `AHBDIV` table, not a partial one: the
firmware's own decoder supports every divisor the field can express.

---

## 2. The USB 48 MHz leg — this is the load-bearing part

### 2.1 FACT — the divider is per-tier, and every tier lands on exactly 48.000 MHz

`sub_800A084` is the SDK's *"select the USB clock for the current SYSCLK"* routine, transcribed into
both images (app `0x0800A084`, bootloader `sub_80030CC`). Its whole body is a five-way compare of
`SystemCoreClock` followed by one write:

| Compare at | Constant | `SystemCoreClock` | Value written | `sub_8004BCC` does |
| --- | --- | --- | --- | --- |
| `0x0800A094` | `0x2DC6C00` | 48 000 000 | `0x00400000` | `CFG = (CFG & ~0x8C00000) \| 0x400000` |
| `0x0800A09C` | `0x8954400` | 144 000 000 | `0x08400000` | … \| `0x8400000` |
| `0x0800A0A2` | `0x5B8D800` | 96 000 000 | `0x00C00000` | … \| `0xC00000` |
| `0x0800A0A8` | `0x7270E00` | 120 000 000 | `0x00800000` | … \| `0x800000` |
| `0x0800A0AE` | `0x44AA200` | 72 000 000 | `0` | … \| `0` |
| fallthrough | — | anything else | — | **nothing is written** |

`sub_8004BCC` (`0x08004BCC`) is `CFG = (CFG & ~0x8C00000) | value` — one field, bits **22, 23 and 27**
of `CRM_CFG` (`0x40021004`). Five encodings, five tiers, and one arithmetic identity:

| SYSCLK | bits 23:22 | bit 27 | implied divider | output |
| --- | --- | --- | --- | --- |
| 48 MHz | `01` | 0 | ÷1 | **48.000** |
| 72 MHz | `00` | 0 | ÷1.5 | **48.000** |
| 96 MHz | `11` | 0 | ÷2 | **48.000** |
| 120 MHz | `10` | 0 | ÷2.5 | **48.000** |
| 144 MHz | `10` | 1 | ÷3 | **48.000** |

Every row divides to exactly 48 000 000 with zero remainder. That is not a coincidence five times
over; it is the definition of the field. **INFERENCE:** the field is `USBDIV` and the vendor's
encoding table is `{00:÷1.5, 01:÷1, 11:÷2, 10:÷2.5, 10|bit27:÷3}`. The naming needs the AT32F415
reference manual, which is not in this repo and was not fetched. The *arithmetic* is FACT: it closes
on all five rows and on nothing else.

### 2.2 FACT — the tier list is exactly the USB-legal lattice

With a 12 MHz crystal, SYSCLK = 12 × *m* for an integer multiplier *m*. USB FS needs 48 MHz and the
divider ladder can only deliver ÷1, ÷1.5, ÷2, ÷2.5, ÷3. Solving 12·*m* / *d* = 48 with *d* in that
set gives

```
d = 1.0 -> m =  4 -> 48     d = 2.0 -> m = 8 -> 96
d = 1.5 -> m =  6 -> 72     d = 2.5 -> m = 10 -> 120
                            d = 3.0 -> m = 12 -> 144
```

**The five constants in `sub_800A084` are not a performance ladder. They are the complete set of
HSE-crystal-multiple frequencies that can produce 48 MHz USB.** 150 MHz cannot appear on that list:
150/12 = 12.5 is not an integer multiplier from a 12 MHz crystal, and 150/48 = 3.125 is not in the
divider ladder. The highest legal entry is 144, and that is *why* 144 is the last constant — not a
silicon limit, a USB-arithmetic limit.

### 2.3 FACT — the 48 MHz domain is configured and then never used, on this die

Three independent observations, all `static:`:

1. **No USB register is ever read or written.** No literal points at the USB device block
   (`0x40005C00`), the OTG block (`0x40024000`) or `0x50000000`; a raw little-endian byte search of
   the whole 128 KiB finds none of those constants either. `memAccess.ts` finds no resolved store
   into any USB window.
2. **The OTG core is reset and left in reset.** `sub_800A084` finishes with
   `MOV R0,#0x1000; R1=1; BL sub_800496C` (`0x0800A0D2`), i.e. `0x40021014 |= 0x1000` — bit 12 of
   the AHB-reset register, the F1-lineage slot for *USB OTG FS reset*. No caller ever clears it.
3. **No AHB clock-enable write exists for USB at all.** The only clock-enable constants in either
   image are `APB2EN |= 0x1` (pad mux), `APB2EN |= 0x4`, `APB1EN |= 0x20000` (USART2),
   `APB1EN |= 0x40000` (USART3) and `APB1EN |= 0x10000000` (PWR). A peripheral with no clock enabled
   cannot be doing anything.

Both images do carry `ArteryTek / Custom HID / HID Config / HID Interface` descriptor bytes
(`0x080015C4` in the bootloader, `0x08005778` in the application), and the application's descriptor
dispatcher is reachable only through the USART3 parser (`XQ-05`). **INFERENCE:** this die produces
USB *descriptor content* for a link partner; it does not own the USB port. The 48 MHz divider write is
SDK boilerplate executed on the same branch that resets the OTG core — preparation for a mode the
image configures and holds down.

### 2.4 What must change if SYSCLK ever changes

In order of what breaks first:

1. **`CRM_CFG` bits 23:22 + 27** (the 48 MHz field). If SYSCLK moves, the divider must move with it
   or the 48 MHz leg lands on 32.0 / 36.0 / 48.0 / 57.6 / 66.7 / 72.0 MHz. The tier routine does this
   automatically — *if* it is reached and *if* SYSCLK is one of the five.
2. **`FLASH_ACR` at `0x40022000`.** Hardcoded `0x12` at `0x08004D66`; nothing recomputes it. This is
   the one register the tier routine does **not** touch.
3. **`CRM_CFG` b10:8 (`APB1DIV`) and b13:11 (`APB2DIV`).** Hardcoded ÷2 and ÷1 inside `SystemInit`;
   no later code writes them. Every tier above 72 MHz pushes PCLK1 and/or PCLK2 out of the band this
   template was written for.
4. Nothing else. SysTick reload, UART BRR and RTX timeouts are all derived from `SystemCoreClock` at
   run time and follow automatically.

---

## 3. The unidentified byte at `0x40007050`

**FACT — what the code does.** `0x08004CD8`–`0x08004CE2`:

```
LDR  R0,=0x40007050
LDRB R1,[R0]        ; read byte
ORR  R1,R1,#4       ; set bit 2
STRB R1,[R0]        ; write byte back
```

and it is bracketed by `CRM_APB1EN |= 0x10000000` / `&= ~0x10000000` (`0x08004CD4`, `0x08004CEA`).
The bootloader performs the identical sequence at `0x08000E18`–`0x08000E2A`, with the same bit, the
same order, the same neighbours. Nothing else in either image touches `0x40007xxx`: it is a one-shot
write, never read back, never cleared.

**FACT — where it lives.** `0x10000000` is an `APB1EN` bit (that register is confirmed by use:
`0x4002101C` is the register `sub_8004984` writes, and the same block's `0x40021018` / `0x40021010` /
`0x4002100C` are the APB2-enable / APB1-reset / APB2-reset registers the UART bring-up pulses). In
the F1-lineage register map this image follows exactly — `USART2` on APB1 b17, `USART3` b18, `UART4`
b19, `UART5` b20, `USART1` on APB2 b14, all confirmed by the dispatcher at `sub_8005050` — `APB1EN`
bit 28 is **PWREN**, and the block it gates sits at `0x40007000`.

**INFERENCE — what the bit is.** `0x40007050` is therefore `PWR + 0x50`: a PWR-block register one
byte wide, bit 2, written once before the HSE is enabled and before the PLL is programmed. The
structural facts (PWR block, byte access, before-HSE, bit 2 of a high offset) fit three candidates and
nothing in this image separates them:

| Candidate | Fits because | Fails to explain |
| --- | --- | --- |
| Core/LDO voltage or drive-strength trim | PWR block, set before the clock tree is raised, once | why a byte write and not a full register |
| USB 3.3 V regulator / USB LDO enable | the same function chain later touches the USB divider and resets the OTG core | why it also exists in a bootloader that only forwards descriptor bytes |
| HSE crystal drive / oscillator current boost | written between "PWR clock on" and "HSE on" | why bit 2 of an offset that high |

**NOT MEASURED.** The discriminator is the AT32F415 reference-manual page for the PWR block, or a
live read of `0x40007050` on the device. This ticket forbids device contact, and no manual text is in
this repo. What can be said without hedging: **it is not a clock divider, it does not scale with the
tier, and it carries no product intent — it is the vendor's `SystemInit` prologue, identical in a
bootloader and an application that share nothing else.**

---

## 4. Why 72 MHz — ranked

Evidence available in the image: the `SystemInit` template (identical in both programs), the five-tier
USB routine, `FLASH_ACR = 0x12`, and the fact that *nothing anywhere* reads or re-derives a clock tier
except those two functions.

| # | Reason | Confidence | Why |
| --- | --- | --- | --- |
| 1 | **Vendor template default, never revisited.** HSE 12 MHz, ×6, ACR 2 WS, APB1 ÷2, APB2 ÷1 is the F1-lineage 72 MHz recipe, present byte-for-byte in two independent programs in this flash | **high** | `sub_8004CCC` and `sub_8000E0C` agree instruction for instruction, including the dead `0x40007050` write. A bespoke decision would not survive into a bootloader |
| 2 | **72 is the zero-work tier.** The reset value of the 48 MHz field (`0b000`) is already ÷1.5, i.e. correct for 72; `FLASH_ACR = 0x12` is the 2-WS value; APB1 ÷2 gives 36. Nothing has to be computed for the image to be self-consistent | **high** | §2.1 row 2 and §1.2: the tier routine's 72 branch writes *zero*, meaning "leave the default alone" |
| 3 | **SDK/library default rather than a product choice.** `sub_800A084` is a verbatim vendor helper whose table exists to serve USB, and it is called once, late, on the updater-mode branch (`0x080065FC`, gated by `sub_800759C`), not at boot | **high** | the clock tree never consults the tier table; the tier table only fixes USB |
| 4 | **APB1 ceiling.** The template hardcodes APB1 ÷2. If this family's APB1 limit is 36 MHz, the template self-limits SYSCLK to 72 and a higher tier would require editing the divider, not just the multiplier | **medium — needs the RM** | If the limit were higher, the template would not be written this way |
| 5 | **Flash wait-state bound.** Not a limit at 72: 2 WS is comfortable. It becomes the binding constraint only above ~90 MHz | **low** | ACR is hardcoded, so the image cannot express an opinion about higher tiers |
| 6 | **Power/thermal bound.** No evidence in the image: no temperature read, no DVFS, no PWR reconfiguration at run time, one PWR byte written once. The device is bus-powered at 5 V and the radio-free workload is small | **low** | absence of evidence, stated as absence |
| 7 | **Built for a sibling part.** Refuted as the *explanation*, kept as a true observation: the image is a shared platform build (five UART channels, a generic channel/clock dispatcher, a generic pad layer) and travels across SKUs — but the tier is a property of the template, not of a sibling's silicon | **refuted** | Nothing in the image targets a different part number; the tier arithmetic is this part's USB arithmetic |

**The honest sentence:** 72 MHz is what the vendor's `SystemInit` produces when nobody edits it, and
72 is also the only tier that requires no edits anywhere else. Both statements point at the same
conclusion: this clock tree was inherited, not chosen.

---

## 5. What each tier would cost

All rows assume the same 12 MHz HSE and the same template, changing only what must change. `PLLMUL` is
`CRM_CFG` b21:18 = *m*−2; the flash column applies the family's documented 30 MHz-per-wait-state
ladder (**INFERENCE** — that table is not in this repo); the UART columns are computed from the
firmware's own BRR algorithm (§5.1), not from a datasheet.

| Tier | PLLMUL field | `CRM_CFG` value | AHB | APB1 (÷2) | APB2 (÷1) | Flash WS (inf.) | 48 MHz leg | BRR 19 200 @ APB1 | BRR 115 200 @ APB1 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 48 | `0b0010` = 2 | `0x580000` | 48 | 24 | 48 | 1 | ÷1 | `0x4E2`, 0.000 % | `0xD0`, +0.160 % |
| **72** | **`0b0100` = 4** | **`0x110000`** | **72** | **36** | **72** | **2** | **÷1.5** | **`0x753`, 0.000 %** | **`0x138`, +0.160 %** |
| 96 | `0b0110` = 6 | `0xD90000` | 96 | 48 | 96 | 3 | ÷2 | `0x9C4`, 0.000 % | `0x1A1`, −0.080 % |
| 120 | `0b1000` = 8 | `0xA10000` | 120 | 60 | 120 | 3 | ÷2.5 | `0xC35`, 0.000 % | `0x209`, −0.032 % |
| 144 | `0b1010` = 10 | `0x8690000` | 144 | 72 | 144 | 4 | ÷3 | `0xEA6`, 0.000 % | `0x271`, 0.000 % |

(`CRM_CFG` values carry `PLLSRC` b16 and the PLL-range bit b26 = `0x4000000` from
`sub_8004B28`; the 144 row also carries the USB field's high bit b27.)

**Per-tier notes.**

- **48 MHz.** APB1 = 24 MHz, so the pen link runs on the smallest PCLK1 in the ladder and every byte's
  interrupt overhead grows by 1.5× against 72. USB ÷1 needs no fraction; the 115 200 leg is at its
  worst (+0.160 %, still inside the ~2–3 % a UART tolerates).
- **72 MHz (current).** ACR 2 WS, PCLK1 36, PCLK2 72. Nothing is over clocked; nothing is tuned.
- **96 MHz.** First tier where the hardcoded APB1 ÷2 puts PCLK1 at 48 MHz. **INFERENCE:** if this
  family's APB1 ceiling is 36 MHz, this is the first tier that requires editing `APB1DIV` (÷4 → 24,
  which then changes every BRR) and the first that requires a third wait state.
- **120 MHz.** PCLK1 60 at ÷2. Flash needs 3 WS on the 30 MHz ladder. Dynamic power ≈ 1.67× the 72 MHz
  figure at the same voltage; if the part needs a core-voltage step at the top of its range, add the
  `PWR` write that this image does not make.
- **144 MHz.** PCLK1 72 at ÷2, and the 115 200 BRR becomes **exact** (`0x271`, 0.000 %) — 72 MHz
  PCLK1 / (16 × 115 200) = 39.0625, a terminating 12.4 value. 4 WS. This is also the last legal tier
  (§2.2). It is the only tier where both UARTs are exact at once.
- **150 MHz (not on the list).** Unreachable from a 12 MHz crystal with this PLL and this divider
  ladder: ×12.5 is not an integer multiplier, and no ladder divisor turns 150 into 48.

### 5.1 FACT — the BRR algorithm, and why 19 200 is exact at every tier

`sub_8004FAC` computes the UART divider at bring-up from the *runtime* PCLK, not from a constant:

```
0x08004FE6  sub_80049E4(SP+8)        ; recompute PCLK1 (SP+8) and PCLK2 (SP+0xC) from CRM
0x08004FF0  if uart == 0x40013800    ; USART1 -> use PCLK2
0x08004FFC  R2 = baud                ; channel config word
0x08005002  R0:R1 = PCLK * 1000
0x08005006  >>4                      ; PCLK/16 in 0.001 fixed point
0x0800500E  divide by baud           ; -> (PCLK/16)/baud * 1000
0x08005012  mant = q/1000, rem = q%1000
0x0800501A  frac = (rem*16)/1000     ; 4 fractional bits, round-half-up at rem*16%1000 >= 500
0x08005040  BRR = (mant<<4) | frac   ; -> UART+0x08
```

So `BRR = round(PCLK / (16 × baud))` in 12.4 format, recomputed on every bring-up. The two live
rates: the pen channel is forced to **19 200** at `0x08007614` (`MOV.W R1,#0x4B00`), the host channel
keeps its init value **115 200** (`0x1C200` at `0x20000000` and `0x20000010` in the scatter image).

19 200 is exact at every tier because each tier's PCLK1 is a multiple of 19 200 × 16 / 4; 115 200 is
only exact at 144. *This is the firmware's own arithmetic, replayed — not a vendor table.*

---

## 6. Subsystems that would **not** speed up if the core did

Ranked by how completely the timing escapes SYSCLK.

| Subsystem | Why it does not scale | Evidence |
| --- | --- | --- |
| **HSE crystal** | it *is* the reference; 12 MHz is fixed by the part on the board | `0xB71B00` at `0x08004D96` is the only crystal constant in the image |
| **USB 48 MHz domain** | deliberately re-divided per tier so it stays at 48.000; raising SYSCLK changes the divider, not the output | §2.1 |
| **Pen link, 19 200 Bd** | paced by the digitizer on the other end of the wire. A faster core shrinks the ISR per byte; it cannot make the pen send faster | `0x08007614`, `sub_8004FAC` |
| **Host link, 115 200 Bd** | paced by the far end, same argument | `0x1C200` init values |
| **The 1 kHz RTX tick** | derived from HCLK but *recomputed*: reload = `SystemCoreClock/1000 − 1`. A faster core means a bigger reload, same 1 ms | `0x0800478E`–`0x080047AE` |
| **All software timeouts** | same mechanism: RTX and every `osDelay`-style wait are in ticks, not cycles | `sub_8004BD8` feeding `dword_200001BC` |
| **External events (EXINT)** | the *arrival* rate is the pen's and the host's; only service latency scales | `0x40010400`, one line configured at `0x0800A0EC` |
| **Flash access, in nanoseconds** | per-access time is set by `FLASH_ACR`, not by SYSCLK; raising SYSCLK without raising LAT makes flash *slower* in ns | §2.4 |
| **PWR block** | gated by APB1 but its job is analogue (LDO/regulator), not timed | §3 |

**And what *does* scale:** core execution, NVIC latency, SysTick counting rate, PCLK1 (USART bit
clock and therefore the firmware's own per-byte headroom), PCLK2 (pad-mux writes, EXINT sampling),
flash *bandwidth in bytes/s* for a given LAT, and the FPU (single-cycle, so it scales with HCLK).

There is no LSE, no RTC, no watchdog and no ADC in either image (§0), so the classic
"independent clock" list is short here: **the only genuinely independent pacing in this device is the
crystal, the wire, and the host's USB frame — and two of those belong to other chips.**

---

## 7. `sub_800A084`'s dividers: what they are for, and what breaks if the tier is wrong

**What the dividers are for.** They are not core dividers, not APB dividers, and not flash
timing. All five values program **one field** (`CRM_CFG` b23:22 + b27) whose only job is to keep the
USB clock at 48.000 MHz as SYSCLK moves. The function is guarded by a one-shot byte
(`byte_20000533`, `0x0800A086`–`0x0800A090`) and runs from the updater-mode branch, once, at
`0x080065FC`. In the same breath it resets the OTG core (`0x0800A0D2`) and configures one GPIO/EXINT
line (`0x0800A0EC`–`0x0800A110`).

**Failure table.**

| Situation | What the divider field does | Consequence |
| --- | --- | --- |
| SYSCLK = one of the five, function reached once | correct divider for that tier | 48.000 MHz exactly |
| SYSCLK = one of the five, function **not** reached (guard already set, branch not taken) | field keeps whatever `SystemInit` left: `0b000` → ÷1.5 | wrong for every tier except 72 (e.g. 96 MHz → 64 MHz into USB) |
| SYSCLK **not** one of the five (HSI fallback at 8 MHz, or a patched multiplier such as ×5 = 60 or ×11 = 132) | fallthrough at `0x0800A0D2`, **no write at all** | field stays ÷1.5: 40 MHz at 60, 88 MHz at 132, 5.3 MHz at 8 — USB dead, and nothing reports it |
| Tier correct, `FLASH_ACR` stale | field is right | 48 MHz is fine; **flash** is the thing that breaks — a raised tier with 2 WS fetches garbage |
| Tier correct, `APB1DIV` stale | field is right | 48 MHz is fine; PCLK1 leaves its band, every BRR becomes wrong because `sub_8004FAC` trusts PCLK |
| Tier correct, clock tree never switched (HSE timeout path) | field written for the tier the code *thinks* it has | SYSCLK is 8 MHz HSI while `dword_200001BC` says whatever the decoder finds — and the decoder does find 8 MHz, so software timing stays honest while the USB leg is nonsense |

**The structural point:** the tier routine is a *USB* correction, not a clock-tree validator. It cannot
detect that ACR, APB1 or APB2 were left behind, and it silently does nothing when SYSCLK is off-list.
A tier change that touches only the multiplier is therefore guaranteed to be wrong in at least one
place, and probably two.

---

## 8. Open threads (what this dossier does not close)

1. **`0x40007050` bit 2** — needs the AT32F415 PWR register map, or one read of that byte with a
   debugger. Out of scope here (no device contact).
2. **The APB1/APB2 maxima** for this part — needed to say whether 96/120/144 are legal at ÷2 or need
   ÷4. Not in this repo; the datasheet was not fetched.
3. **`SCB->VTOR`** — `SystemInit` writes `0x08000000` at `0x08004DC4`, while the application's vectors
   live at `0x08003800`; `main` then writes VTOR again from the image header word (`sub_8009528`,
   `0x08009528`). Between those two points, an exception would dispatch into the bootloader's table.
   It works because nothing faults that early. Flagged, not resolved — it is not a clock question but
   it sits in the same function.
4. **Which pad clock enables GPIOB.** `APB2EN` is written with `0x1` and `0x4` only
   (`0x080057A6`, `0x080057AE`, `0x080075AE`), yet USART3's pins are configured on GPIOB
   (`0x40010C00` at `0x0800703A`). Either a path outside the three wrappers enables it, or GPIO clocks
   are ungated on this die. Unresolved; irrelevant to the frequencies above, relevant to anyone
   auditing the APB2 map.

---

## What this does not grant

This is evidence, not authority. Nothing here authorises a clock change, a flash write, a bootloader
interaction or any device contact — a clock change is a `device-write` and needs an active decision
that names it. The tier table in §5 is arithmetic about what *would* be required, not a recommendation
and not a measurement: no frequency in this document was observed on hardware, and every "scales to"
statement is inference from the register writes, not a benchmark. `XPD-RES-2026-12-08-c1-clock-tree`
is static analysis of `XA-f6e8eb565043` only; a second firmware revision would need its own pass.
