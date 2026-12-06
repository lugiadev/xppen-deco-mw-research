---
id: XPD-RES-2026-12-06-p5-pressure-resolution
kind: research
title: "Pressure resolution: the panel supplies 13 bits, the host is told 8192, and nothing scales — HW0868's 2048 is its analogue path, not its digital one"
scope: [firmware, pressure, digitiser, controller-identity, report-rate]
lifecycle: active
reviewed: 2026-12-06
date: 2026-12-06
baseline: "XA-f6e8eb565043"
evidence:
  - "static: artifacts/manifests/XA-f6e8eb565043-deco-mw-main-flash-second.md (sha256 f6e8eb56…c850, 131072 bytes; file offset = address − 0x08000000)"
  - "static: .scratch/fw/work/listing.txt — IDA 9.1 listing, ARM Thumb, base 0x08000000; .scratch/fw/work/funcs.tsv for address→function extents"
  - "static: .scratch/fw/work/ram-image.bin — the RAM image at 0x20000000; 0x20000359..0x200003CB holds the pen report descriptor (RID 7)"
  - "static: artifacts/manifests/XA-376a67bc9faf-deco-mw-usb-hid-descriptors.md — live wire descriptor, independently confirms X 0..22352, Y 0..13970, P 0..8191"
  - "offline: artifacts/manifests/XA-0f845c07784c-p1-a.md, XA-3e8862e5299b-p1-b.md, XA-283746d694ee-p1-c.md, XA-d7dc6a04dd01-p1-d.md — 9677 EP 0x83 report-ID-2 payloads re-parsed for the pressure field"
  - "external: https://patchouli.readthedocs.io/en/latest/RE/Systems/XP-Pen_X3/ (fetched 2026-12-06) — MSP430 pen, Hanvon HW0868 tablet IC"
  - "external: https://www.xp-pen.com/product/deco-mw.html (fetched 2026-12-06) — '2.4 GHz wireless connection, 8 x 5 inches work area. 8192 Levels'; same page lists 16K for X3 Pro / X4 models"
  - "external: Hanvon public HW0808/HW0868/HW0888 specifications, as transcribed in XPD-RES-2026-12-06-hwcampaign-w12-components (vendor-claim, not re-fetched: hanvonpentech.com does not resolve)"
---

# Pressure resolution — 8192 against 2048

## Summary

The gap is not a scaling artefact and it is not a wrong controller. It is **a figure that describes a
different pressure path**. Three numbers exist and this dossier keeps them apart:

| Source | Value | Where it comes from |
| --- | --- | --- |
| Digitiser → MCU (USART2 frame) | **15-bit slot, 13-bit semantic**, `0..8191` | firmware field unpack, `0x08009AD2..0x08009AE6` |
| MCU → host, report ID 7 (digitizer) | **`0..8191`** | report descriptor at `0x200003AF`, corroborated on the wire |
| MCU → host, report ID 2 (vendor) | **13 bits**, bit 13 of the word taken by the contact flag; full scale declared `0x1FFF` | packing `0x080069D2`, declaration `0x08009CAE` |
| XP-Pen marketing | **8192 levels** | product page |
| Hanvon HW0868 datasheet | **2048 levels** | vendor table (analogue path) |

**Nothing multiplies, shifts or clamps the pressure value.** There is no runtime `& 0x1FFF` — the
`0x1FFF` that was read as a mask is a **declared full scale**, written into a capability record and into
the HID report descriptor. The firmware's own arithmetic on the pressure word is a pure transport
re-pack plus one flag bit, and the flag sits at bit 13, which is only possible if bits 13–14 are spare.
9677 captured pen reports agree: values to **7303**, all thirteen bits exercised, smallest consecutive
difference **1**, **1183** distinct values — no ×4 ladder, no interpolation lattice, and a dynamic range
an 11-bit path cannot produce.

The 4× gap is therefore **HW0868 supporting more than its headline table says**: 2048 is what its
*analogue* pen path resolves; with a *digital* pen the pressure is digitised in the pen and the
controller relays bits. Public RE puts an MSP430 pen and an HW0868 tablet side by side on the X3
generation, and the Deco MW ships the X3 Elite.

## 1. What the panel supplies — the frame field map

The digitiser link is USART2 at 19200 8N1 (`XPD-RES-2026-12-06-campaign-w3-digitiser-protocol` §1).
Frames are 10 bytes, or 13 with three pass-through bytes. `sub_800990C` parses the type byte, dispatches
`0xC0..0xF9` through the 58-case table, and every non-dropping target reaches the merge block at
`0x08009A74..0x08009B66`, which writes a decoded record at `0x2000050C` (`0x200004F0 + 0x1C`).

The pressure half of that record, verbatim:

```
08009ad2  LDRB  R0, [R5,#5]
08009ad4  LSRS  R0, R0, #1
08009ad6  STRB.W R0, [R7,#(byte_20000513 - 0x200004F0)]   ; +0x23 → 0x20000513
08009ada  LDRB  R1, [R5,#6]
08009adc  LDRB  R0, [R5,#5]
08009ade  AND.W R1, R1, #0x7F
08009ae2  ORR.W R0, R1, R0, LSL#7
08009ae6  STRB.W R0, [R7,#(byte_20000512 - 0x200004F0)]   ; +0x22 → 0x20000512
```

As a little-endian 16-bit value at `0x20000512`:

```
pressure = (frame[5] << 7) | (frame[6] & 0x7F)
```

| Claim | Grade | Evidence |
| --- | --- | --- |
| The pressure field is 15 bits wide in the transport, spanning frame bytes 5 and 6 | FACT | `0x08009AE2` shifts `frame[5]` left 7; `0x08009ADE` keeps `frame[6]` bits 0..6 |
| `frame[6]` bit 7 and `frame[2]`/`frame[4]` bit 7 are never read | FACT | `AND #0x7F` at `0x08009ADE`; the X/Y unpack at `0x08009AA4`/`0x08009AC0` stores only shifted bytes |
| No clamp, mask, multiply, divide or table lookup touches the pressure field | FACT | the seven instructions above are the entire path from frame to record; `0x20000512`/`0x20000513` are written nowhere else in the image (single `STRB` pair) |
| `frame[5]` bit 7 would be lost: the high byte is `frame[5] >> 1`, so 15 bits survive, not 16 | FACT | `0x08009AD4` then `STRB` at `0x08009AD6` |

So the panel is *offered* 15 bits of slot. The question of how many of those it actually drives is
answered by the two host-facing structures below, and by the capture in §4.

## 2. Correction: `0x1FFF` is a declaration, not a mask

Earlier analysis described the path as "15-bit, masked `& 0x1FFF`". There is exactly one `0x1FFF`
instruction immediate in the application image and it is not in the parser:

```
08009ca4  LDR  R4, =byte_200004AC
08009caa  STR.W R0, [R4,#(dword_200004CE - 0x200004AC)]!   ; dword 0x0A025655  → 55 56 02 0A
08009cb8  LDR  R0, =0x93628BD                             ; written at +0x04
08009cb4  LDR  R0, =0x63389EC0                            ; written at +0x08
08009cae  MOVW R0, #0x1FFF
08009cb2  STRH R0, [R4,#(word_200004DA - 0x200004CE)]      ; written at +0x0C
08009cbe  BL   sub_80074CC                                 ; 8-bit sum → stored at +0x0E
```

That is `sub_8009BC4` case 1 — a `55 56`-framed capability record, 14 bytes plus a checksum:

| Offset | Bytes | Reads as |
| --- | --- | --- |
| `+0x00` | `55 56 02 0A` | frame header, report ID 2, ten-byte body |
| `+0x04` | `BD 28 36 09` | `VID 0x28BD`, `PID 0x0936` |
| `+0x08` | `C0 9E 38 63` | `0x9EC0` = **40640**, `0x6338` = **25400** — the X and Y full scales of report ID 2 |
| `+0x0C` | `FF 1F` | `0x1FFF` = **8191** — the pressure full scale |
| `+0x0E` | — | 8-bit sum |

Grade: FACT for the byte layout and the constants; INFERENCE (high) that the record is a capability
report — 40640 and 25400 are exactly the divisors used when the firmware rescales report ID 2
(`0x080069E0`, `0x080069EC`), and `0x28BD:0x0936` is the device's own USB identity.

**Consequence:** `0x1FFF` is the firmware telling a host "pressure full scale is 8191". It is a
declaration in two places, not a runtime clamp in any place.

## 3. What the host is told

Report descriptor, pen collection, from the RAM image at `0x20000359`:

```
05 0D        Usage Page (Digitizers)
09 02        Usage (Pen)
A1 01        Collection (Application)
85 07        Report ID 7
...
75 10 95 01  Report Size 16, Count 1
35 00 A4     Physical Min 0, Push
05 01 09 30  Usage Page (Generic Desktop), Usage (X)
65 13 55 0D  Unit, Unit Exponent
46 40 1F     Physical Max 8000     (8.000 in at 10^-3 in)
26 50 57     Logical Max 0x5750 = 22352
81 02        Input
09 31        Usage (Y)
46 88 13     Physical Max 5000     (5.000 in)
26 92 36     Logical Max 0x3692 = 13970
81 02        Input
B4           Pop
09 30        Usage (X)             ; reused for the pressure field
45 00        Physical Max 0
26 FF 1F     Logical Max 0x1FFF = 8191     ; pressure, at 0x200003AF..0x200003B1
81 42        Input (Data,Var,Abs,Null)
09 3D 15 81 25 7F 75 08 95 01 81 02     X tilt, -127..127, 8 bit
09 3E 15 81 25 7F 81 02                 Y tilt, -127..127, 8 bit
C0 C0        End Collection ×2
```

Body layout: `[buttons][X lo][X hi][Y lo][Y hi][P lo][P hi][tiltX][tiltY]` — 9 bytes, 10 on the wire
with the report ID. The live wire capture `XA-376a67bc9faf` (§XHW-01) reports the same three logical
maxima, so the RAM image and the wire agree.

Report ID 2 is the report this unit actually streams (§XHW-01: EP `0x83`, 12 bytes, `ReportID=2`, and
no EP `0x82` traffic exists in any P1 capture). Its body is assembled by `sub_80069A8` case 4:

```
080069c0  LDRB R1,[R4,#7]        ; pressure high byte
080069c2  LDRB R2,[R4,#0xA]      ; contact flag, 0 or 1
080069ce  STRB R0,[R4]           ; R0 = 2 → report ID
080069d2  ORR.W R1,R1,R2,LSL#5   ; high byte |= contact << 5
080069da  STRB R1,[R4,#7]
080069dc  LDRH R1,[R4,#2]        ; X
080069de  MULS R1,R2             ; R2 = 0x9EC0 = 40640 (set at 0x080069D6)
080069e0  MOVW R2,#0x5750        ; 22352
080069e4  UDIV.W R1,R1,R2        ; X_out = X * 40640 / 22352
080069e8  LDRH R2,[R4,#4]        ; Y
080069ea  MULS R2,R3             ; R3 = 0x6338 = 25400 (set at 0x080069CA)
080069ec  MOVW R3,#0x3692        ; 13970
080069f4  UDIV.W R2,R2,R3        ; Y_out = Y * 25400 / 13970
```

| Claim | Grade | Evidence |
| --- | --- | --- |
| Report ID 2 carries pressure as 13 bits: `P = body[6] \| ((body[7] & 0x1F) << 8)` | FACT | the flag is ORed into bit 5 of the high byte at `0x080069D2`, i.e. bit 13 of the pressure word |
| Pressure bits 13–14 must therefore be spare by design | FACT | a one-bit flag cannot share a bit with live data |
| Coordinates are rescaled on this report: `X × 40640/22352`, `Y × 25400/13970` | FACT | `0x080069DE..0x080069FC` |
| Pressure is **not** rescaled on either report | FACT | no arithmetic on bytes `+6`/`+7` beyond the flag OR |
| Report ID 7 passes the raw 15-bit field untouched | FACT | `sub_800A1B8` writes only `+2..+5`; `sub_80069A8` case 2 sets `buf[0]=7`, rewrites `buf[1]`, and calls the transform at `0x08006A46` |

## 4. What the capture shows

9677 report-ID-2 payloads across the four P1 windows, re-parsed offline from the artifacts; no device
contact. Pressure read as the 13-bit field the firmware reserves.

| Window | n | max pressure | `body[6]` distinct | `body[7] & 0xE0` |
| --- | --- | --- | --- | --- |
| A | 2534 | 2799 | 189 | `0x20` 100 % |
| B | 2531 | 11 | 4 | `0x20` 100 % |
| C | 2185 | 3527 | 28 | `0x20` 100 % |
| D | 2427 | 7303 | 249 | `0x20` 100 % |
| pooled | 9677 | **7303** | **1183** distinct values | `0x20` 9677/9677 |

| Claim | Grade | Evidence |
| --- | --- | --- |
| Observed pressure reaches 7303 — **above 4095, so the field is not 11-bit and not 12-bit** | offline | window D max |
| All thirteen reserved bits are exercised at least once | offline | pooled OR over the field = `0x1FFF` |
| The value is not a scaled 11-bit value: an `n×4` upscale would force `P&3 == 0` and steps of 4 | offline | `P&3` is 1/2/3 for 25.2 % of samples; 21.65 % are ≥ 2048 and 17.66 % ≥ 4096; smallest consecutive difference = **1** |
| There is no interpolation lattice: unit steps occur between consecutive samples | offline | 1441 consecutive-sample differences measured, minimum 1, median 17 |
| `body[7]` bit 5 is a flag, not pressure: it is set in 100 % of samples *including* hover with pressure 0 | offline | window B: max pressure 11, `body[7] == 0x20` for all 2531 samples |
| Raw pressure bits 14–15 (`body[7]` bits 6–7) were never set | offline | never in 9677 samples — so nothing observed came near 16384 |
| The true ceiling above 8191 is **NOT MEASURED**: bit 13 is occupied by the flag, so this report cannot express values above 8191 at all | — | aliasing is structural, not a property of the sensor |

The last row matters and limits the claim: report ID 2 is *incapable* of showing a value above 8191,
so 100 % of samples being ≤ 8191 is a property of the encoding. What the capture proves is the
**floor**, not the ceiling: the sensor genuinely produces more than 12 bits, at unit granularity, and
the firmware reserves exactly 13.

The ceiling question is settled by report ID 7, which passes the raw 15-bit field and declares
`0..8191`. If the panel ever exceeded 8191, the ID-7 report would break its own declared logical
maximum. **No EP `0x82` traffic exists in any P1 capture** (four windows, zero pen reports on `MI_01`),
so ID 7 was never exercised on this unit — `NOT MEASURED`.

## 5. Public sources — the family ladder and the model table

Hanvon's own numbers form a ladder, and both figures use the same convention: a level count, i.e.
`2048 = 0..2047 = 11 bit`, `8192 = 0..8191 = 13 bit`. There is no cumulative/off-by-one artefact
available — a count and a bit width differ by exactly one, not by four.

| Part / model | Controller | Panel-side pressure | Host-advertised | Scaling evident? | Rate | Source |
| --- | --- | --- | --- | --- | --- | --- |
| Hanvon `HW0808` (2009) | — | 1024 (10 bit), analogue pen only | n/a | — | 133–200 dots/s | Hanvon public specs (via W12) |
| Hanvon `HW0868` (2012) | — | **2048 (11 bit) analogue**; digital pen supported, pen-side ADC | — | — | 220 dots/s | Hanvon public specs (via W12); Patchouli confirms digital-pen support |
| Hanvon `HW0888` / `HW0888M` (2024–25) | — | 8192 (13 bit) EMR (+ capacitive on `HW0888`) | — | — | unpublished | public disclosures (via W12) |
| XP-Pen X3 stylus | MSP430 `M430F1121A` in the pen | pen-side ADC, `8192` documented | — | — | — | Patchouli `RE/Systems/XP-Pen_X3/` |
| **Deco MW `IT850B`** | `HW08xx` over 19200 8N1 | **13 bit, `0..8191`** (this dossier) | **8192** | **none** | 200 RPS claim / 210.81 Hz measured | firmware + wire + product page |
| Deco M / L / LW | same dual-chip family | not measured | 8192 | none in firmware | 200–220 | W13; OTD `XP_PenOffsetPressureReportParser` |
| Star 03 V1 → V2 | `0x28BD:0x0907` family | — | **2048 → 8192**, same product line | — | 230 → 266 RPS | W13 (OTD/vendor) |
| Ugee M708 V1 / EX07 | — | — | 2048 | — | 220–230 RPS | W13 |
| Deco Pro Gen2 / Artist Pro Gen2 / X4 models | X3 Pro / X4 pen | — | **16384** | — | 200 RPS | product page, fetched 2026-12-06 |

| Claim | Grade | Evidence |
| --- | --- | --- |
| The advertised figure tracks the **stylus generation**, not the tablet controller: 2048 → 8192 → 16384 across one product line and one vendor | FACT | Star 03 V1→V2; current site advertises 16K for X3 Pro / X4 while the 8×5 wireless model still reads 8192 |
| `HW0868` predates the 8192 marketing but is documented as supporting *digital* pens, whose pressure it does not digitise | FACT for support (Patchouli); INFERENCE for the digitisation split | Patchouli places an MSP430 pen against an HW0868 tablet on the X3 generation |
| No public source documents an HW0868 **datasheet revision** with an 8192 figure | NOT MEASURED | hanvonpentech.com does not resolve from this machine; the figures here are transcriptions via W12 |
| No source states that Hanvon counts pressure levels differently from XP-Pen | NOT MEASURED | both figures are level counts and both are powers of two |

## 6. The reconciliation

Three candidate explanations were on the table. The evidence selects the second and rejects the other two:

| Candidate | Verdict | Why |
| --- | --- | --- |
| The controller is not `HW0868` | **weakened, not excluded** | pressure alone cannot decide this — see §7. Nothing found here contradicts `HW0868`; the topology and the `HW08` init literal still point at it |
| `HW0868` supports more than its headline table says | **selected** | its 2048 is the analogue path; with a digital pen the pressure word arrives already digitised and the controller relays it. The firmware relay is 13 bits with no scaling, and the capture shows more than 12 bits of genuine range |
| 8192 is host-side scaling of a lower-resolution value | **refuted** | no multiply, shift or clamp anywhere between frame byte 5 and host byte 7; the observed values are not on a ×4 or interpolated lattice; and the firmware reserves exactly 13 bits in two independent structures |

The trap the brief warned about is real and it has a specific shape: the pressure sits at **frame bytes
5–6** in the digitiser link (15-bit packing, `frame[5]<<7`) and at **report bytes 6–7** in the host
reports (13-bit semantics, `body[6]` low). One index apart, two different packings, and the earlier
"15-bit at bytes 6–7" reading mixed them.

## 7. Which controller candidates survive

Pressure is a **weak** identity signal here and this dossier does not decide the controller on it. What
it does is bound the candidates:

| Candidate | Consistent with an 8192 host claim? | Other constraints |
| --- | --- | --- |
| Hanvon `HW0868` | **yes** — analogue 2048, digital pen relays pen-side bits | fits 19200 8N1, 220 dots/s envelope, ±60° tilt clamp, `HW08` init literal |
| Hanvon `HW0808` | **no** | analogue-only, 1024 levels, ±20° tilt against a firmware ±60° clamp, 133–200 dots/s below the measured 210.81 Hz |
| Hanvon `HW0888` / `HW0888M` | **yes on pressure** (8192 EMR documented) | single-chip EMC (EMR + capacitive), no external-digitiser UART topology; 2024–25 part against a `UG904`/`HW08` firmware; rate unpublished |
| XP-Pen `IC901` (MIPS32) | vendor-advertised 8192; the field width on the wire was **not assessed here** | **excluded** — single-chip direct coil scan, no UART hop; this board is AT32F415 + `USART2` digitiser |
| XP-Pen `IC902` / `IC903` | as above | **excluded** — single-chip direct coil scan, as above |
| Wacom `W8001` / ISDV4 | not assessed | **excluded on identity alone** — different framing, different tilt encoding, and the manufacturer string is Hanvon Ugee |

**Conclusion:** the 8192 claim excludes `HW0808` and nothing else on pressure grounds. `HW0888` survives
*on pressure* and fails on topology, era and interface. So the pressure discrepancy is **not** evidence
against `HW0868`; it is evidence that the headline `2048` describes the analogue path of a part that
also speaks to digital pens.

## 8. Pressure against report rate

The link is a fixed-shape serial channel, so pressure width costs nothing:

- Frames are **10 bytes** (or 13). There is no pressure-less variant, no variable-length form, and no
  separate pressure channel anywhere in the parser — the merge block always writes all fields.
- At 19200 8N1 a 10-byte frame is `10 × 10 bit-times = 5.208 ms`, i.e. **192 frames/s**; the 13-byte
  form is 147.7/s. Widening pressure from 11 to 13 bits changes neither number.
- The measured USB cadence on `MI_02` is **210.81 Hz**, *above* 192 frames/s. Therefore the host-facing
  report stream cannot be one report per digitiser frame; republishing is implied, and it is consistent
  with the 43.55 Hz whole-payload change rate when the pen is stationary (`XPD-RES-2026-12-06-p1-stock-baseline`).
- Pressure does consume frame budget on the **single-chip** family: `Sayrix/xppen-firmware` reports
  ~280 Hz at full pressure against ~330 Hz with pressure reduced. That is pen-telemetry time inside one
  die, not a UART slot — a different topology from this board.

| Claim | Grade | Evidence |
| --- | --- | --- |
| Pressure resolution does not constrain the IT850B host-facing rate | FACT (arithmetic) + INFERENCE | frame length is constant; 19200 8N1 caps at 192 frames/s regardless of payload content |
| Any rate ceiling on this device sits in the 19200 link and the controller's EMR cycle, not in the pressure field | INFERENCE (strong) | three confluent numbers in `XPD-RES-2026-12-06-hwcampaign-controller-convergence` |
| The band-limited link is why 1000 Hz is unreachable on this board | INFERENCE | 19200 baud: 1920 B/s total; 1000 Hz × 10 bytes = 10000 B/s, 5.2× over capacity |

## 9. Open items

| Question | What would settle it |
| --- | --- |
| Does report ID 7 ever carry a value above 8191? | one capture on `MI_01`/EP `0x82` with a hard press; needs the digitizer interface to be the active one |
| Is the pen's own ADC 13-bit or 14-bit mapped down? | pen-side capture during a slow press ramp: look for a repeating modulus or a 2-count lattice |
| Does `HW0868` publish a revision with an 8192 analogue figure? | a datasheet copy on a reachable host; `hanvonpentech.com` does not resolve here |
| Does the host stack rescale 0..8191 further? | read the OTD `XP_PenOffsetPressureReportParser` mapping; not inspected here |

## What this does not grant

Evidence only. No implementation, patch, flash, device write, hardware modification, artifact intake or
release follows from this dossier, and it self-ratifies no decision, plan or task. Every device-facing
claim above needs an accepted plan and its gate; report ID 7 has never been observed on this unit and
saying so is not permission to go and produce one.
