---
id: XPD-RES-2026-12-06-campaign-synthesis
kind: research
title: "IT850B campaign synthesis — the performance ceiling is the 19200 wire or the digitiser, and nothing else in the firmware can bound it"
scope: [firmware, report-rate, transport, usb]
lifecycle: superseded
reviewed: 2026-12-06
date: 2026-12-06
baseline: XA-f6e8eb565043
evidence:
  - "static: specs/results/2026-12-06-campaign-backlog/README.md"
  - "static: specs/results/2026-12-06-campaign-unlock-scatterload/README.md"
  - "static: specs/results/2026-12-06-campaign-w1-binterval/README.md"
  - "static: specs/results/2026-12-06-campaign-w2-usart3/README.md"
  - "static: specs/results/2026-12-06-campaign-w3-digitiser-protocol/README.md"
  - "static: specs/results/2026-12-06-campaign-w4-pacing/README.md"
  - "static: specs/results/2026-12-06-campaign-w5-reportpath/README.md"
---

Grades: **verified** (read from disassembly, arithmetic closed), **inference**, **unknown**.

This is the campaign's closing report: the architecture as established, the ceiling as modelled, every
hypothesis with its verdict, the paths that are genuinely exhausted, and the exact evidence that would
move it. It is a checkpoint that also happens to be a wall.

---

> **SUPERSEDED IN PART (2026-12-06).** `XPD-RES-2026-12-06-hwcampaign-baseline-reaudit` measured the P1
> captures directly and **refuted §5**: the device does re-send identical reports (79.3 % duplicates in
> window A, longest identical run 283), so 211 Hz is an emission rate, not a distinct-data rate. It also
> dissolves the §2 dichotomy: the 19200 rate is a **shared clock the MCU matches to the digitiser**, not
> two competing hypotheses. §5 below is retained for the record and should not be relied on.

## 1. The architecture, end to end

```
digitiser ──USART2 19200 8N1──► RX ISR sub_8004EC4 ──► ring 0x200010C0 (256 B, clear-on-overflow)
                                                        │
                                                        ▼
                                         sub_80098D4 → sub_800990C (58-case parser)
                                                        │
                                                        ▼
                                         context byte_200004F0 (shared, not per-frame)
                                                        │
                                                        ▼
                                         sub_80078F8(bit)   ← only flag setter, 21 sites
                                                        │
                                                        ▼
                          main thread  loc_80065AC  — osThreadFlagsWait, sticky OR latch
                                                        │
                                                        ▼
   USB ISR IRQ 67 → sub_80050E8 → sub_80052A4 → [0x20000234] → otg[0x5E4] + 0x1C
                                                        │
                                                        ▼
                     sub_8009F8C → sub_8006B40 (change gate) → sub_800A140 → sub_8009E3C
                                                        │
                                                        ▼
                     sub_80051F8 → FIFO (DWORD-padded) → EP 0x82 / 0x83
```

**Verified**: core 72 MHz (APB1 36, APB2 72); RTX5 V5.5.3 at 1 kHz; one application thread plus three
`osTimer`s (10/100/10 ms); USB OTG FS at `0x50000000` with endpoints `0x81`@8 `0x82`@10 `0x83`@12
`0x03`@64 and `bInterval` 1/1/1/20; USART2 at 19200 8N1; USART3 live at 115200.

**Initialised data is stored LZ-compressed** at `0x0800A830` (721 B → 1160 B at RAM `0x20000000`),
unpacked at startup by `sub_8003E0C` from a two-entry scatter table at `0x0800A810`. That single fact
explains why six passes of literal searching found nothing, and it invalidated two conclusions already.

---

## 2. The ceiling, modelled

Three candidate bounds. Only two can bind, and they cannot be separated from the artifact.

| Bound | Value | Utilisation at the measured 211 Hz | Verdict |
|---|---|---|---|
| **USART2 serialisation** (19200 8N1, 9-byte frame) | **213.33 frames/s** | **98.9 %** | plausibly binding |
| **Digitiser output rate** | **unknown** | — | plausibly binding |
| USB polling (bInterval 1 ms, 3 IN EPs) | 1000 reports/s | 21 % | **not binding** |
| Per-frame compute (~750 cycles of 337,500) | — | 0.22 % | **not binding** |
| UART ring (256 B = 28 frames) | 131 ms of slack | — | not binding |
| RTX tick / scheduling | 1 ms quantum | — | not binding |

**The measured 91.0 bits per report against 90 bits of frame is the entire argument for the wire bound** —
a 1.1 % margin. And W4's objection to reading it as pressure is correct: that is simply what back-to-back
transmission looks like when both ends run 19200. Reading it as saturation *assumes* the sender is faster
before measuring.

**Both remaining bounds are consistent with every observation.** A digitiser that emits exactly one frame
per 4.69 ms and a digitiser that emits faster onto a line that carries what it can, are indistinguishable
from this side of the wire.

---

## 3. What makes them indistinguishable, precisely

The firmware has **no mechanism of any kind** to pace the digitiser, and four independent lines of
evidence agree:

- **No hardware flow control.** CR3 bits 8/9 (`RTSE`/`CTSE`) are merged from `cfg+0xC`, which is `0` in
  the only config struct on the device and is never written by any code path. The pins that would carry
  CTS/RTS are spent elsewhere — PA0/PA1 drive a pulse at pen-open, PB13/PB14 are host-protocol outputs.
- **No software flow control.** The RX ISR is byte-blind; the parser tests only `0x55`, `0xA0`, and ring
  occupancy; the 256-byte ring overwrites silently.
- **No polling.** The MCU never requests data. There are four USART2 transmissions in a session: a 31-byte
  `HW08`-headed blob at pen-open, a second 31-byte blob on one received-frame condition, one `0x5F` byte
  on a counter-gated retry, and a 32-byte block on a state flag. **None is a request.**
- **No configurable mode.** No rate, period, divider, mode or area register exists anywhere, and no
  branch on any received byte changes timing.

So the digitiser is free-running. It cannot be told to slow down, and it is never asked for anything.

**That is why the ceiling is unfalsifiable from here.** A transmitter that drops on FIFO-full produces
exactly the clean 213 frames/s stream that a source-paced one does. Neither a capture of the report
cadence nor any further reading of this firmware separates them.

---

## 4. Every hypothesis and its verdict

| Hypothesis | Verdict | Standing evidence |
|---|---|---|
| Firmware timer at the measured period | **refuted** (5×) | no timer near 4.74 ms; shortest `osDelay` 50 ms |
| RTX tick quantisation | **refuted** | 1 ms tick, whole-millisecond only |
| USB transport pacing as the caller-side limit | **refuted** | report emitted from the USB ISR; `bInterval=1`; 21 % utilisation |
| Consumer coalescing as a rate limiter | **refuted as limiter** | sticky flags merge, but the loop is ~450× faster than the frame period |
| Drop-on-busy at the endpoint | **refuted as active** | host polls 4.7× faster than frames arrive |
| Checksum / duplicate filter discarding frames | **refuted** | no integrity field exists on the digitiser link |
| Firmware-configured digitiser mode | **refuted** | no mode register; the `02 B2 02 0x` words are **host-bound** |
| EXINT dispatch of pen events | **refuted** | handler table at `0x200015E4` is `.bss` and never written; pins are polled |
| **Wire serialisation** | **live** | 98.9 % of theoretical |
| **Digitiser output rate** | **live** | unobservable from the artifact |

Five of my own claims died during the campaign and are corrections in the record, not silent edits:
`off_20001588` "never written", the "no baud literal" search, `sub_8008C3C` "checksum",
`sub_8009DC8` "patches `wTotalLength`", and the `02 B2` "digitiser handshake".

---

## 5. One finding that may matter more than the ceiling

**The device does not re-send identical reports.** `sub_8006B40` gates every transmission through
`sub_8006B70`, which compares the two pending-report rings via `sub_8008824` (returns 1 on *equal*), and
skips the send when nothing has changed.

So the ~211 Hz figure is the rate of **genuinely distinct report content**, not a USB artefact and not a
poll rate. Whatever produces it is producing real new data 211 times a second, and the host is being told
about every distinct sample.

That makes the measurement trustworthy in a way earlier passes did not establish, and it means the wire
bound and the source bound are both statements about *real samples*.

---

## 6. Paths exhausted

Documented so a later session does not repeat them.

| Approach | Outcome |
|---|---|
| Literal search of flash for baud / descriptor / pointer tables | **structurally invalid** — data is compressed |
| Symlink-style symbol grep for writers | **invalid** — writes go through registers; needed `scripts/fw/memAccess.ts` |
| `awk`/`sed` on the listing by eye | **invalid** — mis-attributed two functions (hex coercion, range-to-EOF) |
| Reading `osThreadNew` to enumerate threads | done — one thread |
| Enumerating `.bss` tables for installers | done — three instruments agree the EXINT table is never written |
| Decompressing `.data` | **done and decisive** |
| Decoding the digitiser protocol | done — 58 types, no counter, no checksum, no mode |
| Tracing pacing capability | done — none exists, four ways |
| Tracing the report path | done — USB ISR → class slot +0x1C → sender |
| Searching for a digitiser part number | nothing — no vendor or part string in the image |

---

## 7. The exact evidence that would break the wall

In ascending cost. The first two are the only ones that matter.

1. **A TX-line capture of USART2 with the MCU's TX idle.** If frames keep arriving at 213/s while the MCU
   sends nothing, the digitiser is self-clocked. If frames stop or change shape when the MCU is silent,
   the cadence is negotiated. *No device write required — this is passive observation.*
2. **A baud-change experiment.** `MOV.W R1,#0x4B00` at `0x08007614` → any other rate, then measure. 115200
   is already the standing default on both channels in `.data`, so the target is known-good for the UART
   itself. If the cadence rises, the wire was binding and the gain is up to 6×. If it does not, the
   digitiser is binding and no firmware change helps. *Requires a patch and `device-write`.*
3. The digitiser controller's datasheet or part number. Nothing in the image names it; the `HW08`
   signature and `0xA0`-tagged frames with a 15-bit packed coordinate and ±60° tilt are consistent with a
   Hanvon-lineage protocol, and consistency is not identification.
4. A second hardware revision to compare against. `XHW-01` is the only device on record.

---

## 8. Optimisation opportunities, graded honestly

| # | Change | Expected benefit | Prerequisite | Confidence it helps |
|---|---|---|---|---|
| O1 | Raise USART2 baud at `0x08007614` | up to 6× at 115200 | patch + `device-write` | **~50 %** — coin flip, and that is the honest number |
| O2 | Determine the digitiser's native rate | decides O1 | item 1 or 2 above | — |
| O3 | Add report/drop counters | converts silent loss into measurement | patch | high value, no rate gain |
| O4 | Deepen EP in-flight queue | none expected | — | **no** — 21 % utilisation |
| O5 | Truncate-and-flag instead of clear-on-overflow | preserves data under stress | patch | only matters if a stall occurs |
| O6 | Byte-granular FIFO push | 2 bytes on a 10-byte frame | patch | no measurable effect |
| O7 | Anything in the RTOS or scheduling layer | none | — | **no** — 450× headroom |

**O1 is the entire firmware-side optimisation surface for throughput.** Everything else either has no
effect at any plausible rate or addresses robustness rather than rate.

---

## 9. Campaign stopping condition

Offline work is exhausted short of the evidence in §7. The statement is not "the digitiser is the
bottleneck" — that was never established and is not established now. It is:

> The system is bounded by either the 19200 serial line or the digitiser's own output rate. The firmware
> contains no mechanism that could bound it in any other way, and no reading of the firmware can separate
> the two. One of them is a one-word change; the other is immovable without new hardware.

Further progress requires a passive line capture (no write, no grant) or a patched baud experiment
(`device-write`).

---

## What this does not grant

No device operation, no firmware write, no protection change, no hardware modification. Every finding
derives from the preserved artifact `XA-f6e8eb565043`. The stock archive is unmodified and
`bun run scripts/acq/verifyStock.ts` reports `archive intact — 0 findings`.
