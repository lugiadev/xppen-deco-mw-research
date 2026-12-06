---
id: XPD-RES-2026-12-06-p2-public-architecture
kind: research
title: "P2 Public Evidence — IT850B Architecture and Read Path"
scope: [hardware, firmware-acquisition, documentation]
lifecycle: active
reviewed: 2026-12-06
date: 2026-12-06
evidence:
  - "static: specs/devices/XHW-01-deco-mw.md"
  - "static: specs/results/2026-12-06-p1-stock-baseline/README.md"
  - "static: artifacts/manifests/XA-376a67bc9faf-deco-mw-usb-hid-descriptors.md"
---

# P2 — Public architecture evidence

## What this does not grant

Documentation review only. No binary download, device command, device access, disassembly, or
configuration change. No grant is created; `device-write`, `artifact-intake`, `hardware-mod`, and
`release` remain ungranted. Sources below were accessed 2026-12-06; external reports are not
measurements of XHW-01.

## Architecture map

**FACT (model):** XP-Pen's [product specification](https://www.xp-pen.com/product/deco-m-deco-mw-bluetooth.html%26lang%3Den)
maps Deco MW to IT850B; its [manual](https://www.xp-pen.com/user-manual/deco-mw.html) describes
USB, Bluetooth and receiver connections and the X3 stylus family. The X3 is advertised as a stylus
chip, not an identified tablet MCU or digitizer controller.

**FACT (unit, reported P0):** Owner identified IT850B; earlier host enumeration reported
28bd:0936 and a 12-byte MI_02 pen input. **Limitation:** its descriptor artifact is missing, below.
P1's existing USBPcap completion captures support a preliminary ~211 Hz USB report cadence in the
two steady windows, not a scan frequency. See the corrected P1 dossier.

**INFERENCE, incomplete functional map:** stylus ↔ sensing surface → unknown position processing
and firmware → USB HID reports → host driver; Bluetooth and receiver provide additional paths
described by the vendor but were not characterized for this unit. The number, identities, bus
connections and placement of chips, memory, radio and digitizer functions remain unknown. This is
a functional map, not a schematic or a claim that each block is a separate chip.

## Hardware identification matrix

| Evidence | Scope | What it establishes | What it does not establish |
| --- | --- | --- | --- |
| XP-Pen product and manual above | IT850B model | Model, advertised interfaces and stylus | XHW-01 PCB, MCU, firmware or bootloader |
| P0 manifest XA-376a67bc9faf | XHW-01, historical report | Recorded USB identity and descriptor observations | Reproducible raw descriptor evidence while blob absent |
| [FCC IT1060B internal photos](https://fccid.io/2AKDT-IT1060B/Internal-Photos/Internal-Photos-5493017) | Related IT1060B filing, three pages | Public internal-photo exhibit exists | Exact IT850B board or readable part numbers; images not independently decoded here |
| [FCC IT1060B-C exhibit listing](https://device.report/xppen/it1060b-c) | Related IT1060B-C | Another public internal-photo exhibit exists | A revision count for IT850B or silicon compatibility |
| [Japanese certification listing](https://fccid.io/giteki/year/2021/page/109) | Family including IT850B and IT1060B | Models grouped in a radio certification listing | Identical PCB, MCU, bootloader or firmware |
| [OTD issue 4357](https://github.com/OpenTabletDriver/OpenTabletDriver/issues/4357) | A reported IT850B, not XHW-01 | Wired Deco M mapping reported; button and wireless issues reported | Exact silicon identity or general behavior of every unit |
| [OTD PR 4704](https://github.com/OpenTabletDriver/OpenTabletDriver/pull/4704) | A separate contributor's device | MW support merged 2026-03-30 after contributor verification | That this fixes issue 4357 or establishes identical hardware |

The earlier XQ-01 claim that the two FCC filings establish multiple IT850B hardware revisions is
too strong: they establish related certifications, not an IT850B revision count. The OTD issue was
reopened after the MW support release; differing configurations and reports suggest a possible
variant but do not identify its cause. Exact XHW-01 MCU, digitizer controller, flash and board
revision are **NOT MEASURED**. No exact-unit chip marking was established from the public material
reviewed; this is not proof that none exists publicly.

### Configuration history and photo access

The merged [Deco M backport PR 3042](https://github.com/OpenTabletDriver/OpenTabletDriver/pull/3042/files)
(2023-11-25; commits `f4e53ad`, `0a947a1`, `cc095e5`) specified VID 10429, PID 2358 and
12/33-byte input/output lengths. The later [MW PR 4704 diff](https://github.com/OpenTabletDriver/OpenTabletDriver/pull/4704/files)
(`e035a64`, merged 2026-03-30) specifies the same numeric identifiers with 14/33-byte lengths.
Both specify the same offset-pressure parser and 40640 × 25400 coordinate maximum. These are
software configuration facts, not proof of different silicon; issue 4357 reports that a wired
IT850B matches the earlier configuration and that support problems persisted after the MW release.

The FCC exhibit listing gives document 5493017 as a three-page IT1060B photo PDF and identifies a
separate difference-description exhibit 5493022. Attempts to open the FCC attachment and an alternate
PDF endpoint returned inaccessible errors in the web tool. The listing alone was accessible, so no
photo marking, board revision, or contents of the difference letter are claimed here. The filing's
reported PDF hash on the listing has not been independently verified.

## XQ-02: firmware read-path evidence

[NiceAesth's documentation](https://github.com/NiceAesth/xppen-tools-builds) describes tools for
some XP-Pen/UGEE devices and names Ugee 901/902/903 and GD32 as possible compatibility leads; it
explicitly notes G640 Rev A is unsupported. The [firmware archive](https://github.com/NiceAesth/xppen-dumps)
warns against cross-model or cross-revision flashing. These are related-device sources, not proof
of IT850B compatibility. We did not obtain or run the tools or binaries. There is no demonstrated
complete non-vendor read path, backup or recovery procedure for XHW-01 in the material reviewed;
whether a read would require a state-changing step remains unresolved. This does not establish that
no such path exists.

Related literature: [xCuri0's IC901/UG901 firmware tool](https://github.com/xCuri0/ic901_firmware_tool)
describes modifying some IC901/UG901 firmware, cautions that products have revisions, and reports
that per-device calibration can matter. Its rate claims are author claims, not measurements of our
device; XHW-01 has not been shown to use those chips. The [Gaomon S620 project](https://github.com/arin2115/gaomon-s620-cfw)
describes a different tablet, claims up to 1000 reports/s, and lists loss of pressure gradation,
tilt and pen side buttons. Neither claimed report rate establishes independent sensor samples or
compatibility with IT850B. No project tools or firmware were fetched or executed.

## Descriptor provenance incident

On 2026-12-06 `Test-Path artifacts/captures/xppen-deco-mw-28bd-0936-descriptors.json` returned
false. The original [manifest](../../../artifacts/manifests/XA-376a67bc9faf-deco-mw-usb-hid-descriptors.md)
still records `absent: false`, SHA-256 `376a67bc9faf68e54601eee9168daae721ae26f7e2ea044c56eb33a0dbff3df9`,
and 20126 bytes. It has been preserved unchanged. The historical assertions cannot be rehashed or
reproduced without the exact capture. Absence cause and deletion time are unknown; a replacement
capture would not be the original evidence. The generated NOW count of zero absent is inconsistent
with this path check and must not be used to claim the descriptor is present.

## Open questions

XQ-01 and XQ-02 remain open. Establishing exact-unit silicon requires independently identifiable
evidence tied to XHW-01's board revision; current related-family exhibits are leads only. A complete
read path needs evidence of compatible hardware, bootloader, access conditions and backup coverage;
the present documentation does not establish these. Neither question grants permission for device
contact, intake, modification, or release.
