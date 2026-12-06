---
id: XPD-RES-2026-12-06-hwcampaign-w13-siblings
kind: research
title: "Comparative hardware research across XP-Pen and Ugee sibling tablets — controllers, report vs sample rates, Linux support, and digitiser-link constraints"
scope: [hardware, siblings, controller-id, report-rate, digitiser, linux]
lifecycle: active
reviewed: 2026-12-06
date: 2026-12-06
baseline: XA-f6e8eb565043
evidence:
  - "static: specs/devices/XHW-01-deco-mw.md — XHW-01 (IT850B, 0x28BD:0x0936) baseline descriptors, UG904/AT32F415 firmware ID, and P1 timing"
  - "static: specs/results/2026-12-06-hwcampaign-w8-hardware/README.md — HW08 literal at 0x0800A728 and Hanvon Pentech HW0868 vs HW0808 analysis"
  - "static: specs/results/2026-12-06-hwcampaign-w6-bootloader/README.md — 14 KiB 28BD:FFF1 bootloader static analysis"
  - "static: specs/results/2026-12-06-hwcampaign-w17-fcc/README.md — 2AKDT-IT1060B / 210-170441 / 210-186422 regulatory linkage between IT850B and IT1060B"
  - "static: specs/results/2026-12-06-hwcampaign-control/contradiction-ledger.md — CL-01, CL-11, CL-18/22/24/29 bounds on XHW-01"
  - "external: OpenTabletDriver 0.6.x XP-Pen & Ugee tablet configurations and XP_Pen* report parsers (OpenTabletDriver/OpenTabletDriver)"
  - "external: Linux mainline drivers/hid/hid-ids.h, drivers/hid/hid-input.c, drivers/hid/hid-uclogic-params.c, drivers/hid/bpf/progs/XPPen__*.bpf.c"
  - "external: DIGImend/digimend-kernel-drivers hid-ids.h"
  - "external: NiceAesth/xppen-dumps, NiceAesth/xppen-tools-builds, Sayrix/xppen-firmware, xCuri0/ic901_firmware_tool, cooperative3035/xppen-mini7-firmware"
  - "external: xp-pen.com, xp-pen.com.cn, ugee.com, docs.thesevenpens.com, patchouli.readthedocs.io, and FCC grantee 2AKDT records"
---

# Comparative hardware research across XP-Pen and Ugee sibling tablets

Evidence grades used throughout: **`FACT`** (directly observed in repo artifacts, upstream driver/firmware code, or cited vendor specifications), **`INFERENCE`** (cross-model reasoning or architectural deduction — never a confirmed physical fact about `XHW-01`), and **`NOT MEASURED`** / **`unknown`** (untested on hardware or absent from public documentation). No physical device was queried; nothing under `artifacts/blobs/` or `artifacts/stock/` was touched.

---

## Executive Summary

1. **Two distinct hardware architectures coexist inside the XP-Pen / Ugee `0x28BD` catalog (`FACT` for dumped models; `INFERENCE` for cross-model assignment):**
   - **Single-chip direct EMR coil-scanners (`IC901`, `IC902` 64 KiB, `IC903`)** — e.g. Deco Mini 4, Deco Mini 7, Deco Fun XS (`CT430`), Star G430S, Star G640 (`Var 2` & `Rev B`), Star G640S, Deco 01 V2 (`Rev A`/`Rev B`), and Deco 01 V3. One MCU owns USB and scans the X/Y antenna grid directly. Custom firmware (`ic901_firmware_tool`, `Sayrix/xppen-firmware`, `NiceAesth/xppen-dumps`) raises these to **280–500 Hz** because **there is no slow UART hop** (`FACT`).
   - **Dual-chip MCU + dedicated digitiser bridge** — directly observed in `XHW-01` (Deco MW `IT850B`, `AT32F415` `UG904` + `HW08`-prefixed digitiser over `19200 8N1` USART2; `FACT`) and supported on the Artist pen displays by teardowns showing separate display scaler boards (`RTD2556`) wired to a pen-sensor sub-board (`FACT`).
   - **Critical bootloader trap (`FACT`):** `XHW-01` uses the **`28BD:FFF1` (`IC 902`)** USB bootloader (`XPD-RES-2026-12-06-hwcampaign-w6-bootloader`), the exact same bootloader VID:PID used by single-chip `64 KiB` Cortex-M `Deco Fun XS` and `Deco 01 V2`/`V3`. Bootloader `IC 902` does **not** guarantee single-chip architecture or 64 KiB flash.
2. **Does any sibling document a faster digitiser-link UART baud or alternate serial frame format? `NO` (`FACT` across all inspected public sources).** No public teardown, firmware dump, Linux driver, or datasheet documents a sibling tablet running an internal MCU-to-digitiser UART above `19200` baud or with another frame layout. Siblings that report faster (`266`–`500 Hz`) either belong to the single-chip direct-scan family (`IC901`/`IC902`/`IC903`) or have undocumented internals (`INFERENCE`). This **neither confirms nor refutes `H-L`** (selectable hidden rates on `HW08xx`) and leaves **`H-V`** (decoupled internal EMR scan rate) open.
3. **Do XP-Pen docs distinguish "report rate" from "sampling rate"? `NO` (`FACT`).** English `xp-pen.com` specifications use **"Report Rate"** (`RPS` = reports per second) to mean USB/host output cadence, whereas Chinese `xp-pen.com.cn` pages print **`读取速度（Sampling Rate）`** measured in **`RPS`** for the exact same metric. Vendors routinely conflate sensor scan rate with USB report rate; only community firmware (`Sayrix/xppen-firmware`) explicitly warns that scan cadence and guaranteed USB delivery rate differ (`FACT`).
4. **Non-existent / conflicted models flagged (`FACT`):**
   - **"Deco Mini 8" does not exist** in XP-Pen's catalog, OTD, FCC, or Linux drivers (likely confusion with Deco Mini 7's 8 express keys or Deco M/MW's 8×5 in active area).
   - **Source conflicts are preserved unmerged** in §6 (Deco MW `12B` vs `14B`; Deco 01 V3 `220` vs `266 RPS`; Deco Pro SW/MW `≥200` vs `≥220 RPS`; Ugee M708 V2 PID `0x0924` vs `0x0907`; Ugee EX07/EX07S PID `0x0071` vs `0x0074`).

---

## 1. Sibling Hardware, Protocol & Linux Driver Matrix

All VID:PIDs, HID report byte lengths (`Mi_02` / vendor interface where applicable), parser classes, and `OutInit` sequences (`ArAE` = `[0x02, 0xB0, 0x04, ...]`, `ArAC` = legacy UC-Logic/XPPen init) come from OpenTabletDriver 0.6.x configurations (`FACT`), cross-checked against `XHW-01` (`XA-376a67bc9faf`), Linux mainline (`drivers/hid/hid-ids.h`, `hid-uclogic-params.c`, `drivers/hid/bpf/progs/`), `DIGImend/digimend-kernel-drivers`, and official XP-Pen / Ugee specs.

### 1.1 Deco Series (Pen Tablets)

| Model (Code) | VID:PID | OTD Report & Parser | Connection | Battery-Free Pen | Claimed RPS | Linux Support (`hid-uclogic` / DIGImend / BPF / OTD / Vendor) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **XP-Pen Deco MW (`IT850B`)** *(baseline `XHW-01`)* | `28BD:0936` | **`XHW-01` observed: 12 B**; OTD `Deco MW.json`: **14 B** (`OffsetPressure`, `ArAE`) [CONFLICT §6] | USB-C + BT 5.0 + 2.4G dongle (`FACT`) | **Yes** (`X3 Elite`, 8192) (`FACT`) | `200 RPS (max)` (`FACT`); **measured `XHW-01`: `182.09–210.91 Hz`** (`43.55–205.48 Hz` distinct) | Mainline: **No**; DIGImend `hid-ids.h`: `0x0936` as `DECO_M`; OTD: `Deco M` (12B) / `Deco MW` (14B); Vendor Linux `4.0.x`: Yes (`FACT`) |
| **XP-Pen Deco M (`IT850`)** | `28BD:0936` | 12 B (`OffsetPressure`, `ArAE`) | Wired USB-C (`FACT`) | **Yes** (`X3 Elite`, 8192) (`FACT`) | `200 RPS (max)` (`FACT`) | Mainline: **No**; DIGImend: Yes (`DECO_M`); OTD: Yes; Vendor Linux: Yes (`FACT`) |
| **XP-Pen Deco L (`IT1060`) / LW (`IT1060B`)** | `28BD:0935` | `L`: 10 B; `LW`: 12 B (`OffsetPressure`) or `LW Var2`: 14 B (`Gen2`), `ArAE` | `L`: Wired USB-C; `LW`: USB-C + BT 5.0 + 2.4G (`FACT`) | **Yes** (`X3 Elite`, 8192) (`FACT`) | `200 RPS (max)` (`FACT`; CN/retail listings sometimes cite `220 RPS`) | Mainline: `hid-ids.h` (`DECO_L`) + `hid-input.c` quirk; DIGImend: No; OTD: Yes; Vendor Linux: Yes (`FACT`) |
| **XP-Pen Deco Mini 4** | `28BD:0929` | 12 B (`XP_PenReportParser`, `ArAE`) | Wired USB-C (`FACT`) | **Yes** (`P05D`, 8192) (`FACT`) | `≥220 RPS` (`FACT`) | Mainline: **`hid-bpf`** (`XPPen__DecoMini4.bpf.c`); OTD: Yes; Vendor Linux: Yes (`FACT`) |
| **XP-Pen Deco Mini 7 / 7W** | `28BD:0928` | 12 B (`XP_PenReportParser`, `ArAE`) | Mini 7: Wired USB-C; 7W: USB-C + 2.4G (`FACT`) | **Yes** (`P05D`, 8192) (`FACT`) | `220 RPS (max)` / `≥220 RPS` (`FACT`; one VN retailer typo `"366 RPS"`) | Mainline: No; OTD: Yes; Vendor Linux: Yes (`FACT`) |
| **XP-Pen Deco Mini 7 V2 / 7W V2** | `28BD:0948` (wired) / `28BD:0949` (wireless) | 12 B (`XP_PenReportParser`, `ArAE`) | 7 V2: USB-C; 7W V2: USB-C + 2.4G (`FACT`, FCC `2AKDT-DECOMINI7WV2`) | **Yes** (`P05D`, 16384 FW levels) (`FACT`) | `220 RPS (max)` (`FACT`) | Mainline: No; OTD: Yes; Vendor Linux: Yes (`FACT`) |
| **XP-Pen "Deco Mini 8"** | *N/A* | *None* | *Does not exist* (`FACT`) | *N/A* | *N/A* | **Does not exist** — conflation with Mini 7 (8 keys) or Deco M/MW (8×5") (`FACT`) |
| **XP-Pen Deco 01** | `28BD:0042` | 8 B (`XP_PenReportParser`, `ArAC`) | Wired USB-C (`FACT`) | **Yes** (`P05`, 8192) (`FACT`) | `266 RPS (max)` (`FACT`) | Mainline `hid-uclogic`: Yes (`DECO01`); DIGImend: Yes; OTD: Yes (`FACT`) |
| **XP-Pen Deco 01 V2** | `28BD:0905` / `28BD:0902` | 10 B / 12 B (`XP_PenReportParser`, `ArAE`) | Wired USB-C (`FACT`) | **Yes** (`P05`, 8192) (`FACT`) | `200 RPS (max)` / `≥200 RPS` (`FACT`; regional listings cite `266 RPS`) | Mainline `hid-uclogic`: `0x0905` (`DECO01_V2`); DIGImend: Yes; OTD: Yes (`0x0905` & `0x0902`); Vendor Linux: Yes (`FACT`) |
| **XP-Pen Deco 01 V3** | `28BD:0947` | 12 B (`XP_PenReportParser`, `ArAE`) | Wired USB-C (`FACT`) | **Yes** (`P05`, 16384 FW levels) (`FACT`) | **`220 RPS (max)`** vs **`266 RPS`** [CONFLICT §6] | Mainline: **`hid-bpf`** (`XPPen__Deco01V3.bpf.c`); OTD: Yes; Vendor Linux: Yes (`FACT`) |
| **XP-Pen Deco Pro S / M (Gen 1 Wired)** | `28BD:0909` (S) / `28BD:0904` (M) | 10 B (`XP_PenReportParser`, `ArAE`) | Wired USB-C (`FACT`) | **Yes** (`PA1`, 8192) (`FACT`) | `200 RPS (max)` / `≥200 RPS` (`FACT`) | Mainline `hid-uclogic`: **`0x0909` only**; DIGImend: `0x0909` only (`0x0904` missing); OTD: Both; Vendor Linux: Both (`FACT`) |
| **XP-Pen Deco Pro SW / MW (Gen 1 BT)** | `28BD:0933` (SW) / `28BD:0934` (MW) | 12 B (`XP_PenReportParser`, `ArAE`) | USB-C + BT 5.0 + 2.4G (`FACT`) | **Yes** (`PA1`, 8192) (`FACT`) | **`≥220 RPS` / `220 RPS (max)`** vs **`≥200 RPS`** [CONFLICT §6] | Mainline `hid-uclogic` + `hid-input`: Both; DIGImend: Both; OTD: Both; Vendor Linux: Both (`FACT`) |
| **XP-Pen Deco Pro MW / LW / XLW (Gen 2)** | `28BD:0942` / `0943` / `0944` | 14 B (`XP_PenGen2ReportParser`, `ArAE`) | USB-C + BT 5.0 (+ `ACD02` dongle, `FACT`) | **Yes** (`X3 Pro`, 16384) (`FACT`) | `200 RPS (max)` (`FACT`; independent wired test = `200 Hz` / `5 ms`) | Mainline: No; OTD: Yes (`Gen2`); Vendor Linux: Yes (`FACT`) |

### 1.2 Star Series, Artist Series (Pen Displays) & Ugee Equivalents

| Model | VID:PID | OTD Report & Parser | Connection | Battery-Free Pen | Claimed RPS | Linux Support (`hid-uclogic` / DIGImend / BPF / OTD / Vendor) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **XP-Pen Star 03 / Pro / V2** | `28BD:0077` (`Pro`), `28BD:0907` (`03` / `V2`) | `Pro`: 8 B (`ArAC`); `03`: 10/12 B (`ArAE`); `V2`: 12 B (`ArAE`) | Wired Micro-USB (`FACT`) | **Yes** (`P01`; V1 2048, V2 8192) (`FACT`) | V1: `230 RPS`; V2: `266 RPS` (`FACT`) | Mainline: No; OTD: Yes; Vendor Linux: Yes (`FACT`) [PID `0x0907` conflict w/ M708 §6] |
| **XP-Pen Star G640 (Rev A / Var 2 / Rev B)** | `28BD:0094` (Rev A) / `28BD:0914` (Rev B / Var 2) | `0094`: 8 B (`ArAC`); `0914`: 12/14 B (`ArAE`) | Wired Micro-USB (`FACT`) | **Yes** (`P01`, 8192) (`FACT`) | Rev A: `266 RPS (max)`; Rev B: **`233 RPS`** (`FACT`, retailers also say `251`/`266`) | Mainline `hid-uclogic` & DIGImend: `0x0094` only; OTD & Vendor Linux: Both (`FACT`) |
| **XP-Pen Star G640S** | `28BD:0906` | 10 B / 12 B (`XP_PenReportParser`, `ArAE`) | Wired Micro-USB (`FACT`) | **Yes** (`P05`, 8192) (`FACT`) | `266 RPS (max)` (`FACT`) | Mainline: No; OTD: Yes; Vendor Linux: Yes (`FACT`) |
| **XP-Pen Star G430 / G430S** | `28BD:0075`, `28BD:0913` | `0075`: 8/16 B (`ArAC`); `0913`: 14 B (`ArAC`) | Wired USB (`FACT`) | **Yes** (`P01`, 8192 on G430S) (`FACT`) | `266 RPS (max)` (`FACT`; community ~`200 Hz` on some units) | Mainline `hid-uclogic`: `0x0075` (as `G540`); OTD & Vendor: Yes (`FACT`) |
| **XP-Pen Artist 12 (Gen 1) / 15.6** | `28BD:080A` (12) | 10 B (`XP_PenReportParser`, `ArAE`/`ArAC`) | HDMI + USB 3-in-1 (`FACT`) | **Yes** (`P06`, 8192) (`FACT`) | `266 RPS (max)` (`FACT`) | Mainline: No; OTD: Artist 12 Yes; Vendor Linux: Yes (`FACT`) |
| **XP-Pen Artist 13.3 Pro / 15.6 Pro** | `28BD:092B` (13.3), `28BD:090D` (15.6) | 12 B / 10 B (`XP_PenReportParser`, `ArAE`) | 3-in-1 HDMI + USB-A (`FACT`) | **Yes** (`PA2`, 8192) (`FACT`) | 13.3 Pro: `220 RPS` (`V2`: `≥200 RPS`); 15.6 Pro: `≥200 RPS` (`FACT`) | Mainline: No; OTD: Both; Vendor Linux: Both (`FACT`) |
| **XP-Pen Artist 22R Pro / 24 Pro** | `28BD:091B` (22R), `28BD:092D` (24 Pro) | 10 B / 12 B (`XP_PenReportParser`, `ArAE`) | USB-C / HDMI + USB (`FACT`) | **Yes** (`PA2`, 8192) (`FACT`) | `≥200 RPS` (`FACT`) | Mainline `hid-uclogic`: Both (`22R_PRO`, `24_PRO`); Mainline **`hid-bpf`**: `XPPen__Artist24.bpf.c`; DIGImend & OTD & Vendor: Yes (`FACT`) |
| **XP-Pen Artist 12 (2nd Gen)** | `28BD:094A` | 12 B (`OffsetPressure`, `ArAE`) | Full-feature USB-C or 3-in-1 (`FACT`) | **Yes** (`X3 Elite`, 8192) (`FACT`) | `200 RPS (max)` (`FACT`) | Mainline: No; OTD: Yes; Vendor Linux: Yes (`FACT`) |
| **XP-Pen Artist Pro 14 / 16 (Gen 2) / Ultra 16** | `28BD:095A` / `095B` / `095D` | 14 B (`XP_PenGen2ReportParser`, `ArAE`) | Full-feature USB-C or 3-in-1 (`FACT`) | **Yes** (`X3 Pro`, 16384) (`FACT`) | Pro 14/16 Gen2: `200 RPS (max)`; Ultra 16: `220 RPS` vs `200 RPS` (`FACT`) | Mainline **`hid-bpf`**: `XPPen__ArtistPro16Gen2.bpf.c` (covers Pro 14/16/19 Gen2); OTD: Yes (`Gen2`); Vendor Linux: Yes (`FACT`) |
| **Ugee M708 V1** | `5543:0081` | 8 B (`XP_PenOffsetAuxReportParser`, `[]`) | Wired Micro-USB (`FACT`) | **No** (`P51` 1×AAA or `P50S` rechargeable, 2048) (`FACT`) | `230 RPS` (`FACT`) | Mainline `hid-uclogic` & DIGImend: Yes (`UCLOGIC_UGEE_TABLET_81`); OTD: Yes (`FACT`) |
| **Ugee M708 V2 / V3** | `28BD:0924` *(conflict: `0x0907`)* | 10 B / 12 B (`XP_PenReportParser`, `ArAE`) | Wired Micro-USB / USB-C (`FACT`) | **Yes** (`P01` / `PD1` / `P05D`, 8192) (`FACT`) | `266 RPS (max)` (`FACT`) | Mainline: No; OTD: Yes (`0x0924`); `ezhang-dev/hid_m708` kernel fork; Vendor `ugeeTablet` (V3): Yes (`FACT`) |
| **Ugee M808** | `28BD:2903` | 12 B (`XP_PenReportParser`, `ArAE`) | Wired USB-C (`FACT`) | **Yes** (`PH23`, 16384) (`FACT`) | `≥220 RPS (max)` (`FACT`) | Mainline: No; OTD: Yes (reads 16K FW as 8K); Vendor `ugeeTablet`: Yes (`FACT`) |
| **Ugee EX07 / EX07S** | `28BD:0071` (`EX07` / `EX07S`) *(also `0x0074`)* | Not in OTD (`#2412` open) | Wired USB (`FACT`) | **No** (`P50S` rechargeable Li-ion w/ USB charge cable, 2048) (`FACT`) | `220 RPS` (DIGImend/specs; regional retail `200 RPS`) (`FACT`) | Mainline `hid-uclogic` & DIGImend (`>=7`): Yes (`EX07S` `0x0071`, `G5` `0x0074`); OTD: No; Vendor Linux: No (`FACT`) |
| **Ugee S640 / S1060 / M908** | `28BD:0937` / `0938` / `2902` | 12 B (`XP_PenReportParser`, `ArAE`) | Wired USB-C (S640W/S1060W wireless variants) (`FACT`) | **Yes** (`P01`/`PH12`, 8192/16K) (`FACT`) | `≥220 RPS (max)` (`FACT`) | Mainline: No; OTD: Yes; Vendor `ugeeTablet`: Yes (`FACT`) |

---

## 2. Internal Controller Architecture: Single-Chip Direct Scan vs Dual-Chip MCU + Digitiser

Publicly verified firmware dumps (`NiceAesth/xppen-dumps`, `cooperative3035/xppen-mini7-firmware`, `Sayrix/xppen-firmware`, `xCuri0/ic901_firmware_tool`), `XHW-01` disassembly (`XPD-RES-2026-12-06-hwcampaign-w8-hardware`), and teardowns establish **three distinct internal layouts** across the XP-Pen / Ugee family:

| Architecture Class | Confirmed Representative Models (`FACT`) | Host / USB MCU | Digitiser / EMR Engine | Link Between MCU & Digitiser | Cross-Model Status for `XHW-01` & Siblings |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Class A: Single-chip MIPS32 direct EMR (`IC901`)** | Deco Mini 4 (`0x0929`), Deco Mini 7 (`0x0928`, `UG901_BPU0605L_A`), Deco Fun S, Star G430S (`0x0913`), Star G640S (`0x0906`), Star G640 Var 2 (`0x0914`), Deco 01 V2 Rev B (`0x0905`) | MIPS32 SoC (`131 KiB` image, `IC901`, `UG901_*` FW) | **Integrated** — firmware directly calls `selectXCoil()`, `selectYCoil()`, sets `coilOnTicks`, samples ADC | **None (on-die)** (`FACT`) | **Excluded for `XHW-01`** (`XHW-01` is ARM Cortex-M4F `AT32F415` `UG904` with external UART; `FACT`) |
| **Class B: Single-chip ARM Cortex-M direct EMR (`IC902` 64 KiB & `IC903`)** | **Confirmed single-chip:** Deco Fun XS (`CT430`, `IC902` `64 KiB`, app `0x08003800`, 37→31 EMR excitation cycles in `Sayrix/xppen-firmware`). **Dumped `IC902`/`IC903` w/ high-rate CFW:** Deco 01 V2 (`IC902`), Deco 01 V3 (`IC902` & `IC903` Rev B), Star G640 Rev B (`IC903`) | ARM Cortex-M (`64 KiB` `IC902` w/ `28BD:FFF1` BL; or `131 KiB + 2 KiB` `IC903`) | **Integrated** — direct coil excitation & ADC on single die (`FACT` for `CT430`, `INFERENCE` for Deco 01 V3 / G640 Rev B) | **None (on-die)** (`FACT` for `CT430`) | **`Deco Fun XS` proves `IC902` (`28BD:FFF1`) can be single-chip**, whereas **`XHW-01` uses the same `28BD:FFF1` BL on a 128 KiB dual-chip board** (`FACT`) |
| **Class C: Dual-chip USB/RTOS MCU + separate UART EMR controller** | **`XHW-01` Deco MW (`IT850B`, `0x28BD:0x0936`)** (`FACT`) | **Artery `AT32F415`** (`72 MHz` Cortex-M4F, `128 KiB`, `UG904_BPH0813B-A`, `28BD:FFF1` BL) | Separate **`HW08`-prefixed IC** — **`HW0868`** best candidate (`INFERENCE`; physically unconfirmed, BGA169, `220 dots/s`, 5080 LPI, ±60°) | **USART2 `19200 8N1`**, no flow control, `<=9 B` W8001-like frame (`FACT`) | **`INFERENCE` (High):** Deco M (`IT850`) & Deco L/LW (`IT1060`/`IT1060B`, shared PCB/RF filing `2AKDT-IT1060B` / `210-170441`) share this dual-chip class. Artist displays also split display scaler (`RTD2556`) from pen PCB (`FACT`), though pen-PCB silicon is `unknown` |
| **Class D: Legacy `0x5543` / early `800IC`** | Ugee M708 V1 (`5543:0081`), Star G640 Rev A (`0x0094`, `800IC`), Deco 01 (`0x0042`), Ugee EX07/EX07S (`0x0071`) | Legacy UC-Logic / Hanvon `800IC` | Unknown (`NOT MEASURED`) | Unknown (`NOT MEASURED`; `hid-uclogic` talks pure USB HID) | Excluded from `xppen-tools` `901`/`902`/`903` updater (`FACT`) |

**Key architectural lesson for `C19`:**
- **Bootloader identity (`28BD:FFF1`) is non-discriminating (`FACT`).** Both `Sayrix`'s single-chip `64 KiB` `Deco Fun XS` and `XHW-01`'s dual-chip `128 KiB` `AT32F415` `Deco MW` share the `28BD:FFF1` ("IC 902") updater protocol (`XPD-RES-2026-12-06-hwcampaign-w6-bootloader`).
- **OTD's `XP_PenOffsetPressureReportParser` correlates with the `HW08`/X3 generation (`INFERENCE`):** Notice that `Deco M`, `Deco MW`, `Deco L`, `Deco LW`, and `Artist 12 (2nd Gen)` (all early X3-pen `200 RPS` models) use `XP_PenOffsetPressureReportParser` (`10 B`/`12 B` or `14 B`), whereas the `IC901`/`IC902`/`IC903` single-chip `P01`/`P05` tablets use `XP_PenReportParser`. Meanwhile, `X3 Pro` `16K` tablets (`Deco Pro Gen2`, `Artist Pro Gen2`, `Artist Ultra 16`, `Deco LW Var2`) migrate to `XP_PenGen2ReportParser` (`14 B`, `200 RPS` claimed) with **no public firmware dumps or teardowns** (`unknown` internal silicon).
- **Artery `AT32` corroboration (`FACT` external, `INFERENCE` cross-model):** Artery Technology publicly markets `AT32` MCUs for digitizer tablet solutions (*"ARTERY AT32 MCU Digitizer Tablets for Innovative Paperless Applications"*, ELEXCON 2022), aligning with `XHW-01`'s `AT32F415` string, though no vendor publication names XP-Pen or `UG904`.

---

## 3. Side-by-Side Claimed vs Measured Sample / Report Rates

Every rate claimed in vendor tables is compared against public measurements, firmware timing teardowns, and `XHW-01`'s live captures (`XPD-RES-2026-12-06-p1-stock-baseline`, `CL-01`, `CL-24`):

| Model | Claimed Rate (`FACT`) | Measured / CFW Rate (`FACT` / `INFERENCE`) | Host Report Rate vs Native Scan Rate / Smoothing Analysis |
| :--- | :--- | :--- | :--- |
| **Deco MW (`XHW-01`)** | `200 RPS (max)` | **Host USB IN: `182.09–210.91 Hz`**; distinct payloads **`43.55–205.48 Hz`** (`FACT`) | `210.81–210.91 Hz` in steady windows is the **host USB emission rate** (`<=9 B` frame @ `19200 8N1` max `213.33 fps`; `CL-18`/`CL-29`), emitted **with up to 79.35% duplicates** (`CL-01`). Native internal EMR scan rate of the `HW08xx` digitiser is **`NOT MEASURED`** (`H-V`) |
| **Deco Pro Gen 2 (`MW`/`LW`/`XLW`)** | `200 RPS (max)` | **Wired ~`200 Hz` (`~5 ms` intervals)**; Bluetooth **lower (`~133 Hz`)** in independent reviews (`FACT`) | Matches `200 RPS` as a **host report rate**. No public teardown separates scan from report cadence (`unknown`) |
| **Star G640 Rev A (`800IC`) vs Rev B (`IC903`) / Var 2 (`IC901`)** | Rev A: `266 RPS (max)`; Rev B: `233 RPS` (retail `251`/`266`) | Rev A measured **`~250–266 Hz`**; Rev B measured **`~200 Hz` with heavy hardware smoothing/latency** (`FACT`, osu! / OTD community) | Vendor claims **do not guarantee un-smoothed native scan cadence**: Rev B ships with hardware smoothing enabled and lower effective host cadence than Rev A despite similar marketing labels (`FACT`); `IC901`/`IC903` CFW disables smoothing |
| **Star G430S (`IC901`)** | `266 RPS (max)` | Stock units often measure **`~200 Hz`** (`FACT`, user polling tests) | Hardware smoothing & coil-scan timing limit stock output below the `266 RPS` headline (`INFERENCE` from `IC901` parameter space) |
| **Deco Mini 7 (`IC901`, `UG901_BPU0605L_A`)** | `220 RPS (max)` / `≥220 RPS` | **Stock: ~220–240 Hz; Patched (`xppen-mini7-firmware`): `340 Hz`** (`FACT`) | `ic901_firmware_tool` lowers `coilOnTicks = 30`, `scanArea = 7x7`, `adcSampleCount = 15`, `deadzone = 0` (`FACT`). Proves **`220 RPS` on `IC901` was a conservative coil-scan + smoothing configuration**, not a physics wall (`FACT`) |
| **Deco Fun XS (`CT430`, `IC902` 64 KiB)** | `≥200 RPS` / `≥220 RPS` | **Stock: `~240 Hz`; Patched (`Sayrix/xppen-firmware`): `280 Hz` (8K) / `330 Hz` (4K)** (`FACT`) | `Sayrix` docs explicitly show stock FW runs 37 EMR excitation periods vs 31 patched, and caution these are **coil-scan cadences, not guaranteed USB delivery rates** (`FACT`) |
| **Deco 01 V3 (`IC902` / `IC903`)** | `220 RPS (max)` *(blog: `266 RPS`)* | **Patched CFW (`NiceAesth/xppen-dumps`): `500hz.hex` & `500hz-no-smoothing.hex`** (`FACT`) | Stock rate (`220`–`266`) sits well below the `500 Hz` single-chip `IC902` CFW ceiling (`FACT`) |

**Answer to `C23` (Is 200+ Hz native rather than interpolated for this class?):**
- For **single-chip `IC901`/`IC902` models**, coil-scan disassembly proves **240–340 Hz (and up to 500 Hz CFW) is genuinely scanned at the coil ADC**, though stock firmwares layer **hardware smoothing/averaging and deadzone filters** on top (`FACT`).
- For **dual-chip `XHW-01` (`AT32F415` + `HW08xx`)**, stock USB emits **`~211 Hz`** with duplicates (`79.3%` idle / `2.5%` steady sweep / `0.23%` fast sweep), meaning `~205 Hz` of distinct updates really cross USART2 during a steady sweep (`CL-01`; `FACT`), while Hanvon Pentech's `HW0868` datasheet rates the IC at **`220 dots/s` max** (`FACT`). Whether `HW0868` internally averages multiple higher-rate coil scans down to `200–220` UART records/s remains **`NOT MEASURED`** (`H-V`).

---

## 4. XP-Pen & Ugee Documentation on "Report Rate" vs "Sampling Rate"

- **English documentation (`xp-pen.com`, `ugee.com`) (`FACT`):** Uses **"Report Rate"** exclusively in specification tables (units: **`RPS`** = reports per second, e.g., `200 RPS (max)`, `≥220 RPS`, `266 RPS`). XP-Pen FAQ / help articles define report rate simply as *"how many times per second the tablet sends information to the computer"* and do **not** distinguish internal EMR coil-scan / ADC sampling rate from host USB HID report rate.
- **Chinese documentation (`xp-pen.com.cn`) (`FACT`):** Explicitly prints **`读取速度（Sampling Rate）`** (literally *"Reading Speed (Sampling Rate)"*) paired with the exact same **`RPS`** values (`≥200 RPS`, `220 RPS`, `266 RPS`). This directly confirms that the vendor treats **"report rate"** and **"sampling rate"** as interchangeable marketing synonyms for host-visible `RPS`.
- **Contrast with technical / RE documentation (`FACT`):**
  - **Hanvon Pentech (`HW0868` / `HW0808` parameter tables):** Lists `Max report rate: 220 dots/s` alongside discrete EMR excitation/scan frequencies (`167–667 kHz`) and `pen inspection time (<100 ms digital)`, never claiming `220 Hz` is the raw coil frequency.
  - **`Sayrix/xppen-firmware` (`IC902` `CT430`):** Explicitly separates the two concepts in its README: *"Reported target rates (~240 Hz stock, ~280 Hz full-pressure, ~330 Hz reduced-pressure) describe scan cadence, not guaranteed USB delivery rates."*

---

## 5. Digitiser Link Baud Rate & Frame Format Across Siblings

**Question:** Does any sibling model document running a separate digitiser link at a different UART baud rate or with a different serial frame format?

**Finding: `NO` (`FACT` across all inspected public sources).**
- **No faster/alternate UART documented in any sibling (`FACT`):** Across Linux `hid-uclogic`, `DIGImend`, OpenTabletDriver, `NiceAesth/xppen-dumps`, `Sayrix/xppen-firmware`, `xCuri0/ic901_firmware_tool`, `patchouli.readthedocs.io`, and FCC/TELEC filings, **zero** sibling XP-Pen or Ugee models document an internal MCU-to-digitiser UART running faster than `19200` baud or using a non-9-byte/non-ISDV4 serial framing.
- **Why faster siblings (`266`–`500 Hz`) exist anyway (`FACT` + `INFERENCE`):** Every sibling known to hit `340–500 Hz` (`Deco Mini 7`, `Deco Fun XS`, `Deco 01 V3`, `G640` Var 2 / Rev B) is **not** running a faster UART to a Hanvon digitiser; those models are **single-chip direct EMR scanners (`IC901`/`IC902`/`IC903`)** where the USB MCU itself drives the coil muxes and reads the ADC on-die, bypassing any `19200 8N1` serial hop entirely (`FACT` for `IC901` & `CT430`; `INFERENCE` for `Deco 01 V3` & `G640 Rev B`).
- **Search false positives explicitly excluded (`FACT`):**
  1. A `manuals.plus` page listing **`57600 baud`** next to `"Deco 01 V2"` is an unrelated industrial servo-drive manual (*XPView V2*), not an XP-Pen tablet.
  2. Retail listings for Deco Fun XS / Mini printing **`"Baud Rates: >= 220 RPS"`** are machine-translation errors for report rate (`读取速度` / `传输速率`), not UART baud.
- **Implication for `XHW-01` (`H-L`, `H-V`, `H-AC`):** Because no sibling documents an alternate UART baud or frame format, cross-model comparison yields **no evidence** for an unused high-baud mode in the `HW08xx` protocol (`H-L` unsupported externally), **nor** does it rule out a faster internal EMR scan clock behind the `19200` UART (`H-V` remains open; `H-AC` stands on W14's Hanvon `19200 8N1` serial lineage).

---

## 6. Source Conflicts & Corrections Ledger

| Topic | Source A | Source B | Handling |
| :--- | :--- | :--- | :--- |
| **Deco MW (`28BD:0936`) `MI_02` report length** | `XHW-01` live descriptor (`XA-376a67bc9faf`) & OTD `Deco M.json`: **12 bytes** (`EP 0x83`) | OTD `Deco MW.json` (PR `#4704`): **14 bytes** (`OTD #4357` reports `IT850B` hitting mismatch) | Both preserved; `XHW-01` physically matches the **12 B** (`Deco M`) profile (`FACT`) |
| **Deco 01 V3 (`28BD:0947`) report rate** | `xp-pen.com` product spec table: **`220 RPS (max)`** | Official XP-Pen blog post: **`266 RPS`** | Both cited; product datasheet `220 RPS (max)` preferred for official spec row (`FACT`) |
| **Deco Pro SW / MW (Gen 1) report rate** | XP-Pen product pages / comparisons: **`≥220 RPS` / `220 RPS (max)`** | Some XP-Pen regional/spec snapshots: **`≥200 RPS`** (matching wired Gen 1 S/M) | Both recorded transparently (`FACT`) |
| **Ugee M708 V2 USB PID** | OTD `M708 V2.json` & `M708 V3.json`: **`28BD:0924`** (`10 B` / `12 B`) | Linux/DIGImend issue reports (`#341`/`ezhang-dev`): **`28BD:0907`** (which OTD maps to XP-Pen Star 03) | Likely hardware revision split or OEM board reuse; both PIDs noted (`FACT`) |
| **Ugee EX07 / EX07S USB PID** | Mainline `hid-ids.h` & `DIGImend`: `0x0071` = `EX07S`, `0x0074` = `G5` | Ugee `.inf` / CN tech specs: `0x0071` = `EX07`/`EX07W`, `0x0074` = `EX07S` | Both preserved; mainline `hid-ids.h` macro names flagged as conflicting (`FACT`) |
| **Bootloader `28BD:FFF1` (`IC 902`) scope** | `NiceAesth/xppen-tools` & `Sayrix`: `64 KiB` single-chip ARM Cortex-M (`Deco Fun XS`, `Deco 01 V2/V3`) | `XHW-01` (`XPD-RES-2026-12-06-hwcampaign-w6-bootloader`): `128 KiB` `AT32F415` dual-chip (`Deco MW`) | `28BD:FFF1` is shared across both single-chip and dual-chip `AT32F415` products (`FACT`) |
| **"XP-Pen Deco Mini 8"** | Occasional user/prompt queries | XP-Pen official catalog, OTD, FCC, Linux `hid-ids.h`: absent | Documented as **non-existent**; confusion with Deco Mini 7 (8 keys) or Deco M/MW (8×5") (`FACT`) |

---

## What this does not grant

This research does not physically verify the digitiser controller IC on `XHW-01` (`IT850B`), prove that `Deco M`, `Deco L`/`LW`, or `Deco Pro` share `AT32F415` + `HW0868` silicon, measure the internal EMR scan clock of `HW08xx`, or authorize device writes, firmware patching, flashing, or modification of `artifacts/blobs/` or `artifacts/stock/`. Cross-model controller identities remain inferences until confirmed by physical PCB inspection or direct hardware capture.
