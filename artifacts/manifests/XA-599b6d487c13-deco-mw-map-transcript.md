---
id: XA-599b6d487c13
kind: artifact
title: "XD-07 transcript — bootloader regions, refused 256 KiB map, second dump, read comparison"
scope: [firmware-acquisition, artifact]
lifecycle: verified
reviewed: 2026-12-06
sha256: "599b6d487c13e2673c1336e662f5620b683e1e8a7455ef8231b443665537ede1"
size: 4075
blob: artifacts/captures/deco-mw-map-2026-12-06T05-01-35-939Z.json
absent: false
acquired: 2026-12-06
source: "scripts/acq/mapFirmware.ts under XD-07, second acquisition cycle on XHW-01"
provenance: "Bun 1.4.0 script driving xppen-tools.exe (SHA-256 dd00dca61538ec6e0742210bd04a202906d37b77613a85c05e066dcc7b35fac7). The script threw a ReferenceError after the second dump and exited before writing its own capture; this file was rebuilt by hand from the console output and is marked reconstructed: true."
device: XHW-01
evidence:
  - "static: SHA-256 599b6d487c13e2673c1336e662f5620b683e1e8a7455ef8231b443665537ede1 (4075 bytes)"
  - "device: XD-07 cycle on 2026-12-06; second dump exit 3 with verification failed; runtime self-restored"
---

# XA-599b6d487c13 — XD-07 transcript

Record of the second acquisition cycle. Marked `reconstructed: true` because the driver script
crashed on a scoping bug while copying the second dump to `artifacts/` and never wrote its own
capture. Every line in it was copied by hand from the run's console output; nothing was regenerated
or inferred.

## What the cycle established

| Step | Result |
| --- | --- |
| transition `MI_00 0xC8` | `false`, err `31` — same signature as the first and third transitions |
| bootloader | `28BD:FFF1`, 2 interfaces |
| `info --pid FFF1` | **`Boot region: 0x08000000..0x080037FF`**, **`Application region: 0x08003800..0x0801FFFF`**, `Application SP: 0x200046C0 (valid)`, `Application reset: 0x08003985 (valid)` |
| `map 0x08000000 0x40000 0x1000` | **exit 1** — `Memory range is outside the known mapped regions. Use --unsafe-memory` |
| `read 0x08020000 0x20000` | **exit 1**, no bytes — the 256 KiB range does not exist |
| second `dump` | 131072 B read; `Local CRC16/XMODEM: 0x50E5` vs `Device range CRC: 0x0000` — verification failed again |
| `exit-dfu` | never reached (script threw); device self-exited to runtime unaided |

## Why the failures are answers

- **`map` refusing is the finding.** `--unsafe-memory` is forbidden by `XD-07`, so the refusal stands.
  The device's own mapped-region list is 128 KiB; there is no second 128 KiB bank holding the
  application. The 256 KiB hypothesis is closed.
- **The range CRC fails identically on both cycles** (`0x0000`), which confirms it is a non-functional
  verifier on this bootloader rather than a symptom of bad bytes.
- **The self-exit happened a third time**, again without `exit-dfu`.

## Comparison captured

The second read's bytes are preserved as `XA-f6e8eb565043`. Boot region and application region differ
by **0 bytes** from `XA-e9f12ebab458`; the 128 differing bytes are all inside the settings block at
`0x01C1DE..0x01C27F`.
