---
id: XPD-RES-2026-12-06-p6-hw08xx-family
kind: research
title: "Hanvon / Hanvon Pentech HW08xx EMR controller family — full public catalogue, module series, patents, and which member plausibly sits inside IT850B"
scope: [hardware, digitiser, controller, emr, uart, family-catalogue, patents]
lifecycle: draft
reviewed: 2026-12-06
date: 2026-12-06
evidence:
  - "verified (fetched live 2026-12-06): https://hanvontouch.com/index.php-89.html?m=content&c=index&a=show&catid=21&id=6 — HW0868 feature list and the HW0868/HW0808 side-by-side parameter table"
  - "verified (wayback 20231204): https://web.archive.org/web/20231204041410/https://www.hanvontouch.com/index.php-5.html?m=content&c=index&a=lists&catid=21 — the Control IC category page lists exactly two parts, HW0868 and HW0808"
  - "verified (wayback 20240612): https://web.archive.org/web/20240612162440/https://www.hanvontouch.com/index.php-23.html?m=content&c=index&a=lists&catid=28 — Hanvon Pentech milestone page: HW0808 May 2009, HW0868 September 2012"
  - "verified (wayback 2024): https://web.archive.org/web/2024id_/https://www.hanvontouch.com/index.php-86.html?m=content&c=index&a=show&catid=23&id=26 — Reference Digitizers table, all eight HWTP/EETP/MSTP/TP/TK modules"
  - "verified (fetched live 2026-12-06): https://patchouli.readthedocs.io/en/latest/RE/IC/Hanvon_HW0868/ and .../Systems/XP-Pen_X3/ — 'This is a mysterious IC found in recent Hanvon and XP-Pen tablets'; X3 system page names HW0868 and an MSP430F1121A in the pen"
  - "verified (Google Patents XHR 2026-12-06): CN120295518A, Hanvon Pentech, priority 2025-03-11 — dual-mode coil scan (M=4 fine, N=7 coarse, alternating) with tilt-offset calibration"
  - "verified (Google Patents XHR 2026-12-06): CN102141867B (Hanvon, 2011), CN101587395B (Hanvon Peng Thai, 2008), CN104049830B / CN105786218A (Hanvon Pentech, 2014), CN122861628A / CN122691479A (Hanvon Pentech, 2026)"
  - "static: specs/results/2026-12-06-campaign-w3-digitiser-protocol/README.md §3.4 (merge block), §6.1 (31-byte blob), §8 (no rate register)"
  - "static: specs/results/2026-12-06-hwcampaign-w8-hardware/README.md — HW08 literal reading and the HW0868/HW0808 first pass"
  - "static: specs/results/2026-12-06-hwcampaign-w12-components/README.md and .../w14-historical/README.md — 19200 8N1 and the 7-byte Hanvon ERT frame"
  - "inherited, NOT re-verified this session: HWTP-070-H1-S1 protocol specification Ver 1.0 (7-byte frame, 19200 8N1); Wayback was intermittent and the live hanvontouch CMS serves one page for every URL"
  - "not found: any public document naming HW0888 or HW0888M (Bing, Sogou, Baidu, Mojeek, Wayback, hanvontouch category pages)"
---

# The HW08xx family, catalogued — and what can honestly be said about `IT850B`

Grades used throughout: **`verified`** (read out of a primary document during this session),
**`inherited`** (asserted in an earlier repo dossier, not re-fetched here), **`inference`**
(deduction from two or more verified numbers), **`unknown`** (no public document, absence noted as
absence and nothing more).

No device was contacted. Nothing under `artifacts/` was read for modification or written.

---

## Summary

1. **Hanvon Pentech publishes exactly two EMR control ICs, and has for sixteen years.**
   `HW0808` (May 2009) and `HW0868` (September 2012). The Control IC category page in the vendor's
   own CMS lists those two and no others, today and in the 2023 capture. `verified`
2. **The `HWTP` series is not a chip family — it is the module series built around them.** Eight
   reference digitizers are published, all with the same shape: an FPC sensor board, a small
   controller board, an 8-pin FFC/FCC interface, and `<200` response time. `verified`
3. **The family's one documented frame format is the seven-byte Hanvon ERT packet at 19200 8N1**,
   byte 0 bit 7 set as sync, 7-bit-packed payload, 16-bit X and Y, 10-bit pressure, no tilt.
   `inherited` — it is the only public frame spec in this lineage and it is a strict subset of the
   frame `IT850B` actually speaks.
4. **`HW0888` / `HW0888M` could not be corroborated at all.** Four search engines, Wayback, the
   vendor's own category pages and the milestone page return nothing. Earlier dossiers in this repo
   assert these parts; this dossier records that assertion as **`unverified`** and does not build on
   it. Absence of documentation is not absence of parts — but it is also not a part.
5. **Three candidates survive, none confirmed:** `HW0868` on envelope fit, the `HWTP` module line on
   documented transport, and an unpublished post-2022 Pentech part on chronology and pressure depth.
   No public source names a controller for `IT850B` or any Deco MW board.
6. **No HW08xx part documents a selectable sample rate, a mode register or a baud-change command.**
   The one configurable parameter in the family, the `167–667 kHz` excitation set, is a carrier
   tuning option and is not a rate control.

---

## 1. Control ICs — the whole published family

| Part | Intro | Die / process | Package(s) | Pins | Interfaces | Scan points | Max report rate | Pressure (tablet path) | Resolution | Tilt | Read height | Carrier set | Crystal | Pen type | Pen keys | Accuracy | Track | Current |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| **HW0808** | 2009-05 | — | BGA121 0.5 mm, TQFP128 0.4 mm | 121 / 128 | **UART only**, 3.3 V fixed | not published | **133 dots/s** | **1024** levels | 2048 LPI | **±20°** | 15 mm centre / 5 mm edge | 167/333/400/500/667 kHz | 4 / 8 MHz | **analog only** | 1 | ±0.4 / 0.8 mm | <1.5 m/s | 8 mA |
| **HW0868** | 2012-09 | 0.18 µm | BGA169 0.5 mm | 169 | **UART, I²C, SPI, USB FS** (320 B buffer, 3 interrupt endpoints) | **92 (in/out configurable)** | **220 dots/s** | **2048** levels analog path | **5080 LPI** | **±60°** | 25 mm centre / 10 mm edge | 167/333/400/500/533/561/592/667 kHz | 8 / 16 MHz | **analog and digital** | 4 | ±0.1 / 0.4 mm | >3 m/s | 10 mA |

Shared by both: 2.7–3.6 V supply, −40…85 °C, pen eraser supported, firmware update over
`I²C`/`UART`/`USB`, `2–10 in` (HW0808) versus `2–100 in` (HW0868) panel class. HW0868 additionally
documents 16 K words (32 KiB) program and 4 K words (8 KiB) data memory, a 4–24 MHz core, 16 GPIO,
five system timers, a watchdog on 32 K RCOSC or crystal, 2.7 V brown-out detect, and idle/sleep
modes. `verified` — one vendor page, one table, both columns.

Nothing else is on that page. There is no `HW0848`, no `HW0828`, no `HW08xx` part number of any kind
in the vendor's catalogue beyond these two. `verified`

### 1.1 Why the two differ the way they do

`HW0808` is a **serial appliance**: one transport, analog pen only, 1024 pressure steps, ±20° tilt,
133 dots/s. `HW0868` is a **programmable SoC for a pen digitiser**: four transports, 92 configurable
scan points, 32 KiB of local program memory, both analog and digital pens, 220 dots/s. `inference` —
the package jump from 121/128 pins to 169 is the pin count of the extra transports plus scan-point
multiplexing, not of a bigger analog array.

The 32 KiB of program memory matters more than any spec line: **the protocol `HW0868` emits on its
UART is firmware, not silicon.** That is the single most important structural fact in this document,
and it explains why no public frame spec exists for `HW0868` while one exists for the older module
line. `inference`

---

## 2. The module series — the `HWTP` and siblings

Eight reference digitizers are published on the Touch Module page. All are sensor-board plus
controller-board assemblies, all 8-pin FFC/FCC except the 21.5-inch part, all `<200` response time.

| Module | Active area (mm) | Sensor (mm) | Resolution (counts) | Controller board (mm) | Interface | Derived counts/mm |
|---|---|---|---|---|---|---|
| `TP-060S01-H2S3-MK` | 123.4 × 91.6 | 137.35 × 103.1 × 0.4 FPC | 8192 × 6144 | 39.0 × 26.85 × 1.9 | 8-pin FFC/FCC | 66.4 |
| `HWTP-070-H1-S1` | 154.6 × 91.0 | 164 × 104 × 0.4 FPC | 10206 × 7422 | 40 × 21 × 1.9 | 8-pin FFC/FCC | 66.0 |
| `EETP-080-H1-S1` | 164.9 × 124.1 | 173.7 × 132.1 × 0.4 FPC | 10206 × 7422 | 50 × 44.2 × 1.9 | 8-pin FFC/FCC | 61.9 |
| `TP-097S03-H1S1-ON` | 202.8 × 139.42 | 213.8 × 147.42 × 0.4 FPC | 8192 × 6144 | 40 × 37 × 1.9 | 8-pin FFC/FCC | 40.4 |
| `MSTP-101-H1-S1` | 202.692 × 152.019 | 209.692 × 162.52 × 0.4 FPC | 10206 × 7422 | 40 × 25 × 1.9 | 8-pin FFC/FCC | 50.4 |
| `TP-101W03-H1S1-YV` | 222.72 × 125.28 | 229.72 × 133.28 × 0.4 FPC | 10206 × 7422 | 55.0 × 50 × 1.9 | 8-pin FFC/FCC | 45.8 |
| `TK-21.5W01-H1S1-EZ` | 476.6 × 268.2 | 489.4 × 286.9 × 0.6 FR4 | 26510 × 16720 | 214.0 × 74.4 × 1.0 | 60-pin FFC/FCC | 55.6 |

Module weight `20 g` (small parts). `verified` — the table above is the vendor page, unedited apart
from unit formatting; the last column is this dossier's arithmetic.

**Two honest reads of that last column.** The resolution column is **not** a fixed LPI, so do not
divide it by 25.4. The derived counts/mm spans 40.4 to 66.4 across the range, which means the field
records the sensor's addressable count for that glass, not a physical grid. `inference`. Also note
the naming convention: `060`/`070`/`080`/`097`/`101` are panel inches, `H1S1` a controller-board
revision, the trailing token a customer or project code. `inference`

### 2.1 The one part of this family with a published frame format

`HWTP-070-H1-S1` carries the documented seven-byte UART packet: **19200 bps, 8N1, 3.3 V, three-wire**,
byte 0 bit 7 = `1` as sync, all payload bytes bit 7 = `0`, X and Y assembled as `7+7+2`, pressure as
`P6..P0` plus `P9..P7` in byte 6 bits 2..0, no tilt field, `SLP` and `RST` hardware pins, custom
protocol options noted in the spec. `inherited` — asserted in `w12` and `w14` against
"HWTP-070-H1-S1 Ver 1.0", not re-fetched this session because the Wayback capture of that PDF would
not load and the live CMS is a single-page shell.

The same source is why this family is the only EMR lineage in the whole corpus that documents
**19200 8N1 as its interface rate** rather than leaving the baud to a host driver.

---

## 3. Lineage and timeline

| Year | Event | Grade |
|---|---|---|
| 2002 | Hanvon applies for wireless passive pen patent | `verified` (vendor milestone page) |
| 2007-09 | Electromagnetic module technology released | `verified` |
| 2008-02 | Samsung e-paper integration (5", 6", 8", 9.7") | `verified` |
| 2008-10 | Electromagnetic module R&D breakthrough | `verified` |
| 2009-05 | **HW0808** launched; Foxconn collaboration in August 2009 | `verified` |
| 2009-10 | HW micro-pressure touch technology | `verified` |
| 2011-03 | US SID dual-touch demonstration | `verified` |
| 2012-09 | **HW0868** introduced | `verified` |
| 2019-01 | `CN109613996B` multi-mode stylus and touch system, Beijing Hanvon Pengxin | `verified` |
| 2025-03 | `CN120295518A` dual-mode coil scan with tilt calibration, Hanvon Pentech | `verified` |
| 2026-06 | `CN122691479A`, `CN122861628A`, touch panel control methods, Hanvon Pentech | `verified` |

---

## 4. UART support and frame documentation, per part

| Part | UART documented | Baud documented | Frame format documented |
|---|---|---|---|
| `HW0808` | **yes**, UART only, 3.3 V | **yes — 19200 bps 8N1** (inherited from vendor module spec, same silicon line) | **yes**, via the ERT module spec: 7 bytes, bit-7 sync, `7+7+2` X/Y, 10-bit P, no tilt — `inherited` |
| `HW0868` | **yes**, UART plus I²C, SPI, USB FS | **no** — the parameter table lists the interface and never a rate | **no** — Patchouli calls the part "mysterious" and publishes no protocol; no vendor protocol doc located |
| `HWTP-070-H1-S1` module | **yes**, 8-pin FFC to host | **yes — 19200 8N1** | **yes** — the seven-byte packet above |
| `EETP-080`, `TP-060/097/101`, `MSTP-101`, `TK-21.5W` modules | **yes**, same 8-pin FFC class | not published on the page | not published on the page |
| `HW0888` / `HW0888M` | asserted in-repo only | — | — |

**The gap that matters:** `HW0868` documents a UART and never documents its rate or its framing. A
customer integrating `HW0868` learns the baud from the reference design or by asking. That is
entirely normal for an ASIC sold as a turnkey module, and it means **`19200 8N1` on `IT850B` is not
evidence against `HW0868` — it is evidence that Pentech's default link rate is 19200, which the
`HW0808` module spec independently documents.** `inference`

---

## 5. Which parts are consistent with the observations

Observations, all `static` from the repo: 19200 8N1 on USART2; 10-byte frames (13 during handshake)
with a bit-7-set header and a 58-code dispatch; 16-bit assembled X/Y fields; `±60°` tilt clamp with
`0x40` neutral; `8192` advertised pressure levels; a 31-byte `"HW08"`+`AA 55 55 AA` init blob; a
`0x5750 × 0x3692` coordinate denominator.

| Observation | HW0808 | HW0868 | HWTP module | unpublished post-2022 part |
|---|---|---|---|---|
| 19200 8N1 | **✓** documented on the module line | consistent (default rate, undocumented) | **✓** documented | unknown |
| bit-7 header, 7-bit payload | **✓** documented | consistent | **✓** documented | unknown |
| 10-byte frame with tilt | ✗ documented frame is 7 bytes, no tilt | consistent — transport is UART, firmware-defined framing | ✗ same 7-byte frame | unknown |
| 16-bit X/Y | ✓ (`7+7+2`) | ✓ (5080 LPI over 8×5 in needs 16 bits) | ✓ | unknown |
| ±60° tilt | ✗ **±20°** | **✓ ±60°** | ✗ no tilt in frame | unknown |
| 8192 advertised levels | ✗ 1024 | ✗ 2048 analog path — ✓ only as the *pen's* ADC | unknown | plausible |
| 220-ish records/s ceiling | ✗ 133 < 211 measured | **✓ 220 ≥ 211** | unknown | unknown |
| 5080 LPI class | ✗ 2048 | **✓ 5080** | partial | unknown |

**Arithmetic worth recording, because it tightens the field.** The `0x5750 × 0x3692`
(`22352 × 13970`) space is 110 counts/mm; `22352 / 110 = 203.2 mm` and `13970 / 110 = 127.0 mm`,
i.e. exactly 8 × 5 inches, and it matches Xencelabs' published `5750 × 3692` for a Hanvon-Ugee
tablet. A 16-bit field tops out at `0xFFFF`; the decoded field is masked through bit 7 clear on every
payload byte, so the largest assembler output is `0x7F << 9 | 0x7F << 2 | 3 = 0xFF_FF` — 16 bits, not
15. `inference`, and a correction to the ticket's "15-bit": the field carries 16 bits (`7+7+2`), and
`0x5750 = 22352` sits comfortably inside that. At 110 counts/mm a 16-bit field addresses 297.9 mm, so
the field width and the coordinate space agree on roughly an 11.7-inch maximum. `inference`

---

## 6. The three candidates, graded

### 6.1 `HW0868` — consistent with observations, preferred

For: the `HW08` literal; `Hanvon Ugee` as the USB manufacturer string on `XHW-01`; `±60°` tilt, the
only part in the family with it; 5080 LPI, the only part in the family with it; 220 dots/s against
211 measured USB interrupts and a 213.3-record/s wire ceiling; 92 configurable scan points leaving
room for a 58-code report dispatch and a 31-byte configuration blob; UART among four transports;
Patchouli's independent statement that the XP-Pen X3 platform, which the Deco MW's X3 Elite pen
belongs to, runs on this part.

Against: no public baud or frame spec; 2048 analog pressure levels against 8192 advertised, which
works only if the pen digitises pressure itself — and Patchouli's X3 teardown does put an
`MSP430F1121A` in the pen, so it does; a 2012 part in a 2025-dated firmware, which is long but not
impossible service life for a turnkey ASIC.

Grade: **consistent with observations.** Not confirmed for `IT850B`, not confirmed for any Deco model.

### 6.2 The `HWTP` module line — consistent on transport, weaker elsewhere

For: it is the only member with **documented 19200 8N1**, and `IT850B` is exactly the shape the
module is sold into — a host MCU owning USB, an EMR sub-assembly on an FFC, a fixed init sequence at
session open. The seven-byte packet is a strict subset of the ten-byte frame: same sync rule, same
`7+7+2` packing, same 10-bit pressure core, with the Deco MW adding tilt and four pressure bits.

Against: no documented tilt, and the frame stops at seven bytes while the wire carries ten; the
modules are sold as completed sensor assemblies, so a module part number on the BOM would not tell us
which die is underneath anyway.

Grade: **consistent with observations on transport and encoding, silent on tilt and pressure depth.**

### 6.3 An unpublished post-2022 Pentech part — speculative

For: the firmware is dated 2025-11; Hannvon Pentech is demonstrably still filing EMR scan patents in
2025 (`CN120295518A`, priority 2025-03-11) with a dual-mode scan that alternates a fine `M=4` coil
set with a coarse `N=7` set and calibrates coordinates against pen inclination — that is precisely
the architecture a `±60°` tilt pipeline needs, and it post-dates `HW0868` by thirteen years; 8192
levels is the modern consumer figure and `HW0868` tops out at 2048 on the tablet side; a part with
`I²C + UART` and a programmable scan engine can easily carry a larger configuration blob than 31
bytes.

Against: no part number, no datasheet, no rate, no package, no pin count, no frame format. The
`HW0888` / `HW0888M` names that earlier dossiers carry are **not corroborated anywhere** this
session — not by the vendor's own category page, not by Wayback, not by four search engines.

Grade: **speculative.** It is the honest way to say "the family is larger than its published list",
not a candidate to plan around.

---

## 7. Successors and revisions

- On the vendor's public catalogue `HW0868` has **no successor**: released 2012, still the current
  flagship IC entry. `verified`
- The company has not stood still — `CN120295518A` (2025-03-11) plus two 2026 filings show active
  work in the exact area. `verified`
- No published part number bridges 2012 and today. NDA-only parts, module-embedded parts and
  customer-coded parts are all plausible; the module suffixes (`-MK`, `-ON`, `-YV`, `-EZ`) prove
  Pentech ships project-specific assemblies with uncatalogued internals. `inference`

---

## 8. Patents

Retrieved and read this session. Chinese-language filings, English machine translations on Google
Patents.

| Patent | Assignee | Priority | What it actually adds |
|---|---|---|---|
| `CN120295518A` | **Hanvon Pentech** | 2025-03-11 | Dual-mode scan loop: seven/nine/eleven groups of first coils (M = 4, adjacent antennas) scanned sequentially two or more times, then at least three groups of second coils (N = 7 or 9, wider spacing) scanned once, repeating until the plane is covered. Fine pass buys linearity, coarse pass buys accuracy, and a coordinate offset coefficient derived from the theoretical-versus-measured ratio **calibrates the error introduced by pen inclination** — a tilt correction, not a tilt report. |
| `CN102141867B` | Hanvon | 2011-03-31 | Electromagnetic induction device and touch positioning method |
| `CN101587395B` | Beijing Hanvon Peng Thai | 2008-05-23 | Multi-mode coordinate and pressure input device — the analog/digital pen coexistence lineage |
| `CN104049830B` | 北京汉王鹏泰 | 2014-06-24 | Interaction method for electromagnetic pen and board |
| `CN105786218A` | 北京汉王鹏泰 | 2014-12-24 | Pen resonant-frequency adjustment system |
| `CN122861628A`, `CN122691479A` | 汉王鹏泰 | 2026 | Touch panel and touch device control methods |

**What the patents do not give us.** None of the ones read states a baud rate, a UART transport, a
frame length, or a report rate. They describe coil scheduling and coordinate math, which is the layer
above the wire. The 2025 filing is still the most useful document in this dossier for one reason: it
proves the scan engine remained under active development five years after the last published
datasheet, which is the strongest available argument that an unlisted part exists. `verified` for the
content, `inference` for the conclusion.

Search vectors for anyone continuing: assignee strings `汉王科技股份有限公司`, `北京汉王鹏泰科技股份有限公司`,
`Hanvon Pentech`; CPC `G06F3/046` (inductive), `G06F3/0412`, `G06F3/03545`.

---

## 9. Rate control — the direct answer

**No `HW08xx` part documents a selectable sample rate, a mode register, or a baud-change command.**
`verified` as an absence, in three places: the HW0868/HW0808 parameter table publishes a single
`Max. report rate` figure per part with no setting beside it; the module pages publish none at all;
Patchouli, having torn into the X3 platform, publishes no protocol. The only configurable parameter
anywhere in the family is the **excitation frequency** set — `167/333/400/500[/533/561/592]/667 kHz` —
which tunes the carrier to the pen's LC resonance and changes coil dwell by tens of microseconds at
most. It is not a rate control and must not be reported as one. `inference`, consistent with `R10`.

The 2025 patent is the closest thing to a scheduling knob in the family: it describes choosing how
many fine scans run between coarse scans. That is a **scan-pattern** trade, linearity against
accuracy, and nothing in the filing ties it to a host-visible report rate.

---

## 10. What would settle it

1. A photograph of the `IT850B` PCB at the FPC sensor connector. `BGA169 0.5 mm` on a 2012 part
   versus a modern QFN is a decisive, physical difference. This remains the only path to
   confirmation and it needs the owner's hands.
2. A logic capture on PA2/PA3 at session open: does the digitiser answer the 31-byte blob, and with
   what? `HW0868` is a programmable part, so a reply would tell us about firmware, not silicon.
3. Reading the sister board: `2AKDT-IT1060B` (`Deco LW`) internal photos from the FCC filing. Both
   `fccid.io` and `apps.fcc.gov` returned `403` to this session; the filing is public and the
   exhibit is the same sensor area.

---

## 11. Search log — what failed, recorded so it is not re-tried blind

| Source | Outcome |
|---|---|
| `hanvontouch.com` live | Serves the HW0868 page for every URL; only `catid=21&id=6` is trustworthy live |
| `hanvontouch.com` via Wayback | Product and milestone pages loaded; PDF downloads and the CDX PDF index returned `503` twice |
| Bing, DuckDuckGo, Mojeek, Brave, Baidu, Sogou, Yandex | Zero-result or bot-challenge for `HW0868`, `HW0888`, `HWTP-070-H1-S1`. Bing's CN endpoint returns "no results" for every query |
| `fccid.io`, `apps.fcc.gov` | `403` security check / Akamai edge deny |
| `hanwang.com.cn` | Serves a `405` JSON shell |
| Google Patents XHR | **Working** — the only search surface that answered, and the source of §8 |

---

## What this does not grant

Documentation research only. No physical device was opened, probed, powered, flashed or written to;
no UART or USB traffic was captured or injected; no firmware image was modified; `artifacts/blobs/`
and `artifacts/stock/` were not touched. Nothing here identifies the silicon marking on `XHW-01`,
proves that any rate command exists in the 31-byte blob, or establishes that `HW0868` — or any part
in this catalogue — is the digitiser in a Deco MW. A family match is not a part match. Nothing in
this document grants `device-write`, `hardware-mod`, `artifact-intake` or `release`.
