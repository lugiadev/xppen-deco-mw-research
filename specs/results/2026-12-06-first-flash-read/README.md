---
id: XPD-RES-2026-12-06-first-flash-read
kind: research
title: "First flash read of XHW-01: 128 KiB obtained, verification failed, the application is not in it"
scope: [firmware-acquisition, firmware, artifact]
lifecycle: active
reviewed: 2026-12-06
date: 2026-12-06
baseline: XA-e9f12ebab458
evidence:
  - "device: artifacts/manifests/XA-e9f12ebab458-deco-mw-main-flash.md"
  - "device: artifacts/manifests/XA-6b675b80e361-deco-mw-dump-transcript.md"
  - "device: specs/results/2026-12-06-ic904-bootloader-identification/README.md"
---

# First flash read

`XD-06` bought one acquisition cycle. It read **131072 bytes from `0x08000000`**, the tool rejected
its own output on verification, and the bytes turned out **not to be the runtime application**. All
three statements matter and none of them cancels the others.

## What was obtained

`XA-e9f12ebab458`, 131072 bytes, sha256 `e9f12ebab458…2711cd`, read through bootloader `28BD:FFF1`
at ~250 B/s over ~8m40s using READ_CRC bisection.

Layout, measured from the bytes:

| Range | Content |
| --- | --- |
| `0x000000..0x0000AFFF` | ≈ 43 KiB of code, ~98% dense |
| `0x0000B000..0x01BFFF` | all `0xFF` |
| `0x01C000..0x01C1DF` | a settings/config record |
| `0x01C1E0..0x01FFFF` | all `0xFF` |

Structural markers: a valid Cortex-M vector table at offset 0 (`SP=0x20001E20`, `Reset=0x08000185`,
`NMI`/`HardFault`/`MemManage`/`BusFault`/`UsageFault` all landing in the code span), and the strings
`ArteryTek`, `Custom HID`, `HID Config`, `HID Interface` — Artery's own USB device-library identity.

The `0x01C000` record contains the ASCII version `1.15.20251111181243` (build **2025-11-11**) and a
repeating pattern of what looks like shortcut-key bindings (`0x63 'c'`, `0x64 'd'`, `0x6a 'j'`,
`0x6b 'k'`, `0x09` Tab, `0x08` Backspace, `0x0a`/`0x0d` Enter, records of 16 bytes).

## The three findings

### 1. The read completed and the bytes are self-consistent

- File size equals the bootloader's own flash report, exactly: `131072`.
- CRC16/XMODEM recomputed independently over the file = `0x86FF`, **identical** to the tool's
  `Local CRC16/XMODEM` line. The file is bit-for-bit what the tool read; nothing was lost in transit.
- The image is structurally coherent: valid vectors, monotonic exception handlers, clean code/`0xFF`
  boundary, readable settings record.

### 2. The tool's verification failed, and the failure is in the instrument

`Local CRC16/XMODEM: 0x86FF` vs `Device range CRC: 0x0000`.

The device answered a whole-range CRC over 128 KiB with **zero**. That is the signature of an
out-of-range or unsupported single-shot range query on this bootloader, not of corrupt bytes. A
bisection that had gone wrong would not produce a valid vector table, three Artery strings and a
parsable settings record.

**Consequence:** the image cannot be called a verified backup. It is `unverified` and must not be
used as a recovery image. The *method* needs a different verifier — smaller CRC windows, or a second
independent read compared byte-for-byte.

### 3. This is not the application

`UG904`, `BPH0813B`, `AT32F415`, `Hanvon Ugee`, `Deco MW` appear **nowhere** in the image, in ASCII
or UTF-16. The version record says `1.15.20251111181243`; the runtime reports `20250725(230227)`.

So `0x08000000` holds **an Artery-based bootloader built 2025-11-11**, and the firmware that
identifies itself as `UG904_BPH0813B-A(AT32F415)1K` is not inside the 128 KiB window that was read.

## The contradiction this creates

A 128 KiB flash cannot simultaneously hold this 44 KiB image, this settings block, and the running
application in a region reported as all `0xFF`. Two explanations survive:

- **The part is a 256 KB `AT32F415`** and the application lives at `0x08020000` or above, outside the
  range this bootloader profile reports as "main". The bootloader's `Flash: 128 KiB` is then its
  **update window**, not the silicon's capacity.
- **The bootloader profile's map does not match this device.** `xppen-tools` was written for IC
  901/902/903; this is an IC-904-derived bootloader speaking to an IC-902 profile. The map it used is
  the profile's assumption.

Both are settled the same way: ask the device which blocks are non-empty, across a wider address
range, with the tool's own `map` command — "Compare block CRCs with all-FF data".

## Recovery observed again

`exit-dfu --pid FFF1` returned `[ERROR] Bootloader runtime identity is invalid` (exit 1). The tablet
returned to runtime anyway, and `info --runtime-pid 0936` afterwards returned the **identical**
firmware string. The device was not written to at any point in this cycle.

Two independent observations now show the bootloader self-exits. Still not a guaranteed property —
`exit-dfu` has never succeeded on this unit, so the documented exit path is **unproven**, and a
physical replug remains the only proven recovery.

## Not established

- Where `UG904_BPH0813B-A(AT32F415)1K` lives.
- `AT32F415` flash capacity as built.
- Whether `exit-dfu` works at all on this bootloader.
- Byte-level correctness of the 44 KiB region.
- Read-out protection state.

## What this does not grant

Nothing. `XD-06`'s cycle is spent. Further device reads need `XD-07`.
