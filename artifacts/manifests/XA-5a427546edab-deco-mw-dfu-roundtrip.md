---
id: XA-5a427546edab
kind: artifact
title: "XP-Pen Deco MW (0x28BD:0x0936) — one authorized DFU round-trip, no transition observed"
scope: [firmware-acquisition, recovery, usb, hid]
lifecycle: verified
reviewed: 2026-12-06
sha256: "5a427546edab2f722f085508c47a118b7b53a8b00455ea3195656e09624dd308"
size: 3399
blob: artifacts/captures/deco-mw-dfu-roundtrip-2026-12-06T04-00-03-256Z.json
absent: false
acquired: 2026-12-06
source: "xppen-tools.exe dfu --runtime-pid 0936 against live device 0x28BD:0x0936, under XD-05"
provenance: "scripts/acq/probeDfu.ts (Bun 1.4.0) — gate check on XD-05 lifecycle plus --confirm=ONE-DFU-ROUNDTRIP, then the vendor tool's own documented dfu command, then a bounded bootloader-enumeration wait"
device: XHW-01
fwVersion: "UG904_BPH0813B-A(AT32F415)1K (20250725(230227))"
evidence:
  - "static: SHA-256 5a427546edab2f722f085508c47a118b7b53a8b00455ea3195656e09624dd308 (3399 bytes)"
  - "device: live one-shot DFU round-trip on XHW-01 on 2026-12-06; exitCode 1; runtimeDisappeared false"
---

# XA-5a427546edab — DFU round-trip, no transition

The single `device-write`-class action granted by `XD-05`: ask the vendor tool to move XHW-01 into
its bootloader, observe, and stop. It did not move. This artifact is the negative result, recorded
in full because a negative result with a known observation window is worth more than an assumption.

## What was run

| Step | Command / action | Result |
| --- | --- | --- |
| preflight | enumerate `0x28BD:0x0936` HID interfaces | 5 interfaces, matches `XA-b9089ba167c4` |
| dfu | `xppen-tools.exe dfu --runtime-pid 0936` | `exitCode 1` |
| bootloader-detect | bounded enumeration wait for a known XP-Pen bootloader PID | `runtimeDisappeared: false`, `devices: []`, `recognised: false` |
| recovery | none attempted; no PID to address | tablet returned to runtime on its own |

No `crc`, `read`, `map`, `dump`, `erase`, `program`, `update`, `finalize` or `--unsafe-memory`
operation was issued at any point.

## What it proves

- **The runtime device never left the bus.** `runtimeDisappeared: false` means every enumeration
  poll during the wait still found `28BD:0936`. A bootloader transition that succeeded would have
  removed that node from the bus.
- **No bootloader PID appeared.** The wait covered the vendor tool's whole reset window; `devices`
  is empty. Whatever the bootloader's PID turns out to be, it did not show up here.
- **The tablet was unharmed.** A follow-up `info --runtime-pid 0936` returned the identical firmware
  string, and the owner confirmed pen tracking after a later incident (see `XHW-01`).

## What it does NOT prove

- **Not a wire-level STALL.** The only host-side observation of the `0xC8` request is the vendor
  tool's own `HidD_GetIndexedString` return. The vendor tool accepts `GetLastError` 31
  (`ERROR_GEN_FAILURE`) as success — bit 31 is set in its `0x80000045` mask at `0x1400330e1` — so
  the tool printed "DFU descriptor request sent" and moved on. Error 31 is therefore evidence of
  *nothing*: it is both the expected success code and an ordinary failure code.
- **Not proof that UG904 has no software acquisition mechanism.** It proves one documented
  transition mechanism is inert on this firmware and interface.
- **Not proof that bootloader entry is impossible.** The vendor tool's own fallback in this exact
  situation is `SET_CONFIGURATION(0)`, and the tool refuses to send it on Windows
  ("Runtime deconfigure fallback is not supported on Windows"). That branch was never exercised.

## Not established

- Which interface the `0xC8` request reached, and whether `MI_00` / `MI_01` would answer differently.
- Whether the IC-904 bootloader exists at all, its PID, its protocol, or its read capability.
- `AT32F415` flash size and read-out protection state.
