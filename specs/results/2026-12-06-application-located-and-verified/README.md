---
id: XPD-RES-2026-12-06-application-located-and-verified
kind: research
title: "The application was in the image: 0x08003800, and two independent reads agree on every code byte"
scope: [firmware-acquisition, firmware, artifact]
lifecycle: active
reviewed: 2026-12-06
date: 2026-12-06
baseline: XA-e9f12ebab458
evidence:
  - "device: artifacts/manifests/XA-f6e8eb565043-deco-mw-main-flash-second.md"
  - "device: artifacts/manifests/XA-e9f12ebab458-deco-mw-main-flash.md"
  - "device: artifacts/manifests/XA-599b6d487c13-deco-mw-map-transcript.md"
---

# The application was in the image

`XD-07` closed three questions and reopened one of my own conclusions. The conclusion that broke was
mine, and it broke for an instructive reason.

## 1. The application is at `0x08003800`

Three independent derivations agree:

| Source | Evidence |
| --- | --- |
| bootloader self-report | `Boot region: 0x08000000 .. 0x080037FF`; `Application region: 0x08003800 .. 0x0801FFFF`; `Application SP: 0x200046C0 (valid)`; `Application reset: 0x08003985 (valid)` |
| vector-table scan of the image | offset `0x3800`: `SP=0x200046C0`, `Reset=0x08003985` — exact match |
| identity scan of the image | `Deco MW` at `0x9D30`, VID/PID `28BD:0936` at `0x9D40`, `RTX V5.5.3` at `0xA804` |

So `XA-e9f12ebab458` **already contained the whole firmware**: a 14 KiB bootloader at
`0x08000000`, the application from `0x08003800`, and a settings block near `0x01C000`.

### The mistake that hid it

The previous dossier concluded "this is the bootloader, not the application" because
`UG904`, `BPH0813B`, `AT32F415`, `Hanvon Ugee` and `Deco MW` did not appear as text. `Deco MW` *does*
appear (`0x9D30`) — my first scan required runs of ≥6 printable characters and the string sits inside
a literal pool interrupted by opcode bytes, so it surfaced only in a second pass with a looser
window. And the version string is genuinely absent because the application **builds its USB string
descriptors from inline instruction immediates**: at `0x8AF0` the serial `0000000000` and the product
string are interleaved with the GET_DESCRIPTOR setup packets (`80 06 03 01`, `80 06 02`) that select
them.

**Absence of a string is not absence of a firmware.** The lesson is recorded because the next agent
will be tempted by the same shortcut.

## 2. The 256 KiB hypothesis is closed

```
map 0x08000000 0x40000 0x1000
  -> [ERROR] Memory range is outside the known mapped regions. Use --unsafe-memory
read 0x08020000 0x20000
  -> no bytes
```

`--unsafe-memory` is forbidden by `XD-07`, so the refusal stands as the answer: the device's mapped
region is 128 KiB, full stop. There is no second bank holding the application.

## 3. Independent verification: the code is identical across two reads

| Region | Bytes | Differences |
| --- | --- | --- |
| boot `0x000000..0x003800` | 14336 | **0** |
| application `0x003800..0x00B000` | 30720 | **0** |
| settings `0x01C1DE..0x01C27F` | 162 | 128 |
| whole image | 131072 | 128 (0.10%) |

Two separate DFU cycles, two CRC-oracle recoveries, 45056 bytes of code, **zero disagreements**.
The only deltas are a contiguous settings block the firmware rewrites while running.

**This is the verification the device's range CRC could not give.** That CRC returned `0x0000` on
both cycles — a non-functional verifier on this bootloader, not a corruption signal. Note also that
whole-file CRCs differ between the two reads (`0x86FF` vs `0x50E5`) *because* of the settings block:
a whole-image checksum is the wrong instrument here, and a region-wise comparison is the right one.

## What we now hold

- **A complete, twice-read image of this unit's 128 KiB flash**, `XA-e9f12ebab458` (lifecycle
  `verified`) and `XA-f6e8eb565043` (independent confirming read).
- Bootloader: 14 KiB at `0x08000000`, Artery USB-HID derived, build record `1.15.20251111181243`.
- Application: entry `0x08003800`, `SP 0x200046C0`, `Reset 0x08003985`, VID/PID `28BD:0936`,
  `Deco MW`, Keil RTX5 `V5.5.3`.
- Settings block at `0x01C000..`, ~162 bytes, changes at runtime.

This is the prerequisite the project has been blocked on: a byte-level baseline for
`UG904_BPH0813B-A(AT32F415)1K (20250725(230227))`, and a recovery image that is now verifiable.

## Problems in the acquisition instrument

- **The range-CRC verifier does not work** on this bootloader. Both cycles: `0x0000`.
- **`exit-dfu` has never succeeded** (`[ERROR] Bootloader runtime identity is invalid`, exit 1). The
  bootloader self-exited unaided three times out of three, roughly 8–10 minutes after entry. Physical
  replug remains the only proven recovery. **Never plan a write that depends on `exit-dfu`.**
- **`map` and `read` refuse anything past `0x0801FFFF`** without `--unsafe-memory`.
- `scripts/acq/mapFirmware.ts` threw a `ReferenceError` after the second dump, before its own capture
  was written. Fixed. The dump file itself was already on disk and is preserved.

## Not established

- Whether the 128 settings bytes are user config, counters, or calibration.
- Read-out protection state.
- Byte-level correctness outside `0x000000..0x00B000` and `0x01C000..0x01C280` — the two reads agree
  there too, but both skipped those spans as all-`0xFF`.

## What this does not grant

Nothing. `XD-07`'s cycle is spent. Any write, flash or patch remains outside every grant.
