# Consolidated Findings — XP-Pen Deco MW (`IT850B`)

All confirmed, negative/corrected, modelled, retired, and unresolved findings from the `XHW-01` reverse-engineering campaign, baseline captures, and Performance RC experiment.

Evidence tags used throughout: **`Measured`** (physical device/capture) · **`Binary-derived`** (stock/built bytes at cited address) · **`Modelled`** (offline simulation/replay, never validated on silicon) · **`Hypothesis`** (reasoned, unconfirmed) · **`Superseded/Retired`** (overturned or withdrawn) · **`Unresolved`** (open).

---

## 1. Confirmed Findings (`F-01` .. `F-58`)

### A. Firmware Architecture

| ID | Finding | Class | Primary Source |
|---|---|---|---|
| `F-01` | Application starts at `0x08003800` (`SP=0x200046C0`, `Reset=0x08003985`, `29,448` B to `0x0800AB07`) | `Binary-derived` | `XA-f6e8eb565043`, `2026-12-06-application-located-and-verified` |
| `F-02` | Bootloader occupies `0x08000000..0x0800341F` (`13,344` B = `13.03 KiB`, incl. ~12.4 KB code; `992` B `0xFF` padding to `0x080037FF` in 14 KiB reservation) | `Binary-derived` | `2026-12-06-hwcampaign-w6-bootloader` §2.1 |
| `F-03` | Settings / boot-state store at `0x0801C000..0x0801C7FF` (`2 KiB`: 1 KiB table + 1 KiB compaction journal = 64 x 32-byte slots) | `Binary-derived` | `2026-12-08-cl17-recovery` §1 |
| `F-04` | Boot gate `sub_8002710` checks only `(SP & 0x2FFE0000) == 0x20000000` (no CRC, length, or signature) | `Binary-derived` | `0x08002710`, `2026-12-06-hwcampaign-w6-bootloader` §3e |
| `F-05` | `HardFault_handler` is `B .` (`fe e7`) at `0x08000A2C` (bootloader) and `0x08004608` (application) | `Binary-derived` | `ic902-main-f6e8eb565043.bin` |
| `F-06` | No watchdog armed (`0x40003000` absent; device never reset while fault-wedged) | `Measured` + `Binary-derived` | `2026-12-09-incident-report/README.md` |
| `F-07` | Initialised `.data` is LZ-compressed (`0x0800A830`, 721 -> 1,160 B at `0x20000000`; bootloader `0x08003298`, 386 -> 568 B) | `Binary-derived` | `2026-12-06-campaign-w5-reportpath` §2, `w6-bootloader` §0 |
| `F-08` | App scatter entry 1 (`0x0800A810+16`, `fn=0x0800A4C0`) is zero-fill (`MOVS R0,#0; STM R1!,{R0}`), not copy | `Binary-derived` | `0x0800A4C0`, `2026-12-06-campaign-w5-reportpath` §2.1 |
| `F-09` | Application RTOS is Keil `RTX V5.5.3` (`0x0800A804`), 1 kHz SysTick (`0x0800A4D4`), 1 thread + 3 `osTimer`s (10/100/10 ms) | `Binary-derived` | `2026-12-06-app-static-architecture`, `-3`, `-4` |
| `F-10` | Vector table has 92 entries (76 external IRQs); 43 point to shared infinite-loop stub (`0x0800399E`), 21 distinct handlers | `Binary-derived` | `2026-12-06-app-static-architecture` §3 |

### B. Clock and CPU

| ID | Finding | Class | Primary Source |
|---|---|---|---|
| `F-11` | HSE `12 MHz` -> PLL x6 -> `72 MHz` SYSCLK; `APB1 = 36 MHz`, `APB2 = 72 MHz` | `Binary-derived` | `sub_8004CCC`, `sub_8004BD8`, `sub_800A084` |
| `F-12` | `FLASH_ACR = 0x12` (2 wait states, prefetch on) | `Binary-derived` | `0x08004D66` |
| `F-13` | Hardware FPU is never enabled (0 VFP instructions, no `0xE000ED88` write); integer arithmetic throughout | `Binary-derived` | `contradiction-ledger.md` `CL-76` |
| `F-14` | Two `UDIV` instructions exist in stock (`0x08000C9C` `udiv r2,r3,r2`; `0x0800478E` `udiv r0,r1,r0`), correcting `CL-117` | `Binary-derived` | `ic902-main-f6e8eb565043.bin`, `CL-117` |

### C. USB

| ID | Finding | Class | Primary Source |
|---|---|---|---|
| `F-15` | USB OTG FS core base is `0x50000000` (built via `MOV.W`/`ORR.W` and `sub_800646A` offsets) | `Binary-derived` | `2026-12-06-app-static-architecture-2` §1 |
| `F-16` | `GINTMSK = 0x803C3818` (`0x80000800` at `0x08006374` OR `0x003C3818` at `0x0800637A`); bit 3 (`SOFM`) is set in stock | `Binary-derived` | `ic902-main-f6e8eb565043.bin`, `CL-113` |
| `F-17` | IRQ 67 (`0x080050EA` -> `sub_80052A4`) drives pen emission (`sub_8005B78` -> `sub_8009F8C` -> `sub_8006B40` -> `sub_800A140`) | `Binary-derived` | `2026-12-06-campaign-w5-reportpath` §3.5 |
| `F-18` | IRQ 42 (`0x080050F4`) is OTG wakeup (acks EXINT 18 and returns); separate from IRQ 67 | `Binary-derived` | `2026-12-09-incident-report` Addendum 4 |
| `F-19` | Five runtime HID collections; `MI_02` (`0xFF0A:1`) declares `EP 0x83` IN `12 B` (`bInterval=1`), `EP 0x03` OUT `64 B` (`out=33`, `bInterval=20`) | `Measured` + `Binary-derived` | `XA-376a67bc9faf`, `2026-12-06-hwcampaign-w16-capture` §1, `0x20000070` |
| `F-20` | Runtime vendor OUT report ID is **`2`** (`CMP R0,#2` at `0x0800A29C`); frame `02 B9 <mode>`, 33 bytes on wire | `Measured` + `Binary-derived` | `CL-118`, `apps/louise/CONTRACT.md` |
| `F-21` | Bootloader `28BD:FFF1` (`FF00:0001`) exposes `in=65, out=65` with Windows zero report-ID byte `0x00` | `Measured` | `XPD-RES-2026-12-06-ic904-bootloader`, `3398897` |
| `F-22` | Bootloader HID descriptor (`0x20000000`, 69 B in decompressed BL `.data`) declares 64-byte I/O with no Report ID item | `Binary-derived` | `2026-12-06-hwcampaign-w6-bootloader` §2.4 |

### D. Pen Reporting (`XHW-01`, Stock Baseline `P1`)

| ID | Finding | Class | Primary Source |
|---|---|---|---|
| `F-23` | `EP 0x83` carries 12-byte reports (`9,677 / 9,677`); byte `[1]` class (`0xA0` hover, `0xA1` tip, `0xC0` OOR, `0xF2` idle) | `Measured` | `2026-12-06-hwcampaign-w16-capture` §1, `CL-118` |
| `F-24` | Stock emission cadence across four 12 s windows: `210.91` (A), `210.81` (B), `182.01`/`182.09` (C), `202.25` (D) Hz | `Measured` | `parseUsbpcap.ts`, `captureReport.ts` (`W16`) |
| `F-25` | Steady inter-report period is `~4.716 ms` (`212.0 Hz`); whole-window mean intervals are `4.741 / 4.744 / 5.492 / 4.944 ms` | `Measured` | `CL-64`, `captureReport.ts` |
| `F-26` | Stationary Window A has **`79.3%`** (`79.35%`) byte-identical consecutive duplicates and a longest identical run of **`283`** (`1.33 s`) | `Measured` | `parseUsbpcap.ts`, `captureReport.ts` |
| `F-27` | Reporting is hover-gated: tablet emits no pen data when stylus is out of range | `Measured` | `XHW-01`, `P1` |
| `F-28` | `0xF2` idle heartbeat exists (`02 f2 01 64 01 00 00 08 01 40 00 00`), emitted roughly every `5 s` when idle | `Measured` | `CL-118` |
| `F-29` | Report bytes `[10..11]` are `0x00` in all `9,677` captured reports across all four windows | `Measured` | `2026-12-06-hwcampaign-w16-capture` §5 |
| `F-30` | `925 Hz` class capability figure (single-axis position-only `1,080.8 us` slot sum) | `Superseded/Retired` | `CL-102` (overstated 2-axis bound `2.00x`, observed `4.38x`) |

### E. Serial Transport

| ID | Finding | Class | Primary Source |
|---|---|---|---|
| `F-31` | `USART2` runs at **`115200 8N1`** from boot (`0x0001C200` at `0x20000000`); `19200` (`0x4B00`) is written only on host `B2 02`/`0xCC` open (`0x08007614`) | `Binary-derived` + `Measured` | `CL-79`, `2026-12-06-campaign-w5-reportpath` §7 |
| `F-32` | `USART2` wire utilisation during stock captures is **`18.4%`** (`868 us` per 10 B frame at 115200 vs `4.716 ms` period), not `96%` | `Measured` + `Binary-derived` | `CL-80` |
| `F-33` | Digitizer frames are **10 bytes** (`CMP R4,#0xA` at `0x080099D8`; `buf[9]` carries `X&3`/`Y&3` all 4 residues) | `Binary-derived` + `Measured` | `CL-61` |
| `F-34` | Parser `sub_800990C` runs on `USART2` RX (`0x200010C0` 256 B ring) and drains/zeroes the ring per parse (`sub_8007108`) | `Binary-derived` | `CL-56`, `CL-61` |
| `F-35` | `sub_800990C` dispatches `0xA0`, `0x80`, and a 58-entry `0xC0..0xF9` stride-2 table (32 live headers, 17 kinds) | `Binary-derived` | `CL-63` |
| `F-36` | `USART3` (`115200 8N1`) feeds `0x080098A6` -> `0x55 0x56` RF SoC dispatcher `0x08009BC4` (no DFU or CPU reset path) | `Binary-derived` | `2026-12-06-app-static-architecture-2` §2, `2026-12-09-incident-report` Add. 4 |

### F. GPIO and Keys

| ID | Finding | Class | Primary Source |
|---|---|---|---|
| `F-37` | GPIO table at `0x0800A64C` (11 x 20 B rows); row 0 = `PA4` active high (power key); `PA5` power-hold (`0x08006AE4`/`0x08006776`) | `Binary-derived` | `2026-12-06-campaign-w5-reportpath` §4.3 |
| `F-38` | Row 10 = `PA15` active low; callbacks `0x0800A48C`/`0x0800A49C` set/clear logical express-button bit `0x80` | `Binary-derived` | `ic902-main-f6e8eb565043.bin`, `2026-12-09-incident-report` Add. 1 |
| `F-39` | Key scanner `sub_80095B0` (10 ms `osTimer`) polls GPIOs directly via `sub_8006C48` with no column matrix drive | `Binary-derived` | `2026-12-06-campaign-w5-reportpath` §4.5 |
| `F-40` | Bootloader enables `GPIOA` clock and configures `PA15` as a pulled-up input (`0x08002788`) | `Binary-derived` | `2026-12-08-cl17-recovery` §3.1 |
| `F-41` | `PA15 == 0` at reset (`0x08002A32` `CBZ R0, 0x08002A44`) enters resident DFU; physical express-key wiring to `PA15` on `XHW-01` PCB is unverified | `Binary-derived` (logic) / `Unresolved` (PCB wiring) | `2026-12-09-incident-report` Add. 1 & 2 |

### G. Bootloader Protocol & Recovery

| ID | Finding | Class | Primary Source |
|---|---|---|---|
| `F-42` | Framed protocol: `SOF 0x01`, `EOF 0x04`, `ESC 0x10` over `{0x01,0x04,0x10}`, CRC-16/CCITT-FALSE (`init 0`, poly `0x1021` at `0x0800324A`) | `Binary-derived` | `2026-12-06-hwcampaign-w6-bootloader` §2.5, §3d |
| `F-43` | `cmd 1` (info) replies `{0x01, 0x01, 0x00}` (len 3, hardcoded) | `Measured` + `Binary-derived` | `3398897`, `2026-12-08-cl17-recovery` §4 |
| `F-44` | **`cmd 2` (erase) completes silently on wire** (status byte at `0x08002D32` outside `len=1`); must be verified by `cmd 4` read-back | `Measured` + `Binary-derived` | `CL-116`, `CL-119`, `rc-deploy-final.log` |
| `F-45` | `cmd 3` (program) replies `{0x03}` (len 1) identically for written and silently skipped/failed chunks | `Binary-derived` | `0x08002E3A`, `CL-111`, `CL-116` |
| `F-46` | `cmd 4` (range CRC) reads flash directly and matches host CRC-16/CCITT-FALSE (`0x3268` live match) for `len <= 0xFFFF` | `Measured` + `Binary-derived` | `3398897`, `CL-14`, `CL-116` |
| `F-47` | `cmd 5` (finalize) persists `state=0`, deinits USB, and jumps to app on passing SP gate with no reply | `Measured` + `Binary-derived` | `e4bb459`, `2026-12-08-cl17-recovery` §4 |
| `F-48` | `cmd 4` length field is 16-bit (`LDRH.W` at `0x08002E1E`): `0x20000` truncates to `0`, returning `0x0000` | `Binary-derived` | `CL-14`, `CL-116` row 8 |
| `F-49` | `cmd 2` erases 111 x 1 KiB pages `0x08003800..0x0801F3FF` (`sub_80023F8`), wiping the store & journal (pages 98–99) | `Binary-derived` | `2026-12-08-cl17-recovery` §4 |
| `F-50` | Idle bootloader window measured **`~10.75 s`** between PnP `0936 <-> FFF1` pairs (`CL-119`), vs `~8m40s` under continuous `cmd 4` dump traffic (`~250 B/s`, `0x41FFFF` loop ticks) | `Measured` | `CL-119`, `XA-e9f12ebab458`, `2026-12-08-cl17-recovery` §3.1 |
| `F-51` | DFU trigger is `HidD_GetIndexedString(MI_00, 0xC8)` (`0x08009FFE` posts bit 30); `ERROR_GEN_FAILURE` (31) is expected | `Measured` + `Binary-derived` | `XPD-RES-2026-12-06-ic904-bootloader`, `CL-119` |

### H. Performance Modelling & Resampling (Never Validated on Silicon)

| ID | Finding | Class | Primary Source |
|---|---|---|---|
| `F-52` | Bounded causal extrapolation beats hold on both accuracy and lag at display instants (while leaving information freshness unchanged) | `Modelled` | `2026-12-08-ta2-resampler`, `2026-12-08-rc-integrated` |
| `F-53` | 17-trajectory sweep mean display error: `1.414 / 0.896 / 0.666 mm` (extrap at 250/500/1000 Hz) vs `2.825 / 2.138 / 1.990 mm` (hold); RC 6-traj bench: Mode 3 `0.884 mm` vs Mode 0 `1.719 mm` | `Modelled` | `2026-12-08-ta2-resampler` §0, `scripts/patches/rc/bench.ts` |
| `F-54` | Mean lag: `1.20 ms` (extrap) vs `3.92 ms` (hold) on 17-traj 1 kHz (`ta2`); `2.51 ms` (Mode 3) vs `3.69 ms` (Mode 7 hold) pooled on RC bench (`2026-12-08-rc-integrated` §5.3) | `Modelled` | `2026-12-08-ta2-resampler`, `2026-12-08-rc-integrated` |
| `F-55` | At sample claim instants, resampler wins `0/51` rows (`48` worse, `3` tied); at display instants, wins `48/51` (`3` tied, `0` worse) | `Modelled` | `2026-12-08-ta2-resampler` §0 |
| `F-56` | Synthetic trajectories understate bracketed interpolation real error by ~`4x` (`0.23` synthetic-to-real ratio vs `1.10` for causal extrap) | `Modelled` | `2026-12-08-ta2-resampler` §0 |
| `F-57` | A 1000 Hz hold (`m7`) matches stock (`m0`) error (`1.719 mm` pooled) while adding **`9,470–9,809`** extra reports per 12 s window (**mean `9,581`**; Window A = `9,476`, rounded to `~9,500`) | `Modelled` | `scripts/patches/rc/bench.ts` (derived below) |
| `F-58` | Raising cadence alone without prediction buys zero positional accuracy (250/500 Hz hold are *worse* than stock at `2.407 / 1.898 mm`) | `Modelled` | `scripts/patches/rc/bench.ts` |

---

## 2. Negative & Corrected Findings (`N-01` .. `N-16` & `CL-*`)

| ID | Prior False Claim | Verified Correction | Class | Source |
|---|---|---|---|---|
| `N-01` | "Zero `UDIV` in stock; untested silicon risk" | Linear disassembly desynchronised on literal pools; 2 `UDIV` exist (`0x08000C9C`, `0x0800478E`) | `Binary-derived` | `CL-117` |
| `N-02` | "`SOFM` not enabled in stock USB" | Only first literal (`0x80000800`) was read; second literal ORs `0x003C3818` -> `0x803C3818` (bit 3 set) | `Binary-derived` | `CL-113` |
| `N-03` | "Uninitialised selector RAM caused RC crash" | Magic guard at `0x0800F60C..0x0800F62A` zeroes state on mismatch; fatal bug is `ldr r0,[r0]` at `0x0800F634` | `Binary-derived` | `CL-120` |
| `N-04` | "RC failure / `WriteFile` 121 is host-side transport" | USB OTG IRQ67 never returned because it entered `HardFault` (`B .`) | `Measured` + `Binary-derived` | `CL-120` |
| `N-05` | "Replug is required to re-arm DFU latch" | Wedged host USB stack + `Bun.sleepSync` event-loop deadlock masked normal transitions | `Measured` | `CL-119`, `3398897` |
| `N-06` | "`cmd 2` erase failed (no reply)" | Erase succeeded; `cmd 2` never replies on wire (verified blank by `cmd 4` span read-back) | `Measured` + `Binary-derived` | `CL-119`, `e4bb459` |
| `N-07` | "USB replug resets the AT32F415 MCU" | Deco MW is battery-powered; PnP `1010`/`1011` log hub state, leaving MCU wedged across replugs | `Measured` + `Hypothesis` | `2026-12-09-incident-report` Add. 2 |
| `N-08` | "USART2 runs at 19200, 96% utilised, 9-byte frames" | Boot default is `115200 8N1` (`18.4%` busy, `10-byte` frames); `19200` is written only on host `B2 02`/`0xCC` open | `Binary-derived` + `Measured` | `CL-61`, `CL-79`, `CL-80` |
| `N-09` | "Vendor `MI_02` OUT report is 65 bytes" | `MI_02` declares `out=33` (`RID 2` + 32 B); `65` belonged to bootloader `FF00:1` (`64 B` + zero RID) | `Measured` + `Binary-derived` | `CL-118` |
| `N-10` | "`0xF2` report does not exist" | Emitted ~every `5 s` when idle (`02 f2 ...`); P1 corpus had no idle gaps | `Measured` | `CL-118` |
| `N-11` | "Bootloader idle window is 8–10 minutes" | Idle PnP window is `~10.75 s`; `~8m40s` occurred under continuous `cmd 4` dump traffic | `Measured` | `CL-119`, `2026-12-08-cl17-recovery` |
| `N-12` | "Whole-image device CRC `0x0000` is a firmware fault" | `cmd 4` parses `len` via 16-bit `LDRH.W`; `0x20000` truncates to `0`, returning `0x0000` | `Binary-derived` | `CL-14`, `CL-116` row 8 |
| `N-13` | "Capstone verifier checked literal pools and bounds" | Old verifier threw and swallowed failure (`... or True`); rebuilt with `--self-test` catching 10/10 | `Binary-derived` | `CL-108` / `CL-109`, `2026-12-08-rc-integrated` |
| `N-14` | "Resampling cannot beat hold on accuracy+lag" | True at sample instants (`0/51`), reversed at between-sample display instants (`48/51`, lower lag) | `Modelled` | `2026-12-08-ta2-resampler`, `CL-115` |
| `N-15` | "`Deco Mini 8` / `2AKDT-IT1060C` / `HW0888` exist" | Corrected by `W13`/`W17`/`P6`: non-existent in primary/FCC/vendor records | `Binary-derived` (external) | `CL-31`, `CL-59` |
| `N-16` | "`925 Hz` class capability" | Retired: single-axis position-only figure; overstated 2-axis bound `2.00x` and observed rate `4.38x` | `Superseded/Retired` | `CL-102` |
| `CL-01` | "`sub_8006B40` gates out duplicate reports" | `sub_8008824` tests ring emptiness (head==tail), not payload equality; 79.3% duplicates emitted | `Binary-derived` + `Measured` | `CL-01` |
| `CL-108`/`112` | "Flash `0x0800AB08..` is safe free space" | Scatter entry 1 references `0x0800AB08..0x0800ED3F`; safe proven-unowned free flash starts at `0x0800ED40` | `Binary-derived` | `CL-108`, `CL-112` |
| `CL-88`/`90` | "Window C 182 Hz is speed throttling or MCU buffer drop" | Slot loss (`14.1%`, 181 events) is **hover-gated** (`0.15/s` pen-down vs `7.2/s` hover, `~48x`), stale-held (`8.54 mm` median deficit), `~14 ms` recovery transient | `Measured` | `CL-64`, `CL-86`–`CL-90` |

---

## 3. Measured Stock Baseline vs Modelled Performance Tables

### 3.1 Measured Stock Baseline (`XHW-01`, `EP 0x83`, `MI_02`, Four 12 s Captures)

Source: `scripts/bench/parseUsbpcap.ts` (`P1`) and `scripts/bench/captureReport.ts` (`W16`). All figures **`Measured`**:

| Window (Motion) | Artifact | Pen Reports | Dur (s) | Report Rate (Hz) | Distinct Rate (Hz) | Dup % (`Δ` / set) | Longest Identical Run | Mean Gap (ms) | Gap `p50 / p99` (ms) |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| **A** (Stationary) | `XA-0f845c07784c` | 2,534 | 12.01 | **210.91** | 43.55 | **79.3%** / 80.74% | **283** (1.33 s) | 4.741 | 4.991 / 6.014 |
| **B** (Slow sweep) | `XA-3e8862e5299b` | 2,531 | 12.00 | **210.81** | 205.48 | 2.5% / 2.57% | 16 (0.07 s) | 4.744 | 4.990 / 6.020 |
| **C** (Fast sweep) | `XA-283746d694ee` | 2,184 (`+1` `0xC0` = 2,185) | 11.99 | **182.01** (`182.09` incl. OOR) | 181.59 | 0.2% / 0.23% | 2 | 5.492 | 4.997 / 20.002 (`19.164` interp) |
| **D** (Step-and-hold) | `XA-d7dc6a04dd01` | 2,427 | 12.00 | **202.25** | 137.64 | 31.9% / 33.46% | 206 (0.97 s) | 4.944 | 4.990 / 10.012 |

- **Steady slot cadence (`CL-64`):** `4.716 / 4.717 / 4.716 ms` (`212.0–212.06 Hz`) across Windows A–C; USB 1 ms frame quantisation yields 4/5/6 ms gap multiples (`p50` modulo-1 ms residual `5–6 us`, 0 collisions across `9,677` reports).
- **Window C loss (`CL-64`, `CL-86`, `CL-88`):** `14.1%` whole slots missing (`181` stall events, `2–25` nominal slots; max `119.008 ms` preceded by lone `0xC0`), `0` catch-up bursts, `8.54 mm` median / `28.48 mm` p95 travel deficit.

### 3.2 Modelled RC Modes 0–7 (`scripts/patches/rc/bench.ts` — **`Modelled`**, Never Run on Hardware)

Reproduced directly from `bun run scripts/patches/rc/bench.ts` over Windows A–D (`fwModel.ts`):

| Mode | Cadence / Prediction | Sample-Instant Error Pooled Mean (mm, 9,673 probes) | Display-Instant Error Pooled Mean (mm, 6 trajectories) | Delta vs `m0` (mm) | Lag Mean (ms, Window B / C) |
|---|---|---:|---:|---:|---:|
| `m0` (`m4`) | Native stock | `0.996` (A `0.001`, B `0.426`, C `3.307`, D `0.251`) | `1.719` (A `1.431`, B `1.437`, C `2.226`, D `1.782`) | — | `1.00 / 1.00` (wire only) |
| `m1` | 250 Hz + extrap | `0.476` | `1.588` | `-0.131` | `1.18 / 2.97` |
| `m2` | 500 Hz + extrap | `0.395` | `1.107` | `-0.612` | `1.19 / 2.87` |
| **`m3`** | **1000 Hz + extrap** | **`0.376`** (A `0.001`, B `0.085`, C `1.323`, D `0.095`) | **`0.884`** (A `0.589`, B `0.596`, C `1.403`, D `0.949`) | **`-0.835`** | `1.18 / 2.93` (4-win pooled `2.51`) |
| `m5` | 250 Hz hold | `0.996` | **`2.407`** *(worse than stock)* | `+0.688` | `3.19 / 5.01` |
| `m6` | 500 Hz hold | `0.996` | **`1.898`** *(worse than stock)* | `+0.179` | `3.26 / 4.60` |
| **`m7`** | **1000 Hz hold** | **`0.996`** *(identical to stock)* | **`1.719`** *(identical to stock)* | **`0.000`** | `3.04 / 4.86` (4-win pooled `3.69`) |

*Note on pooled lag:* `2026-12-08-rc-integrated` §5.3 quotes `3.69 ms` (`m7`) -> `2.51 ms` (`m3`) pooled across all four windows `(3.03+3.04+4.86+3.84)/4 = 3.6925` and `(3.03+1.18+2.93+2.91)/4 = 2.5125`, whereas `2026-12-08-ta2-resampler` quotes `3.92 ms -> 1.12 ms` on Window B in `scripts/resample/bench.ts` and `3.92 ms -> 1.20 ms` across 17 synthetic trajectories at 1000 Hz.

### 3.3 Verification of "`~9,500` Extra Reports per Window" (`Modelled`)

From `scripts/patches/rc/bench.ts` §1 (`m7` 1000 Hz hold minus `m0` native stock over each 12-second capture window):

| Window | `m0` Stock Emitted | `m7` 1000 Hz Hold Emitted (`REAL` + `SYNTHETIC` + `STALE`) | Extra Reports (`m7 - m0`) | Class |
|---|---:|---|---:|---|
| A | 2,534 | 12,010 (`2,533 + 9,477 + 0`) | **9,476** | `Modelled` |
| B | 2,531 | 12,001 (`2,530 + 9,471 + 0`) | **9,470** | `Modelled` |
| C | 2,185 | 11,994 (`2,184 + 9,755 + 55`) | **9,809** | `Modelled` |
| D | 2,427 | 11,995 (`2,426 + 9,569 + 0`) | **9,568** | `Modelled` |
| **Mean** | **2,419** | **12,000** | **9,581** (`9,470–9,809`) | `Modelled` |

`2026-12-08-rc-integrated` §5.3 cited Window A's **`9,476`** extra reports per window, which `README.md` and `03-REVERSE-ENGINEERING-FINDINGS.md` rounded to `~9,500`. The figure is **re-derivable** from `fwModel.ts` over the P1 captures and is strictly **`Modelled`**. *(Note: `2026-12-08-rc-integrated` line 338 also wrote "47 k reports per window" alongside "9,476 extra reports"; "47 k" is inconsistent with 12,000 emitted / 9,476 extra per 12 s window and is excluded here.)*

---

## 4. Open / Unresolved Questions

1. **Cause of `CL-91` hover holes:** Whether the digitizer stops emitting frames or drops single UART characters (`sub_800990C` resync) during hover stalls cannot be separated without a passive logic-analyser capture on `USART2` RX (`PA2`/`PA3`).
2. **Mode byte `M` (`B2 02 MM`) semantics:** `M` is echoed by the panel in handshake frame #2 byte 8 (`CL-69`, `CL-72`). Whether any `M` value alters panel scan/transmission cadence is untested and requires gated device interaction.
3. **Physical digitizer controller & PCB wiring:** `HW0868` remains `Hypothesis` (Japan MIC/TELEC internal photos retrieved in `CL-32` were never saved to disk and the endpoint returned HTTP 403); whether a physical express key connects directly to `PA15` on `XHW-01`'s PCB revision is `Unresolved`.
4. **Cause of the `23:45:38` reset & option-byte WDT:** Uninstrumented (`2026-12-09-incident-report`); recovery via `PA15` + blank store worked once on one unit and is not a general procedure.
5. **Mode 0 on silicon:** Offline replay confirmed byte-identical output across Windows A–D (`Modelled`), but Mode 0 never ran stably on hardware because of the fatal `sof_tick` defect (`Unresolved` on silicon).
