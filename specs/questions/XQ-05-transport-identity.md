---
id: XQ-05
kind: question
title: "Why is the USB descriptor dispatcher reachable only through the USART3 parser?"
scope: [firmware, transport, report-rate]
lifecycle: open
reviewed: 2026-12-06
blocks: [XH-01]
answeredBy: ""
devices: [XHW-01]
evidence:
  - "static: specs/results/2026-12-06-app-static-architecture-2/README.md"
  - "static: artifacts/manifests/XA-533566435270-deco-mw-app-callgraph.md"
  - "static: artifacts/manifests/XA-366727b52228-deco-mw-app-facts.md"
  - "static: specs/results/2026-12-06-app-static-architecture-3/README.md"
  - "device: artifacts/manifests/XA-0f845c07784c-p1-a.md"
  - "device: artifacts/manifests/XA-3e8862e5299b-p1-b.md"
---

# XQ-05 — Descriptor dispatcher reachability

## Question

The application contains a complete register-level USB OTG FS device stack that enumerates as
`0x28BD:0x0936`, **and** a `0x55 0x56`-framed command parser bound to USART3 that reaches the same
USB standard-request handler. Which of the two does the PC actually talk to, and which carries the
pen report stream that was measured at ~211 Hz?

## Why it blocks `XH-01`

The whole bottleneck argument depends on knowing which transport the measurement was taken over. If
the PC link is USART3, then USB frame pacing and `bInterval` are irrelevant to the ceiling and every
transport-bound reasoning step is aimed at the wrong peripheral. If the PC link is USB, the USART3
parser is either a second port or dead code.

## What is established (`verified`)

- `sub_8008834` — the USB standard-request dispatcher, which builds the device descriptor with
  VID:PID `BD 28 36 09` — has **exactly one caller**: `0x08009D24`, inside `sub_8009BC4`.
- `sub_8009BC4` parses `0x55 0x56` frames: `[0]==0x55`, `[1]==0x56`, command at `[2]`, length at
  `[3]`, checksum in the tail.
- `sub_8009BC4` receives from `sub_80098A6`, the **USART3** receive callback, whose only caller is
  that callback.
- `sub_8009BC4` replies through `sub_8009D44` → `sub_80087BC` into ring `unk_200003CC`, drained by
  `sub_80098D4` onto **USART3**.
- `sub_800990C` parses the **pen** protocol on **USART2**.
- IRQ 67 (`sub_80052A4`) is a real OTG FS interrupt; `sub_800624C` sets `DIEPCTL` with
  `EPENA|SETD1PID`; `sub_800652E` pushes words into FIFO windows at `0x50001000 + 0x1000n`.

## What is not established

No path was found **into** `sub_8008834` from the USB interrupt. The USB side has a working endpoint
transmit routine and a working FIFO push, and a setup-packet handler that is only reachable from a
UART.

## Candidate readings

| # | Reading | Discriminating test |
|---|---|---|
| a | PC link is USB; USART3 is a second host port using the same command layer | does the USB ISR ever reach the parser? |
| b | A bridge chip terminates USB and speaks the command layer to this MCU over USART3 | does `28BD:0936` traffic originate on USART3? |
| c | OTG is the PC link and USART3 is a service/debug port | same as (a) |

## How it resolves

Offline: trace the USB OUT-data path from `sub_80052A4` → `sub_80063C4` and determine whether it ever
enters `sub_8009BC4` or a sibling parser. If it does not, the USB standard-request handler is
unreachable from USB and reading (b) or (c) is forced.

Device: a bounded, read-only capture of which endpoint the ~211 Hz stream arrives on, alongside a
USART3 line observation. **Requires a new owner-accepted decision; no grant is open.**


## Narrowed 2026-12-06 (pass 3) — the transport half is answered

`sub_8009DD4` opens the OTG endpoints at **exactly** the sizes the host enumerated:

| EP | Firmware | Enumerated |
|---|---|---|
| `0x81` IN | 8 | `MI_00` max packet 8 |
| `0x82` IN | 10 | `MI_01` max packet 10 |
| `0x83` IN | 12 | `MI_02` max packet 12 |
| `0x03` OUT | 64 | `MI_02` OUT capacity |

Four exact matches is not a coincidence available to any other reading. **The OTG device stack in
this firmware owns the PC-facing interfaces.** Candidate reading (b) — a bridge chip owning USB while
this MCU only speaks USART3 — is **refuted for the report path**.

What is left of this question is not about transport at all: it is why `sub_8008834`, the USB
standard-request dispatcher that builds the device descriptor, has exactly one caller and that caller
is the USART3 frame parser. Either the two transports share a handler object by design, or the USB
setup path is served from a location this pass did not reach.

Still open. Does not block `XH-01`: the emit path is established independently in pass 3 §5.
