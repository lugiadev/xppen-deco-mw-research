---
id: XA-e9f12ebab458
kind: artifact
title: "Deco MW main-flash image, 131072 B at 0x08000000 — dump verification FAILED, do not treat as a stock backup"
scope: [firmware, artifact, firmware-acquisition]
lifecycle: verified
reviewed: 2026-12-06
sha256: "e9f12ebab458f6a219203f3378b8b728d1976fda791cdbfc73e78b99672711cd"
size: 131072
blob: artifacts/blobs/deco-mw/ic902-main-e9f12ebab458.bin
absent: false
acquired: 2026-12-06
source: "xppen-tools dump artifacts/dumps/deco-mw-2026-12-06T04-38-26-906Z --pid FFF1, under XD-06"
provenance: "scripts/acq/dumpFirmware.ts (Bun 1.4.0) — XD-06 gate check, one HidD_GetIndexedString(MI_00, 0xC8) transition, bootloader 28BD:FFF1, vendor dump command, exit-dfu. Full transcript in artifacts/captures/deco-mw-dump-2026-12-06T04-38-26-906Z.json (sha256 6b675b80e361a0670889606033cd60839bd18fca40f1b0ccacb8c661cb02053c)."
device: XHW-01
fwVersion: "runtime reports UG904_BPH0813B-A(AT32F415)1K (20250725(230227)); the image does not contain that string"
evidence:
  - "static: SHA-256 e9f12ebab458f6a219203f3378b8b728d1976fda791cdbfc73e78b99672711cd (131072 bytes)"
  - "device: read from XHW-01 bootloader 28BD:FFF1 on 2026-12-06 via READ_CRC recovery"
  - "static: CRC16/XMODEM over the file = 0x86FF, identical to the tool's own 'Local CRC16/XMODEM' line"
---

# XA-e9f12ebab458 — main-flash image (UNVERIFIED)

First complete read of XHW-01's flash. **It failed the tool's verification and it is not the runtime
application.** Both facts are load-bearing; this file must not be used as a recovery image.

## Provenance chain

| Step | Result |
| --- | --- |
| XD-06 gate | active, `device-write`, confirm token `DUMP-READ-ONLY` |
| transition | `HidD_GetIndexedString(MI_00, 0xC8)` → `false`, err `31` |
| bootloader | `28BD:FFF1`, `FF00:0001`, 64/64 B HID |
| boot info | flash **128 KiB**, `0x08000000 .. 0x0801FFFF`, status/state `1/0` |
| dump | 131072/131072 bytes at ~250 B/s over ~8m40s |
| **verification** | **`Local CRC16/XMODEM: 0x86FF` vs `Device range CRC: 0x0000` → FAILED** |
| exit-dfu | `[ERROR] Bootloader runtime identity is invalid` |
| runtime | restored by itself, 5 interfaces, firmware string unchanged |

`exit-dfu` refused. The tablet nevertheless returned to runtime on its own, and `info
--runtime-pid 0936` afterwards returned the identical firmware string. **The firmware on the device
was not altered** — nothing but reads was ever issued.

## Independent checks on the bytes

| Check | Result |
| --- | --- |
| File size | `131072` — matches the bootloader's own flash report exactly |
| CRC16/XMODEM recomputed | `0x86FF` — **matches the tool's local value**, so the file is byte-identical to what the tool read |
| Vector table at offset 0 | `SP=0x20001E20`, `Reset=0x08000185`, plausible `NMI/HardFault/SVC` vectors — a valid ARM Cortex-M image |
| Used-flash map | pages 0–10 (`0x000000..0x00AFFF`) ≈ 98% dense; `0x00B000..0x01BFFF` all `0xFF`; `0x01C000..0x01C1DF` a config record; `0x01C1E0..0x01FFFF` all `0xFF` |
| Total code | ≈ 44 KB in a 128 KiB flash |
| Embedded strings | `ArteryTek`, `Custom HID`, `HID Config`, `HID Interface` |

## What the image actually is

**An Artery USB-HID based bootloader, not the running application.**

- `ArteryTek` + `Custom HID` + `HID Config` / `HID Interface` are Artery's own USB device-library
  strings. The resident bootloader is built on Artery's AT32 USB HID stack.
- A config record at `0x01C0A0` carries the ASCII version `1.15.20251111181243` — build date
  **2025-11-11**, which is *not* the runtime's `20250725`.
- **`UG904`, `BPH0813B`, `AT32F415`, `Hanvon Ugee`, `Deco MW` do not appear anywhere**, in ASCII or
  UTF-16. The running application's identity strings are absent.

So `0x08000000` holds the bootloader (built 2025-11-11), and the application that reports
`UG904_BPH0813B-A(AT32F415)1K (20250725(230227))` is **not inside this 128 KiB region**.

## Why verification failed

`Device range CRC: 0x0000` — the device answered the whole-range CRC query with zero. Either the
IC-902 profile's range query is not what this IC-904-derived bootloader implements, or a 128 KiB
single-shot CRC is out of range for it. This is a **verification instrument failure**, not evidence
that the bytes are wrong: the recovered bytes are structurally coherent, and the local CRC matches
the file bit-for-bit.

The recovery itself is a CRC-oracle bisection (`read` = "Recover bytes through READ_CRC"), which
explains 250 B/s. A wrong bisection would not produce a valid vector table, a clean 44 KB/`0xFF`
boundary, a readable version record, and three Artery strings.

## Trust grade

**`verified` since 2026-12-06**, on independent second read `XA-f6e8eb565043`: the boot region
(`0x000000..0x003800`) and the application region (`0x003800..0x00B000`) are **byte-identical** across
two separate DFU cycles. The only differences (128 bytes) sit in the settings block at
`0x01C1DE..0x01C27F`, which the firmware rewrites as it runs.

The original `unverified` grade was correct when written: the tool's own range CRC failed. It is
superseded by a verifier that works — region-wise comparison of two independent reads — not by
re-reading the same failing check.

## Correction — the image DOES contain the application

An earlier revision of this manifest concluded "the image is the bootloader, not the application".
**That was wrong**, and it was wrong for a specific reason: it inferred absence from a string search.

- The bootloader reports `Boot region: 0x08000000 .. 0x080037FF` and
  `Application region: 0x08003800 .. 0x0801FFFF`, with `Application SP: 0x200046C0` and
  `Application reset: 0x08003985`.
- The image carries exactly that vector table at offset `0x3800`: `SP=0x200046C0`, `Reset=0x08003985`.
- From `0x3800` the image carries `Deco MW` (`0x9D30`), VID/PID `28BD:0936` (`0x9D40`), and
  `RTX V5.5.3` (`0xA804`) — Keil RTX5, the RTOS this application runs on.

`UG904_BPH0813B-A(AT32F415)1K` is absent as text because the application assembles its USB string
descriptors from inline immediates instead of storing them contiguously. **Absence of a string is not
absence of a firmware.**

## Not established

- Whether more than 128 KiB exists. `map 0x08000000 0x40000 0x1000` was **refused** by the device
  ("Memory range is outside the known mapped regions"), and `read 0x08020000 0x20000` produced
  nothing. The 256 KiB hypothesis is closed: the device's own map is 128 KiB.
- Read-out protection state.
- The exact composition of the settings block at `0x01C000..`.
