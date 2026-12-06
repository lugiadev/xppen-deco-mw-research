---
id: XPD-RES-2026-12-06-hwcampaign-w17-fcc
kind: research
title: "Public regulatory and certification record research for XP-Pen Deco MW (IT850B) and Deco LW (IT1060B)"
scope: [hardware, certification, fcc, giteki, controller-id]
lifecycle: active
reviewed: 2026-12-06
date: 2026-12-06
evidence:
  - "https://www.tele.soumu.go.jp/giteki/SearchServlet?pageID=jg01_01&PC=210&TC=N&PK=1&FN=211105N210&SN=%E8%AA%8D%E8%A8%BC&LN=63&R1=*****&R2=*****"
  - "https://www.tele.soumu.go.jp/giteki/SearchServlet?pageID=jg01_01&PC=210&TC=N&PK=1&FN=220614N210&SN=%E8%AA%8D%E8%A8%BC&LN=64&R1=*****&R2=*****"
  - "https://cmiitid.cn/?s=26J99VP16744"
---

# Public Regulatory & Certification Research: XP-Pen Deco MW (`IT850B`)

## Summary of Findings

- **FCC Grantee `2AKDT` Holder:** **XPPEN Technology CO.** (FRN `0026040436`, 15350 Fairfield Ranch Road (#G), Chino Hills, CA 91709, USA; contact: Tiger Li, General Manager). Actual manufacturer & factory in filings: **Hanvon Ugee Technology Co., Ltd.** (Dalang Street, Longhua District, Shenzhen, China).
- **Correct FCC IDs & Model Mapping:**
  - `2AKDT-IT1060C` does **not** exist in the FCC database.
  - There is no standalone `2AKDT-IT850B` FCC ID. Instead, `IT850B` (XP-Pen Deco MW, 8"×5", USB `28BD:0936`) is certified as a series/family model alongside `IT1060B` (XP-Pen Deco LW, 10"×6", USB `28BD:0935`) under **`2AKDT-IT1060B`** (granted `2021-10-15`, tested by Shenzhen BALUN Technology Co., Ltd.) and **`2AKDT-IT1060B-C`** (granted `2022-05-15`, tested by Shenzhen NTEK Testing Technology Co., Ltd.).
  - Both FCC filings hold **Block Diagram**, **Schematics**, and **Operational Description** under **Long-Term Confidentiality** (metadata only).
- **Full Regulatory Retrieval Achieved via Japan MIC (TELEC / Giteki):**
  - While US FCC mirrors (`fccid.io`, `fcc.report`, `device.report`, `manuals.plus`) and `apps.fcc.gov` blocked automated retrieval (`HTTP 403`), **all six official PDF exhibits** for the two corresponding Japan MIC Giteki certifications—**`210-170441`** (`2021-10-15`, BALUN) and **`210-186422`** (`2022-05-17`, NTEK), both explicitly listing `IT850B` and `IT1060B`—were retrieved directly (`HTTP 200`) from `www.tele.soumu.go.jp`.
  - These include **both sets of Internal Photographs** (`210-170441_01_003.pdf` / `BL-SZ2190321-AI`, 3 pages, 6 photos; and `210-186422_01_003.pdf` / `S22011701008`, 6 pages, 11 photos) plus both full BLE Radio Test Reports (`BL-SZ2190321-601` and `S22011701006001`).
- **Chip Marking Status:**
  - `BL-SZ2190321-601` §A.10 states `"The RF Module is BGA SoC IC, can't be easily modified"` and includes two close-up `BGA SoC IC` reference photos on page 48.
  - WinRT OCR (`Windows.Media.Ocr`) on the 2× upscaled PCB photos extracted the silkscreen string `CTRL_VER... 20210720` from `210-170441_01_003_p2_i4_1039x779.jpeg`, but **could not resolve the laser-etched IC package markings** from the 1040×780 / 1025×236 JPEGs, and no text layer or public teardown names the controller IC. The extracted images are preserved in session artifacts for direct human visual inspection.

---

## Results by Approach

### 1. FCC ID Database Mirrors
| URL / Endpoint | Method | HTTP Status / Outcome | Notes |
|---|---|---|---|
| `https://fcc.report/FCC-ID/2AKDT-IT1060B` | `curl.exe`, `read_url_content`, `preview_open` | `403 Forbidden` | Cloudflare Turnstile (`Cf-Mitigated: challenge`, `Just a moment...`) |
| `https://fcc.report/FCC-ID/2AKDT-IT1060B/1.pdf` | `curl.exe` | `403 Forbidden` | Cloudflare Turnstile challenge |
| `https://fcc.report/FCC-ID/2AKDT-IT1060B/5493025.pdf` | `curl.exe`, `read_url_content` | `403 Forbidden` | Cloudflare Turnstile challenge (doc ID `5493025` = RF Exposure Info) |
| `https://fcc.report/FCC-ID/2AKDT-IT1060B-C/1.pdf` | `curl.exe` | `403 Forbidden` | Cloudflare Turnstile challenge |
| `https://fcc.report/FCC-ID/2AKDTIT1060BC` | `curl.exe` | `403 Forbidden` | Cloudflare Turnstile challenge |
| `https://fccid.io/2AKDT-IT1060B` | `curl.exe`, `read_url_content` | `403 Forbidden` | Cloudflare challenge |
| `https://fccid.io/2AKDT-IT1060B/Internal-Photos/Internal-Photos-5493025.pdf` | `curl.exe` | `403 Forbidden` | Cloudflare challenge |
| `https://fccid.io/2AKDT-IT1060B/Internal-Photos/5493025.pdf` | `curl.exe` | `403 Forbidden` | Cloudflare challenge |
| `https://app.fccid.io/2AKDT-IT1060B` | `curl.exe` | `302` -> `403 Forbidden` | Redirects to `fccid.io`, then Cloudflare `403` |
| `https://fcc.id/2AKDTIT1060BC` | `curl.exe` | `302` -> `fccid.io` | Redirects to `https://fccid.io/2AKDTIT1060BC` |
| `https://device.report/fcc-id/2AKDT-IT1060B` | `curl.exe`, `read_url_content` | `403 Forbidden` | Cloudflare Turnstile (`Cf-Mitigated: challenge`) |
| `https://device.report/xppen/it1060b` | `curl.exe` | `403 Forbidden` | Cloudflare Turnstile (`Cf-Mitigated: challenge`) |
| `https://manuals.plus/m/d77b2d52974dc5447d1b14a64325ce337ea22330b9cdeaabb5ff5aea96fb3cf3` | `curl.exe`, `read_url_content`, `preview_navigate` | `403 Forbidden` | Cloudflare Turnstile (`One quick check. Then back to the manual.`); indexes `S22011701006001` |
| `https://fccinsights.com/2AKDT-IT1060B` | `curl.exe`, `read_url_content`, `preview_navigate` | `429` (CLI) / `404` (browser) | Accessible in browser without Cloudflare, but does not index `2AKDT-IT1060B` (`Page Not Found`) |
| `https://web.archive.org/cdx/search/cdx?url=fcc.report/FCC-ID/2AKDT*&output=json&limit=20` | `curl.exe` | Timeout (`curl: (28)`) | 15s timeout |
| `https://web.archive.org/cdx/search/cdx?url=fccid.io/2AKDT*&output=json&limit=20` | `curl.exe` | `503` | Wayback CDX unavailable |
| `https://web.archive.org/cdx/search/cdx?url=device.report/*2AKDT*&output=json&limit=20` | `curl.exe` | `503` | Wayback CDX unavailable |

### 2. Official FCC OET / EAS APIs & Open Data
| URL / Endpoint | Method | HTTP Status / Outcome | Notes |
|---|---|---|---|
| `https://apps.fcc.gov/oetcf/eas/reports/GenericSearch.cfm` | `curl.exe`, `preview_navigate` | `403 Forbidden` | `Server: AkamaiGHost` (`Access Denied`) |
| `https://apps.fcc.gov/oetcf/eas/reports/ViewExhibitReport.cfm?mode=Exhibits&fcc_id=2AKDT-IT1060B` | `curl.exe` | `403 Forbidden` | `Server: AkamaiGHost` |
| `https://apps.fcc.gov/eas/GetApplicationAttachment.html?id=5878071` | `curl.exe` | `403 Forbidden` | `Server: AkamaiGHost` |
| `https://apps.fcc.gov/eas/GetFCCIDList` | `curl.exe` | `403 Forbidden` | `Server: AkamaiGHost` |
| `https://apps.fcc.gov/eas/GetEntityDownload.xml?type=G` | `curl.exe` | `403 Forbidden` | `Server: AkamaiGHost` |
| `https://www.fcc.gov/oet/ea/fccid` | `curl.exe` | `403 Forbidden` | `Server: AkamaiGHost` |
| `https://opendata.fcc.gov/api/views.json` | `curl.exe` | `403 Forbidden` | — |

### 3. Grantee Code `2AKDT` & Sibling Filings
- **Grantee:** `2AKDT` — **XPPEN Technology CO.** (FRN `0026040436`, Chino Hills, CA, registered Nov 2016).
- **Selected `2AKDT-*` filings discovered in search indexes:**
  - `2AKDT-AC19` (Shortcut Remote, 2017-04-24)
  - `2AKDT-NOTEPLUS` (Bluetooth Handwriting Tablet)
  - `2AKDT-DECOMINI7W` (Deco mini7W, 2020-07-07) / `2AKDT-DECOMINI7WV2` (Deco mini7W V2, 2025-12-12)
  - `2AKDT-ACD02` (ACD02 USB Wireless Dongle, 2021)
  - `2AKDT-MT1160B` (Graphic Drawing Tablet, 2021-06-30)
  - `2AKDT-IT1060B` (Deco LW / family incl. `IT850B`, 2021-10-15)
  - `2AKDT-IT1060B-C` (Deco LW variant, 2022-05-15)
  - `2AKDT-ACK05` / `2AKDT-ACK05B` (Wireless Shortcut Remote, 2022-06-15)
  - `2AKDT-MT1172B` (Drawing Tablet, 2023-05-05)
  - `2AKDT-MT0962B` (Deco Pro MW Gen 2, 2023-11)
  - `2AKDT-ACC02`, `2AKDT-MDP1220` / `2AKDT-9494G`, `2AKDT-MNP1095`, `2AKDT-K09-A`, `2AKDT-MS1601`, `2AKDT-MDP1311`.

### 4. Non-US Certifications (Retrieved & Indexed)

#### A. Japan MIC Giteki (TELEC) — **Retrieved (`HTTP 200`)**
`https://www.tele.soumu.go.jp/giteki/SearchServlet?pageID=js01` is accessible without Cloudflare/Akamai blocking; individual attachment PDFs download with `HTTP 200` when requested with a valid `tele.soumu.go.jp` `Referer` header (direct `curl` without `Referer` returns `403`, 1,727 bytes).

1. **Certificate `210-170441` (2021-10-15, MiCOM Labs / Shenzhen BALUN Technology Co., Ltd.)**
   - **Models covered:** `Pen tablet [IT1060B, IT850B, IT850B-E, IT1060B-E, IT1280B, IT1280B-E, IT851B, IT851B-E, IT1061B, IT1061B-E, IT1281B, IT1281B-E, IT852B, IT852B-E, IT1062B, IT1062B-E, IT1282B, IT1282B-E, IT853B, IT853B-E]`
   - **Files retrieved:**
     - `210-170441_01_002.pdf` (`ATF=76612002`, 1,260,138 bytes) — `BL-SZ2190321-AW` EUT External Photos (5 pages, incl. USB cable, ACD02-style dongle, X3 stylus)
     - `210-170441_01_003.pdf` (`ATF=76613003`, 1,106,118 bytes) — `BL-SZ2190321-AI` EUT Internal Photos (3 pages, 6 JPEGs at 1040×780 / 1039×779: Uncover View, FPC Antenna, Main Board Top View + RF Chip, Main Board Rear View, Battery Photo)
     - `210-170441_02_004.pdf` (`ATF=76614004`, 4,802,233 bytes) — `BL-SZ2190321-601` TELEC BT Test Report (49 pages)
2. **Certificate `210-186422` (2022-05-17, MiCOM Labs / Shenzhen NTEK Testing Technology Co., Ltd.)**
   - **Models covered:** `Graphic Drawing Tablet [IT1060B, IT850B, IT850B-E, IT1060B-E, IT1280B, ...]`
   - **Files retrieved:**
     - `210-186422_01_002.pdf` (`ATF=91614002`, 661,147 bytes) — `S22011701008` External Photos 1–6 (3 pages)
     - `210-186422_01_003.pdf` (`ATF=91615003`, 1,404,812 bytes) — `S22011701008` Internal Photos 7–17 (6 pages, 11 JPEGs at 1044×783–1048×786, incl. `ANT`, main PCB top/bottom, battery)
     - `210-186422_02_004.pdf` (`ATF=91616004`, 3,417,062 bytes) — `S22011701006001` Radio Test Report-BLE (71 pages)

#### B. China MIIT / SRRC (`cmiitid.cn`, `HTTP 200`)
- **CMIIT ID `26J99VP16744`** (Certificate `2026-6550`, issued `2026-04-07`, valid 5 years) granted to `美国XPPEN Technology CO.` explicitly for Bluetooth device model **`IT850B`** (2400–2483.5 MHz, GFSK, ≤20 dBm e.i.r.p., ≤3 MHz OBW). Metadata only; no teardown photos.

#### C. South Korea KC (RRA)
- **`R-R-UG5-IT850B`** (Deco MW `IT850B`) and **`R-R-UG5-IT1060B`** (Deco LW `IT1060B`), under Hanvon Ugee's `UG5` registrant code. No public internal photos indexed on `rra.go.kr`.

#### D. EU Declaration of Conformity (Directive 2014/53/EU)
- Simplified EU DoC appears in the official XPPen Deco MW (`IT850B`) and Deco LW (`IT1060B`) manuals on `xp-pen.com` / `xp-pen.fr` (Hanvon Ugee Technology Co., Ltd., radio equipment types `[IT1060B]/[IT850B]`, 2402–2480 MHz, max power 3.3 dBm). No standalone signed full-text EU DoC PDF for `IT850B` was found in public search indexes.

---

## Hardware & Technical Data Extracted

- **Model equivalence (`IT850B` vs `IT1060B`):**
  - `BL-SZ2190321-601` §2.4: *"There is no difference between Circuit, PCB Layout, and Electrical Parts of RF module except different model name for different marketing and different appearance color."*
  - `S22011701006001` §2.1: *"All models are the same circuit and RF module, except the Model name."*
- **2021 Hardware Revision (`210-170441` / `BL-SZ2190321`):**
  - **RF SoC package:** `BL-SZ2190321-601` §A.10 reports *"The RF Module is BGA SoC IC, can't be easily modified"* with two close-up `BGA SoC IC` reference photographs on page 48.
  - **PCB silkscreen:** `CTRL_VER... 20210720` (observed via OCR on `210-170441_01_003_p2_i4_1039x779.jpeg`).
  - **Radio & Antenna:** BLE 1 Mbps / 2 Mbps, 2402–2480 MHz (40 ch), BD address `DAFD31B3CE4C`, `FPC Antenna` (`3.64 dBi`), declared max antenna power `2.1219 mW`.
  - **Power:** `3.7V` battery (LV `3.3V`, NV `3.7V`, HV `4.2V`).
- **2022 Hardware Revision (`210-186422` / `S22011701006001`):**
  - **Radio & Antenna:** BLE GFSK, 2402–2480 MHz (40 ch), `PIFA antenna` (`0 dBi`), declared power `2 mW` / `0.3 mW`.
  - **Power:** `DC 3.7V, 1000mAh` battery or `DC 5V` USB Type-C input; regulated `RF Chip` supply `DC 3.3V` (invariant across ±10% input voltage).

---

## What this does not grant

- **No verified controller or RF SoC part number:** While official internal photographs for both `210-170441` (2021) and `210-186422` (2022) were retrieved and extracted, automated OCR could not read the laser-etched IC markings on the 1040×780 / 1025×236 JPEGs, and FCC Schematics / Block Diagrams / Operational Descriptions remain under Long-Term Confidentiality. Identification of the exact digitiser controller IC and BLE BGA SoC marking requires human visual inspection of the extracted internal photos (or physical inspection of the board).
- **No direct physical `IT850B` PCB photo:** Both `210-170441` and `210-186422` photographed the `IT1060B` (Deco LW) test unit and certified `IT850B` (Deco MW) via a family-similarity declaration (`same circuit and RF module`). Physical PCB revision differences between `IT850B` and `IT1060B` (e.g., sensor matrix size/layout) are not directly photographed in these filings.
- **No firmware/bootloader layout or ROM contents:** Regulatory radio filings do not expose flash memory maps, bootloader behaviour, or firmware binaries.
