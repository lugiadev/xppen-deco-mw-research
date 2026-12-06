---
id: XHW-NN
kind: device
title: "<title>"
scope: [hardware]
lifecycle: draft
reviewed: YYYY-MM-DD
usb:
  vid: "unknown"
  pid: "unknown"
  interfaces:
    - class: unknown
      if: 0
      endpoint: unknown
      intervalMs: unknown
hwRevision: "unverified"
evidence: []
---

# XHW-NN — <title>

One record per physical machine. `unknown` is a legal value and an honest one; a plausible guess is
a fabrication that every later finding inherits.

## Identity

- Vendor / model: <vendor, model>
- USB: `<vid>:<pid>`, bcdDevice `<bcd>`
- Hardware revision: <how it was told apart, and from what>
- MCU: <part number, or unknown>
- Digitizer controller: <part number, or unknown>

## Interfaces

| Interface | Class | Endpoint | Interval | Notes |
| --- | --- | --- | --- | --- |
| <if> | HID / vendor | <ep> | <ms> | <notes> |

## Known firmware

- <fwVersion — artifact id — how it was identified>

## Constraints

- Full area at 16:9 is fixed. <report the active area in mm and the digitizer's native resolution>
