# Architecture — XP-Pen Deco MW (`IT850B`) Firmware & Retired RC

> **Scope & Safety Notice:** This document consolidates verified hardware, stock firmware, protocol, and patch-architecture findings for `XHW-01` (XP-Pen Deco MW, model `IT850B`). The experimental Performance RC (`rc-e8443d821d31`) documented in Section 9 is **RETIRED & UNSAFE — DO NOT FLASH**.

Every claim is tagged with its evidence class:

- **`Measured`** — observed directly on physical hardware with a named instrument/capture.
- **`Binary-derived`** — read directly from stock/built firmware bytes or disassembly at a cited address.
- **`Modelled`** — produced by offline simulation/replay; never validated on silicon.
- **`Hypothesis`** — reasoned inference not yet confirmed by measurement or board inspection.
- **`Superseded/Retired`** — disproven, replaced, or permanently retired.
- **`Unresolved`** — not established by any available evidence on disk.

---

## 1. Device Identity

| Property | Value | Class | Primary Source |
|---|---|---|---|
| Product & model | XP-Pen Deco MW, `IT850B` | `Measured` (owner) | `specs/devices/XHW-01-deco-mw.md` |
| Runtime USB VID:PID | `0x28BD:0x0936` (`bcdDevice=0x0000`, `bcdUSB=0x0200`) | `Measured` | `XA-376a67bc9faf`, `XA-b9089ba167c4` |
| Bootloader USB VID:PID | `0x28BD:0xFFF1` (`bcdDevice=0x0100`) | `Measured` + `Binary-derived` | `XPD-RES-2026-12-06-ic904-bootloader`, `0x20000190` (decompressed BL `.data`) |
| USB strings | `iManufacturer="Hanvon Ugee"`, `iProduct="Deco MW"`, serial redacted (R2) | `Measured` | `XA-b9089ba167c4` |
| Stock firmware string | `UG904_BPH0813B-A(AT32F415)1K (20250725(230227))` | `Measured` (vendor `info` query) | `XA-b9089ba167c4` |
| Stock flash SHA-256 | `f6e8eb5650433c5fb9589d985b1989c0181dbd65c37b0250d865e3aaaaf4c850` (131,072 B) | `Measured` | `XA-f6e8eb565043` (confirmed against `XA-e9f12ebab458`) |
| PCB revision | Unknown (`2AKDT-IT1060B` / `2AKDT-IT1060B-C` FCC family coverage) | `Unresolved` | `specs/devices/XHW-01-deco-mw.md`, `CL-31` |
| Digitizer controller | Hanvon Pentech `HW08xx` (`HW0868` 220 dots/s candidate; `HW08` literal at `0x0800A728`) | `Hypothesis` | `XHW-01`, `CL-34`, `CL-59`, `0x0800A728` |
| Physical active area | `8.000 x 5.000 in` (`203.2 x 127.0 mm`, 16:10; R11 prohibits firmware crop/downscale) | `Measured` (spec + R11) | `specs/devices/XHW-01-deco-mw.md` |

---

## 2. MCU, Clock Tree, FPU & RTOS

| Subsystem | Specification | Class | Primary Source |
|---|---|---|---|
| MCU | Artery `AT32F415` (ARM Cortex-M4F, USB OTG FS device) | `Binary-derived` + `Measured` | `XA-b9089ba167c4`, BL UTF-16 `0x200000EA`, UID `0x1FFFF7E8` |
| Main flash | 128 KiB at `0x08000000..0x0801FFFF` (`map`/`read` refuse above `0x0801FFFF`) | `Measured` | `XA-599b6d487c13`, `XA-f6e8eb565043` |
| System memory & option bytes | 18 KiB ROM bootloader; option bytes `0x1FFFF800..0x1FFFFBFF` (separate from main flash) | `Binary-derived` (vendor RM) | `specs/results/2026-12-09-incident-report/README.md` |
| Read-out protection (RDP) | Bootloader contains no `FLASH_OBR` (`0x4002201C`) or option-byte read | `Unresolved` (unobservable via BL) | `specs/results/2026-12-06-hwcampaign-w6-bootloader/README.md` §3b |
| Clock tree | HSE `12 MHz` (`0xB71B00`) -> PLL x6 -> `72 MHz` SYSCLK; `APB1 = 36 MHz` (`/2`); `APB2 = 72 MHz` | `Binary-derived` | `sub_8004CCC` (`SystemInit`), `sub_8004BD8`, `sub_800A084` |
| Flash wait states | `FLASH_ACR = 0x12` (2 wait states, prefetch enabled) | `Binary-derived` | `0x08004D66` (`sub_8004CCC`) |
| Hardware FPU | **Never enabled** — zero VFP mnemonics, no write to `CPACR` (`0xE000ED88`) | `Binary-derived` | `contradiction-ledger.md` `CL-76` |
| Hardware integer divide | Two `UDIV` instructions exist in stock (`0x08000C9C`, `0x0800478E`) | `Binary-derived` | `ic902-main-f6e8eb565043.bin`, `CL-117` |
| Kernel / RTOS | Application: Keil `RTX V5.5.3` (`0x0800A804`), 1000 Hz SysTick (`0x0800A4D4`); Bootloader: bare-metal superloop | `Binary-derived` | `2026-12-06-app-static-architecture`, `2026-12-06-hwcampaign-w6-bootloader` |
| Application concurrency | 1 thread (`"main"` at `loc_80065AC`, priority 32) + 3 periodic `osTimer`s (`10 ms`, `100 ms`, `10 ms`) | `Binary-derived` | `2026-12-06-app-static-architecture-3`, `-4` |
| Peripherals absent in app | `TMR1..5`, `ADC1/2`, `SPI1..3`, `I2C1..3`, `DMA1/2` (no reload/base accesses) | `Binary-derived` | `2026-12-06-app-static-architecture` §3, `-2` §3 |
| Watchdog | None armed (`0x40003000` absent; device never reset while fault-wedged) | `Binary-derived` + `Measured` | `2026-12-09-incident-report/README.md`, `CL-111` |

---

## 3. Flash Layout & Scatter Loading

The 128 KiB main flash (`0x08000000..0x0801FFFF`) has the following verified layout in stock (`XA-f6e8eb565043`):

| Region | Address Range | Size | Notes | Class |
|---|---|---|---|---|
| Bootloader code & data | `0x08000000..0x0800341F` | 13,344 B (13.03 KiB) | 92-entry vector table + 210 functions (~12.4 KB code) + CRC table (`0x0800324A`) + BL scatter table (`0x08003274`) + LZ stream (`0x08003298..0x08003419`) | `Binary-derived` |
| Bootloader padding | `0x08003420..0x080037FF` | 992 B | All `0xFF` inside the 14 KiB bootloader reservation | `Binary-derived` |
| Application | `0x08003800..0x0800AB07` | 29,448 B (28.76 KiB) | 92-entry vector table (`SP=0x200046C0`, `Reset=0x08003985`; 43 unused IRQs on `0x0800399E`), code, literal pools, HID mouse desc (`0x0800A9FF`), scatter table (`0x0800A810`) | `Binary-derived` |
| Scatter entry 1 span (`0xFF` in stock) | `0x0800AB08..0x0800ED3F` | 16,952 B (`0x4238`) | Listed as `src` of scatter entry 1 (`0x0800A4C0` zero-fill); all `0xFF` in stock and unused by `0x0800A4C0`, but conservatively reserved by `capstone_verify.py` after `CL-108` | `Binary-derived` |
| Proven-unowned free flash | `0x0800ED40..0x0801BFFF` | 53,952 B (52.69 KiB) | All `0xFF` in both stock dumps | `Binary-derived` |
| Settings / boot-state store | `0x0801C000..0x0801C7FF` | 2,048 B (2 KiB) | Two 1 KiB pages: active table (`0x0801C000`, 32 x 32 B records) + compaction journal (`0x0801C400`, 32 x 32 B slots). Both wiped by `cmd 2` (pages 98–99 of 111) | `Binary-derived` |
| Tail flash | `0x0801C800..0x0801FFFF` | 14,336 B (14 KiB) | `0xFF` in both dumps; `cmd 2` erases `0x0801C800..0x0801F3FF` (pages 100–110) and leaves `0x0801F400..0x0801FFFF` (3 KiB) untouched | `Binary-derived` |

### Application Scatter Table (`0x0800A810`, walked by `sub_8003DE8`)

| Entry | `src` | `dst` | `len` | Handler (`fn`) | Behaviour | Class |
|---|---|---|---|---|---|---|
| 0 | `0x0800A830` | `0x20000000` | `0x0488` (1,160 B) | `sub_8003E0C` | LZ-decompressed `.data` (721 compressed bytes -> 1,160 B RAM; holds USB descriptors, class table `0x200001C0`, USART configs `0x20000000`/`0x20000010`) | `Binary-derived` |
| 1 | `0x0800AB08` | `0x20000488` | `0x4238` (16,952 B) | `sub_800A4C0` | Zero-fill `.bss` (`MOVS R0,#0; STM R1!,{R0}; SUBS R2,#4; BNE`); fills up to `0x200046C0` (initial `SP`) without reading `src` | `Binary-derived` |

The bootloader uses the same LZ format (`sub_800020C` walking `0x08003274`: Entry 0 `0x08003298 -> 0x20000000`, `0x238` / 568 B from 386 compressed bytes; Entry 1 `0x08003420 -> 0x20000238`, `0x1BE8` / 7,144 B zero-fill up to bootloader `SP=0x20001E20`). Because `.data` is LZ-compressed in both images, raw flash string/literal scans produce false negatives (`CL-03`, `CL-16`, `2026-12-06-campaign-w5-reportpath` §2).

---

## 4. Boot Sequence, Boot Gate & Fault Handling

### 4.1 Reset Entry & Bootloader Decision (`Binary-derived`)

1. **Reset vector (`0x08000000`):** `SP = 0x20001E20`, `Reset = 0x08000185` (`Reset_handler` at `0x08000184`) -> calls `sub_8000E0C` (`SystemInit`) -> branches to `0x08000170` (loads `SP = 0x20001E20`, calls `sub_800020C` scatter-loader) -> jumps to `sub_80029C4` (`main`).
2. **Store & pin initialization:** `sub_80029C4` calls `sub_8002748` (enables `GPIOA` clock via `sub_8002530` -> `sub_8000BE0`; sets **PA15** pulled-up input via `sub_80024D8(GPIOA, 15, 1)` at `0x08002788`; sets **PA4** pulled-down at `0x08002794`), then `sub_8002810` (replays compaction journal from `0x0801C400` if non-blank), then `sub_800290C(1)` (searches `0x0801C000` for first valid parameter `id=1` record with `rec[0x1E]==0xFF` and valid 8-bit `sum8` at `rec[0x1F]`).
3. **Boot decision (`0x080029DC..0x08002A44`):**
   - If no valid `id=1` record exists (blank/erased/corrupt store), `loc_8002A02` zeroes the 12-byte RAM state struct at `0x20000270..0x2000027B` (`state = 0`).
   - **Branch A (`state == 1` or `state == 3`, `0x080029EC`):** tests PA15 via `sub_80024C0(GPIOA, 15)` (`sub_8000A08` reads `GPIOA->IDR` directly); if `PA15 != 0` (`CBNZ` at `0x080029FC`), enters DFU (`R5 = 1`).
   - **Branch B (`state == 0`, `2`, or absent, `0x08002A0E`):** tests PA15 at `0x08002A2E` (`CBZ R0, 0x08002A44` at `0x08002A32`). If **`PA15 == 0` (low)**, sets `R5 = 1` and enters DFU, bypassing the application. If **`PA15 != 0` (high)**, calls `sub_8002710()`.
   - When `state == 1` in DFU, the superloop increments `RAM[0x2000025C]` until `tick > 0x41FFFF` (4,325,375 iterations), then calls `sub_8002BAC()` to persist `state = 0` and jump to the application (`2026-12-08-cl17-recovery/README.md` §3).

### 4.2 Application Stack-Pointer Gate (`sub_8002710`, `Binary-derived`)

```text
0x08002710:
  sp = *(u32*)0x08003800
  if ((sp & 0x2FFE0000) != 0x20000000) return;  // no checksum, no length, no signature
  PSP = sp; CONTROL = 0; ISB; MSP = sp;
  bx *(u32*)0x08003804;                         // jump to app Reset_handler (0x08003985)
```

If `0x08003800` holds a RAM-shaped word over erased or broken code, the gate passes and jumps into a crash. Conversely, if `sub_8002710` returns with `state = 0` and `PA15 = 1`, `R5 = 0`, leaving the bootloader enumerating as `28BD:FFF1` with its command pump (`sub_8002BF0` at `0x08002A80`) disabled (`2026-12-08-cl17-recovery/README.md` §3.2).

### 4.3 Fault Handling (`Binary-derived`)

| Vector | Address | Handler | Behaviour |
|---|---|---|---|
| Bootloader `HardFault` | `0x08000A2C` | `fe e7` (`B .`) | Infinite loop |
| Application `HardFault` | `0x08004608` | `fe e7` (`B .`) | Infinite loop |
| Application `NMI` | `0x080046EE` | `70 47` (`BX LR`) | Immediate return; cannot preempt an active HardFault |

---

## 5. USB OTG FS & HID Collections

### 5.1 OTG FS Controller & Interrupt Topology (`Binary-derived`)

- **Base & registers:** `0x50000000` (core), `0x50000800` (device global), `0x50000900 + 0x20n` (IN EPs), `0x50000B00 + 0x20n` (OUT EPs), `0x50001000 + 0x1000n` (FIFOs), initialized in `sub_800646A` (`2026-12-06-app-static-architecture-2` §1).
- **`GINTMSK` (`0x50000018`):** `sub_800635C` writes `0x80000800` (`0x08006374`) and ORs `0x003C3818` (`0x0800637A`), yielding **`0x803C3818`** (bits 3, 4, 11, 12, 13, 18, 19, 20, 21, 31). **Bit 3 (`SOFM`) is enabled in stock**, raising IRQ 67 every 1 ms USB frame (`CL-113`).
- **IRQ 67 (USB OTG FS):** vector slot 83 (`0x080050E8` -> `B.W sub_80052A4` at `0x080050EA`). Dispatches via `[0x20000234]` (`0x20000208`) slot `+0x0C` -> `sub_8005B78` -> `otg[+0x5E4]` (`0x200001C0`) slot `+0x1C` -> `sub_8009F8C` (checks busy byte `0x20000588` and configured state `otg[+0x112] == 3`) -> `sub_8006B40` (pops dual report rings `0x20000038` / `0x20000024`) -> `sub_800A140` -> `sub_8009E3C` -> `sub_80051F8` (DWORD-rounded FIFO push `sub_800652E`; 12-byte report = 3 words, no padding).
- **IRQ 42 (USB wakeup):** `0x080050F4` acknowledges EXINT line 18 and returns; never patched in RC.

### 5.2 Runtime Collections (`28BD:0936`, Full Speed 12 Mbps, `wTotalLength = 91`)

Verified identically from live capture (`XA-376a67bc9faf`, `W16` `XA-0f845c07784c`) and decompressed `.data` at `0x20000070` (`2026-12-06-campaign-w5-reportpath` §2.2, §7):

| Interface | Collection / Usage | EP IN (`bInterval`) | EP OUT (`bInterval`) | Report Lengths (HID Caps) | Role | Class |
|---|---|---|---|---|---|---|
| `MI_00` (`if=0`) | `0x0001:0x0002` (abs mouse, RID 9), `0x0001:0x0002` (rel mouse, RID 1), `0x0001:0x0006` (keyboard, RID 6) | `0x81`, 8 B (`1` ms) | — | In 8, Out 0 (`repDesc=177 B`) | Mouse/keyboard; `MI_00` also handles `GET_DESCRIPTOR(STRING, 0xC8)` DFU trigger (`0x08009FFE`) | `Measured` + `Binary-derived` |
| `MI_01` (`if=1`) | `0x000D:0x0002` (pen digitizer, RID 7) | `0x82`, 10 B (`1` ms) | — | In 10, Out 0 (`repDesc=113 B`) | Standard HID pen interface (unused in P1 captures) | `Measured` + `Binary-derived` |
| `MI_02` (`if=2`) | `0xFF0A:0x0001` (vendor, RID 2) | `0x83`, 12 B (`1` ms) | `0x03`, 64 B (`20` ms) | In 12, **Out 33** (`repDesc=36 B`) | **Live 12-byte pen report stream** (`EP 0x83`); vendor OUT (`0x02 <cmd> <arg>`, 1-byte RID + 32-byte payload, validated at `0x0800A29C` `CMP R0,#2`) | `Measured` + `Binary-derived` |

### 5.3 Bootloader Collection (`28BD:FFF1`, `wTotalLength = 66`)

| Interface | Usage | EP IN (`bInterval`) | EP OUT (`bInterval`) | HID Caps | Class |
|---|---|---|---|---|---|
| `if=0` | Generic Desktop / Keyboard (`RID 6`) | `0x81`, 8 B (`3` ms) | — | Keyboard stub | `Binary-derived` |
| `if=1` | `0xFF00:0x0001` (vendor framed) | `0x82`, 64 B | `0x02`, 64 B | **`in=65, out=65`** (64-byte payload with no Report ID item; Windows prepends byte `0x00` report-ID slot, frame starts at offset 1) | `Measured` + `Binary-derived` |

---

## 6. Serial Transport (`USART2` Digitizer & `USART3` RF SoC)

### 6.1 `USART2` (`0x40004400`, IRQ 38) — Digitizer Link (`Binary-derived`)

- **Boot default baud:** **`115200 8N1`** (`0x0001C200` in decompressed `.data` at `0x20000000`, opened at boot via `0x08006806` -> `sub_8007000(1)`). No hardware or software flow control (`CL-79`).
- **Host-open baud change:** `sub_8006B28(1, 0x4B00)` (`19200` exact: `BRR = 117 + 3/16` against `36 MHz / 16 = 2.25 MHz`) is called **only** inside `sub_8007604` (`0x08007614`), triggered by host `MI_02` vendor OUT commands `0xB2 02 <M>` or `0xCC` (`M=0`). `sub_8007604` asserts `F0=1`, lowers `USART2` to `19200`, pulses GPIO, and sends the `HW08` init block from `0x0800A728` (32 B on flash starting `48 57 30 38 aa 55 55 aa ...`, transmitted with byte 5 replaced by `M`). While `M != 0`, non-`B2 02` vendor requests copy 25 usable payload bytes (of 32 copied from `&buf[1]`) to `0x20001565` for deferred raw `USART2` TX (`CL-69`, `CL-73`).
- **Why captures ran at 115200 (`Measured` + `Binary-derived`):** All four P1 captures emitted up to `210.91 Hz` (`205.48 Hz` distinct), which exceeds the `192.00 frames/s` ceiling of 10-byte frames at 19200 (`CL-79`). At 115200 8N1, a 10-byte frame takes `0.868 ms` (`18.4%` wire utilisation; `1,152 frames/s` capacity).
- **Framing & parser (`sub_800990C`):** **10-byte** pen frames (`CMP R4,#0xA` at `0x080099D8`; `buf[9]` supplies `X&3`, `Y&3`, contact latch; 13-byte extended handshake frame checks `buf[8] == M`). RX ISR (`0x08004EC4`) writes 256-byte ring `0x200010C0`; `sub_800990C` dispatches `0xA0`, `0x80`, and a 58-case `0xC0..0xF9` stride-2 jump table (32 live headers), draining the ring via `sub_8007108(1)` (whole-buffer zero on flush/overflow). Note a firmware off-by-one: gate `0x0800992A` checks `count >= 9` before `0xA0` copies 10 bytes (`CL-61`).
- **Coordinate transform & 12-byte HID report (`sub_800A1B8`, `sub_80069A8`):**
  - Native digitizer space is `110 counts/mm` (`22352 x 13970`, 15-bit X / 14-bit Y).
  - `sub_800A1B8` scales to wire coordinates at **`200 counts/mm` (`5080 LPI`)** via `floor(raw * 20 / 11)` (`0..40640` X, `0..25400` Y — Window C reached `X=33078`, requiring 16-bit unsigned X; `CL-63`, `CL-85`).
  - Wire report bytes: `[0]=0x02` (RID), `[1]` type (`0xA0` hover, `0xA1` tip, `0xC0` OOR, `0xF2` idle heartbeat), `[2..3]=X` (u16 LE), `[4..5]=Y` (u16 LE), `[6..7]=pressure` (`13-bit 0..8191` + `8192` bias, unscaled), `[8..9]=tilt` (`(x & 0x7F) ^ 0x7F`, clamped `±0x3C`), `[10..11]=0x00` (unused across all 9,677 captured reports).

### 6.2 `USART3` (`0x40004800`, IRQ 39) — RF SoC Bridge (`Binary-derived` + Regulatory Exhibits)

- **Baud:** `115200 8N1` (`0x0001C200` at `0x20000010` in decompressed `.data`, untouched by `sub_8006B28`).
- **Protocol path:** RX ISR (`0x08004EF8`) -> ring `0x200012C0` (256 B) -> `0x080098A6` -> `0x55 0x56` packet dispatcher `sub_8009BC4`, which handles radio state, identification, messaging, and calls `sub_8008834` (the transport-agnostic USB descriptor dispatcher).
- **Recovery relevance:** `sub_8009BC4` contains **no route** to DFU or software reset (`0x0800654C`), and regulatory exhibits establish no RF-to-AT32 reset wiring (`2026-12-09-incident-report` Addendum 4).

---

## 7. GPIO Table, Express Keys & Power Domain

- **Configured-line table (`0x0800A64C`, `Binary-derived`):** 11 rows x 20 bytes, walked by `sub_8006C5C`. Rows reference `PA4` (id 4), `PB15` (id 15), `PA8` (id 8), `PB9..PB3` (ids 9..3), and **`PA15` (row 10, id 15, active low)**.
- **EXINT vs polling (`Binary-derived`):** The EXINT callback table `0x200015E4..0x2000160C` lies in zero-filled `.bss` and has **zero writers** anywhere in the image (`2026-12-06-campaign-w5-reportpath` §4). Keys and `PA4` are polled by RTX timers instead (`sub_80095B0` 10 ms key scanner; `sub_8009750` 100 ms loop reading row 0 `PA4`).
- **Power & button mapping (`Binary-derived`):**
  - `PA4` (row 0, active high): power button, handled by application firmware.
  - `PA5`: power hold rail — driven high at startup (`0x08006AE4`), driven low on shutdown (`0x08006776`).
  - `PA15` (row 10, active low): application callbacks `0x0800A48C` / `0x0800A49C` set/clear logical button bit `0x80` (8th express key).
  - **Caveat (`Unresolved`):** While `PA15 -> 0x80` and the bootloader's direct `GPIOA->IDR` read (`0x08000A08`, `0x08002A2E`) are `Binary-derived`, **physical PCB wiring of an express key directly to PA15 on this board revision is unverified** (`XHW-01`, `16-A3`).
- **Battery & reset (`Measured` + `Binary-derived`):** `IT850B` contains an internal battery (`1000 mAh / 3.7 V` per vendor spec). Removing USB VBUS does **not** guarantee an MCU reset (`2026-12-09-incident-report` Addendum 2). Software reset (`0x0800654C`, writes `SCB->AIRCR` `0xE000ED0C`) is reachable only from live running code, and USB bus reset (`0x08005594`) never asserts `NRST`.

---

## 8. Resident Bootloader Protocol (IC-902 Framed)

Transported on `28BD:FFF1` (`FF00:0001`, 64-byte framed payload behind report ID `0x00`, `Binary-derived` + `Measured`):

- **Framing (`sub_8002BF0` RX, `sub_80031A0` TX):** `SOF = 0x01`, `EOF = 0x04`, `ESC = 0x10` escaping `{0x01, 0x04, 0x10}`, trailing 2-byte CRC-16/CCITT-FALSE (`init 0x0000`, poly `0x1021`, nibble table `0x0800324A`).
- **Entry:** `HidD_GetIndexedString(MI_00, 0xC8)` sets event bit 30 at `0x08009FFE` (`GetLastError = 31` / `ERROR_GEN_FAILURE` is normal because the device tears down USB mid-request; `MI_02` is inert).
- **Idle timeout:** Measured at **~10.75 s** between Windows PnP `0936 <-> FFF1` transitions when idle (`CL-119`); stayed open **~8m40s** (`~520 s`) during continuous 131 KiB `cmd 4` dump traffic (`~250 B/s`, matching `0x41FFFF` loop ticks slowed by command servicing in `2026-12-08-cl17-recovery`).
- **Command dispatch (`TBB` at `0x08002D00`, `Binary-derived` + `Measured`):**

| Cmd | Request Payload | Wire Reply | Firmware Behaviour & Hazards |
|---|---|---|---|
| `1` info | `{0x01}` | `{0x01, 0x01, 0x00}` (len 3) | Hardcoded status=1, state=0 (`0x08002D0A`); does not read live store state. |
| **`2` erase** | `{0x02}` | **None observed on wire** | Persists `state = 3` (`0x08002D22`), then calls `sub_80023F8(0x08003800, 0x6F)` — ascending erase of **111 x 1 KiB pages (`0x08003800..0x0801F3FF`)**, **wiping the settings store & journal (pages 98–99)**. Status byte at `0x08002D32` sits outside `len=1`; live device sends no reply (`CL-116`, `CL-119`). **Always verify blank by `cmd 4` read-back.** |
| `3` program | `{0x03, chunk_len, seg_be16, type, data[], sum8}` | `{0x03}` (len 1) | Writes `0x08003800..0x0801FFFF` (`< 0x1C800` offset). **`R0` flash status is discarded at `0x08002DDE`**, and bad `sum8` / out-of-range chunks silently skip while still returning `{0x03}` (`CL-111`, `CL-116`). |
| **`4` range CRC** | `{0x04, addr:u32, len:u16}` | `{0x04, crc_lo, crc_hi}` | Reads flash directly (`sub_80025AC`). **Length is `LDRH.W` (16-bit) at `0x08002E1E`** — `0x20000` truncates to `0`, returning `0x0000`. Valid for `len <= 0xFFFF` (e.g., 32 x 4 KiB spans). **Only on-device verification oracle.** |
| `5` finalize | `{0x05}` | None on passing gate | `sub_8002BAC`: if `state != 0`, persists `state = 0`, deinits USB (`sub_8002E88`), and calls `sub_8002710` to boot application. `xppen-tools.exe exit-dfu` fails host-side pre-flight (`[ERROR] Bootloader runtime identity is invalid`) before sending `cmd 5`. |

---

## 9. Retired Performance RC Architecture (**RETIRED & UNSAFE**)

> **WARNING (`Superseded/Retired`):** `artifacts/builds/rc-e8443d821d31.bin` (`sha256: e8443d821d314bda1a86e462dff63ec877f4db5c0c98e7a7baabdd39e72ee33c`, 771 changed bytes) is **RETIRED & UNSAFE. NEVER FLASH IT.** It contains a fatal USB interrupt pointer dereference in every mode (including Mode 0) plus unbalanced stack returns in helper functions.

### 9.1 Caves, Hooks & State Block (`Binary-derived` from `scripts/patches/rc/` & `rc-e8443d821d31.manifest.json`)

| Component | Cave Address (Size) | Hook Site -> Replacement | Purpose |
|---|---|---|---|
| `header` (`headervalidate`) | `0x0800F4A0` (42 B) | `0x080099A0` `LDRB R0,[R5]; CMP R0,#0xA0` -> `B.W 0x0800F4A0` | Validates USART2 frame header byte against `{0x80, 0xA0, 0xC0..0xF9}` |
| `sof_tick` (`sof.s`) | `0x0800F600` (110 B) | `0x080050EA` `B.W 0x080052A4` -> `B.W 0x0800F600` *(Note: source comments say `BL`, actual opcode is `B.W` `0a f0 89 ba`)* | Magic-guards `0x200046E0`, increments `sofTick` on SOF, arms `EP 0x83` via `0x08009F8C` in modes 1–7, tail-branches to `0x080052A4` |
| `rc_emit` (`emit.s`) | `0x0800F800` (346 B) | `0x08009FA0` `BL sub_8006B40` -> `BL 0x0800F800` | Mode 0 calls stock `sub_8006B40`; modes 1–7 run 4/2/1 SOF divider, cache/stale (`64` ticks, clears byte 1 bit 0), REAL/SYNTHETIC split |
| `rc_extrap` (`extrap.s`) | `0x0800FC00` (232 B) | Called from `rc_emit` `synthetic` arm | Bounded causal extrapolation (`now + d * min(age,5) / dt`, `prevDt` in `1..7`, `L1(d)*5 >= dt*8`, 800-count / 4 mm L1 ball, clamped to `40640 x 25400`) |
| `selector` (`selector.s`) | `0x0800FD00` (32 B) | `0x0800A2E0` `SUB.W R0,R1,#0xB0` -> `B.W 0x0800FD00` | Intercepts `MI_02` vendor OUT `02 B9 <mode>` (`byte & 7` -> `0x200046E0`), forwards all other commands to `0x0800A2E4` |

**RAM State Block (`0x200046E0..0x200046FF`, 32 B above initial SP `0x200046C0`):**
`+0x00` `mode` (u8: bits 0–1 cadence `0=native, 1=250, 2=500, 3=1000 Hz`; bit 2 extrapolation-off -> `4..7`), `+0x01` `prevDt` (u8), `+0x02` `sofTick` (u16), `+0x04` `lastEmit` (u16), `+0x06` `cacheValid` (u8), `+0x08` `cacheTick` (u16), `+0x0C..+0x17` 12 B cached report, `+0x18/+0x1A` `prevX/prevY` (u16), `+0x1C` `magic` (`0x31504458` `"XPD1"`).

### 9.2 Fatal Defects (`Binary-derived` + `Measured` Crash)

1. **Fatal USB IRQ pointer dereference (`0x0800F62C..0x0800F63C`, `CL-120`):**
   Stock `0x08006414` receives `r0 = 0x20000628` (the OTG object base) and loads `r0 = [r0, #0x0C]` (MMIO `0x50000000`). `sof_tick` instead executed:
   ```text
   0x0800F62C  movw/movt r0, #0x20000628
   0x0800F634  ldr r0, [r0]        ; BUG: loads config word *(0x20000628) as pointer
   0x0800F636  cmp r0, #0 ; beq ...
   0x0800F63A  ldr r0, [r0, #0xc]  ; dereferences non-pointer -> HardFault (B .)
   ```
   Because `*(0x20000628) == 0` at reset, the tablet enumerated as `28BD:0936`; once stock USB init wrote a non-zero configuration word to `0x20000628`, the very next USB interrupt faulted into `HardFault_handler` (`B .`) in **every mode including Mode 0**.
2. **Unbalanced stack returns & misaligned pushes (`emit.s`, `extrap.s`, `CL-120`):**
   - `refresh` (`0x0800F898`) and `loadStale` (`0x0800F958`) execute `push {r4, lr}` (8 B) and return via `pop {pc}` (4 B), popping saved `r4` into `PC` and leaking `lr`.
   - `rc_emit` (`0x0800F800`) and `rc_extrap` (`0x0800FC00`) both execute `push.w {r4-r9, lr}` (7 registers = 28 B), leaving `SP` 4-byte aligned rather than 8-byte aligned (contrary to source comments claiming 24 B).
3. **Why static checks passed:** 270 Capstone checks (`capstone_verify.py`) and 660/425 unit/model tests checked instruction decoding, branch targets, and TypeScript arithmetic; none executed the integrated Thumb interrupt path with live register state.
