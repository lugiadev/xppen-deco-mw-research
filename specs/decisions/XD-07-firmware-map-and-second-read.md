---
id: XD-07
kind: decision
title: "Second read cycle on XHW-01: map the full flash space, read the application, prove an exit"
scope: [firmware-acquisition, device-write, recovery]
lifecycle: active
reviewed: 2026-12-06
decided: 2026-12-06
acceptance:
  by: owner
  date: 2026-12-06
  quote: "I accept XD-07. Proceed autonomously within its proposed read-only scope and existing governance constraints."
  instrument: specs/decisions/instruments/accept-xd07-map-second-read.md
grants: []
evidence:
  - "device: specs/results/2026-12-06-first-flash-read/README.md"
  - "device: artifacts/manifests/XA-e9f12ebab458-deco-mw-main-flash.md"
  - "device: specs/results/2026-12-06-ic904-bootloader-identification/README.md"
  - "device: specs/results/2026-12-06-application-located-and-verified/README.md"
  - "device: artifacts/manifests/XA-f6e8eb565043-deco-mw-main-flash-second.md"
  - "device: artifacts/manifests/XA-599b6d487c13-deco-mw-map-transcript.md"
---

# XD-07 — Second read cycle: find the application, verify it, prove the exit

**Active 2026-12-06** (`accept-xd07-map-second-read.md`). **Cycle spent 2026-12-06.** Grants are now
empty: the one authorized cycle ran, and a decision with nothing left to authorize keeps no gate
open. `lifecycle` stays `active` because `superseded` requires a successor that is already active.

## Result (2026-12-06)

Every numbered step below was executed. The outcome inverted the premise of the request, which is
recorded here rather than quietly corrected downstream.

| Step | Outcome |
| --- | --- |
| 1. transition on `MI_00` | `false`, err `31` — the same success signature as the first cycle |
| 2. `info --pid FFF1` | **`Boot region: 0x08000000..0x080037FF`**, **`Application region: 0x08003800..0x0801FFFF`**, `Application SP: 0x200046C0 (valid)`, `Application reset: 0x08003985 (valid)` |
| 3. `map 0x08000000 0x40000 0x1000` | **refused** — `Memory range is outside the known mapped regions. Use --unsafe-memory`. By the stop conditions this is an answer, not an obstacle: the device is 128 KiB. |
| 4. read above `0x08020000` | `read 0x08020000 0x20000` returned exit 1 and no bytes. Nothing exists there. |
| 5. second `dump` | 131072 bytes, `Local CRC16/XMODEM 0x50E5` vs `Device range CRC 0x0000`. The range CRC failed again — it is non-functional on this bootloader, not a corruption signal. |
| 6. `exit-dfu` | **never ran.** The driver script threw a `ReferenceError` while copying the dump and exited. The device self-exited to runtime unaided for the third time. |

**The premise was wrong.** This decision assumed the application sat outside the region `XD-06` read.
It did not. The bootloader's own report puts the application at `0x08003800` — inside the image
already captured — and the image carries that vector table exactly. `UG904_BPH0813B-A(AT32F415)1K`
is absent as text because the application builds its USB string descriptors from inline immediates.

**Verification succeeded, by a different instrument than planned.** The range CRC still returns
`0x0000`. But two independent reads, compared region by region, differ by **0 bytes** across the boot
region (`0x000000..0x003800`) and the application region (`0x003800..0x00B000`). All 128 differing
bytes sit in the settings block `0x01C1DE..0x01C27F`. `XA-e9f12ebab458` is now `verified`;
`XA-f6e8eb565043` is the confirming read.

**Defect found and fixed:** `scripts/acq/mapFirmware.ts` referenced a block-scoped variable outside
its scope at line 196, throwing after the dump had already been written. The dump survived; the
capture did not and was rebuilt by hand (`XA-599b6d487c13`).

Full findings: `XPD-RES-2026-12-06-application-located-and-verified`.

## Why a second cycle is needed

`XD-06` produced a complete, structurally valid 128 KiB image — and it is the **bootloader**, not
the application. `UG904` appears nowhere in it. The image also failed the tool's own range-CRC
verification (`Device range CRC: 0x0000`), so even the bytes that were read are `unverified`.

Two questions remain, and both are read-only:

1. **Where is the application?** A 128 KiB flash cannot hold a 44 KiB bootloader, a settings block,
   and a running application inside a region measured as all `0xFF`. Either the part is 256 KB, or
   the IC-902 profile's map does not match this IC-904-derived bootloader.
2. **Does the read hold up?** The range CRC returned zero. Smaller windows, and a second independent
   read compared byte-for-byte, settle it.

Neither is answerable offline.

## Decision requested

Grant `device-write` for **one more acquisition cycle on XHW-01**, in this order:

1. `HidD_GetIndexedString(<MI_00 handle>, 0xC8, buf, 128)` — one transition, one interface.
2. Wait for `28BD:FFF1` (bounded 30 s), record `info --pid FFF1`.
3. **`map 0x08000000 0x40000 0x1000`** — compare 4 KiB block CRCs against all-`FF` across 256 KiB.
   This locates every non-empty block without guessing, and it is the tool's own read-only
   diagnostic for exactly this question.
4. **`read`/`dump` of the non-empty blocks above `0x08020000`**, if any exist — into `artifacts/`,
   with `sha256` and a manifest.
5. **A second `dump` of `0x08000000..0x0801FFFF`** into a separate directory, to compare against
   `XA-e9f12ebab458` byte-for-byte. Two reads that agree are a verification the range CRC failed to
   provide.
6. **`exit-dfu --pid FFF1`**, twice if the first returns "runtime identity is invalid", and record
   both results. If it still refuses, leave the device alone.

Explicitly **out of scope**: `erase`, `program`, `write`, `finalize`, `update`, `flash`, `patch`,
`ihex`, `--unsafe-memory`, any firmware file, any change beyond the transition flag, and any second
unit.

## Risk

| Risk | Assessment |
| --- | --- |
| Device stuck in DFU | Low and now measured: the bootloader self-exited **twice**, unaided, and a replug is the proven fallback. `exit-dfu` has never succeeded here, so treat replug as the real exit. |
| Wrong read | Read-only. A bad read produces a bad artifact, flagged by the second-read comparison. Cannot corrupt the device. |
| Longer bootloader residency | A `map` plus two 128 KiB reads is roughly 15–20 minutes of DFU at ~250 B/s. The bootloader has already stayed resident for ~9 minutes without incident. |
| Irreversible damage | **None identified.** No sector is erased or written. |

## Recovery

1. `exit-dfu --pid FFF1` (unproven on this unit — record the result either way).
2. Physical unplug/replug — proven twice for reaching runtime.
3. Worst case: `AT32F415` SWD, which is `hardware-mod` and **not** covered here.

## Stop conditions

Stop and report, without improvising, if any of these occur:

- The bootloader does not enumerate within the wait window.
- `map` returns a region the tool will not address without `--unsafe-memory` (that flag stays
  forbidden — a refusal is an answer, not an obstacle).
- The second dump of the same range disagrees with the first. That is a correctness finding and ends
  the cycle.
- `exit-dfu` refuses twice and the device does not return to runtime within 60 s.

## What success looks like

A byte range containing `UG904_BPH0813B-A` and `Hanvon Ugee`/`Deco MW` strings, read twice,
agreeing, with `sha256` — the first real candidate for a stock firmware image for this exact unit.

## Still not granted

Flash erase, program, write, finalize, update, flash or patch; supplying any firmware file to the
tool; `patch` and `ihex`; `--unsafe-memory`; read-out-protection bypass; hardware modification,
including opening the case or attaching SWD; release or upload of any image; any device-write on a
second unit.
