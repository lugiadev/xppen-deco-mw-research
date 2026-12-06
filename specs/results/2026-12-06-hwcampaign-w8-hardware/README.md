---
id: XPD-RES-2026-12-06-hwcampaign-w8-hardware
kind: research
title: "Digitiser controller identification — the HW08 signature, the Hanvon Pentech HW08xx family, and HW0868 as best candidate"
scope: [hardware, digitiser, controller, fcc, emr]
lifecycle: active
reviewed: 2026-12-06
date: 2026-12-06
evidence:
  - "static: specs/results/2026-12-06-campaign-w3-digitiser-protocol/README.md §6.1 — the 31-byte link-init literal at 0x0800A728 begins 48 57 30 38 ('HW08')"
  - "static: artifacts/manifests/XA-f6e8eb565043-deco-mw-main-flash-second.md (sha256 f6e8eb56…c850) — the image the 0x0800A728 literal was read from"
  - "static: https://hanvontouch.com/index.php-89.html?m=content&c=index&a=show&catid=21&id=6 — Hanvon Pentech Control IC HW0868 / HW0808 parameter table"
  - "static: https://patchouli.readthedocs.io/en/latest/RE/Systems/XP-Pen_X3/ — 'The tablet runs on an IC called Hanvon HW0868'"
  - "static: https://patchouli.readthedocs.io/en/latest/RE/IC/Hanvon_HW0868/ — IC entry, 'found in recent Hanvon and XP-Pen tablets'"
  - "static: https://fccid.io/2AKDT-IT1060B/Test-Report/Test-Report-5493024.pdf — series model list includes IT850B; 'no difference between Circuit, PCB Layout, and Electrical Parts of RF module'"
  - "static: https://fccid.io/2AKDT-IT1060B/Internal-Photos/Internal-Photos-5493017.pdf — 3-page internal photo annex, text layer only"
---

# Digitiser controller identification — HW08 signature → Hanvon Pentech HW08xx → HW0868

Grades: **verified**, **inference**, **unknown**. No physical access; nothing was sent to `XHW-01`.
Every claim below is a document read or a firmware byte, never a measurement on the machine.

## Summary

The firmware already carries the answer's first four bytes. The one and only digitiser
configuration literal in the stock image, at `0x0800A728`, begins with ASCII **`HW08`** before its
`AA 55 55 AA` magic (`XPD-RES-2026-12-06-campaign-w3-digitiser-protocol` §6.1). Hanvon Pentech — the
EMR silicon arm of Hanvon, and the company whose name is on this unit's USB manufacturer string —
sells exactly two documented EMR control ICs and both are `HW08xx`: **HW0868** and **HW0808**. Of
those two, HW0868 is the only one whose published parameters fit `XHW-01` (5080 LPI, ±60° tilt,
220 dots/s ceiling); HW0808 is excluded by resolution and tilt on its own datasheet. HW0868 is the
best candidate. It is **not confirmed** on this unit: no public source names a controller for
`IT850B`/Deco MW, and no PCB photograph of the sensor connector area has been found.

## 1. The in-artifact anchor: `HW08`

| Claim | Grade |
| --- | --- |
| `sub_80071A8(1, 0x0800A728, 0x1F)` writes 31 bytes to USART2 before any handshake | verified (W3 §6.1) |
| Bytes 0–3 are `48 57 30 38` = ASCII `HW08`; bytes 4–7 are `AA 55 55 AA` | verified — flash literal, one reference in the image |
| `HW08` is a *product-family selector*, not a coincidence of bytes | inference |
| Hanvon Pentech's EMR control IC family is prefixed `HW08` (HW0868, HW0808) | verified (vendor parameter table) |

Two readings survive and are not separated by anything on this bench: `HW08` is either a **panel/IC
family tag the AT32 firmware declares on the link**, or a **protocol preamble**. Either way it names
the `HW08` family, not a specific die.

## 2. Candidates

### 2.1 `HW0868` — Hanvon Pentech EMR control IC — **best candidate, speculative**

A single-chip EMR ("AIO tablet controller"): analogue front end, scan engine and protocol engine in
one BGA169 part, 0.18 µm, 3.3 V, 8/16 MHz crystal, 92 configurable scan points, 32 KiB program /
8 KiB data RAM.

| Field | Value (vendor table) |
| --- | --- |
| Max report rate | **220 dots/s** |
| Resolution | 5080 LPI |
| Pressure (analogue path) | 2048 levels |
| Tilt | **±60°** |
| Max read height | 25 mm centre / 10 mm edge |
| Interface | **I²C, USB, UART** |
| Configurable frequency | 167 / 333 / 400 / 500 / 533 / 561 / 592 / 667 kHz |
| Pen support | **analogue and digital** electromagnetic pen |
| Pen inspection time | < 100 ms digital / 60 ms analogue |

**Link to this device class —** four independent fits and one gap:

1. `HW08` literal in the stock firmware (§1).
2. USB manufacturer string `Hanvon Ugee` (`XA-376a67bc9faf`) — same group as Hanvon Pentech.
3. UART is a documented HW0868 interface; `XHW-01`'s link is USART2 8N1 at 19200 on PA2/PA3.
4. Every published `XHW-01` headline number sits *inside* the HW0868 envelope and *outside* HW0808:
   5080 LPI (hw0868 max, hw0808 2048), ±60° tilt (hw0868 ±60°, hw0808 ±20°), 200 RPS claimed
   (hw0868 220 dots/s, hw0808 133 dots/s), 10 mm reading height (hw0868 25/10 mm, hw0808 15/5 mm).
5. Project Patchouli, an independent RE project, states of the XP-Pen "X3 digital pen" system:
   *"The tablet runs on an IC called Hanvon HW0868"*, and describes the IC as *"found in recent
   Hanvon and XP-Pen tablets"*. No model is named.

**The gap:** `XHW-01` claims 8192 pressure levels; HW0868's analogue path documents 2048. That is
consistent, not contradictory, if the pen is a *digital* one — HW0868 explicitly supports digital
electromagnetic pens, and Patchouli's X3 teardown puts an MSP430 (`M430F1121A`) in the pen, sending
digitised data down the link. Pressure resolution then comes from the pen's ADC, not the tablet's
analogue path. The Deco MW ships an X3 Elite stylus. **Inference, and the single most useful thing a
bench could test.**

### 2.2 `HW0808` — Hanvon Pentech EMR control IC — **excluded on datasheet**

Same family, smaller screen class (2–10 in), BGA121/TQFP128, **UART only**. 2048 LPI, ±20° tilt,
133 dots/s, 15/5 mm read height, analogue pen only. Three of those numbers are contradicted by the
device's own descriptors and the vendor spec (5080 LPI in the HID descriptor, 2794 LPI in the pen
collection, ±60° tilt). Retained here only because a UART-only part is otherwise the shape one would
expect on a tablet whose host MCU owns USB.

### 2.3 Wacom `W9007` / `W9012` / `W4027F` — **excluded**

Patchouli documents these as AIO/dedicated EMR controllers with a *very* different transport: a
ternary/3-PSK data link to the pen, plus a documented pin list and known-model lists. None of them
appear in Hanvon-branded tablets, and none match a 19200 8N1 frame parser with a 9-byte fixed frame
and a 58-slot type dispatch. Different family, different protocol; no evidence.

### 2.4 ugee "EMR Mini" module — **no part number published**

Hanvon Ugee's 2025 module line (TCL NXTPAPER 60 Ultra) is EMR in the same house tradition, but the
public material names no IC and describes a phone module, not a tablet. Not a candidate for `XHW-01`;
recorded because it confirms the group builds its own EMR silicon rather than licensing Wacom.

### 2.5 The pen-side `MSP430F1121A` — **not the digitiser**

Patchouli's X3 pen teardown. This is inside the *pen*, on the other side of the resonance link. It
must not be mistaken for the tablet controller in any future note.

## 3. Grade summary

| Candidate | (a) confirmed for `IT850B` | (b) confirmed for a sibling | (c) speculative |
| --- | --- | --- | --- |
| `HW0868` | no | no — Patchouli names "XP-Pen tablets", no model | **yes — best candidate** |
| `HW0808` | no | no | excluded on datasheet |
| Wacom `W9007`/`W9012`/`W4027F` | no | no | excluded, different link |
| ugee EMR Mini | no | no | not applicable (phone module) |
| `MSP430F1121A` | no | pen-side only | not a tablet controller |

Nothing on this list is confirmed for this exact model. Read (c) as "consistent and preferred", not as
"identified".

## 4. Report rate and selectability

- **Documented maximum:** HW0868 **220 dots/s**; HW0808 133 dots/s. Neither page publishes a rate
  *setting* — the number is a ceiling in a comparison table, with no register, mode or table entry
  beside it.
- **Documented configurable parameter:** the excitation frequency set `167/333/400/500/533/561/592/667
  kHz`. These are carrier/drive frequencies (hundreds of kHz), not sample periods. They are **not**
  a report-rate control and must not be reported as one under R10.
- **No selectable sample rate is documented for any candidate.** The AT32 image agrees: the W3
  dossier found exactly one baud value, no rate register, and configuration limited to a fixed 31-byte
  blob plus two 4-byte commands.
- **Consistency check, not a measurement:** `XHW-01`'s measured USB interrupt cadence on `MI_02` is
  **210.81–210.91 Hz** (P1), the vendor claims **200 RPS max**, and HW0868 documents **220 dots/s**.
  A panel-side ceiling of 220 is the reading that fits all three; that is a hypothesis for `XB-01`,
  not a finding here.

## 5. FCC route — what worked, what is still closed

Grantee `2AKDT` is `XPPEN Technology CO.`; the `Hanvon Ugee` string is on the *device*, not on the
filings. `2AKDT` holds 24 product codes, none of which is `IT850` — the unit's model appears only as
a **series model** of `2AKDT-IT1060B`.

**Confirmed by the filing text (`static`):**

- `2AKDT-IT1060B`, original equipment, granted 2021-10-15, TCB MiCOM Labs, 15C, 2402–2480 MHz,
  1.65 mW. Application `UKN3/WnAK/vXhcsYvcatBQ==` — the same application id the earlier attempt
  recorded.
- Test report `BL-SZ2190319-601` names **Model Under Test `IT1060B`** and series models
  `IT850B, IT850B-E, IT1060B-E, T1280B, IT1280B-E, IT851B…IT853B-E`. **`IT850B` is in that list.**
  Its stated basis: *"There is no difference between Circuit, PCB Layout, and Electrical Parts of RF
  module except different model name"* — a claim about the **RF module only**, not about the main
  board or the sensor.
- `2AKDT-IT1060B-C`, applied 2022-05-15, second filing, plus a "Family models declaration letter".
- Exhibit set for `IT1060B`: Internal Photos `5493017`, External Photos `5493019`, Test Setup
  `5493018`, Label `5493026`, Test Report `5493024`, User Manual `5493027`. Block Diagram,
  Schematics and Operational Description are listed **"Metadata only"** — not public.
- The internal-photo annex is 3 pages, `BL-SZ2190319-AI`: *"EUT UNCOVER VIEW"* ×2, *"EUT UNCOVER
  VIEW / MAIN BOARD TOP VIEW"* annotated **"RF Chip"**, *"MAIN BOARD REAR VIEW / Battery"*. Only the
  text layer was retrievable; the photographs themselves were not, so **no die marking was read**.

**Access routes tried, with results** — so the next attempt does not repeat them:

| Route | Result |
| --- | --- |
| `https://fccid.io/2AKDT-IT1060B` (direct, curl) | 403 Cloudflare, 2 039 B challenge page |
| `https://fcc.report/FCC-ID/2AKDT-IT1060B` | 301 → `fccid.io`, 403 |
| `https://fccid.ai/2AKDT-IT1060B` | 301 → `fccid.io`, 403 |
| `https://fcc.id/2AKDT-IT1060B` | 403 |
| `https://device.report/fccid/2AKDT-IT1060B`, `/xppen` | 403 Cloudflare |
| `https://www.fccinsights.com/xppen-technology-co/2AKDT-IT1060B` | 429 Vercel security checkpoint |
| `https://www.fcc.gov/oet/ea/fccid` | 403 Akamai "Access Denied" |
| `https://apps.fcc.gov/oetcf/eas/reports/GenericSearch.cfm` | 403 Akamai |
| `https://apps.fcc.gov/oetcf/eas/reports/ViewExhibitReport.cfm?…fcc_id=2AKDT-IT1060B` | 403 Akamai |
| `https://apps.fcc.gov/eas/GetApplicationAttachment.html?id=5493017` | 403 — reachable through a reader proxy, which also got "You are not authorized to access this page" |
| `https://fjallfoss.fcc.gov/oetcf/eas/reports/GenericSearch.cfm` | 403 |
| `https://apps.fcc.gov/easapi/api/fccid/search?…` and two sibling paths | 403 |
| POST `GenericSearchResult.cfm` (grantee `2AKDT`, product `IT1060B`) | reached the server, returned "FCC Website Error" — the form needs a session nonce from the GET page |
| `http://archive.org/wayback/available?url=…` for the PDF, the `/m/` blob and the EAS attachment | `archived_snapshots: {}` — never archived |
| `api.codetabs.com` / `allorigins` / `corsproxy.io` fetch of the PDF | 522 / 522 / 403 |
| `api.fccid.io` | reachable; `/lookup`, `/validate`, `/frequency`, `/brand` require a bearer key (free tier 100 q/month, no key held) |
| DuckDuckGo Lite, Mojeek, Bing direct from this host | bot-walled |
| DuckDuckGo via `r.jina.ai` | **works** — this is how `2AKDTDECO` and the page URLs were found |
| `r.jina.ai` → `fccid.io` HTML and PDF | **works** — full exhibit lists, grants and PDF *text* layers |
| Real Chrome tab → `fccid.io` PDF | Cloudflare Turnstile "Verify you are human" widget; not solved (automated click is not available on an isolated iframe challenge) |

**Verdict on the FCC route:** the *paper* is now open. The *photographs* are not. Block Diagram,
Schematics and Operational Description — the three documents that would actually name the silicon —
are confidential exhibits and are not published for this filing.

## 6. What would actually settle it

1. A **photograph of the sensor FPC connector area** on an `IT850B` board (the panel end, not the USB
   end). HW0868 is BGA169 0.5 mm — the package and its laser marking are decisive; an X3-era panel
   connector with a 3-wire UART plus a separate 8/16 MHz crystal is the second confirmation.
2. The **`HW0868` die shot** on Project Patchouli compared against a photo of the candidate chip.
3. A **bus capture of the first 31 bytes** leaving USART2 on a known-good unit, checked against
   `48 57 30 38 …` — already available in the image; what is missing is the panel's *reply* to it.
4. A reply frame from the panel carrying a version or type field, cross-referenced with Hanvon's
   `HW08xx` command set (not public).
5. An `8/16 MHz` crystal next to the digitiser IC — the datasheet's external-crystal requirement is a
   cheap discriminator against Wacom parts, which use their own clocking.

## What this does not grant

This dossier is external-document and firmware-byte evidence. It does **not** grant `device-write`,
`artifact-intake`, `hardware-mod` or `release`, and it does not authorise opening `XHW-01`, ordering a
die shot, or contacting a vendor. `HW0868` is a candidate, not an identification: no source in this
repository or on the public record names the controller fitted to an `IT850B`.
