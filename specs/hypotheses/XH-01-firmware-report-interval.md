---
id: XH-01
kind: hypothesis
title: "The stock report interval is a firmware constant, not a hardware limit"
scope: [report-rate, firmware]
lifecycle: testing
reviewed: 2026-12-06
confidence: low
predicts: "A constant consistent with the measured ~4.74 ms / ~211 Hz period should exist in a static read of the firmware, in a delay, an OS timer, or a hardware timer reload value. Changing that constant alone changes the report rate without changing the digitizer scan clock."
refutesWith: "Evidence that no separable firmware timing constant controls report cadence, or that changing it alone cannot change cadence without changing the digitizer scan clock."
questions: [XQ-01, XQ-03, XQ-04, XQ-05, XQ-06]
devices: [XHW-01]
evidence:
  - "static: artifacts/manifests/XA-376a67bc9faf-deco-mw-usb-hid-descriptors.md"
  - "device: artifacts/manifests/XA-0f845c07784c-p1-a.md"
  - "device: artifacts/manifests/XA-3e8862e5299b-p1-b.md"
  - "device: specs/results/2026-12-06-p1-stock-baseline/README.md"
  - "static: specs/results/2026-12-06-app-static-architecture/README.md"
  - "static: artifacts/manifests/XA-366727b52228-deco-mw-app-facts.md"
  - "static: artifacts/manifests/XA-533566435270-deco-mw-app-callgraph.md"
  - "static: specs/results/2026-12-06-app-static-architecture-2/README.md"
  - "static: specs/results/2026-12-06-app-static-architecture-3/README.md"
  - "static: specs/results/2026-12-06-app-static-architecture-4/README.md"
  - "static: specs/results/2026-12-06-app-static-architecture-5/README.md"
  - "static: specs/results/2026-12-06-app-static-architecture-6/README.md"
---

# XH-01 — The report interval is a firmware constant

This hypothesis concerns report scheduling; the evidence does not establish independent sample throughput.

## Statement

The stock firmware schedules HID reports on a fixed timer whose period is a firmware constant. The
USB descriptor's `bInterval` is not the binding constraint, and the digitizer's scan clock is not
necessarily the constraint either.

## What it predicts

- A constant consistent with the measured stock period (`~4.74 ms` / `~211 Hz`) exists in a static read of the firmware image.
- The historical descriptor manifest records `bInterval = 1 ms`, below the observed ~4.74 ms completion period. Its underlying capture is missing; if accurate, the declared endpoint interval is not the direct limitation. This does not rule out other transport or internal limits.
- Changing that constant alone changes the report rate, and the independent sample rate moves only as far as the scan clock allows.

## What would refute it

- The observed period matches the descriptor's `bInterval` (`1 ms` / `1000 Hz`). **(Refuted: observed period is `~4.74 ms` / `~211 Hz`, `XQ-04`.)**
- Demonstrating a scan clock at or below ~211 Hz would constrain independent sample throughput, but alone would not refute a separable report scheduling constant.

## Status note

`testing` (2026-12-06, low confidence).

**Limb refuted: "a fixed report timer".** Static analysis of `XA-f6e8eb565043` searched every
mechanism an RTX5 application has for pacing — `osDelay`, `osTimer`, hardware timers — and found
nothing at the measured period (`XPD-RES-2026-12-06-app-static-architecture`):

- Shortest `osDelay` in the entire application is **50 ms**. All eight sites: 50, 100, 100, 100,
  500, 1000, 1000, 2000 ms.
- The only `osTimer` periods are **10 ms** (shortcut-key scan) and **100 ms**.
- The application programmes **no** TMR, ADC, SPI, I2C or DMA peripheral at all — verified by a
  whole-image scan for those base constants.
- The pen path is **interrupt-driven**: EXINT handlers post message IDs to an RTOS queue and a thread
  blocks on it with no timeout.

So the "constant to change" this hypothesis predicted does not exist, and "change one number to move
211 Hz" is not available.

**The hypothesis is not refuted as a whole.** What survives is narrower: the cadence is event-driven,
so what stops a faster event stream from producing faster reports? Three candidates remain, none
ruled out here — (a) the digitizer does not emit faster, (b) the USB stack admits at most one report
per transport slot, (c) the processing path is compute-bound and coalesces. The USB register access
path was **not** located, so (b) cannot be tested yet.

**Also corrected:** the `bInterval = 1 ms` reasoning rests on `XA-376a67bc9faf`, whose capture blob
is absent from this machine. And the HID descriptor in the image at `0x0800A9FF` is the *mouse*
interface (report ID 9), not the pen path — the measured stream came from `MI_02` (vendor, 12-byte).
Reasoning about report rate from that descriptor reasons about the wrong interface.


## Pass 3 (2026-12-06) — the application is downstream of the phenomenon

`XPD-RES-2026-12-06-app-static-architecture-3`.

**The application is one thread plus two timer callbacks.** `osThreadNew` has exactly one call site
in the whole image; it creates a thread named `"main"` at priority 32. The two `osTimer` periods are
confirmed from their `osTimerStart` call sites: **100 ms** and **10 ms**.

**This is not a coalescing pipeline.** The main loop blocks on one wait and does not merge events — it
*bit-tests* a flags word and services each set bit in sequence. What it does instead is **discard**:
anything whose first word is not `8` is thrown away with no counter and no fallback. That is a loss
path, not a rate limiter.

**The emit path does not wait on USB.** Main loop bit 19 → `sub_8009D54` → driver hook
`sub_8009F8C` → `sub_8006B40` → `sub_800A140` → `sub_8009E3C` → `sub_80051F8` → FIFO. Nothing in
that chain blocks on a token, a frame, or a completion. Refuted as the caller-side constraint.

**Still open:** `off_20001588`, the callback the EXINT handlers dispatch into, is never written in the
image; it is installed at runtime by `sub_800A084` → `sub_8005ABE`. So "one pen event → one report" is
**not** established. Lifecycle stays `testing`, confidence `low`.

The shape that survives: the firmware has no mechanism that would *prevent* faster reports and none
that would *produce* them. Every path to the endpoint is event-triggered.


## Pass 4 (2026-12-06) — the mechanism is named, the measurement is still outside the image

`XPD-RES-2026-12-06-app-static-architecture-4`. Three corrections to pass 3, all mine: `off_20001588`
**is** written (by `sub_8006E20`); the main loop is `osThreadFlagsWait`, **not** a message queue — the
`8` is a status, not a message type; and there are **three** timers, not two.

**The coalescing mechanism exists and it does not limit rate — it loses count.** RTX thread flags are
sticky and OR-accumulated, so two events raising the same bit between wakeups become one service. The
only setter is `sub_80078F8`, with 21 call sites and 13 distinct bits. `osThreadFlagsWait` is not a
schedule; it is a latch.

**Verified silent-loss paths, independent of rate:** a send while the interface busy flag is set is
dropped and returns 0 (`sub_8009F8C`); the 256-byte UART rings are cleared wholesale on overflow
(`sub_8007108`). Neither has a counter.

**New contradiction.** Bit `0x80000` — the branch that calls the report-drive hook `sub_8009D54` — has
**no producer** anywhere in the image, and `sub_80078F8` has no indirect dispatch. Statically, that hook
is unreachable. Two readings survive and are not resolved here: the hook is reached from a path not yet
traced, or the observed 12-byte vendor traffic was the command-response path (`sub_800A29C` →
`sub_8008BF8`) and not the periodic report path.

**What changed for this hypothesis:** no mechanism in the firmware can pace anything. Every path either
passes events, merges them into a sticky bit, or drops them silently. Nothing meters.

**What that leaves:** two candidates, and one measurement separates them. If USART2 runs at 9600 baud,
a 9-byte frame costs 9.4 ms, capping the stream at ~106 frames/s — *below* the observed 211, which
would mean the baseline was not a raw frame stream. At 115200 the cap is ~1280 frames/s and serialisation
is irrelevant. **The baud value is therefore not a blank to fill in; it excludes one of the two
surviving candidates on its own.** It is unreadable statically (runtime config at `0x20000000`) and is
the highest-value single measurement left.

Lifecycle stays `testing`, confidence `low`.


## Pass 5 (2026-12-06) — the ceiling is the wire, at 98.9 % utilisation

`XPD-RES-2026-12-06-app-static-architecture-5`.

**USART2 is configured for 19200 baud, 8N1** — `MOV.W R1,#0x4B00` at `0x08007614`, in the pen-open
routine `sub_8007604`, stored by `sub_8006B28` and consumed by `sub_8004FAC`'s BRR calculation.
(`sub_8006B28` is a baud setter, not a callback registrar — pass 4 had that wrong.)

**The arithmetic closes.** 8N1 is 10 bits/byte, so 19200 gives 1920 B/s and **213.33 nine-byte
frames/s** → 4.6875 ms. Measured: ~4.74 ms. In bits: `4.74 ms × 19200 = 91.0 bits` against 90 bits for
a 9-byte frame. **One bit of overhead per frame — 98.9 % line utilisation, continuous back-to-back
frames, no inter-frame gap.**

**This explains the observed ceiling without any assumption about the digitizer.** The serial line
saturates at 213.33 and the device runs at 98.9 % of it.

**What it does not establish:** whether the digitizer is faster. A digitizer emitting one report per
4.69 ms and one emitting as fast as the wire allows look *identical* from the host at saturation. So
the ceiling is *proven* to be the wire; whether raising the wire would help is **unproven and is the
single gate on any optimisation work**.

Candidates are now: **B5 serialisation — leading, quantified**; B1 digitizer rate — not required to
explain the ceiling, unresolved as a separate question; B2/B6 — refuted; loss mechanisms (flag merge,
ring overflow, EP busy drop) — present, and in that order of real risk, with drop-on-busy the only one
plausibly *active*.

`SystemCoreClock = 72 MHz` derived from `SystemInit`'s own register write (`XQ-06` answered), so
compute headroom is now quantitative and irrelevant.

Lifecycle stays `testing`, confidence raised **`low` → `medium`**: the mechanism of the ceiling is
established; the fixability of the ceiling is not.


## Pass 6 (2026-12-06) — pass 5's inference reversed, and `bInterval` withdrawn as evidence

`XPD-RES-2026-12-06-app-static-architecture-6`. The arithmetic from pass 5 stands (19200 8N1, 91 bits
per report against 90). **The inference drawn from it does not.**

**A saturated line loses data; this line does not.** Overflow behaviour is `sub_8007108` — clear the
whole 256-byte ring. A digitizer outpacing the wire would therefore produce periodic ring clears,
bursty cadence, and framing errors. What is measured is a **stable** period with a steady **one-bit**
margin. That shape is a line *sized to fit* the digitizer, not a line clamping it.

**Revised:** 19200 is most likely matched to the digitizer's output rate. Under that reading **raising
the baud yields nothing**, because the digitizer sets the cadence, not the wire. Weight moves back to
the candidate pass 5 had demoted — the digitizer's own event rate — and the primary optimisation target
becomes the digitizer's **mode space** (`02 B2 02 01` / `02 B2 02 02`), not the serial rate.

**`bInterval` is withdrawn as evidence.** The configuration descriptor is assembled at runtime into
RAM at `0x20000070` (`sub_8009DC8` patches `wTotalLength = 0x5B`); no byte of it exists in flash in
any of four searched shapes; the host capture's blob is `absent: true`. The "1 ms" figure carried since
pass 1 has **no supporting artifact on this disk**. A coincidental `07 05 81 03 08 …` in a data table
appears to show `bInterval = 1` and decodes to an invalid `wMaxPacketSize` — it is noise, and it is
exactly the citation a careless reader would use.

**Frame→report is many-to-one by construction.** The parser writes a shared context; the loop services a
sticky flag. N frames between wakeups → one service. At stock rates it is 1:1 by a 450× timing margin,
not by code. No counter exists anywhere.

**Compute is measured, not assumed:** ~750 cycles per frame against a 337,500-cycle budget — **0.22 %**.

	extbf{Open:} the caller of `sub_8009F8C`; whether USART3 is live (its baud field is never written and
may be zero, which would make the whole `0x55 0x56` branch dormant); the digitizer's controller identity.
