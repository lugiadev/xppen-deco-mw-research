---
id: XPD-RES-2026-12-06-p10-community-firmware
kind: research
title: "P10 community and driver archaeology — what public XP-Pen / Ugee / Hanvon work says about raising this device's rate"
scope: [firmware, drivers, community, rate, digitiser-link]
lifecycle: active
reviewed: 2026-12-06
date: 2026-12-06
evidence:
  - "external: https://github.com/Sayrix/xppen-firmware (README, firmware/README.md, LICENSE-SCOPE.md, core/src)"
  - "external: https://github.com/NiceAesth/xppen-dumps (stock/ and patched/ trees, commit 78f7031)"
  - "external: https://github.com/NiceAesth/xppen-tools-builds (README)"
  - "external: https://github.com/xCuri0/ic901_firmware_tool (README, ic901_firmware_tool.py)"
  - "external: https://github.com/cooperative3035/xppen-mini7-firmware (README)"
  - "external: https://github.com/torvalds/linux drivers/hid/hid-uclogic-rdesc.c, hid-uclogic-params.c, hid-uclogic-core.c, hid-waltop.c, drivers/input/touchscreen/wacom_w8001.c (master, 2026-12-06)"
  - "external: https://github.com/OpenTabletDriver/OpenTabletDriver (Configurations/XP-Pen/Deco MW.json, Deco M.json, Deco 01 V3.json, Parsers/XP_Pen/)"
  - "external: https://github.com/OpenTabletDriver/OpenTabletDriver/issues/4357 (XP-Pen IT850B / Deco MW variant report)"
  - "external: https://patchouli.readthedocs.io/en/latest/RE/IC/Hanvon_HW0868/ and .../RE/Systems/XP-Pen_X3/"
  - "external: https://hanvontouch.com/index.php-89.html?m=content&c=index&a=show&catid=21&id=6 (Hanvon Pentech HW0868/HW0808 parameter table)"
  - "static: specs/results/2026-12-06-hwcampaign-w8-hardware/README.md — HW08 literal at 0x0800A728, HW0868 candidate"
  - "static: specs/hypotheses/XH-01-firmware-report-interval.md — USART2 19200 8N1, 213.33 frames/s arithmetic"
  - "static: specs/devices/XHW-01-deco-mw.md — MI_02 vendor interface, EP 0x03 OUT, all IN endpoints bInterval 1 ms"
---

# P10 — Community firmware and driver archaeology

## The three answers first

1. **Did any community project change the digitiser link?** **No — not one, on any model.** Every published
   patch (Sayrix, xCuri0, NiceAesth, cooperative3035) edits an ARM/MIPS application image that either
   *is* the coil scanner (single-chip `IC901`/`IC902`) or edits the USB endpoint timer inside flash. No
   project contains a baud divisor, a `USART`/`UART` string, a serial frame, or a panel-protocol change.
   Grep over all five cloned trees for `baud|uart|usart|19200|115200|9600`: **zero hits outside a HID
   descriptor regex.** `FACT` (code read).
2. **Every init report found, with bytes.** There is exactly one write the public XP-Pen/Ugee stack sends,
   in three formants, and none of them set a rate. Table in §3. `FACT` (code read).
3. **Any public evidence of a faster HW08xx link?** **No.** The only public number for the `HW08xx` family
   is its own vendor ceiling, **220 dots/s** (HW0868), and no public document gives it a baud at all.
   Nothing shows a `HW08xx` host UART above 19200. §6. `FACT` for the ceiling; **absence of evidence**
   for the baud — not evidence of absence.

**Read as:** the community lever that made siblings faster is *not available here*. Siblings shipped their
in-flash USB `bInterval` at 2–4 ms and their scan loop was the software budget. `XHW-01` already declares
`bInterval = 1` on all three IN endpoints and its pen path is a 19200 wire to a separate controller.
Different machine, different lever.

## 1. Access and method

Cloned and read at source, `--depth 1`, into `.scratch/p10-community/` (nothing under `artifacts/` was read
or written):

| Source | Kind | Read |
| --- | --- | --- |
| `Sayrix/xppen-firmware` | flashing tool + firmware images | full tree, docs, `core/src` |
| `NiceAesth/xppen-dumps` | stock + patched firmware dumps | full tree, hex/bin parsed |
| `NiceAesth/xppen-tools-builds` | tool README | full |
| `xCuri0/ic901_firmware_tool` | firmware patcher (Python, capstone/keystone) | full 1303 lines |
| `cooperative3035/xppen-mini7-firmware` | one flashable config | full |
| `torvalds/linux` | `hid-uclogic-*`, `hid-waltop`, `wacom_w8001` | files fetched from CDN mirror |
| `OpenTabletDriver/OpenTabletDriver` | configs + parsers + issue 4357 | configs grepped, parser read |

Not reachable from this bench, stated so the gaps are visible: GitHub code search (auth), `grep.app`
(Vercel challenge), Reddit JSON (403), DuckDuckGo (challenge), Bing (serves decoy results to non-JS
clients), `fcc.report`/`fccid.io` (Cloudflare — already documented in `w17-fcc`). GitHub repository and
issue pages, raw/CDN file fetch, Sourcegraph stream search and `patchouli.readthedocs.io` all returned.
**Consequence:** code evidence below is strong; *forum* evidence is thin and is labelled as such.

## 2. Community firmware projects

| Project | Models | Controller | What it changes | Rate claimed | Sacrifice stated by the author |
| --- | --- | --- | --- | --- | --- |
| `Sayrix/xppen-firmware` | Deco Fun XS `CT430`, `28BD:0930` | `IC902` (bootloader `28BD:FFF1`, `TABLET_DFU200718`) | coordinate smoothing off; copy-loop/GPIO-reset/acquisition bookkeeping; **excitation periods 37 → 31**; pressure every 3rd cycle | 240 → 280 (full pressure) → **330 target / 337 measured** (reduced pressure) | pressure drops to ~110–112 Hz; "31 excitation periods… can affect chatter and signal quality"; smoothing variant adds 4–8 ms tracking lag |
| `xCuri0/ic901_firmware_tool` | `UG901`/`IC901` family | MIPS32 LE SoC, `EBASE 0x9d006000`, Timer2 ISR | `coilOnTicks` 3–50, scan area **7×7 → 5×5**, `adcSampleCount` 5–50, `adcMidSample`, smoothing deadzone 0–10, low-pass on/off, **in-flash USB `bInterval` 1–4 ms for EP 0x82/0x83** | "most tablets should be capable of at least 500 Hz" | 5×5 "may affect tilt detection/correction"; low `coilOnTicks` "increases jitter especially while hovering"; deadzone "stops working correctly at high report rates" |
| `NiceAesth/xppen-dumps` | Deco 01 V2/V3 (+Rev B), Deco 640, Deco Fun S/XS, Deco Mini4, G430S, G640/G640S | `IC901`/`IC902`/`IC903` | pre-patched images; `patched/Deco 01 V3/500hz.hex`, `500hz-no-smoothing.hex`, `stock-no-smoothing.hex` | "500hz" by filename | not documented in-repo |
| `cooperative3035/xppen-mini7-firmware` | Deco mini7 `28BD:0928`, `UG901_BPU0605L_A` | `IC901` | `coilOnTicks=30, scanArea=7x7, adcSampleCount=15, adcMidSample=4, deadzone=0, bInterval=1` | **340 Hz**, hardware smoothing disabled | author keeps 7×7 (tilt preserved) |

`FACT` on all four: the artefact is a **flash application image** written through the same `28BD:FFFx`
DFU bootloader `XHW-01` uses, and the edit is expressed either in scan-loop arithmetic or in a byte of the
HID endpoint descriptor the firmware carries.

**Verified independently here** (parsed by script, not taken on trust): the stock `Deco 01 V3` image carries
`07 05 81 03 08 1c **03**` at flash `0x0800C06C`; `patched/…/500hz.hex` carries `… **01**` at the same
offset, and `stock-no-smoothing.hex` leaves `03` untouched. So the "500 Hz" image is **bInterval 1 ms plus
smoothing removal** — the USB pacing byte lives in flash, and the sibling stock value was 3 ms (333 Hz
ceiling before any scan work). `FACT` (byte diff).

Sibling stock `bInterval` read out of the dumps (pen EP, from the in-flash descriptor):

| Image | Pen EP | stock bInterval |
| --- | --- | --- |
| Deco Fun XS `ic902-code` | 0x81 | **4 ms** |
| Deco 01 V2 `ic902-code` | 0x81 | **3 ms** |
| Deco 01 V3 `ic902-code` | 0x81 | **3 ms** |
| Deco Mini4 `ic901-code` | 0x81/0x82/0x83 | **4 / 4 / 4 ms** |
| G640S `ic901-code` | 0x81/0x82/0x83 | **4 / 3 / 3 ms** |

`XHW-01` by contrast reports `intervalMs: 1` on interfaces 0, 1 and 2, measured from its own descriptors.
**The sibling lever is already maxed on this unit.** `FACT` for the dumps; `FACT` for XHW-01's descriptors.

## 3. Driver archaeology — every init report, with bytes

### 3.1 The one write in the public XP-Pen/Ugee stack

```
/* drivers/hid/hid-uclogic-rdesc.c */
const __u8 uclogic_ugee_v2_probe_arr[] = {
    0x02, 0xb0, 0x04, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00
};
const size_t uclogic_ugee_v2_probe_size = sizeof(uclogic_ugee_v2_probe_arr);   /* 10 */
const int uclogic_ugee_v2_probe_endpoint = 0x03;
```

Sent with `usb_interrupt_msg` on the interrupt OUT pipe **before** the interface is interrogated. In
`hid-uclogic-params.c` it is called "magic data"; the comment names the Parblo A610 PLUS V2 and the
**XP-PEN Deco Mini 7** as devices that "need to be initialized by sending them magic data". Effect: wakes
the vendor interface so it will answer questions. **No rate parameter is in it, and no variant of it
exists in the tree.** `FACT`.

The three formants, as OpenTabletDriver writes them (`OutputInitReport`, base64 in JSON, decoded here):

| OTD literal | Bytes | Configs in `XP-Pen/` + `UGEE/` | Effect |
| --- | --- | --- | --- |
| `ArAE` | `02 B0 04` | 87 | the probe above, truncated to report-ID + two payload bytes |
| `ArAC` | `02 B0 02` | 15 | same frame, selector 0x02 |
| `ArEE` | `02 B1 04` | 1 (`XP-Pen/Innovator 16`) | adjacent command byte 0xB1 |

The device **echoes the init back** and the parser has to throw it away:

```csharp
// XP_PenOffsetPressureReportParser.Parse
if (report[1] == 0xC0) return new OutOfRangeReport(report);
if (report[1] == 0xB4) return new DeviceReport(report);   // "tablet throw inits back at us, ignore"
if (report[1] == 0xF2) return new DeviceReport(report);   // idle frames, not position
if (report[1] == 0xF8) return new DeviceReport(report);   // dongle ON frame (issue #4988)
```

That comment is worth its weight: an init reply (`0xB4`) and **idle frames (`0xF2`)** are in the same
input stream as pen data. Any host-side rate number that counts packets without excluding them overstates
samples — an instrument concern, not a device one.

### 3.2 The string-descriptor trick

`uclogic_params_parse_ugee_v2_desc()` reads **string descriptor index 100** and parses it as a capability
record, not as text: `pen_x_lm` (LE16 at +2, optional third byte at +12), `pen_y_lm` (+4), button count
(+6), **frame type (+7)**, pressure logical max (+8), resolution (+10). The kernel comment says the
descriptor and data "were discovered by sniffing the Windows driver traffic". This is the vendor's own
capability advertisement and it is *read-only* — the host is told what the tablet is, never told what to do.
Index 100 is used by `ugee_v2` and `xppen_pro`; index 200 is used by the older UC-Logic path.
`uclogic_params_ugee_v2_has_battery()` additionally special-cases the **Deco LW** because its vendor,
product *and* version are identical to another model — a reminder that these IDs are not unique enough to
carry capability. `FACT`.

### 3.3 The rest of the field

| Driver | Init report | Behaviour change available to host |
| --- | --- | --- |
| `hid-waltop.c` (Waltop, 7 IDs) | **none** — no output report, no `hid_hw_output_report` call | rewrites report descriptors only (`*_rdesc_fixed[]`) |
| `wacom_w8001.c` (serial Wacom) | command bytes `'0'` STOP, `'1'` START, `'*'` QUERY, `'%'` TOUCHQUERY | start/stop/query; **no baud command in the protocol**; pen packet is **9 bytes** (`W8001_PKTLEN_TPCPEN`), control packet 11 |
| `hanwang` | *no mainline driver exists* (404 for both candidate paths); out-of-tree `lbattraw/hanvon-linux` is a **USB** driver (`0x0b57`, 10-byte packets), no UART | none |
| `hid-uclogic` (XP-Pen/Ugee) | the 10-byte probe above | descriptor/battery/frame remapping; no rate |
| `hid-bpf` `XPPen__ArtistPro16Gen2.bpf.c` | none | fixes eraser and **angle offset** at the descriptor/event layer |

**Conclusion for Q2:** across five drivers and one BPF program, the public host-side control surface is a
wake-up probe, a capability read, and descriptor fixups. There is no mode command, no feature report, no
rate selector — and therefore nothing a host driver can send to make `XHW-01` scan faster. `FACT`.

## 4. Teardowns of Deco MW / Deco M / IT850B

**No public teardown, board photo set, UART capture or chip-marking read exists for `IT850B`.** `w17-fcc`
retrieved the TELEC internal photographs for the `IT850B`/`IT1060B` family (`210-170441`, `210-186422`)
and could not resolve the laser-etched package markings from them; it did read the silkscreen
`CTRL_VER… 20210720`. Patchouli — the deepest public EMR reverse-engineering corpus — has an
`Hanvon HW0868` IC page but **no Deco M/MW/IT850B page**, and describes the IC as "a mysterious IC found
in recent Hanvon and XP-Pen tablets". `FACT` (as retrieved by this dossier and `w17-fcc`).

## 5. Any documented case of a faster model — and why it does not transfer

Every documented speed-up is on a **single-chip** design, and the projects' own vocabulary proves it:
`TMR2` interrupt service routine, coil selection per X/Y step, ADC count per coil, coil charge time in
timer ticks. One MCU drives the antenna grid and owns USB. There is no second chip, hence no link to raise,
and the entire optimisation budget is register arithmetic in the scan loop.

`XHW-01` does not match that shape. It carries a `HW08`-prefixed configuration literal written to
`USART2` before any handshake (`w8`, `w3`), a 9-byte frame parser on `USART2` at **19200 8N1** with
`36 MHz / (16 × 19200) = 117.1875` in `BRR` (`XH-01`), and a measured `210.81–210.91 Hz` USB cadence that
lands on `19200 / 90 bits = 213.33 frames/s`. The fastest documented sibling technique — patching
`bInterval` — is *already at 1 ms here*.

| Claim | Grade |
| --- | --- |
| Single-chip `IC901`/`IC902` designs reach 280–500 Hz by scan-loop and descriptor patching | **documented for siblings** |
| The same technique transfers to `XHW-01` | **speculative and contradicted** — no coil loop was found in its image; its budget is a 19200 wire |
| A dual-chip XP-Pen model has ever been made faster by firmware, driver, or hardware | **no public instance found** |

## 6. The 19200 link in public sources

Nothing — not one forum post, capture, log or code comment — discusses the internal UART of an XP-Pen
tablet. What exists is indirect and consistent:

- **Hanvon Pentech `HW0868` vendor page:** "EMR technology control chip", interfaces **SPI / I2C / UART /
  USB**, firmware update over I2C/UART/USB, 5080 lpi, 2048 pressure, ±60° tilt, up to 92 scan points,
  169-pin BGA, and **"Max. report rate 220 dots/s"**. No baud rate is published anywhere on the page.
  `FACT` (vendor page, retrieved).
- **Patchouli:** the XP-Pen X3 pen is digital (an MSP430 in the pen); "the tablet runs on an IC called
  Hanvon HW0868"; "further RE efforts are needed". No baud, no frame format, no rate. `FACT`.
- **`wacom_w8001`** is the closest *documented* serial EMR protocol in mainline: 19200 8N1 in the field,
  **9-byte pen packets**, and a command set with no baud negotiation. A serial pen protocol of this
  generation is a fixed line rate with a fixed frame length; the host side has no lever. `FACT` for the
  frame size and command set; the 19200 figure is field convention, not set by this driver.
- **Arithmetic that ties it together:** `19200 / 90 bits = 213.33 frames/s`; the vendor's own ceiling for
  the family is **220 dots/s**; `XHW-01` measures **210.8 Hz**. Three independent numbers inside 3 %.
  The 19200 divisor is not a cost saving — it is **sized to what the controller can emit**. Raising it
  alone buys nothing until the controller's own 220 dots/s ceiling moves, and no public source shows that
  ceiling being moved on any `HW08xx` part. `INFERENCE`, strongly supported.

**Q6 answer, stated plainly:** no publicly documented instance of a Hanvon/`HW08xx` controller running its
host UART faster than 19200 exists, and the family's published maximum report rate (220 dots/s) sits
*below* what 19200 already carries per second. Public evidence points the other way: the wire is matched
to the chip, not throttling it.

## 7. Contradictions and open edges worth keeping

- **`Deco MW` report length.** OTD's `Deco MW.json` declares `InputReportLength: 14` and
  `XP_PenOffsetPressureReportParser`; OTD's `Deco M.json` declares `12` on the **same PID `0x0936`**.
  `XHW-01`'s wire capture shows 12-byte packets on `MI_02`. Public issue **#4357** ("Add support for
  XP-Pen Deco MW variant", `MdotAmaan`, 2025-12-08) reports an `IT850B` unit that "seems to be mostly
  identical to the Deco M" and enumerates as one. Reading: at least two MW firmware variants exist on one
  PID, and the 14-byte entry describes one this bench has not seen. **Not resolved here**; do not inherit
  either length without a descriptor read.
- **#4357 also reports** the top auxiliary button stuck-held over USB and the dongle/BT paths not being
  picked up by OTD — the only public `IT850B` behavioural report found. Forum-grade evidence, single unit.
- **`IC904` has no public tooling.** `xppen-tools` documents `--ic 901|902|903`; `Sayrix` restricts itself
  to `IC902`; `xCuri0`'s tool targets MIPS `UG901`, a different ISA from this AT32F415. Any flash-based
  experiment on `XHW-01` would start by extending a public tool, not by using one.
- **Rate numbers above are other people's instruments on other people's tablets.** They are report/scan
  cadence claims; `Sayrix` says so itself ("scan cadence, not guaranteed USB delivery rates"). None of them
  is a measurement of `XHW-01` (R10).

## 8. What would change this answer

1. A `USART2` line capture during a pen sweep — decides whether frames arrive at 213/s from a controller or
   are polled. Nothing public substitutes for it.
2. A flash read of the `IC904` image, to check whether the `HW08` init literal carries a baud/period field
   the way the sibling images carry `bInterval` and coil timing.
3. The `HW0868` datasheet (not the marketing table) — the only document that could show a selectable output
   rate above 220 dots/s.

## What this does not grant

Public-source reading only. No device was contacted, no DFU mode entered, no firmware image was flashed,
and nothing under `artifacts/` was read, written or re-hashed. No `device-write`, `hardware-mod`,
`artifact-intake`, `release` or `third-party-binary` grant is created or implied. Sibling results are
evidence, never permission, and no rate figure in this dossier is a measurement of `XHW-01`.
