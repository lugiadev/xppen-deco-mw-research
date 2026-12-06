---
id: XA-f6e8eb565043
kind: artifact
title: "Deco MW main-flash image, independent second read — agrees with XA-e9f12ebab458 on 100% of boot and application bytes"
scope: [firmware, artifact, firmware-acquisition]
lifecycle: verified
reviewed: 2026-12-06
sha256: "f6e8eb5650433c5fb9589d985b1989c0181dbd65c37b0250d865e3aaaaf4c850"
size: 131072
blob: artifacts/blobs/deco-mw/ic902-main-f6e8eb565043.bin
absent: false
acquired: 2026-12-06
source: "xppen-tools dump .scratch/fwacq/xd07-.../main-a --pid FFF1, second independent read under XD-07"
provenance: "scripts/acq/mapFirmware.ts (Bun 1.4.0) — XD-07 gate, transition on MI_00, bootloader 28BD:FFF1, map, above-main read attempt, second dump. Console transcript reconstructed in artifacts/captures/deco-mw-map-2026-12-06T05-01-35-939Z.json (script threw while copying the file and exited before writing its own capture)."
device: XHW-01
evidence:
  - "static: SHA-256 f6e8eb5650433c5fb9589d985b1989c0181dbd65c37b0250d865e3aaaaf4c850 (131072 bytes)"
  - "static: byte comparison against XA-e9f12ebab458 — 128/131072 differ (0.10%), all inside the settings block 0x01C1DE..0x01C27F"
  - "static: boot region 0x000000..0x003800 and application region 0x003800..0x00B000 differ by 0 bytes"
---

# XA-f6e8eb565043 — second read

Independent second dump of the same 128 KiB, taken through a separate DFU cycle. Its purpose was to
supply the verification that the device's own range CRC refused to give.

## Comparison with the first read

| Region | Bytes | Differences |
| --- | --- | --- |
| boot `0x000000..0x003800` | 14336 | **0** |
| application `0x003800..0x00B000` | 30720 | **0** |
| settings `0x01C1DE..0x01C27F` | 162 | 128 |
| whole image | 131072 | 128 (0.10%) |

First differing byte: `0x01C1DE`.

The 128 differences fall in a single contiguous settings block and nowhere else. That block is
device state the firmware rewrites as it runs — this unit was live between the two reads. **Every
byte of firmware code, boot and application, is identical across two independent CRC-oracle
recoveries.** That is the verification the range CRC could not provide.

Note that the two dumps have *different* whole-file CRC16 values (`0x86FF` vs `0x50E5`) precisely
because of those 128 settings bytes. A whole-file CRC is the wrong verifier for this device; a
region-wise comparison is the right one.

## Structural confirmation of the application

The two reads plus the bootloader's own report agree exactly:

| Source | Boot region | Application entry |
| --- | --- | --- |
| `info --pid FFF1` | `0x08000000..0x080037FF` | `SP 0x200046C0`, reset `0x08003985` |
| vector-table scan of the image | first 14 KiB, dense | offset `0x3800`: `SP=0x200046C0`, `Reset=0x08003985` |
| string/identity scan | `ArteryTek`, `Custom HID` at `0x16B4..0x16D0` | `Deco MW` at `0x9D30`, VID/PID `28BD:0936` at `0x9D40`, `RTX V5.5.3` at `0xA804` |

Three independent derivations, one answer: the bootloader is 14 KiB and **the application runs from
`0x08003800`**, inside the image that `XA-e9f12ebab458` already captured.

## Why the version string is absent as text

`UG904_BPH0813B-A(AT32F415)1K` and `20250725(230227)` appear in **neither** image, in ASCII or
UTF-16, at either alignment. That is not evidence of a bad read. The application does not store USB
string descriptors as contiguous literals — it builds them from inline instruction immediates. At
`0x8AF0` the serial `0000000000` and the product string are interleaved with the GET_DESCRIPTOR
setup packets that select them (`80 06 03 01`, `80 06 02`), which is exactly what a hand-written
descriptor builder looks like. The version string is assembled the same way.

## Trust grade

**`verified`** for boot and application code, on the strength of two agreeing independent reads.
`unverified` for the settings block, which changed between reads by design.

## Not established

- Whether the settings block's 128-byte delta is user settings, counters, or calibration.
- Byte-level correctness of any region outside `0x000000..0x00B000` and `0x01C000..0x01C280`.
- Read-out protection state.
