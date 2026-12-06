---
id: XPD-RES-2026-12-08-a5-instrumentation-modes
kind: research
title: "Device-side telemetry in the two free report bytes, and what the M mode channel can and cannot tell us"
scope: [firmware, usart2, telemetry, report-format, mode-channel, probe-design]
lifecycle: draft
reviewed: 2026-12-08
date: 2026-12-08
baseline: XA-f6e8eb565043
evidence:
  - "static: artifacts/manifests/XA-f6e8eb565043-deco-mw-main-flash-second.md (sha256 f6e8eb56…c850, 131072 bytes; file offset = address − 0x08000000)"
  - "static: .scratch/fw/work/data0x20000000.bin — the decompressed initialised-RAM image; bytes 0x4C..0x6F are the MI_02 report descriptor, and the run baud is 0x0001C200 at 0x20000000"
  - "offline: scripts/telemetry/freeBytes.ts over artifacts/captures/p1-20261206T020502Z-usbpcap-win{A,B,C,D}.pcap — 9677 reports, report ID 2, bytes 10 and 11 zero in 9677 of 9677"
  - "offline: scripts/telemetry/run.ts — fault taxonomy over the transcribed parser and ring"
  - "static: specs/results/2026-12-06-p19-cl61-reconciliation/README.md — the run baud is 115200, 19200 belongs to the host-commanded re-open"
  - "static: specs/results/2026-12-06-p18-mode-channel/README.md — the M channel, its two-record handshake and the absence of a timeout"
  - "static: specs/results/2026-12-06-p20-stall-gating/README.md — 359 missing slots in window C, not periodic, best predictor is the previous hole"
---

# Two spare bytes and one unvalidated mode byte

Labels: **FACT** observed or read from an artifact, **INFERENCE** follows from facts plus a stated
assumption, **UNKNOWN** no instrument on this disk can see it.

## 1. What this dossier answers

The host cannot see what the panel produced. It sees what survived a 256-byte ring, a parser that
clears that ring after every attempt, a report builder with one call site, and a USB endpoint. Every
host-side measurement of loss therefore reasons backwards through a bridge whose behaviour is only
partly known, and two mechanisms remain that the captures cannot separate: the panel stopped
emitting, or the bytes arrived and the firmware threw them away.

There are two report bytes that carry nothing. This dossier specifies what to put in them, proves
with a simulator that the resulting pair separates those two mechanisms, and then turns to the one
undocumented input the firmware exposes — the `M` mode byte — and specifies a probe that does not
rely on guessing what it means.

## 2. The four findings that do the work

**FACT — the two bytes are free, and they are already in the report descriptor.** Bytes 10 and 11 of
the 12-byte MI_02 report are `0x00` in 9677 of 9677 captured reports across four windows. The
descriptor at `0x2000004C` declares `85 02 … 75 08 95 0B … 81 02`: report ID 2, then eleven
one-byte input fields with logical range 0..255. Twelve bytes on the wire, eleven declared fields,
nine used. The telemetry slots are already declared, already transmitted and already paid for. No
descriptor change, no packet-size change, no added polls, no added latency, no change in wire time.

**FACT — the firmware writes them as a literal zero.** `0x080069C4 MOVS R3,#0` then
`0x080069C8 STRB R3,[R4,#0xA]` in the mode-4 arm of `sub_80069A8`; index 11 is written by nothing.
That store is the patch site, and it is a two-instruction hole that a four-byte branch fills exactly.

**INFERENCE (strong) — the pair must be a sequence counter and a wasted-byte counter.** A sequence
counter is the only witness that the firmware built a report; a wasted-byte counter is the only
witness that bytes arrived and were discarded. The simulator shows each alone is blind to the other's
failure class, and the two together decide all three classes.

**INFERENCE (strong) — one lost character is not a one-slot hole, it is a framing collapse.** The
parser never hunts for a header: it takes ring[0] as the header unconditionally and clears the ring
on every attempt. A stream shifted by one byte therefore never realigns, and the model predicts that
a single lost byte ends the stream rather than costing one frame. That makes the second surviving
mechanism in the campaign's shortlist not "a lost character" but "a frame whose type byte the parser
rejects" — which is a panel-side event that costs exactly one slot and leaves the stream aligned.

## 3. The recommended design in one table

| Slot | Content | Why |
| --- | --- | --- |
| report byte 10 | report sequence, mod 256 | proves a report was built; horizon 1.21 s at 211 Hz |
| report byte 11 | bytes discarded without a report, mod 256 | proves bytes arrived and were thrown away; horizon is 25 frames of waste at any rate |
| vendor command `B4 7E` (side channel) | 12-byte report, tag `0xB4`, selector `0x7E`: 32-bit sequence, 32-bit waste, ring-resync count, UART overrun count, build id | no wrap, and the stock host parser already discards every `0xB4` frame |

Nothing else changes. The side channel is a complement, not a rival: it cannot carry per-frame
resolution, and the per-frame bytes cannot carry a 32-bit counter.

## 4. The M channel in one paragraph

`M` is set by `B2 02 MM`, which re-runs the entire panel open — port close, the 19200 re-open, the
GPIO reset pulse, the 31-byte flash record, then the 31-byte RAM record with `M` at index 8 — and
then waits for the panel to echo `M` in byte 8 of a second 13-byte frame. The firmware branches on
`M` zero times: it writes, compares and discards. No timeout, no retry, no watchdog, and while the
handshake is pending no HID input report is emitted at all. The design of the acknowledgement — a
strict echo of the byte just sent — is the signature of a transport-level commit, not of a mode
selection, and that reading is the safest one to plan a probe around.

## 5. Files

1. `01-telemetry-design.md` — the five candidate schemes, what each measures and cannot, wrap
   horizons at 211 Hz and 1000 Hz, the patch specification, and the compatibility impact of each.
2. `02-simulator-and-results.md` — the fault taxonomy, how to run it, the measured detection table,
   and the three things the counters cannot see.
3. `03-mode-byte.md` — what a mode byte plausibly selects in a Hanvon HW08xx-class digitiser, what
   the firmware's own handshake implies about the size of the mode space, and the two records the
   panel actually receives.
4. `04-probe-protocol.md` — the safe enumeration: transport, ordering, per-value recovery, stopping
   rule, and the instrumented handshake that replaces blind probing.

## What this does not grant

No device operation, no firmware write, no vendor request, no flash, no hardware modification. Every
claim is static or offline: the flash image, the decompressed RAM image, four packet captures and a
simulator. `artifacts/blobs/`, `artifacts/stock/` and `artifacts/captures/` were not modified. The
patch and the probe are specifications; both need `device-write`, and the instrumented handshake
additionally needs a flash plan with a recovery image. Results are evidence; work runs from an
accepted plan, never from a result.
