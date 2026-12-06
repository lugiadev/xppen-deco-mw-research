---
id: XPD-TSK-p0-hardware-fingerprint
kind: task
title: "P0 hardware fingerprint: enumerate the device, capture descriptors, fix the unknowns"
lane: task
scope: [fingerprint, usb, hardware]
lifecycle: done
reviewed: 2026-12-06
constitution: 1.0.0
status: done
gate: "—"
required: static
verification: static
evidence:
  - "static: artifacts/manifests/XA-376a67bc9faf-deco-mw-usb-hid-descriptors.md"
  - "static: specs/devices/XHW-01-deco-mw.md"
  - "static: specs/results/2026-12-06-p0-hardware-fingerprint/README.md"
acceptance:
  by: owner
  date: 2026-12-06
  instrument: specs/decisions/instruments/accept-bootstrap-p0-and-p1.md
  quote: "I retrospectively accept the completed read-only P0 hardware fingerprinting observations in XHW-01, XA-376a67bc9faf, and XPD-RES-2026-12-06-p0-hardware-fingerprint for XP-Pen Deco MW Model IT850B (0x28BD:0x0936)"
---

# P0 hardware fingerprint

Completed and retrospectively accepted (`accept-bootstrap-p0-and-p1.md`, 2026-12-06). Everything
in it is read-only: enumeration, descriptor capture, host OTD config inspection, and external spec
reconciliation. Zero writes touched the tablet.

## Goal

Turn `specs/devices/XHW-01` from a record full of `unknown` into a fingerprint: USB product ID,
descriptor layout, interface and endpoint inventory, reported firmware string, hardware revision
evidence, and the digitizer's active area. Every item that cannot be established stays `unknown` and
gets a question.

- Exit: `XHW-01` reads `lifecycle: fingerprinted` (later advanced to `characterized` by P1) with
  `evidence:` entries naming the captured descriptor artifacts; `XQ-01` is narrowed and `XQ-04` is
  answered.
- Verify: `bun run check`, plus a `static:` evidence entry per field that moved off `unknown`.

## Owned paths

- `specs/devices/**`
- `specs/questions/**`
- `specs/results/**`
- `artifacts/manifests/**`

## Notes

2026-12-06 — completed read-only for `XHW-01` (`IT850B`, `0x28BD:0x0936`), capturing `XA-376a67bc9faf`
(`bcdUSB = 0x0200`, USB Full Speed `12 Mbps`, `bInterval = 1 ms` on EP `0x81`/`0x82`/`0x83`, `MI_02`
12 B vendor format reconciled with OTD `Deco M` and `#4357`). PCB/MCU/bootloader remain `unknown`.
