---
id: XQ-01
kind: question
title: "Which MCU and which digitizer controller does the Deco MW carry, and how many hardware revisions exist?"
scope: [hardware, fingerprint]
lifecycle: answered
reviewed: 2026-12-06
blocks: [XH-01]
answeredBy: XA-b9089ba167c4
devices: [XHW-01]
evidence:
  - "static: artifacts/manifests/XA-376a67bc9faf-deco-mw-usb-hid-descriptors.md"
  - "static: specs/results/2026-12-06-p0-hardware-fingerprint/README.md"
  - "owner: Product Model IT850B stated on 2026-12-06"
  - "device: artifacts/manifests/XA-b9089ba167c4-deco-mw-identity.md"
---

# XQ-01 — MCU and digitizer controller identity

## Question

What silicon is in the Deco MW — MCU part number, digitizer controller part number, flash size — and
is exactly one hardware revision in the field, or several?

## Why it blocks

`XH-01` assumes a firmware timer we can find. Which timer, in which image, depends on the MCU.
A second hardware revision invalidates any finding that assumes one.

## Narrowing from P0 (2026-12-06)

- **Owner product model:** `IT850B` (`XHW-01`, `0x28BD:0x0936`, `bcdDevice: 0x0000`). Product model alone does not identify PCB revision, MCU, or bootloader.
- **Field reports and related certifications (`FACT`, qualification below):**
  - Connected `IT850B` exposes **`MI_02 In=12, Out=33`** (`XA-376a67bc9faf`) and binds **`"XP-Pen Deco M"`** in the owner's live OTD `0.6.8.1` configuration, matching `OpenTabletDriver#4357` (`IT850B` detected as `Deco M`) rather than PR `#4704` (`Deco MW.json`, `In=14, Out=33`).
  - FCC filings (`2AKDT-IT1060B` and `2AKDT-IT1060B-C`) concern related products; they do not establish the number of IT850B PCB revisions or silicon identity. The 12/14-byte discrepancy does not by itself prove a hardware revision. See `specs/results/2026-12-06-p2-public-architecture/README.md`.
- **Still unknown:** Exact MCU part number, digitizer IC, flash size, and PCB revision of this physical `IT850B` unit.

## How the remainder gets answered

- Internal PCB teardown photographs (or owner visual inspection) of this exact `IT850B` unit.
- Authorized firmware read-back (`XQ-02`) to inspect vector table, flash size, and peripheral addresses (`static` evidence).

## Answer

**Answered 2026-12-06 (`device:` `XA-b9089ba167c4`).** The MCU is an **Artery AT32F415** (ARM
Cortex-M4F, USB full-speed device). The device-reported firmware string is
`UG904_BPH0813B-A(AT32F415)1K (20250725(230227))`, so the resident **updater IC is 904**.

What remains open is narrower than the original question: AT32F415 flash size, its read-out
protection state, and the identity of the resident bootloader are **NOT MEASURED**. The digitizer
controller is still unknown and still requires a teardown or an image to resolve.

`XH-01` is unblocked to the extent that the image to inspect is an AT32F415 build; it cannot be
answered further without image bytes.
