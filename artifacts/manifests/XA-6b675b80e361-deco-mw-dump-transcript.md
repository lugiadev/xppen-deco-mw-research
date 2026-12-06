---
id: XA-6b675b80e361
kind: artifact
title: "Deco MW XD-06 dump transcript — transition, bootloader info, dump stdout/stderr, exit-dfu"
scope: [firmware-acquisition, recovery, artifact]
lifecycle: verified
reviewed: 2026-12-06
sha256: "6b675b80e361a0670889606033cd60839bd18fca40f1b0ccacb8c661cb02053c"
size: 137982
blob: artifacts/captures/deco-mw-dump-2026-12-06T04-38-26-906Z.json
absent: false
acquired: 2026-12-06
source: "scripts/acq/dumpFirmware.ts under XD-06, one acquisition cycle on XHW-01"
provenance: "Bun 1.4.0 script driving xppen-tools.exe (SHA-256 dd00dca61538ec6e0742210bd04a202906d37b77613a85c05e066dcc7b35fac7) — transition, bootloader enumeration, info --pid FFF1, dump, exit-dfu, runtime confirm"
device: XHW-01
evidence:
  - "static: SHA-256 6b675b80e361a0670889606033cd60839bd18fca40f1b0ccacb8c661cb02053c (137982 bytes)"
  - "device: XD-06 acquisition cycle on 2026-12-06; dump exit 3, verification failed, runtime restored"
---

# XA-6b675b80e361 — XD-06 dump transcript

Full command-by-command record of the one acquisition cycle `XD-06` authorized, including the
~8m40s progress stream from the vendor tool. Kept because the *failure* is the result: the dump
completed all 131072 bytes and then failed verification.

Deliverable bytes: `XA-e9f12ebab458`. This file is the audit trail for how they were obtained.

## Outcome summary

| Step | Exit | Result |
| --- | --- | --- |
| transition | — | `HidD_GetIndexedString(MI_00, 0xC8)` → `false`, err `31` |
| bootloader | — | `28BD:FFF1` enumerated |
| `info --pid FFF1` | 0 | flash 128 KiB `0x08000000..0x0801FFFF`, status/state `1/0` |
| `dump` | **3** | 131072/131072 read; `Local CRC16/XMODEM 0x86FF` vs `Device range CRC 0x0000` → **verification failed** |
| `exit-dfu` | 1 | `[ERROR] Bootloader runtime identity is invalid` |
| runtime confirm | — | 5 interfaces, firmware string unchanged |

## Why the cycle stopped here

`XD-06` instructed the run to stop on an unexpected outcome. The dump did complete and did produce
bytes, but the tool's own verification rejected them and `exit-dfu` refused. Two things were then
unknown — whether the bytes are trustworthy, and whether the exit path works — and both are outside
what a further command could safely assume. Nothing further was sent to the device.

The tablet recovered on its own. No erase, program, write, finalize, update, flash or patch command
was issued at any point in this cycle.
