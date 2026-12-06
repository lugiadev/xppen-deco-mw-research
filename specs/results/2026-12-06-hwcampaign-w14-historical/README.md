---
id: XPD-RES-2026-12-06-hwcampaign-w14-historical
kind: research
title: "Historical serial tablet protocols vs. observed USART2 digitiser protocol: Wacom, Summa/CalComp/Kurta/AceCad/Genius, UC-Logic/Waltop, and Hanvon HW08xx lineage"
scope: [protocol, digitiser, usart2, historical-research]
lifecycle: active
reviewed: 2026-12-06
date: 2026-12-06
evidence:
  - "static: specs/results/2026-12-06-campaign-w3-digitiser-protocol/README.md (observed USART2 parser ground truth)"
  - "external: linuxwacom/xf86-input-wacom v0.9.0 src/wcmSerial.c & src/wcmSerial.h (Wacom Serial IV/V)"
  - "external: RoaldFre/wacom_serial5 wacom_serial5.c & Linux drivers/input/tablet/wacom_serial4.c (Wacom IV/V)"
  - "external: Linux drivers/input/touchscreen/wacom_w8001.c (Wacom ISDv4/W8001)"
  - "external: Linux drivers/input/tablet/hanwang.c, hid-uclogic, hid-waltop, DIGImend documentation"
  - "external: Hanvon Touch specs (HW0808, HW0868, HWTP-070-H1-S1 Ver1.0) & Project Patchouli HW0868 notes"
  - "external: Summagraphics MM/UIOF, CalComp 9100/9500/DB, Kurta IS/ONE, AceCad, Genius, xf86superpen/xf86HyperPen/xf86Summa docs"
---

Grades: **verified** (directly read from primary source code, datasheets, or `campaign-w3`), **inference** (supported by multiple consistent structural witnesses), **unknown** (not documented in public sources).

---

## Summary

The observed USART2 digitiser protocol (**19200 baud 8N1**, bit-7 sync header, `0xC0..0xF9` 58-case dispatch, separate 10-byte `0xA0` frame, 15-bit `(byte5 << 7) | (byte6 & 0x7F)` field, XOR-`0x7F` centered tilt clamped to `±0x3C`, and a 31-byte `"HW08" + AA 55 55 AA` init blob) does **not** match any single fully documented historical serial tablet protocol byte-for-byte.

- **Closest protocol-structure lead (Wacom Serial V / IV / ISDv4):** Shares the 19200 8N1 link option, MSB=1 packet framing, 7-bit payload byte discipline, big-endian 7-bit-shifted multi-byte packing, `0xA0`/`0xC0..0xF9` header byte space, and ~±60° 7-bit tilt centered near `0x40`. However, it **diverges fundamentally** on frame length (10/13 bytes vs. 7/9 bytes), header semantics (`0xC0..0xF9` vs. `0xA0` roles), payload byte offsets, XOR-`0x7F` tilt decoding, and binary `"HW08"` init vs. Wacom ASCII CR-terminated commands.
- **Closest vendor/IC-identifier lead (Hanvon `HW08xx` EMR UART family):** Hanvon's standalone EMR controller ICs use the exact **`HW08`** model prefix (`HW0808` UART 19.2 kbps ±20° tilt; `HW0868` UART/I2C/SPI/USB ±60° tilt, documented by Project Patchouli as used in Hanvon and XP-Pen tablets). Public Hanvon ERT UART module specs (`HWTP-070-H1-S1`) also use **19200 8N1** with MSB=1 Byte 0 sync (`0xA0`/`0xC0`/`0xE0` status headers), though those public specs describe a 7-byte packet without tilt and do not document the 31-byte `"HW08" + AA 55 55 AA` init blob or 10-byte `0xC0..0xF9` tilt frames.
- **UC-Logic / Waltop / legacy RS-232 families:** Modern `hid-uclogic` and `hid-waltop` are **USB HID** protocols (little-endian reports, USB string-descriptor/feature-report mode switching, no UART baud or serial rate commands). Legacy SummaSketch, CalComp, Kurta, AceCad, Genius, and UC-Logic SuperPen (`xf86superpen`) are predominantly 9600 baud (8O1 or 7E2) 5–8 byte protocols without `"HW08"` or `0xC0..0xF9` tilt frames.

Per the honesty rule, structural similarities and the `"HW08"` prefix are **leads, not identification**: neither Wacom nor Hanvon/UC-Logic can be treated as confirmed from protocol structure alone without physical IC inspection or UART bus capture.

---

## 1. Historical & Current Serial Tablet Protocols Survey

| Family / Protocol | Baud Rate(s) | Framing | Packet Length | Header / Sync | Coordinates & Tilt | Init / Rate / Mode Commands | Grade |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **Wacom II / II-S** (SD-series) | 150–19200 (9600 def.) | Configurable (7E2 / 8N1 / 8O1) | ASCII or binary (5-byte in Bit Pad 2) | Bit 7 sync in binary modes | 12-bit+ X/Y; pressure; **no tilt** | `AL`, `AS`, `PH`, DIP switches (up to 205 pps) | verified |
| **Wacom IV** (UD, KT, CT, ET, PL) | 9600 def., 19200 / 38400 | 8N1 | **7 bytes** (std), **9 bytes** (tilt, ROM >1.4) | Byte 0 bit 7=`1`; payload bit 7=`0` | 16-bit X/Y (`2+7+7`); 7/8-bit Z; 7-bit signed tilt (`-63..+63`) | ASCII: `~#`, `\r#`, `FM1\r`, `IT0\r` (5ms steps), `SU<n>\r`, `ST\r`, `SP\r`, `~*...` | verified |
| **Wacom V** (Intuos GD / Intuos2 XD) | 9600 / 19200 / 38400 | 8N1 | **9 bytes** fixed | Byte 0 bit 7=`1`; masked tool/type prefixes | 16-bit X/Y (`7+7+2`); 10-bit Z; 7-bit tilt (`0x40` sign) | ASCII: `BA19\r`, `BA38\r`, `MT1\r`, `ID1\r`, `IT0\r`, `ST\r`, `SP\r` | verified |
| **Wacom ISDv4 / W8001** (Tablet PC) | 19200 / 38400 | 8N1 | **9 bytes** (pen), 11 (query), 5/13 (touch) | Byte 0 bit 7=`1` (`0x80` / `0xA0` / `0xC0`) | 16-bit X/Y (`7+7+2`); 10-bit Z; 7-bit tilt (`d7 & 0x7F`, `d8 & 0x7F`) | Single-byte ASCII: `*` (query), `%` (touch), `0` (stop), `1` (sample) | verified |
| **SummaSketch MM** | 9600 | 8O1 (occ. 8N1) | **5 bytes** (3-byte delta) | Byte 0 bit 7=`1` (phasing) | 14-bit X/Y (`7+7` LSB-first); **no tilt** | Single-byte: `J/K/L/M/Q/N` (10–200 rps), `D` (Prompt) | verified |
| **Summa Microgrid UIOF** | 9600 (150–19200) | 7E2 / 7O2 | **8 bytes** binary (or ASCII) | Phasing bit in Byte 0 | 18-bit X/Y (`6+6+6`); **no tilt** | `<ESC>M0..M4`, `<ESC>R0..R8` (1–130 pps), `<ESC>z(n)` emul. | verified |
| **CalComp Binary** (Fmt 5 / 23, DB) | 9600 (up to 38400) | 8N1 | **6 bytes** (8 bytes w/ tilt/press.) | Byte 0 bit 7=`1` | 16-bit+ X/Y (`2+7+7`); 7-bit tilt sign-ext (`0x40` bit in `gtco.c`) | Menu / escape format & baud presets (`Fmt 23`, `30`) | verified |
| **Kurta** (IS/ONE, XLP, XGT) | 9600 (1200–9600) | 8N1 (F9) or 7O1/7E1 | 5 bytes / ASCII / MM emul. | Emulation-dependent | X/Y; XGT adds pressure & tilt | Emulation/menu switches (MM, Bit Pad 2, CalComp) | verified |
| **AceCad** (Acecat II/III, Flair) | 9600 | 8O1 | 5 bytes (MM 961) / MS Mouse | Byte 0 bit 7=`1` | 14-bit X/Y (MM mode); **no tilt** | Hardware switch / DOS utility | verified |
| **Genius / KYE** (NewSketch, WizardPad) | 9600 (MM) / 150–19200 (UIOF) | 8O1 (MM) / 7E2 (UIOF) | 5 bytes (MM), 8 (UIOF), K-mode | Byte 0 bit 7=`1` | X/Y; WizardPad adds 256-level pressure | MM / UIOF / K-mode selection | verified |
| **UC-Logic Serial** (SuperPen PP-6045) | 9600 / 19200 | 8O1 (per `DigitalEdge.c` lineage) | ~5–7 bytes ("within 2 bytes of HyperPen") | Byte 0 bit 7=`1` (Summa-derived) | X/Y + 9-bit pressure (`2..511`); **no tilt** | `xf86HyperPen` `BaudRate` option; no documented serial tilt | verified |
| **Hanvon ERT UART** (`HWTP-070-H1-S1`) | **19200** | **8N1** | **7 bytes** | Byte 0 bit 7=`1` (`D5=1` → `0xA0`/`0xE0`) | 16-bit X/Y (`7+7+2`); 10-bit P; public 7B spec omits tilt | Hardware `SLP`/`RST` pins; custom protocol options noted | verified |
| **Observed Protocol** (`campaign-w3`) | **19200** | **8N1** | **10 bytes** (13B mid-handshake) | Byte 0 bit 7=`1` (`0xC0..0xF9`, `0xA0`, `0x80`) | `buf[5..6]` 15-bit; `buf[7..8]` tilt (`^0x7F`, `±0x3C`); `buf[1..4]`+`[9]` | 31-byte `"HW08" + AA 55 55 AA` blob + `02 B2 02 01/02` | verified |

### Key Legacy Frame Layouts (for direct comparison)

- **SummaSketch MM (5 bytes, 9600 8O1):**
  - `Byte0`: `1 | PR | T | Sx | Sy | Fc | Fb | Fa` (`PR=0` in proximity, `1` out)
  - `Byte1..2`: `0 | X6..X0`, `0 | X13..X7`
  - `Byte3..4`: `0 | Y6..Y0`, `0 | Y13..Y7`
- **CalComp High-Res Binary Format 5 / 23 (6 bytes, 9600–38400 8N1):**
  - `Byte0`: `1 | C4..C0 | X15 | X14`
  - `Byte1..2`: `0 | X13..X7`, `0 | X6..X0`
  - `Byte3`: `0 | 0 | PR | X17/16/Y16 | Y15 | Y14`
  - `Byte4..5`: `0 | Y13..Y7`, `0 | Y6..Y0`
- **Hanvon ERT UART (`HWTP-070-H1-S1`, 7 bytes, 19200 8N1):**
  - `Byte0`: `1 | D6(out) | D5(1) | D4(first) | D3(0) | D2(eraser) | D1(btn) | D0(tip)`
  - `Byte1..2`: `0 | X15..X9`, `0 | X8..X2`
  - `Byte3..4`: `0 | Y15..Y9`, `0 | Y8..Y2`
  - `Byte5`: `0 | P6..P0`
  - `Byte6`: `0 | X1 | X0 | Y1 | Y0 | P9 | P8 | P7`

---

## 2. Detailed Comparison Against Wacom Serial Protocols (IV, V, ISDv4)

### 2.1 Wacom Protocol Layouts

1. **Wacom Protocol IV (`wacom_serial4.c`, `wcmSerial.c`, 7 or 9 bytes, 8N1, 9600/19200/38400):**
   - `Byte0`: `1 | Prox | Stylus(1)/Cursor(0) | 0 | Btn | P0 | X15 | X14`
   - `Byte1..2`: `0 | X13..X7`, `0 | X6..X0`
   - `Byte3`: `0 | B3 | B2 | B1 | B0 | P0/P1 | Y15 | Y14`
   - `Byte4..5`: `0 | Y13..Y7`, `0 | Y6..Y0`
   - `Byte6`: `0 | Z_sign | P6..P1` (or `P7..P2`)
   - `Byte7..8` (tilt mode via `FM1\r`, ROM > 1.4): `0 | Xt_sign | Xt6..Xt1`, `0 | Yt_sign | Yt6..Yt1` (`-63..+63`)
2. **Wacom Protocol V (`wcmSerial.c`, `wacom_serial5.c`, 9 bytes, 8N1, 9600/19200/38400):**
   - `Byte0`: Bit 7 = `1` sync; dispatches by mask:
     - `(d0 & 0xFC) == 0xC0`: Device ID / tool-enter (12-bit tool ID + 32-bit serial)
     - `(d0 & 0xFE) == 0x80`: Out of proximity
     - `(d0 & 0xB8) == 0xA0`: General pen / eraser packet (`0xA0..0xA7`, `0xE0..0xE7`)
     - `(d0 & 0xBE) == 0xB4` / `0xA8` / `0xB0` / `0xAA`: Airbrush 2nd / 4D/2D mouse / lens packets
   - `Byte1..2` + `Byte3[6:5]`: 16-bit X (`((d1 & 0x7F) << 9) | ((d2 & 0x7F) << 2) | ((d3 & 0x60) >> 5)`)
   - `Byte3[4:0]` + `Byte4` + `Byte5[6:3]`: 16-bit Y
   - `Byte5[2:0]` + `Byte6`: 10-bit pressure (`((d5 & 0x07) << 7) | (d6 & 0x7F)`)
   - `Byte7..8`: Tilt X/Y (`(d[7] & 0x3F)` with `0x40` sign bit → `-64..+63`)
3. **Wacom ISDv4 / W8001 (`wacom_w8001.c`, 9 bytes, 8N1, 19200/38400):**
   - `Byte0`: `1 | Tab(0x40) | Rdy(0x20) | 0 | 0 | F2 | F1 | Tsw`
   - `Byte1..6`: 16-bit X, 16-bit Y, 10-bit pressure (`(d5 & 0x7F) | ((d6 & 0x07) << 7)`)
   - `Byte7..8`: `d7 & 0x7F`, `d8 & 0x7F`

### 2.2 Matching Features vs. Precise Divergences

| Feature | Match with Wacom Serial? | Precise Assessment | Grade |
| --- | --- | --- | --- |
| **Baud & framing (19200 8N1)** | **Matches** | Wacom IV (`~*`), V (`BA19\r`), and ISDv4 all support 19200 8N1. | verified |
| **Bit 7 sync on Byte 0** | **Matches** | `buf[0] & 0x80` marks frame start in Wacom IV, V, ISDv4, and observed parser. | verified |
| **7-bit big-endian packing** | **Partial match** | `(byte5 << 7) \| (byte6 & 0x7F)` uses MSB-first 7-bit-per-byte packing like Wacom, though in the observed parser `buf[5..6]` is decoded into pressure/Z (`campaign-w3` §3.4) rather than X, and `buf[1..4]`+`[9]` hold the two 16-bit axes. | verified |
| **Tilt range (~±60°, center ~0x40)** | **Partial match** | Both encode 7-bit tilt in `buf[7..8]` around `0x40`. **Divergence:** Wacom V uses sign bit `0x40` (`-64..+63`), whereas the observed parser uses `(x & 0x7F) ^ 0x7F` subtracted from `0x3F` (with a 1-count asymmetry below `0x40`: `0x3F → -2`) and clamps to `±0x3C` (±60). | verified |
| **Frame length (10 / 13 bytes)** | **Diverges** | Wacom IV is 7 or 9 bytes; Wacom V is strictly **9 bytes**; W8001 pen is **9 bytes**. None use 10-byte steady-state or 13-byte handshake frames. | verified |
| **Header dispatch (`0xC0..0xF9`, `0xA0`)** | **Diverges** | Observed parser dispatches pen frames on `0xC0..0xF9` (58-entry table collapsing to 16 classes) and treats `0xA0` as a separate 10-byte hex-encoded frame, ignoring `0xA1..0xBF`. Wacom V uses `0xC0..0xC3` *only* for tool-enter IDs and `0xA0..0xA7` / `0xE0..0xE7` for pen data. | verified |
| **Init / command protocol** | **Diverges** | Wacom IV/V/ISDv4 use ASCII commands (`~#`, `\r#`, `BA19\r`, `IT0\r`, `ST\r`, `*`). Observed parser sends a **31-byte binary `"HW08" + AA 55 55 AA` blob** and `02 B2 02 01/02` binary frames. | verified |

---

## 3. UC-Logic / Waltop / Ugee / Hanvon Family Findings

1. **`hid-uclogic` & DIGImend (UC-Logic / Huion / Ugee / XP-Pen):**
   - Exclusively **USB HID** (`hid-uclogic-core.c`, `hid-uclogic-params.c`, `hid-uclogic-rdesc.c`), not UART.
   - Mode initialization uses USB `GET_DESCRIPTOR` for String Descriptors `100` (`0x64`), `123` (`0x7B`), `200` (`0xC8`), or vendor HID Output Reports (UGEE v2 / XP-Pen).
   - Pen reports are little-endian USB HID packets (`0x07` Pen v1 8-byte; `0x08` Pen v2 12-byte with tilt). No UART baud rate, `0xC0..0xF9` dispatch, or `"HW08"` blob exists in `hid-uclogic`.
   - Early UC-Logic **SuperPen** serial tablets (`PP-6045`, `xf86superpen`) used Summa/HyperPen-derived 9600/19200 baud 8O1 serial packets with 9-bit pressure and no tilt.
2. **`hid-waltop` (Waltop):**
   - Exclusively **USB HID** (`drivers/hid/hid-waltop.c`). Proprietary mode on Sirius is enabled via HID Feature Report `0x02` (`0x10, 0x01`), switching to 10-byte little-endian pen reports (`Report ID 0x02`, X/Y/buttons/pressure + X/Y tilt). No UART protocol or `"HW08"` init exists.
3. **`drivers/input/tablet/hanwang.c` (Hanvon USB):**
   - 10-byte USB HID reports (`data[0] == 0x02`), big-endian X/Y, `data[1] == 0xC2` proximity-in (`data[3] & 0xF0 == 0xA0` for eraser), `data[1] == 0x80` exit, `data[7] & 0x3F` tilt X, `data[8] & 0x7F` tilt Y. Structurally distinct from the observed USART2 parser.
4. **Hanvon Touch / EMR UART ICs (`HW0808`, `HW0868`, `HW0888`):**
   - `HW0808` (2009) specifies **UART 19.2 kbps** and ±20° tilt; `HW0868` (2012) specifies **UART/I2C/SPI/USB**, 5080 LPI, 2048 pressure, 220 dots/s, and **±60° tilt**.
   - Project Patchouli (`RE/IC/Hanvon_HW0868`) specifically identifies **`HW0868`** as *"a mysterious IC found in recent Hanvon and XP-Pen tablets"* supporting digital pen technology.
   - Public Hanvon UART module datasheets (`HWTP-070-H1-S1`) document **19200 8N1** with Byte 0 bit 7 = `1` and `D5=1` (`0xA0`/`0xC0`/`0xE0` headers), matching the observed link parameters and header style, but document only a 7-byte non-tilt format.

---

## 4. Search for the 31-Byte Init Blob and `"HW08"` / `AA 55 55 AA`

- **`"HW08"` (`48 57 30 38`):** No public protocol specification, Linux driver, or DIGImend/OpenTabletDriver parser documents a 31-byte init blob starting with `"HW08"` + `AA 55 55 AA`. However, `"HW08"` matches Hanvon's **`HW08xx`** EMR controller series (`HW0808`, `HW0868`, `HW0888`), where `HW` denotes HanWang/Hanvon. (Note: `0xAA 0x55 0x55 0xAA` is a generic embedded sync/magic pattern appearing in unrelated UART/flash headers.)
- **Grade:** **verified** that `"HW08"` matches Hanvon's `HW08xx` IC prefix; **unknown** which exact IC or command format the 31-byte blob encodes (`campaign-w3` §6.1 notes bytes `14..15` are `10 4B` = `0x4B10` little-endian, a low-confidence inference near `19200 = 0x4B00`).

---

## 5. Documented Rate and Mode Selection Commands

- **Wacom Protocol IV / V:** Explicitly document ASCII rate/mode commands (`IT0\r`..`IT5\r` transmit interval in 5 ms steps; `BA19\r` / `BA38\r` baud selection; `FM1\r` 9-byte tilt mode; `SR\r` continuous vs. `ST\r`/`SP\r` start/stop; `SU<n>\r` suppress).
- **Wacom ISDv4 / W8001:** Single-byte ASCII start (`1`), stop (`0`), and query (`*`, `%`) commands; no arbitrary rate register documented in `wacom_w8001.c`.
- **SummaSketch MM / UIOF:** Explicitly document report-rate commands (`J/K/L/M/Q/N` for 10–200 rps in MM; `<ESC>R0..R8` for 1–130 pps in UIOF) and operating modes (`Point`, `Stream`, `Prompt`, `Delta`).
- **UC-Logic (`hid-uclogic`) / Waltop (`hid-waltop`):** Document **mode-unlock** commands (USB String Descriptors `100`/`123`/`200` or Feature Report `0x02: 10 01`) to switch from restricted compatibility mode to native full-resolution tablet mode, **not** report-rate selection commands.
- **Hanvon ERT UART (`HWTP-070-H1-S1` / `HW08xx`):** Public datasheets list no UART rate- or mode-selection command (power modes use `SLP`/`RST` pins, and `HW0868` advertises max 220 dots/s). In the observed Deco MW firmware (`campaign-w3` §8), there is only a fixed 31-byte `"HW08"` flash literal and `02 B2 02 01/02` handshake frames, with no runtime rate or mode register.

---

## 6. Confirmation Criteria (What Would Settle Identity)

1. **Physical IC inspection** of the Deco MW digitiser controller chip (checking for `HW0868` or sibling Hanvon/Ugee markings).
2. **USART2 logic-analyzer capture** (PA2/PA3) across session open and stylus sweep to record the exact `HW08` response, `02 B2 02 01/02` replies, `0xA0` payload, and `0xC0..0xF9` axis/tilt/button bytes.
3. **Cross-reference against Hanvon `0868diver` or sibling firmware** to verify whether the 31-byte blob encodes baud/rate/mode fields or is a fixed wakeup/handshake packet.

---

## What this does not grant

No physical hardware was probed, no UART capture was taken, and no files in `artifacts/blobs/` or `artifacts/stock/` were modified. Structural similarities to Wacom Serial (baud/framing/bit-7 sync/7-bit packing/tilt centering) and the `"HW08"` prefix match to Hanvon's `HW08xx` IC family are investigative leads only; they do **not** confirm that the digitiser is a Wacom clone, UC-Logic device, or standard Hanvon `HW0868` module, and they do **not** license assumptions about undocumented registers, achievable report rates, or hidden mode/rate commands.
