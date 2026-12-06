---
id: XA-b9089ba167c4
kind: artifact
title: "XP-Pen Deco MW (0x28BD:0x0936) passive HID identity + vendor-tool info capture"
scope: [fingerprint, usb, hid, firmware-acquisition]
lifecycle: verified
reviewed: 2026-12-06
sha256: "b9089ba167c4a6730540c643d9d45b0a5128738ed630eb56eeb79db40ecaa078"
size: 3859
blob: artifacts/captures/deco-mw-identity-2026-12-06T03-41-46-124Z.json
absent: false
acquired: 2026-12-06
source: "read from host OS USB/HID stack (device 0x28BD:0x0936) with zero HID report, feature or output transfers"
provenance: "scripts/acq/identify.ts (Bun 1.4.0, bun:ffi against setupapi.dll/hid.dll/kernel32.dll) — SetupAPI GUID_DEVINTERFACE_HID enumeration, HidD_GetAttributes, HidD_GetProductString, HidD_GetManufacturerString, HidP_GetCaps; plus xppen-tools.exe info --runtime-pid 0936 (SHA-256 dd00dca61538ec6e0742210bd04a202906d37b77613a85c05e066dcc7b35fac7)"
device: XHW-01
fwVersion: "UG904_BPH0813B-A(AT32F415)1K (20250725(230227))"
evidence:
  - "static: SHA-256 b9089ba167c4a6730540c643d9d45b0a5128738ed630eb56eeb79db40ecaa078 (3859 bytes)"
  - "device: live enumeration of XHW-01 on 2026-12-06; five HID interfaces 28BD:0936 matched the P0 descriptor capture"
---

# XA-b9089ba167c4 — passive HID identity capture

Host-side, read-only capture of every HID interface the connected IT850B exposes, together with the
firmware identification string the device itself returns through the vendor tool's `info` command.

## What it is

Not firmware. This is the identification layer that tells us **which** firmware to acquire and
**which** acquisition route is even possible on this unit. It records five HID interfaces on
`0x28BD:0x0936` (mouse-absolute, mouse-relative, keyboard, digitizer pen `UP=0x000D`, and the
vendor collection `UP=0xFF0A` at `In=12 / Out=33`), all bound to `iManufacturer="Hanvon Ugee"`,
`iProduct="Deco MW"`.

The load-bearing field is the vendor-tool output:

```
[INFO] Firmware: UG904_BPH0813B-A(AT32F415)1K (20250725(230227))
```

- `UG904` — the XP-Pen **updater IC** family. `xppen-tools` documents its IC discriminator as the
  `UG9xx` prefix of this string; the same tool documents support for IC 901, 902 and 903 only.
- `AT32F415` — the **MCU is an Artery AT32F415** (ARM Cortex-M4F, USB FS device). This is the first
  silicon identification for XHW-01; previously `mcu: unknown`.
- `1K` — a vendor-authored field. It is **not** a measured report rate (R10); it is only recorded.
- `20250725(230227)` — a build stamp, consistent with a 2025-07-25 stock build.

## Provenance

- Source: live Windows 11 Pro HID stack, `HID\VID_28BD&PID_0936&MI_00..MI_02`.
- Method: `bun run scripts/acq/identify.ts`. Every handle is opened with `dwDesiredAccess = 0`
  (`GENERIC_READ` is not requested); only `HidD_*` descriptor queries and `HidP_GetCaps` run. No
  `WriteFile`, `HidD_SetFeature`, `HidD_SetOutputReport` or `HidD_GetInputReport` call exists in the
  script. The serial string is read only to prove it is present, then discarded — it is never
  written to the JSON (`serialRedacted: true`, `serial` absent).
- Chain: script run → JSON written → `sha256sum` over the exact bytes → this manifest.

## Verification

| Check | Result |
| --- | --- |
| sha256 | `b9089ba167c4a6730540c643d9d45b0a5128738ed630eb56eeb79db40ecaa078` |
| size | 3859 bytes |
| magic / header | JSON (`schemaVersion: 1`); five `interfaces` entries, `vid 0x28bd`, `pid 0x0936` |
| repetition | Interface set (`MI_00 x3 collections`, `MI_01` 10 B, `MI_02` 12/33 B) reproduces the P0 descriptor artifact `XA-376a67bc9faf`; `HidP_GetCaps` lengths agree with the P0 USBPcap report sizes |

## Not established

- That `UG904` boots any framed DFU protocol `xppen-tools` can speak. The tool's IC table is
  `901 / 902 / 903 / 999(528xx)`; `904` is absent from the executable's data, so the tool cannot
  dump this unit. See `XQ-02`.
- The AT32F415 flash size, read-out protection state, or the identity of the resident bootloader.
- Any report rate. `1K` in the string is vendor text, not an instrument reading.
