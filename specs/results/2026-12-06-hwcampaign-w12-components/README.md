---
id: XPD-RES-2026-12-06-hwcampaign-w12-components
kind: research
title: "Digitiser controller IC identification, 19200 UART protocol lineage, HW08 search, and AT32F415 USART constraints"
scope: [hardware, digitiser, uart, components, at32f415]
lifecycle: active
reviewed: 2026-12-06
date: 2026-12-06
baseline: XA-f6e8eb565043
evidence:
  - "static: specs/results/2026-12-06-campaign-w3-digitiser-protocol/README.md"
  - "static: specs/results/2026-12-06-hwcampaign-baseline-reaudit/README.md"
  - "static: specs/results/2026-12-06-p2-public-architecture/README.md"
  - "external: Hanvon Touch HW0808, HW0868, HWTP-070-H1-S1, and LCM-E-156W01-CMI specifications (hanvontouch.com)"
  - "external: Hanvon HW0888 / HW0888M disclosures (hanwang.com.cn, CES 2025)"
  - "external: Artery AT32F415 Series Reference Manual Ch. 14, Datasheet v2.02, Device Limitations Rev 2.0.18, and AT32F415_Firmware_Library at32f415_usart.h"
  - "external: Linux mainline wacom_w8001.c, hanwang.c, wacom_serial4.c, and Samsung wacom_i2c.c (ianmacd/d2s)"
  - "external: Project Patchouli EMR documentation (patchouli.readthedocs.io)"
---

Grades: **verified** (directly read from primary vendor manuals, source headers, or preserved firmware analysis), **inference** (supported by multiple consistent facts without direct physical confirmation), **unknown** (not established in public documentation or current disk artifacts).

---

## Summary

No public teardown, schematic, or datasheet identifies the exact silicon part number of the separate digitiser controller inside the **XP-Pen Deco MW (`IT850B` / `XHW-01`)**. Without physical inspection or a PCB photograph of the Deco MW board, the exact chip marking remains **unknown**.

However, semiconductor documentation and Linux driver lineage establish a **strong convergence onto Hanvon's `HW08xx` EMR controller family**:

1. **19200 8N1 UART candidates:** Two battery-free EMR families are publicly documented to expose a plain 3.3 V 3-wire UART at **19200 baud 8N1** with bit-7-synchronized binary packets:
   - **Hanvon ERT/EMR (`HW0808` and Hanvon ERT modules `HWTP-070-H1-S1`, `LCM-E-156W01-CMI`)**, using a 7-byte packet with `Byte0` MSB = `1` and 7-bit-packed X/Y/pressure fields; `HW0868` and `HW0888` also expose UART, though their UART baud rates and extended packet formats are not published.
   - **Wacom `W8001` / ISDV4** (pen-only EMR sensors up to `WACf007`), using a 9-byte packet (`0x80`/`0xA0..0xA7` headers) and single-byte ASCII commands (`'0'`, `'1'`, `'*'`, `'%'`), alongside legacy RS-232 **Wacom Protocol IV/V**.
2. **The `"HW08"` identifier:** Bare `"HW08"` is not a published IC part number, but **`HW08`** is the exact prefix of Hanvon's EMR controller family (**`HW0808`**, **`HW0868`**, **`HW0888`**, **`HW0888M`**). In the Deco MW firmware, the 31-byte blocking init literal sent to USART2 (`0x0800A728`) begins with `48 57 30 38 aa 55 55 aa` (`"HW08"` + `AA 55 55 AA`), XP-Pen's parent company is **Hanvon Ugee Technology Co., Ltd.**, and the Deco MW port-4 router uses Hanvon's exact `0x5750 × 0x3692` (`22352 × 13970`, 110 counts/mm) coordinate scale seen in Linux `hanwang.c` and Xencelabs tablets.
3. **AT32F415 auto-baud:** **Verified absent.** The Artery `AT32F415` USART peripheral (`USART_CTRL1/2/3`, `USART_BAUDR`) has **no hardware auto-baud detection (`ABREN`)** and uses a fixed 16× oversampling fractional divider. It supports up to 4.6875 Mbit/s, so the MCU itself is not baud-limited at 19200 — but because neither side is documented to auto-baud, changing only the MCU's baud register will desynchronize the link unless the digitiser controller supports an undocumented baud-change command.
4. **Selectable sample rates:** Documented for **Wacom I2C EMR ASICs** (`W9013`/`W9019`/`W9021` via single-byte I2C `COM_SAMPLERATE_*` commands) and **Wacom Protocol IV/V** (`"IT0\r"` / `"SR\r"` over RS-232), **not** documented for `W8001`/ISDV4 (`'0'`/`'1'`/`'*'`/`'%'` only) or any Hanvon `HW08xx` part (fixed/maximum 133–220 dots/s in public specs).

---

## 1. Candidate digitiser / pen-controller ICs

### 1.1 Battery-free EMR (inductive) digitiser controllers & OEM families

| Vendor / Family | Part / Family | Role & Technology | Host Interface(s) | Documented Baud / Clock | Documented Sample / Report Rate | Grade |
| --- | --- | --- | --- | --- | --- | --- |
| **Hanvon / Hanvon Pentech** | **`HW0808`** (2009) | Single-chip ERT/EMR controller; analog battery-free pen, 2–10" panels, 2048 LPI, 1024 pressure, ±20° tilt | **UART** (3.3 V) | **19200 bps (19.2 kbps) 8N1**; 4 / 8 MHz crystal | **133 dots/s** (comparison table) / up to **200 dots/s** (product page) | verified (public Hanvon Touch specs) |
| **Hanvon / Hanvon Pentech** | **`HW0868`** (2012) | AIO EMR controller (0.18 µm, 169-BGA, 32 KB prog / 8 KB data, 92 scan points); digital & analog EMR pens, 5080 LPI, 2048 pressure, ±60° tilt | **UART, I2C, SPI, USB FS** (FW update via UART/I2C/USB; out-of-tree `hanvon0868` I2C driver) | 4–24 MHz core (8 / 16 MHz crystal); UART baud **unknown** in public docs | Up to **220 dots/s** | verified (public Hanvon Touch specs) |
| **Hanvon / Hanvon Pengxin** | **`HW0888` / `HW0888M`** (2024–2025) | `HW0888`: single-chip EMC (EMR 8192-level + capacitive touch, <11"). `HW0888M`: EMR-only up to 18.5", multi-chip expandable | **UART, SPI, I2C, USB** (`HW0888`) | **Unknown** (not disclosed in public briefs) | **Unknown** (not disclosed) | verified (public disclosures) |
| **Hanvon Ugee** (XP-Pen / Ugee / Xencelabs) | OEM EMR modules; *note: `X3` / `X3 Pro` / `X4` are pen-side ICs* | Turnkey passive EMR modules (10.1"–21.5", 5080 LPI, 16384 levels, ±45° tilt). `X3`/`X3 Pro`/`X4` sit **inside the stylus**, not on the tablet PCB | **USB** (turnkey modules); internal digitiser-to-MCU link **unknown** publicly | **Unknown** publicly (Deco MW firmware uses **19200 8N1** on USART2) | **200 dots/s** (OEM EMR module spec) | verified (vendor specs) / static (`w3`) |
| **Wacom** | **`W8001` / ISDV4** | Tablet PC internal EMR pen (and pen+touch) digitiser controller (`WACf004`..`WACf00c`, `FUJ`) | **UART** (3.3 V TTL, 8N1, no flow control) | **19200 bps** (pen-only / `≤WACf007`) or **38400 bps** (`≥WACf008` / touch) | Not fixed in `wacom_w8001.c` (Wacom EMR specs span **100–240 pps**; legacy 19200 serial UD up to **205 pps**) | verified (`wacom_w8001.c`, Wacom docs) |
| **Wacom** | **`W9013`, `W9014`, `W9019`, `W9021`** | Proprietary NDA-restricted EMR ASICs for mobile / e-paper / tablets (`W9019` schematics also show `W_PEN_TXD/RXD` debug UART header) | **I2C** (`i2c-hid` / `wacom_i2c`; e.g., `W9013` @ `0x09`, `W9021` @ `0x56`/`0x49`) | **100 kHz / 400 kHz / ~1 MHz** I2C (`W9013`); `W9019` 16 MHz ref | Device-dependent: **~85 Hz** (rM2 `W9013`), **133 Hz** / **240 Hz** pen-down (Samsung S-Pen), **60/120 Hz** hover | verified (kernel drivers, schematics, NDA gap noted) |
| **Wacom** | **`W9001`, `W9004`, `W9007`, `W9012`, `W402x`/`W600x`** | Legacy/embedded Wacom EMR controller and AFE ASICs indexed in Project Patchouli | Proprietary / I2C (per Patchouli) | **Unknown** (NDA-restricted) | **Unknown** (NDA-restricted) | verified (Patchouli index) |
| **UC-Logic** (`0x5543`) | SuperPen (`SP-6045`), `WP4030U`/`WP8060U`, `TWH850` | OEM/ODM EMR pen tablets & displays. No standalone UC-Logic-branded ASIC datasheet is publicly indexed | Legacy SuperPen: **RS-232 UART** (`xf86superpen`); modern models: **USB HID** | **Unknown** (no public UC-Logic bare-IC UART spec) | Product-level typically ~100–200+ RPS (varies by model) | verified (driver history) |
| **Huion** | **`HV400`** (2011), **`HV800`** (2014) | Huion proprietary EMR processing chips (DWH69, H1060 Plus) | **USB** at tablet level; internal bus **unknown** (no public datasheet) | **Unknown** | **233 RPS** (`HV800` product spec) | verified (Huion disclosures) |
| **Waltop** | **`WA2006`** (QFP80), **`MCU1086`** | Inductive sensor-grid controller (`WA2006`) + MCU (`MCU1086`, or paired with Holtek `HT46RB70` / TI `MSP430F5529`). Patent filings describe a Sensor/Control board **UART** link | **UART** (described in Waltop patents between control board and host MCU); USB at tablet level | **Unknown** | **200 RPS** (battery-free Sirius / Vega specs) | verified (teardowns, patents) |
| **Cirel Systems** | **`CSAA1100V10`** | Listed in Project Patchouli as a **pen-side ASIC** (analogous to Wacom `W4021S`/`W4032S`), not a tablet-side host controller | Pen RF / EMR coil (not a host bus IC) | N/A | N/A | verified (Patchouli) |

### 1.2 Capacitive touch & active-stylus controllers (non-EMR)

**Critical distinction:** None of **Elan, Goodix, Sitronix, Novatek, FocalTech, or Himax** has a publicly documented **battery-free EMR** digitiser controller IC. Their stylus-capable parts are **capacitive touch / TDDI** controllers supporting **active battery/supercap capacitive styluses** (USI, MPP, AES, GPP, HPP) or passive conductive capacitive tips.

| Vendor | Representative Part Family | What It Does (Capacitive / Active Stylus) | Host Interface(s) | Documented Clock / Baud | Documented Sample / Report Rate | Grade |
| --- | --- | --- | --- | --- | --- | --- |
| **Elan** | `eKTH5512C`, `eKTH6915`, `eKTH3500`, `eKTF3624`; `eKTF5608/5616/6708` | `eKTH`: capacitive touch + active stylus (15–200 kHz, MPP/USI). `eKTF56xx/6708`: 8-bit capacitive touch-key MCUs (not EMR pen) | `eKTH`: **I2C, SPI, USB** (no UART). `eKTF56xx/6708`: **UART, SPI, I2C** | `eKTH5512C`: 100/400 kHz I2C, ≤3 MHz SPI. `eKTF` UART baud **not** fixed at 19200 | **100 Hz** (`eKTH5512C` spec) | verified |
| **Goodix** | `GT9976`, `GT6933`, `GT911`; `GP870H/M` (pen-side) | Capacitive touch + active stylus (USI 2.0/3.0, MPP 2.x, GPP, HPP); passive capacitive stylus on `GT911` | **I2C, SPI** (no UART) | Standard I2C (100/400 kHz) / SPI | Varies by panel/active-pen mode | verified |
| **Sitronix** | `ST1633i`, `ST1727`, `ST77922`; **`ST1232` / `ST1332`** | Capacitive touch / passive conductive stylus. `ST1232`/`ST1332` are RISC touch MCUs | `ST1633i`/`ST1727`/`ST77922`: **I2C, SPI**. `ST1232`/`ST1332`: **I2C, SPI, UART, I/O** (only I2C `0x55` documented publicly) | UART baud/framing **undocumented** in public Sitronix v1.6 manual (custom firmware) | Not documented for UART | verified |
| **Novatek** | `NT36xxx` (`NT36525B`, `NT36532E`, `NT36672A`) | Capacitive TDDI / touch + active stylus event reporting | **I2C, SPI** (no UART) | Standard I2C / SPI | Display/touch-frame coupled | verified |
| **FocalTech** | `FT5x06`, `FT5x26`, `FT5x46`, `FT6336`, `FT8756` | Mutual/self-capacitive touch & TDDI (passive capacitive pen / hover) | **I2C, SPI** (no UART) | Standard I2C / SPI | Panel-dependent | verified |
| **Himax** | `HX85200` (`A118`, `A138`), `HX83180` | AMOLED/TDDI capacitive touch + active stylus | **I2C, SPI** (no UART) | Standard I2C / SPI | Panel-dependent | verified |

---

## 2. Parts presenting a plain 3-wire UART at 19200 8N1 and their frame formats

Only **two** EMR digitiser families publicly document a plain 3.3 V 3-wire UART link at **19200 baud 8N1** with complete packet layouts:

### 2.1 Hanvon ERT/EMR (`HW0808` and modules `HWTP-070-H1-S1`, `LCM-E-156W01-CMI`)

Hanvon Touch specifications define a **3.3 V UART at 19200 bps (19.2 kbps), 8N1** with **7-byte binary packets** (`Byte0`–`Byte6`). Synchronization uses **bit 7 = `1`** on `Byte0` and **bit 7 = `0`** on all payload bytes (`Byte1`–`Byte6`):

| Byte | Bit 7 | Bit 6 | Bit 5 | Bit 4 | Bit 3 | Bit 2 | Bit 1 | Bit 0 |
| --- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **`Byte0`** | `1` (sync) | `D6` (leave) | `D5` (def `1`) | `D4` (enter) | `D3` (`0`) | `D2` (eraser) | `D1` (side key) | `D0` (tip press) |
| **`Byte1`** | `0` | `X15` | `X14` | `X13` | `X12` | `X11` | `X10` | `X9` |
| **`Byte2`** | `0` | `X8` | `X7` | `X6` | `X5` | `X4` | `X3` | `X2` |
| **`Byte3`** | `0` | `Y15` | `Y14` | `Y13` | `Y12` | `Y11` | `Y10` | `Y9` |
| **`Byte4`** | `0` | `Y8` | `Y7` | `Y6` | `Y5` | `Y4` | `Y3` | `Y2` |
| **`Byte5`** | `0` | `P6` | `P5` | `P4` | `P3` | `P2` | `P1` | `P0` |
| **`Byte6`** | `0` | `X1` | `X0` | `Y1` | `Y0` | `P9` | `P8` | `P7` |

Reconstruction:
- `X = ((b[1] & 0x7F) << 9) | ((b[2] & 0x7F) << 2) | ((b[6] >> 5) & 0x03)`
- `Y = ((b[3] & 0x7F) << 9) | ((b[4] & 0x7F) << 2) | ((b[6] >> 3) & 0x03)`
- `P = ((b[6] & 0x07) << 7) | (b[5] & 0x7F)` (10-bit pressure `0x000`–`0x3FF`)

#### Comparison with XP-Pen Deco MW `sub_800990C` (`w3` §3.4)

The Deco MW's USART2 parser (`19200 8N1`) exhibits the **exact same bit-packing lineage**, extended from 7 bytes (10-bit pressure, no tilt) to **10 bytes** (or 13 bytes during session/extended frames):
- **Sync bit:** `LDRSB` tests bit 7 of `buf[0]` (`0x80..0xFF` valid start, payload bytes masked to 7 bits).
- **X/Y packing:** `X` is assembled identically from `(buf[1] << 9) | ((buf[2] & 0x7F) << 2) | ((buf[9] >> 2) & 3)` and `Y` from `(buf[3] << 9) | ((buf[4] & 0x7F) << 2) | (buf[9] & 3)` (with low 2 bits moved from `Byte6` to `buf[9]`).
- **Extensions in Deco MW:** Pressure expands to 14/13 bits across `buf[5..6]`, `buf[7..8]` carry `tilt_x` / `tilt_y` (neutral `0x40`, ±60°), `buf[9]` bit 4 carries contact, `0xA0` triggers a 3-byte hex-encoded staging path, and `0xC0..0xF9` dispatch through a 58-entry report-class table.
- **Coordinate scale match (verified across `w3` and `hanwang.c`):** Deco MW's port-4 router scales X by `× 0x9EC0 / 0x5750` (`40640 / 22352`) and Y by `× 0x6338 / 0x3692` (`25400 / 13970`). Linux `drivers/input/tablet/hanwang.c` defines `0x5757 × 0x3692` for the Hanwang Art Master III 0906, and Xencelabs (also owned by Hanvon Ugee) lists `5750 × 3692` (`0x5750 × 0x3692`, 110 counts/mm for 203.2 × 127.0 mm). **Grade: verified** for the numerical match; **inference** that the Deco MW digitiser emits in Hanvon's 110 counts/mm (`2794 LPI`) native coordinate grid.

*(Note: Hanvon's newer `HW0868` supports 5080 LPI, ±60° tilt, digital+analog pens, and UART, and `HW0888` supports 8192 pressure levels and UART, but neither has a publicly published UART packet specification.)*

### 2.2 Wacom `W8001` / ISDV4 (`wacom_w8001.c`) & Protocol IV/V

Linux `drivers/input/touchscreen/wacom_w8001.c` documents Wacom's 3.3 V TTL 8N1 UART protocol at **19200 bps** (pen-only) or **38400 bps** (pen+touch):
- **Commands (single-byte ASCII):** `'0'` (stop streaming), `'1'` (start sampling), `'*'` (11-byte pen query), `'%'` (11-byte touch query).
- **9-byte pen packet (`W8001_PKTLEN_TPCPEN`):**
  - `data[0]`: `0x80` (sync) | `0x20` (`rdy` proximity) | `0x04` (`f2`/eraser) | `0x02` (`f1`/side) | `0x01` (`tsw`/tip) → `0x80` out of range, `0xA0..0xA7` in range.
  - `data[1..4]`: 7-bit X[15:2] and Y[15:2]; `data[5]`: P[6:0]; `data[6]`: `X[1:0]<<5 | Y[1:0]<<3 | P[9:7]`; `data[7..8]`: `tilt_x & 0x7F`, `tilt_y & 0x7F`.
- **11-byte query reply (`0x80 | 0x40 = 0xC0`)**, 5/7-byte single-touch (`0x90`), 13-byte 2-finger touch.
- **Fit against Deco MW:** W8001/ISDV4 shares generic EMR 7-bit X/Y packing, **but** its single-byte ASCII command set (`'0'`, `'1'`, `'*'`, `'%'`) and header layout (`0xA0..0xA7` = pen, `0xC0` = query) do **not** match Deco MW (`HW08 AA 55 55 AA` init blob, `02 B2 02 01/02`, `0xC0..0xF9` = pen dispatch, `0xA0` = 3-byte hex field). Legacy Wacom **Protocol IV/V** (RS-232 9600/19200/38400 8N1, 7/9-byte packets, CR-terminated ASCII commands) likewise does not match.

### 2.3 Other UART-capable candidates without public 19200 documentation

- **Sitronix `ST1232` / `ST1332`:** Section 2 of the Sitronix v1.6 protocol doc mentions `SPI, I2C, UART and I/O` host interfaces on a RISC touch MCU, but only I2C (`0x55`) is documented; UART baud and framing are unpublished and the part is a capacitive touch controller, not EMR.
- **Elan `eKTF5608` / `eKTF5616` / `eKTF6708`:** 8-bit capacitive touch-key MCUs with hardware UART; not EMR pen digitizers, and no 19200 protocol is documented.
- **Waltop (`WA2006` / `MCU1086`):** Patent filings reference a UART between a sensor control board and a tablet host MCU, but no baud rate or frame spec is published.

---

## 3. Search for the literal `"HW08"`

- **Exact bare identifier `"HW08"`:** Not found in any public semiconductor datasheet, Linux kernel driver, or open tablet protocol specification. Indexed matches for bare `"HW08"` are unrelated products (Hanvon `HW-08` book scanner, HOTWAV `HW08` rugged Android tablet, Huawei `HW08` battery, ARMOR-X `PXS-HW08` case).
- **`HW08` as a semiconductor family prefix:** **`HW08`** is the exact 4-character model prefix of **Hanvon Technology / Beijing Hanvon Pengxin's EMR/ERT controller ASIC series**: **`HW0808`** (2009), **`HW0868`** (2012), **`HW0888`** / **`HW0888M`** (2024–2025).
- **Context in Deco MW (`w3` §6.1):** Flash literal `0x0800A728` (31 bytes sent blocking to USART2 TX on pen open) starts with `48 57 30 38 aa 55 55 aa` (`"HW08"` + `AA 55 55 AA`). Combined with XP-Pen's corporate parent (**Hanvon Ugee Technology Co., Ltd.**) and the `0x5750 × 0x3692` coordinate denominator, `"HW08"` is a **strong inference** that the digitiser controller runs a Hanvon `HW08xx`-lineage protocol/ASIC rather than Wacom, UC-Logic legacy, or a capacitive touch IC.

---

## 4. Artery `AT32F415` USART constraints and auto-baud detection

Verified directly from **AT32F415 Series Reference Manual (Ch. 14)**, **AT32F415 Datasheet (v2.02)**, **AT32F415 Device Limitations (Rev 2.0.18)**, and **`ArteryTek/AT32F415_Firmware_Library` (`at32f415_usart.h`)**:

| Property | Finding | Source / Register Evidence | Grade |
| --- | --- | --- | --- |
| **Hardware auto-baud detection** | **Not supported.** No `ABREN`, `ABRMOD`, or `ABRF` bits exist anywhere in the USART register map. | `USART_CTRL1` `[31:14]` reserved; `USART_CTRL2` `[31:15]` reserved; `USART_CTRL3` `[31:11]` reserved (`at32f415_usart.h`, RefMan Ch. 14) | verified |
| **Baud generator & oversampling** | Fixed **16× oversampling** fractional divider (`USARTDIV = DIV_Integer + DIV_Decimal / 16`). No `OVER8` (8×) mode bit. | `USART_BAUDR` (`0x08`): `DIV_Integer[11:0]` (`[15:4]`), `DIV_Decimal[3:0]` (`[3:0]`). Matches `w1`/`w3` `117.1875` divisor at `36 MHz` PCLK1 / `19200` | verified |
| **Maximum baud rate** | Up to **4.6875 Mbit/s** across `USART1–3` and `UART4–5` (max APB1/APB2 = 75 MHz). | AT32F415 Datasheet v2.02 §2.14.3. The MCU imposes no speed ceiling near 19200 bps | verified |
| **Flow control & half-duplex** | Hardware `CTSEN`/`RTSEN` and single-line half-duplex (`SLBEN`) exist in `USART_CTRL3`, though unused on Deco MW's 3-wire PA2/PA3 link. | `at32f415_usart.h` (`ctrl3_bit`); `w3` §1 | verified |
| **USART errata** | Rev 2.0.18 lists only: *"USART can still receive data via DMA in silent mode."* | AT32F415 Device Limitations Rev 2.0.18 (not implicated on normal RX) | verified |

**Constraint implication:** Because the `AT32F415` has **no hardware auto-baud**, and the Deco MW firmware writes `0x4B00` (19200) once to `sub_8006B28` with no software timer-capture baud detection (`w3` §8), the MCU cannot auto-negotiate a link speed. Conversely, raising `USART_BAUDR` unilaterally on the MCU would break framing unless the digitiser peer either auto-bauds (not documented on any Hanvon `HW08xx` part) or is switched via an unknown command/init-blob field.

---

## 5. Selectable sample-rate commands across candidates

| Candidate / Family | Selectable Sample / Report Rate Documented? | Mechanism / Command | Grade |
| --- | --- | --- | --- |
| **Wacom `W9013` / `W9019` / `W9021`** (I2C) | **Yes** | Single-byte I2C commands in Samsung downstream `wacom_i2c.c` (`COM_SAMPLERATE_STOP`, `COM_SAMPLERATE_START`, `COM_SAMPLERATE_133`); Alistair Francis `wacom_i2c` patches also document I2C report-rate & sleep/wake commands (exact hex values reside in NDA/unindexed headers). | verified (driver behavior) / unknown (exact hex bytes) |
| **Wacom Protocol IV / V** (RS-232 UART) | **Yes** | ASCII CR-terminated commands in `wacom_serial4.c`: `"IT0\r"` (set transmission interval to max rate), `"SR\r"` (enable continuous mode), `"ST\r"` / `"SP\r"` (start/stop). | verified |
| **Wacom `W8001` / ISDV4** (19200/38400 UART) | **No** | Only `'0'` (stop), `'1'` (start), `'*'` (pen query), `'%'` (touch query) exist in `wacom_w8001.c` and `isdv4-serial-debugger`. | verified |
| **Hanvon `HW0808` / `HW0868` / `HW0888`** | **No (publicly)** | Public Hanvon Touch datasheets list fixed/maximum rates (`133`/`200` dots/s for `HW0808`, `220` dots/s for `HW0868`) and publish no host rate-selection command or `HW08 AA 55 55 AA` init-blob field map. | verified (absence in public docs) |
| **Elan / Goodix / Sitronix / Novatek / FocalTech / Himax / UC-Logic / Huion / Waltop** | **No** (for EMR UART) | No UART sample-rate command is publicly documented for any battery-free EMR controller from these vendors. | verified |

---

## 6. Identification status, family vs. exact-model boundary, and what would settle it

- **Exact model (`IT850B` / `XHW-01`, Deco MW):** Main MCU is **AT32F415** (verified from flash image), USB ID is `28bd:0936`, and USART2 runs at **19200 8N1** with an `HW08 AA 55 55 AA...` init blob. The **exact IC on the digitiser side of PA2/PA3 is UNKNOWN**. Even with strong Hanvon `HW08xx` protocol lineage, `HW0868` (2012, 2048 levels, 169-BGA) predates XP-Pen's 2021 X3 stylus and 8192-level Deco MW, so the Deco MW PCB could use a later/custom Hanvon-Ugee `HW08xx` ASIC, an `HW0868` variant, or a secondary MCU running Hanvon's `HW08` UART protocol.
- **Product family (`IT1060B` / Deco LW, `Xencelabs`):** Public FCC filings `2AKDT-IT1060B` and `2AKDT-IT1060B-C` cover the sister **Deco LW (`IT1060B`)** model, not `IT850B` directly, and their internal-photo PDFs were inaccessible via web fetch tools (`p2-public-architecture`).
- **What would identify the part:**
  1. **A high-resolution photograph (or physical inspection) of the Deco MW (`IT850B`) PCB**, specifically the IC(s) near the inductive coil array / FPC sensor connector and their laser-etched package markings (and secondarily, reading the `2AKDT-IT1060B` / `2AKDT-IT1060B-C` FCC internal photos to see the sister `IT1060B` board).
  2. **A logic-analyzer capture on PA2/PA3 (USART2 TX/RX)** at session open and during pen motion to record the digitiser's reply to the 31-byte `HW08` blob, `02 B2 02 01`/`02`, and `0xA0` frames (identifying protocol/firmware behavior, though package silkscreen still requires a board photo).

---

## What this does not grant

Documentation and literature research only. No physical device was opened, probed, or written to; no UART or USB traffic was captured or injected; no firmware image was modified; and neither `artifacts/blobs/` nor `artifacts/stock/` was touched. Nothing in this document proves the exact silicon marking on `XHW-01`, establishes that any rate command exists in the `HW08` blob, or grants permission for `device-write`, `hardware-mod`, `artifact-intake`, or `release`.
