---
id: XA-376a67bc9faf
kind: artifact
title: "XP-Pen Deco MW (0x28BD:0x0936) read-only USB and HID descriptor capture"
scope: [fingerprint, usb, hid]
lifecycle: verified
reviewed: 2026-12-06
sha256: "376a67bc9faf68e54601eee9168daae721ae26f7e2ea044c56eb33a0dbff3df9"
size: 20126
absent: true
acquired: 2026-12-06
source: "read from host OS USB/HID stack (device 0x28BD:0x0936, zero HID writes)"
provenance: "PowerShell/C# SetupAPI + IOCTL_USB_GET_NODE_CONNECTION_INFORMATION_EX + IOCTL_USB_GET_DESCRIPTOR_FROM_NODE_CONNECTION + HidD_GetPreparsedData/HidP_GetCaps against Windows 11 Pro host stack; iSerialNumber redacted per R2"
device: XHW-01
fwVersion: "unknown"
evidence:
  - "static: SHA-256 376a67bc9faf68e54601eee9168daae721ae26f7e2ea044c56eb33a0dbff3df9 (20126 bytes)"
---

# XA-376a67bc9faf — XP-Pen Deco MW (0x28BD:0x0936) USB & HID descriptor capture

Read-only host capture of the USB device descriptor, full 91-byte USB configuration descriptor,
decoded interface/endpoint descriptors, Windows HID collection capabilities (`HIDP_CAPS`,
`HIDP_VALUE_CAPS`, `HIDP_BUTTON_CAPS`), and PnP driver stacks for the connected XP-Pen Deco MW
(`0x28BD:0x0936`) on Windows 11 Pro.

## Provenance

- Source: Live host USB root hub (`\\?\usb#root_hub30#4&6970116&0&0`, port 1) and Windows HID PDOs
  for `VID_28BD&PID_0936`.
- Method: Read-only Win32 IOCTL and HID preparsed-data queries (`CreateFile` with `dwDesiredAccess = 0`
  for HID attributes/caps; hub descriptor IOCTLs for USB descriptors). Zero HID Output or Feature
  reports were transmitted. `iSerialNumber` string redacted per `AGENTS.md` R2.
- Chain: Direct capture written atomically to `artifacts/captures/xppen-deco-mw-28bd-0936-descriptors.json`
  and hashed with `Get-FileHash -Algorithm SHA256`.

## Verification

| Check | Result |
| --- | --- |
| sha256 | `376a67bc9faf68e54601eee9168daae721ae26f7e2ea044c56eb33a0dbff3df9` |
| size | 20126 bytes |
| magic / header | JSON (`schemaVersion: 1`); `rawConfigHex` starts `09025B000301008023` (`wTotalLength=91`, `bNumInterfaces=3`) |
| repetition | Re-verified in place via `bun run check` hash & size validation |

## Not established

- Firmware image bytes, firmware version string (`bcdDevice` is `0x0000`), MCU part number, or
  digitizer IC part number.
- Wireless dongle or Bluetooth descriptors (only wired USB connection was enumerated).
- Report timing or independent sample rate (no stylus input or URB capture performed).
