---
id: XPD-RES-2026-12-08-impl-sprint
kind: research
title: "Implementation sprint — Experimental Firmware v0.1, and why it is built by binary patch rather than compilation"
scope: [firmware, report-rate, latency]
lifecycle: active
reviewed: 2026-12-08
date: 2026-12-08
baseline: XA-f6e8eb565043
evidence:
  - "static: specs/results/2026-12-08-a4-cleanroom-feasibility/README.md"
  - "static: specs/results/2026-12-08-arch-campaign/README.md"
  - "device: artifacts/manifests/XA-f6e8eb565043-deco-mw-main-flash-second.md"
---

# Implementation sprint — Experimental Firmware v0.1

Owner transition: research to implementation. **The next milestone is a real experimental firmware binary
ready for controlled device validation**, not another research campaign.

---

## 1. The strategy decision, and the constraint that forced it

The owner asked for compiled firmware binaries, a reproducible build pipeline, independent builds, manifests,
offline tests, stock-versus-experimental benchmarks, memory-layout validation and a deployment-readiness
assessment — and asked for the most defensible implementation strategy **based on actual evidence**.

**Evidence checked first.** This machine has:

| Toolchain | Status |
|---|---|
| `arm-none-eabi-gcc` | **absent** |
| Keil MDK / armcc | **absent** |
| `clang` | **absent** |
| host `gcc` 15.2.0 | present, x86 — cannot target Cortex-M |
| Bun, Python 3.13 | present |

**There is no ARM cross-compiler, and no source project to compile even if there were.** The stock firmware is
a Keil-built binary with no accompanying source tree.

### The three strategies, and why binary patching wins

| Strategy | Verdict |
|---|---|
| **Minimal targeted binary patch** | **CHOSEN.** No toolchain needed. Every change is a declared `{offset, bytes}` region. Deterministic, auditable, reproducible, and reversible by re-flashing stock. |
| **Substantial application-level restructuring** | Not reachable without a compiler. The restructured code would have to be hand-assembled in full — high effort, high risk, no incremental testability. |
| **Clean-room replacement firmware** | Feasible *on paper* (A4 shows the minimum viable replacement is small) but **build-blocked** by the missing toolchain, and carries the largest unknown: the panel. Deferred, with the feasibility recorded. |

**A toolchain could be fetched** — `XD-04` currently grants `artifact-intake` — but it would not change the
strategy for v0.1: a compiler is only useful once there is C source, and reconstructing the full application in C
is a multi-month effort whose first deliverable would still be a binary patch equivalent. **Patching produces a
flashable, verifiable, independently testable binary now.**

---

## 2. What A4 established that makes patching tractable

The clean-room feasibility study returned the minimum viable function set and, in doing so, corrected five prior
findings:

| Correction | Consequence for the sprint |
|---|---|
| `bInterval = 1` on all three IN endpoints, recovered from the decompressed descriptor | the USB side needs **no changes** for a 1 kHz target |
| USART2 is **115200 at boot**; 19200 comes only from the host open command | the wire is 18 % utilised — **no UART work needed** |
| `cfg[0] @0x20000288`, written by vendor command `0xB0`, is the **report-layout selector** (1→ID 9, 2→ID 7 default, 4→ID 2) | without `0xB0` the vendor endpoint never speaks; **this must be preserved** |
| The report builder runs **inside the USART2 ISR** | one in-flight slot, no queue — the emit path is where any cadence change lives |
| The boot-state store is **2 KiB / 64 records** across two pages (`0x0801C000`, `0x0801C400`), not 32 records | CL-17's blast radius is **larger** than recorded |

**And the finding that shapes v0.1: `0xB2`/`0xCC` — the panel open sequence — are not required for reports.**
Skipping them keeps the link at 115200 and avoids a ≥1.1 s blind window plus an unbounded handshake stall. Any
patch must therefore **not** trigger the open path.

---

## 3. Builds under development

Each is a **separate, independently testable binary**. None is combined with another.

| Build | What it changes | Why |
|---|---|---|
| **`identity`** | nothing — byte-identical rebuild | proves the pipeline is deterministic before any real patch exists |
| **`counters`** (A) | 16-bit telemetry in report bytes 10–11, verified free in all 9,677 captures | makes the device measurable from the host at zero latency; the only way to separate "panel stopped" from "lost a character" |
| **`resync`** (B) | parser advances one byte on a framing error instead of memset-ing the whole 256-byte ring | target is the 14.1 % hover loss; 60 % of gaps carry the 1-slot signature of a lost character plus resync |
| **`hold`** (C, next) | emit the newest sample at every poll instead of only on a new frame | zero bracketing latency; tests whether a 1 kHz cadence is reachable at all without interpolation |

Deferred to a later build: adaptive resampling, timestamped delivery, acquisition/emission decoupling. Each is a
distinct binary; none inherits another's risk.

---

## 4. Non-negotiable preconditions

**These are not advisory. No binary is declared deployment-ready until all four hold.**

1. **CL-17 resolved with a verified recovery procedure.** The bootloader erase window (111 pages ending
   `0x0801F400`) covers the boot-state store. It is now known to be **2 KiB across two pages**, so the blast
   radius is larger than previously recorded. A worker is on this specifically.
2. **Stock recovery path demonstrated offline.** Both stock acquisitions preserved, immutable, and re-verifiable
   by `scripts/acq/verifyStock.ts` (currently `0 findings`).
3. **Structural validation of every build**: size exact; bootloader region byte-identical; settings region
   byte-identical; vector table intact; every changed byte accounted for by a declared patch.
4. **Offline behavioural test**: since no ARM execution is available, patched code paths are **simulated in
   TypeScript** against the four captured streams. This is a simulation and must be labelled as one — it
   demonstrates logic, not execution on silicon.

**No build is flashed by this campaign.** Device write, protection modification, out-of-spec clocking and
hardware modification remain unauthorized.

---

## 5. What "compiled binary" means in this context

An honest definition, so the deliverable is not overclaimed and not undersold:

> A **131,072-byte flash image**, produced deterministically from the immutable stock image by a declared set of
> byte patches, with a SHA-256, a manifest listing every changed byte with its address and before/after value,
> and structural validation proving nothing outside the declared patches changed.

It is a genuine firmware binary — flashable, auditable and reversible. It is **not** the product of a C
compiler, and the report will say so every time.

---

## What this does not grant

No device interaction, no firmware write, no flashing, no protection modification, no out-of-spec clock
operation, no hardware modification. Offline build, test and validation only.
