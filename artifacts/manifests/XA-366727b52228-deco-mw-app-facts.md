---
id: XA-366727b52228
kind: artifact
title: "IT850B application — byte-level static facts (vector map, RTX5 tick, HID descriptor, peripheral literals)"
scope: [firmware, report-rate]
lifecycle: verified
reviewed: 2026-12-06
sha256: "366727b52228589eaef73058146110f31a50919c77b4947ed4bffb297b027bb3"
size: 6963
blob: artifacts/captures/deco-mw-app-facts.json
absent: false
acquired: 2026-12-06
source: "scripts/fw/appFacts.ts over artifacts/stock/mirrors/dec-mw-it850b-dump2-f6e8eb565043.bin"
provenance: "Bun 1.4.0. Pure parsing of the archived image — no disassembler, no device contact. The script refuses to run if the image sha256 is not the archived dump 2."
device: XHW-01
fwVersion: "UG904_BPH0813B-A(AT32F415)1K (20250725(230227))"
evidence:
  - "static: reproduced by `bun run scripts/fw/appFacts.ts`; deterministic output"
  - "static: input sha256 f6e8eb5650433c5fb9589d985b1989c0181dbd65c37b0250d865e3aaaaf4c850, checked before parsing"
---

# XA-366727b52228 — application static facts

Machine-checkable floor under `XPD-RES-2026-12-06-app-static-architecture`. Contains only what can be
re-derived from the bytes: no judgement, no interpretation.

## Contents

| Key | What it holds |
| --- | --- |
| `vectorTable` | 92 usable entries (16 core + 76 IRQs), 22 distinct handlers, 43 slots sharing the default stub `0x0800399E`, 21 distinct non-default handlers |
| `namedHandlers` | `Reset 0x08003984`, `SVCall 0x080039A8`, `PendSV 0x08003A14`, `SysTick 0x08003A24` |
| `layout` | three non-blank spans: `0x08000000..0x0800341F`, `0x08003800..0x0800AB07`, `0x0801C000..0x0801C27F` |
| `hidReportDescriptor` | at `0x0800A9FF`, 265 bytes, Report ID 9, Generic-Desktop/Mouse application collection, full hex |
| `rtxConfig` | `osRtxConfig` at `0x0800A4D0`, flags `0x03`, **tick frequency 1000 Hz** |
| `peripherals` | every listed base constant present in the image, with literal addresses |
| `notableLiterals` | `0x08000000` and the `0x28BD:0x0936` halfword pair |

## The negative result is a value, not an omission

`peripherals` lists what is **present**. The absent entries are equally load-bearing and are stated
in the dossier rather than here, because a "found nothing" key in a JSON file invites being read as
"nothing to find". The scan covered `TMR1..5`, `SPI1..3`, `I2C1..3`, `ADC1/2`, `DMA1/2`, and the USB
OTG base `0x50000000` — none appear as a 32-bit literal or as a `MOVW/MOVT` immediate.

## Trust

`verified` for the parsing: the output is deterministic and the input is hash-checked at load.
The **inputs to interpretation** — that a missing peripheral literal means the application does not
drive that peripheral — remain arguments, not facts, and are graded in the dossier.

## Regeneration

```
bun run scripts/fw/appFacts.ts
```

Refuses with exit 2 if the mirror is not the archived dump 2.
