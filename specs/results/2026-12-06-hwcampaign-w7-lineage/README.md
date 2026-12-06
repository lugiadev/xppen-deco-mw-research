---
id: XPD-RES-2026-12-06-hwcampaign-w7-lineage
kind: research
title: "Digitiser protocol lineage: the 19200-baud 0xC0-offset frame set against W8001/ISDV4, Hanwang, UC-Logic and the XP-Pen host corpus — payload layer matches ISDV4, coordinate space matches Hanwang, framing matches nothing public"
scope: [protocol-lineage, digitiser, usart2, hanwang, isdv4, w8001, uclogic, report-rate]
lifecycle: draft
reviewed: 2026-12-06
date: 2026-12-06
baseline: "none (no commits in this checkout; desk research over fetched public sources plus XA-f6e8eb565043 citations)"
evidence:
  - "static: drivers/input/touchscreen/wacom_w8001.c @ torvalds/linux master (fetched 2026-12-06) — parse_pen_data(): x = (d1&0x7F)<<9 | (d2&0x7F)<<2 | (d6&0x60)>>5; y likewise from d3,d4,d6&0x18; pressure = (d5&0x7F) | (d6&0x07)<<7; tilt_x = d7&0x7F, tilt_y = d8&0x7F; W8001_LEAD_MASK 0x80, W8001_TAB_MASK 0x40, W8001_CMD_STOP '0' / START '1' / QUERY '*' / TOUCHQUERY '%'"
  - "static: drivers/input/tablet/hanwang.c @ torvalds/linux master — features_array[]: Art Master III 0906 max_x=0x5757, max_y=0x3692, max_tilt_x=0x3f, max_tilt_y=0x7f, max_pressure=2048; ART_MASTER_PKGLEN_MAX 10; pen packet data[0]=0x02, data[1] sub-type (0x80 prox-out, 0xC2 prox-in), X=be16(data[2]), Y=be16(data[4])"
  - "static: drivers/input/tablet/wacom_serial4.c @ torvalds/linux master — REQUEST_MODEL_AND_ROM_VERSION \"~#\"; COMMAND_TRANSMIT_AT_MAX_RATE \"IT0\\r\"; COMMAND_START/STOP_SENDING_PACKETS \"ST\\r\"/\"SP\\r\"; COMMAND_ENABLE_CONTINUOUS_MODE \"SR\\r\"; COMMAND_DISABLE_INCREMENTAL_MODE \"IN0\\r\"; COMMAND_Z_FILTER \"ZF1\\r\"; PACKET_LENGTH 7"
  - "static: drivers/hid/hid-uclogic-params.c @ torvalds/linux master — HID only (uclogic_probe_interface uses usb_interrupt_msg); no tty/serial/baud path anywhere; frame types are buttons/dial/mouse, selected by a magic init payload"
  - "static: OpenTabletDriver 0.6.x, Configurations/XP-Pen/Deco MW.json — VID 0x28BD PID 0x0936, MaxX 40640, MaxY 25400, InputReportLength 14, OutputInitReport \"ArAE\""
  - "static: OpenTabletDriver 0.6.x, Parsers/XP_Pen/XP_PenPressureOffsetTiltTabletReport.cs — X=ushort@report[2], Y=ushort@report[4], Pressure=ushort@report[6]&0x1FFF, Tilt=(sbyte)report[8],(sbyte)report[9], buttons/eraser in report[1] bits 1..3"
  - "static: OpenTabletDriver 0.6.x, Parsers/XP_Pen/XP_PenOffsetPressureReportParser.cs — report[1] dispatch: 0xC0 out-of-range, 0xB4 init echo, 0xF2 idle, 0xF8 wireless-on, bit 4 aux"
  - "static: OpenTabletDriver 0.6.x, Parsers/XP_Pen/XP_PenGen2ReportParser.cs — additionally (report[1] & 0xF0) == 0xA0 class, 0xF0"
  - "static: specs/results/2026-12-06-campaign-w3-digitiser-protocol/README.md §3.4 (merge-block stores), §6.1 (31-byte blob), §8 (rate verdict)"
  - "static: specs/results/2026-12-06-p0-hardware-fingerprint/README.md — iManufacturer=\"Hanvon Ugee\", iProduct=\"Deco MW\", 0x28BD:0x0936"
  - "static: digimend.github.io/tablets/ (fetched 2026-12-06) — 64 XP-Pen rows, 31 Ugee rows, all USB-ID entries; no serial/UART device in the list"
---

Grades: **verified** (read in the artifact/source), **inference**, **not measured**.

## Summary

Four families were put against the observed USART2 signature set. The result is layered, not singular:

1. **Payload layer — Wacom ISDV4 / W8001 TPC-serial, essentially bit-identical.** `parse_pen_data()` in
   `wacom_w8001.c` assembles X and Y with the *same* four 7-bit bytes at the *same* shifts, takes the two
   low bits of each axis from a trailing flag byte at the *same* bit positions, and reads tilt as two
   7-bit fields with 64 = flat. Our merge block is that layout with the flag byte moved to the end and
   pressure widened. This is the strongest structural match found anywhere and it is not a name match.
2. **Coordinate space — Hanwang Art Master, numerically identical.** The firmware rescales the inbound
   pair by `0x9EC0/0x5750` and `0x6338/0x3692`, i.e. an internal space of **0x5750 × 0x3692**. The mainline
   `hanwang.c` table declares `max_x = 0x5757, max_y = 0x3692` for the Art Master III 0906. Y is exact;
   X is off by 7 counts in 22352 (0.03%). No other driver in any corpus searched carries that Y value.
3. **Framing and commands — proprietary, matches nothing public.** A fixed 10-byte frame, a type byte
   `0xC0|code` with 58 codes, a length-independent dispatch, binary `02 xx xx` host commands and a
   dedicated `0xA0` query class exist in no documented protocol. Wacom dispatches on packet *length* and
   speaks ASCII commands; Hanwang's packets lead with `0x02` and a sub-type in `data[1]`.
4. **Rate/mode control — documented in the Wacom-serial generation, absent here and absent from every
   driver for every candidate.** The one place public source proves a rate knob exists is Wacom serial
   protocol 4 (`IT0\r` = transmit at max rate, plus `ST`/`SP` packet flow). Nothing in the XP-Pen corpus,
   the Hanwang driver, the UC-Logic driver or this firmware offers an equivalent.

Independent of lineage, the wire is the ceiling: **19200 8N1 = 1920 B/s, so a 10-byte frame costs
5.208 ms and the link cannot sustain more than 192 frames/s.**

The honest verdict: the controller speaks a Hanwang-flavoured pen encoding inside a proprietary XP-Pen
frame. Naming the silicon is not possible from public sources, and nothing found changes the campaign's
rate conclusion.

---

## 1. What was searched, and what came back

| Corpus | Method | Result |
| --- | --- | --- |
| `drivers/hid/hid-uclogic*.c` (+ `-params`, `-rdesc`, test files) | full read of `hid-uclogic-params.c` (2024 lines), `hid-uclogic-rdesc.c` | HID/USB only. No serial path, no baud, no UART framing |
| `drivers/input/tablet/{wacom_serial4,hanwang}.c`, `drivers/input/touchscreen/wacom_w8001.c` | full read | **Match on payload (w8001) and on coordinate space (hanwang)** |
| DIGImend supported-tablet index | page fetched, table parsed | 64 XP-Pen + 31 Ugee rows, every one a USB ID; no serial/unintegrated device |
| OpenTabletDriver 0.6.x, whole tree | tarball, `grep -ri hw08` / `aa 55 55` | **zero hits** for either literal, anywhere, including all 78 XP-Pen configs |
| OpenTabletDriver XP-Pen init reports | tally of `OutputInitReport` across `Configurations/XP-Pen/*.json` | 77 × `"ArAE"` (02 B0 04), 15 × `"ArAC"` (02 B0 02), 1 × `"ArEE"` (02 B1 04). No rate command exists in the corpus |
| XP-Pen host parsers | read of the six XP_Pen parser sources | report[1] is the *digitiser type code* relayed to the host (§4) |
| literally `"HW08"` as a tablet/panel identifier | OTD tree (above); `hid-uclogic-params.c`; web search engines (Mojeek, DuckDuckGo, grep.app all blocked/challenged from this network) | **no match** |
| `"AA 55 55 AA"` as an init preamble | OTD tree; uclogic | no match in any tablet code |
| ISDV4 "19200 baud" as a citable statement | Sourcegraph `ISDV4 19200`; both kernel drivers | **not found.** Both drivers are serio-based; the line rate is set outside them. The 19200/ISDV4 pairing is *not* used as evidence below |

This is a clean negative for "a public source documents this exact wire protocol". It is not a clean
negative for the whole web: three engines refused the queries and Sourcegraph's index of `torvalds/linux`
did not return `0x3692`, so absence there proves nothing.

---

## 2. The signature set, and what each one can discriminate

| # | Signature (verified in firmware) | Discriminates? |
| --- | --- | --- |
| S1 | 19200 8N1, no flow control, one baud literal `0x4B00` | weakly — every serial digitiser family has been run at 19200 |
| S2 | byte 0 bit 7 set = header; bit 7 clear = data | **strong** — this is a self-synchronising lead byte, a real design choice |
| S3 | dispatch on `byte0 − 0xC0`, 58 codes, length-independent | **strong negative** — no documented family dispatches on a type code; Wacom dispatches on length, Hanwang on two lead bytes |
| S4 | 10-byte fixed frame; 13-byte extended variant | strong — fixes the payload size |
| S5 | separate `0xA0` class, 3 payload bytes hex-encoded to the host | **strong** — a query/response channel distinct from data (W8001 has an 11-byte control packet for exactly this role) |
| S6 | coordinate `(b1<<9) \| ((b2&0x7F)<<2) \| ((b9>>2)&3)` | **strongest single match in this dossier** — see §3 |
| S7 | tilt `(x&0x7F)^0x7F` → signed, ±60 clamp, neutral 0x40 | **strong** — 64 = flat is Wacom's convention, not a generic one |
| S8 | 31-byte init `HW08` + `AA 55 55 AA` + `10 4B 04 … D8 … 45 44` | **strong, useless** — matches nothing public (§6) |
| S9 | `02 B2 02 01` / `02 B2 02 02` host-bound status words | medium — `0x02` lead + `0xBn` class is the XP-Pen host command space, not a wire protocol trait |

---

## 3. Candidate A — Wacom ISDV4 / W8001 TPC-serial (`wacom_w8001.c`)

`parse_pen_data()` is the whole argument. Side by side, with the firmware's own merge block
(`XPD-RES-2026-12-06-campaign-w3-digitiser-protocol` §3.4) on the right:

| Field | W8001 pen packet, 9 bytes | Our digitiser frame, 10 bytes |
| --- | --- | --- |
| X | `(d[1]&0x7F)<<9 \| (d[2]&0x7F)<<2 \| (d[6]&0x60)>>5` | `(b1<<9) \| ((b2&0x7F)<<2) \| ((b9>>2)&3)` |
| Y | `(d[3]&0x7F)<<9 \| (d[4]&0x7F)<<2 \| (d[6]&0x18)>>3` | `(b3<<9) \| ((b4&0x7F)<<2) \| (b9&3)` |
| Pressure | `(d[5]&0x7F) \| (d[6]&0x07)<<7` (10-bit) | `(b5<<7) \| (b6&0x7F)` (15-bit) |
| Tilt X | `d[7]&0x7F` | `tilt(b7)`, neutral 0x40, clamp ±60 |
| Tilt Y | `d[8]&0x7F` | `tilt(b8)`, neutral 0x40, clamp ±60 |
| Lead byte | `d[0]`: bit7 sync, bit6 tablet, bit4 touch | `b0`: bit7 header, `0xC0..0xF9` |
| Query channel | 11-byte control packet, `w8001_command(W8001_CMD_QUERY)` | 10-byte `0xA0` frame, 3 bytes hex-encoded |
| Commands | ASCII `'0'` stop, `'1'` start, `'*'` query, `'%'` touch query | binary `02 B0/B2/F2`, 10 bytes |
| Dispatch | by accumulated packet **length** | by **type code**, 58 cases |

**For:** the four coordinate bytes sit at the same indices (1..4), with the same masks, at the same
shifts; the two low bits of each axis live in one trailing byte at bits 2..3 (X) and 0..1 (Y) — the *same
ordering* W8001 uses at bits 5..6 and 3..4; tilt is two 7-bit offset-binary fields with 64 = flat; the
lead byte is bit7-set with `0xC0` as the pen class; and a separate on-demand query class exists.

**Against:** W8001 has no type-code byte, no 58-code dispatch, no fixed frame length; its commands are
single ASCII bytes; it carries 9 bytes for a pen packet, not 10.

**Where it came from:** the 7-bit payload packing in W8001 exists because every byte of a self-syncing
stream must keep bit 7 free. Our frames are length-fixed and resynced on the lead byte only, so its
payload bytes had no such constraint — **yet the packing is preserved anyway.** That is what makes this
derivation rather than convergence: a designer starting from scratch on a fixed 10-byte frame writes a
16-bit LE field, which is exactly what the downstream host report does.

Grade: **verified** for the code, **inference (high)** for "same layout, extended framing".

---

## 4. Candidate B — Hanwang Art Master (`hanwang.c`)

The numeric fingerprint, not the vendor name:

| Quantity | Our firmware | `hanwang.c` features_array |
| --- | --- | --- |
| internal X maximum | `0x5750` (22352) — divisor in `×0x9EC0/0x5750` | Art Master III 0906 `max_x = 0x5757` (22359) |
| internal Y maximum | `0x3692` (13970) — divisor in `×0x6338/0x3692` | Art Master III 0906 `max_y = 0x3692` (13970) — **exact** |
| tilt field | 7-bit, neutral 0x40, clamp ±60 | `max_tilt_x = 0x3f`, `max_tilt_y = 0x7f` |
| package length | 10 bytes | `ART_MASTER_PKGLEN_MAX 10` |
| frame lead | `0xC0..0xF9` type byte | `data[0] = 0x02` (data packet), `data[1]` sub-type: `0x80` prox-out, `0xC2` prox-in |

Aspect check: `0x5750/0x3692 = 1.6000`, and the Deco MW's active area is 203.2 × 127 mm = 1.6000. The
same ratio holds for every Art Master row (`0x3d84/0x2672`, `0x7f00/0x4f60`), so the constant is a
panel-geometry property of the family, not a coincidence of one model.

Note the Y value is the discriminating one: 13970 appears in exactly one place in any driver read here.
A 1-in-65536 collision on X *and* Y *and* a 1.6 aspect is not a plausible accident.

**For:** identical coordinate space; identical 10-byte packet; tilt in the same 0x3F/0x7F 7-bit field;
and the repo's own `iManufacturer` string on this unit is `Hanvon Ugee`
(`XPD-RES-2026-12-06-p0-hardware-fingerprint`).

**Against, and it is real:** Hanwang's X/Y are plain **big-endian 16-bit** (`be16_to_cpup(&data[2])`),
not 7+7+2; its lead is `0x02` with the sub-type in `data[1]`, not a bit7 type byte; its tilt X is 6-bit
and tilt Y 7-bit (asymmetric, because `data[7]` bits 6..7 carry pressure), while our parser feeds both
into the same 7-bit function; its pressure is 11-bit spread over three bytes, ours is 15-bit over two.
A corporate name is also not a protocol: `Hanvon Ugee` is the tablet's manufacturer string, and no public
source says that entity also supplies the sensor controller.

Grade: **verified** for both numbers, **inference (medium-high)** that the sensor/coordinate geometry is
Hanwang-lineage.

---

## 5. Candidate C — UC-Logic / Ugee (`hid-uclogic*.c`): the vendor-name trap

This is the family everyone reaches for, and it is the wrong layer.

| Claim | Grade |
| --- | --- |
| DIGImend lists 64 XP-Pen and 31 Ugee tablets, every one by USB VID/PID | verified |
| Every one of those is driven through USB HID; `hid-uclogic` contains no tty, serial, baud or UART code | verified |
| `hid-uclogic` *does* have an init/mode surface — `uclogic_probe_interface()` sends a magic payload via `usb_interrupt_msg` to switch some models "to the fully functional mode", and `uclogic_params_ugee_v2_init()` does the same for UGEE v2 | verified |
| That surface is a **host-facing USB feature report**, not a wire command to a digitiser | verified |
| No rate, sample-interval, divider or period exists anywhere in `hid-uclogic-params.c` | verified |
| Therefore: "XP-Pen tablets belong to the UC-Logic lineage" is a statement about the **USB HID protocol**, and says nothing about USART2 | inference (high) |

The trap in one line: the Deco MW's *host* side is XP-Pen vendor HID (`02 B0 04` to enter vendor mode,
14-byte vendor reports); its *panel* side is what this dossier is about, and no UC-Logic source describes
it.

---

## 6. The best corroboration came from the host side (§4.1 of the corpus)

The firmware relays the digitiser's type byte into the host report at **`report[1]`**. Proof is the
intersection of two independent sources:

| Value | Our firmware | OpenTabletDriver XP_Pen parsers |
| --- | --- | --- |
| `0xC0` | default path: a `0x80`-length buffer becomes type `0xC0` with mode 0 | `OutOfRangeReport` (pen out of range) |
| `0xF2` | periodic `02 F2 01 a b` status frame, emitted when `0x2000056C > 0x15` | ignored: "idle reports" |
| `0xF8` | in the `0xF0..0xF9` group, mapped to type `0x60`/`0x61` | ignored: "ON report when toggling ON tablets using the wireless dongle" |
| `0xB4` | host command class, replies `02 B4 11 12 01 01 …` | ignored: "the tablet throw inits sent its way back to us" |
| `0xA0…` | dedicated 0xA0 path | `XP_PenGen2ReportParser`: `(report[1] & 0xF0) == 0xA0` class |

Both sides independently treat `0xC0` as out-of-range and `0xF2` as an idle heartbeat. That is a
convergence worth quoting in any future work: the 0xC0-offset code space is **XP-Pen's own**, visible to
the host, and the firmware is a relay with a repack in the middle.

It also resolves the biggest open question in the W3 dossier (§3.4, "unknown: `buf[1..4]`, coordinates
or button bitfields?"). `XP_PenPressureOffsetTiltTabletReport` reads `X = ushort@report[2]`,
`Y = ushort@report[4]`, `Pressure = ushort@report[6] & 0x1FFF`, `Tilt = report[8], report[9]`. With
`report[1]` holding the relayed type byte, the digitiser payload maps one-for-one:
**b1..b2 = X, b3..b4 = Y, b5..b6 = pressure, b7/b8 = tilt, b9 = flags/low-bits.** Coordinates. Grade:
**inference (high)**, two independent witnesses.

---

## 7. Rate and mode control — the verdict the campaign asked for

### 7.1 Per family: is there a documented rate knob?

| Family | Rate control | Flow control | Mode control |
| --- | --- | --- | --- |
| Wacom serial **protocol 4** (`wacom_serial4.c`) | **yes** — `IT0\r` = *transmit at max rate*, which presupposes an `ITn` interval | **yes** — `ST\r` start, `SP\r` stop sending packets | `MU1` multi-mode, `SR` continuous vs `IN0` incremental, `PH1` pressure mode, `ZF1` Z filter, `OC1` origin |
| Wacom **W8001 / ISDV4** (`wacom_w8001.c`) | none in the driver | `'0'` stop, `'1'` start | `'*'` query, `'%'` touch query |
| **Hanwang** (`hanwang.c`) | none | none | none |
| **UC-Logic** (`hid-uclogic-params.c`) | none | none | yes, but host-facing: magic init payload + frame type (buttons/dial/mouse) |
| **This link** | **none observed** | **none observed** | the single argument byte of `02 B2 02 0x` (1 or 2), effect unknown |

So: **the only documented rate control in the entire Wacom-serial lineage is a decade-old ASCII command
set that this device does not speak.** The existence of `IT0` proves such a register *can* exist in a
digitiser of this class; it is not evidence that this one has it. Presenting `IT0` as "a lead" without
that sentence would be dishonest.

### 7.2 Per link: the arithmetic

| Quantity | Value |
| --- | --- |
| line rate | 19200 8N1 = 10 bits/byte → **1920 B/s** |
| observed frame | 10 bytes → **5.208 ms** of wire time |
| maximum sustained frames | **192.0 /s** |
| if frames were 9 bytes | 213.3 /s |
| if frames were 8 bytes | 240.0 /s |
| handshake frame | 10 bytes = 5.21 ms each |
| published Deco MW rate | **not measured** — the vendor page is JS-rendered and yielded no text; no figure is asserted here |

Consequence, unchanged from W3 and now bounded by a second argument: **no firmware change can push this
link past 192 frames/s per 10-byte frame.** A 220 RPS or 500 RPS figure would have to come from a higher
baud, a shorter frame, or a second channel — and nothing in the image offers any of the three.

---

## 8. Documented performance limits

| Property | Value | Source | Grade |
| --- | --- | --- | --- |
| W8001 pen resolution | `W8001_PEN_RESOLUTION 100`, applied with `input_abs_set_res()` → 100 units/mm ≈ 2540 LPI | `w8001.c:56,454` | verified (for W8001) |
| our internal coordinate space | 0x5750 × 0x3692 = 22352 × 13970 | firmware `×0x9EC0/0x5750`, `×0x6338/0x3692` | verified |
| our internal resolution | 22352/203.2 = **110.0 counts/mm**; 13970/127 = **110.0** → 2794 LPI, 0.0091 mm/count | arithmetic on the above | verified |
| our host-facing space | 40640 × 25400 → 200.0 counts/mm = 5080 LPI | same | verified |
| scale applied between them | ×20/11 = 1.81818, in the port-4 report router, **downstream of the wire** | W3 §7.2 | verified |
| pressure | host mask `& 0x1FFF` (8191) in OTD; digitiser field 15-bit `(b5<<7)\|(b6&0x7F)` | OTD + W3 §3.4 | verified |
| tilt | 7-bit field, 1 count per degree, clamp ±60, neutral 0x40 | W3 §3.4 | verified |
| Hanwang pressure | 2048 (Art Master III) / 1024 (HD, II) | `hanwang.c` | verified (for Hanwang) |
| controller-side smoothing / decimation | **not measured.** No public driver documents any filter for these families; the firmware applies none (pure decode + repack). Wacom protocol 4 has a *host-selectable* `ZF1` Z filter, which is a different thing | — | not measured |

**One correction this forces on the campaign.** The P1 baseline records "5080 LPI" as a device property
(`XPD-RES-2026-12-06-p1-stock-baseline`). 5080 LPI is the *host report* scale. The panel side delivers
110 counts/mm. Any claim about positional quantisation must use 0.0091 mm/count, not 0.00197 mm/count —
a 1.818× error in the wrong direction if the marketing figure is used.

---

## 9. Conflicts and corrections — stated, not smoothed over

| # | Conflict | Resolution |
| --- | --- | --- |
| C1 | The task brief calls `(byte5 << 7) \| (byte6 & 0x7F)` a "15-bit absolute position". W3 §3.4 reads X/Y from `buf[1..4]`. | **The brief's field is pressure, not position.** It is the LE ushort at `0x20000512`, which lands in the host report at `report[6..7]`, which OTD masks `& 0x1FFF` as pressure. Do not repeat the "15-bit position" wording |
| C2 | The brief says tilt centre is `0x7F` "removed by XOR". | The neutral value is **0x40**; XOR with 0x7F is the sign conversion, and the clamp is asymmetric by one count (`0x3F` → −2, not −1). W3 §3.4 already has this right |
| C3 | ISDV4 is widely described as a 19200-baud protocol. | **Not verified here** — both kernel drivers take the line rate from the serio/PNP layer. It is deliberately excluded from §3's evidence |
| C4 | A natural reading of "Hanvon Ugee" as manufacturer implies the supplier. | It does not. Manufacturer string is a USB descriptor written by XP-Pen; the sensor supplier is a different question and remains unknown |
| C5 | `0x4B10` in the init blob reads as "19216, one step above 19200" (W3 §6.1, low confidence). | Still a live possibility and the single best candidate for a rate field, but nothing in this session added evidence. It stays **unknown**, not promoted |

---

## 10. What would settle it

| Question | Instrument | Needs device? |
| --- | --- | --- |
| Does the controller change behaviour on `02 B2 02 01` / `02`? | logic analyser on PA2/PA3 across session open, capture compared with and without the host's frame | yes |
| Is any part of the 31-byte blob a rate? | capture a session open on a second XP-Pen model known to run a different rate; diff the blob | yes |
| Does the wire ever idle (i.e. is 192 frames/s actually reached)? | inter-frame gap histogram over 10 s of pen motion | yes |
| Where does 110 counts/mm land relative to the pen tip's physical motion? | move the pen a known 100 mm at constant speed; count distinct coordinate values per axis (R10: distinct, not total) | yes |
| Is the controller Hanwang silicon? | case opening and a part marking | yes — and it is a `hardware-mod` gate |
| Is `b1..b4` really X/Y? | one-axis sweep, see W3 §10 | yes |

---

## 11. Sources

| # | Source | What it settles |
| --- | --- | --- |
| 1 | `linux/drivers/input/touchscreen/wacom_w8001.c` | the payload-layer match; ISDV4 command set |
| 2 | `linux/drivers/input/tablet/wacom_serial4.c` | protocol 4's `IT0`/`ST`/`SP`/`SR`/`ZF1` command set — the only documented rate knob in the lineage |
| 3 | `linux/drivers/input/tablet/hanwang.c` | the coordinate-space fingerprint and the 10-byte packet |
| 4 | `linux/drivers/hid/hid-uclogic-params.c` | the UC-Logic family is USB HID only; no rate control |
| 5 | `OpenTabletDriver` 0.6.x — `Configurations/XP-Pen/Deco MW.json` | MaxX 40640 / MaxY 25400, init `02 B0 04`, 14-byte reports |
| 6 | `OpenTabletDriver` 0.6.x — `Parsers/XP_Pen/*.cs` | field order X,Y,P,tilt; `report[1]` type-code relay; 0xC0/0xF2/0xF8/0xA0 classes |
| 7 | `digimend.github.io/tablets/` | the XP-Pen/Ugee list is entirely USB IDs |
| 8 | `specs/results/2026-12-06-campaign-w3-digitiser-protocol/README.md` | the firmware ground truth this analysis is built on |
| 9 | `specs/results/2026-12-06-p0-hardware-fingerprint/README.md` | `iManufacturer="Hanvon Ugee"`, `0x28BD:0x0936` |

## What this does not grant

No device was contacted, no UART traffic was generated, no firmware was read or written, and nothing
under `artifacts/blobs/` or `artifacts/stock/` was touched. Every claim above is desk research over
public source text plus citations into existing dossiers. A lineage match is a hypothesis about a part;
it grants no `device-write`, no `hardware-mod`, no `artifact-intake` and no `release`, and it is not
authority to patch the 31-byte init blob, to change the baud literal, or to write any offset named here.
Results are evidence; work runs from an accepted plan, never from a result.
