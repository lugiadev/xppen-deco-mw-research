---
id: XPD-RES-2026-12-06-research-frontier
kind: research
title: "Research frontier — what is established, what is unknown, and the six measurements that would move it"
scope: [firmware, report-rate, transport, hardware]
lifecycle: active
reviewed: 2026-12-06
date: 2026-12-06
baseline: XA-f6e8eb565043
evidence:
  - "static: specs/results/2026-12-06-hwcampaign-control/contradiction-ledger.md"
  - "static: specs/results/2026-12-06-hwcampaign-control/evidence-matrix.md"
  - "static: specs/results/2026-12-06-hwcampaign-feasibility/README.md"
  - "device: artifacts/captures/p1-20261206T020502Z-usbpcap-winA.pcap"
---

# Research frontier

The owner asked for this if offline directions were exhausted: a comprehensive statement of what is unknown and
what evidence would be necessary. This is that statement. It is **not** a claim that the objective is impossible.

---

## 1. What is established beyond reasonable challenge

Each of these survived at least one adversarial pass and, where noted, independent recomputation.

| # | Fact | Grade |
|---|---|---|
| 1 | Controller is Hanvon `HW08xx` family, most likely **HW0868** (220 dots/s documented) | **I**, three lines |
| 2 | **USART2 runs at 115200 at boot**, not 19200. 19200 is written only by the host-triggered open sequence | **V**, arithmetic |
| 3 | The link is **~18 % utilised**; capacity at 115200 is 1152 frames/s | **V** |
| 4 | Frames are **10 bytes** with a live payload byte at `buf[9]` | **V**, three proofs |
| 5 | Reports are **frame-locked**, one per panel frame | **V**, single call site |
| 6 | Emission is **~211/s**, period 4.716 ms, identical across windows | **V** |
| 7 | **Stalls are gated by hover state**, not motion: 2 of 9677 holes had the nib down | **V**, ~48× ratio |
| 8 | Stalls are **not periodic** — no timer collision, no frequency hop | **V**, four tests |
| 9 | During a stall the coordinate is **stale-held**, not delayed: 1 period advance in 76 % of holes | **V** |
| 10 | Latency floor **4.71 ms** theoretical / **5.25 ms** realistic; the wire is 90 % of it | **I** |
| 11 | Firmware resampling is **feasible** (38–87 cy/report) and **not worth building** | **V** |
| 12 | The Cortex-M4F **FPU is never enabled**; all firmware code is integer | **V** |
| 13 | The host already resamples to 1000 Hz via OTD's `HoverBridgeResampler` | **V** |

---

## 2. What is genuinely unknown, ranked by how much it would change

### U1 — Does the line go idle during a hover stall? **Decisive, and cheap**

Two mechanisms survive and this separates them:

| Answer | Consequence |
|---|---|
| **The ten bytes arrive during the hole** | a lost character plus parser resync. **Firmware-reachable** — up to **14 % of reports recoverable**, and hover is 76 % of a normal session |
| **The line goes idle in step** | the panel stops sending. **Nothing in this repository can fix it** |

**Instrument:** UART trace of USART2 RX (PA2/PA3) across one hover, ~2 s. Passive. Gate: `hardware-mod`.

This is the highest-value measurement in the project by a wide margin. It decides whether the largest known loss
is fixable.

### U2 — What paces the panel at 211/s? **The real rate question**

The wire can carry 1152 frames/s and is 18 % busy. P7 measured this controller class as capable of ~925 Hz scan.
This unit paces at 211/s. Either the pacing is **configured**, or this part is slower than its class.

**Unknown sub-questions:** is 211 Hz a fixed property of the part, a value set by the open sequence, or a value
set by mode byte `M`?

**Instrument:** the `M` oracle (CL-72) or a line capture during an open sequence. Both gated.

### U3 — What does the open sequence actually do? **Never observed**

The firmware implements two states: default (115200, no blob, **observed streaming**) and opened (19200 + `HW08`
blob + handshake, **never observed**). Every capture is of the default state.

**Unknown:** does opening change the panel's pacing? The vendor's 200 RPS claim matches the opened state's
192/s ceiling, which suggests the opened state is *slower* on the wire — but the panel's behaviour after an open
has never been measured.

**Instrument:** a device cycle with the open command issued, then a capture. Gate: `device-write`.

### U4 — What values does `M` accept? **256 binary questions, unasked**

The panel must echo `M` in byte 8 of the second handshake frame. Each value yields one echo-or-silence answer.
**Unknown:** whether the panel has discrete modes, how many, and whether any changes frame content.

**Hazard, recorded in advance:** no timeout, no retry, no watchdog; while `F0 != 0` the firmware emits no HID
reports at all, and recovery is `B2 02 00` or a replug.

### U5 — Is the part actually HW0868? **Still inference**

Three lines of support: the `HW08` literal, the 220 dots/s envelope with HW0808 excluded, and 19200 being the
family's documented interface rate. **None is physical.**

**Instrument:** a photograph of the sensor-FPC connector area (BGA169 0.5 mm marking plus an adjacent 8/16 MHz
crystal). The TELEC internal photos would have done it; they were retrieved and lost, and that host now 403s.

### U6 — Does the panel's own pacing respond to anything? **Unbounded**

The firmware branches on `M` zero times, so its semantics are entirely panel-side. Whether the panel re-scans
faster under any condition is not observable from this image at all.

---

## 3. The six measurements, ordered by value per unit of effort

| # | Measurement | Settles | Gate | Cost |
|---|---|---|---|---|
| 1 | **UART trace on PA2/PA3 across one hover** | U1 — is the 14 % hover loss firmware-fixable? | `hardware-mod` | 1 clip, 2 s |
| 2 | **`M` oracle sweep** | U4 — does the panel have modes? | `device-write` | 1 cycle per value, recoverable each time |
| 3 | **Capture after an open command** | U3 — does opening change pacing? | `device-write` | 1 cycle |
| 4 | **Photograph the FPC area** | U5 — is it HW0868? | `hardware-mod` | 1 photo |
| 5 | **Read `USART2+8` live** | confirms U2's rate directly | `device-write` | trivial |
| 6 | **Second hardware revision** | whether 211 Hz is part-lot behaviour | purchase | — |

**Measurement 1 is worth more than the other five combined.** It is passive, it needs no firmware, and it
converts the largest known loss from "unknown" to either "fixable" or "not ours".

---

## 4. What has been ruled out, so it is not re-attempted

Firmware timer at the report period · RTOS scheduling · USB transport pacing · consumer coalescing · endpoint
busy drop-on-conflict · checksum/filter discarding · firmware-configured panel mode · EXINT dispatch of pen
events · duplicate suppression · the wire as bottleneck · the wire at 19200 · 9-byte frames · dual-chip
architecture as cause · interpolated resampling as a win · periodic stalls · speed as the stall predictor.

Each has a `CL-` entry with the evidence that killed it. A future session should read the ledger before proposing
any of them again.

---

## 5. Honest statement of where this stands

**The objective — genuine native throughput above 211 Hz — is not achieved and not shown to be achievable.**

What the campaign did establish is that the ceiling is **not** where the project assumed it was for sixteen turns.
It is not the wire (18 % busy), not the scheduler, not the firmware, not the USB stack, and not the transport
protocol. Two candidates remain, and both are **outside the firmware image**:

1. **The panel's own pacing** — 211/s against a class capability of ~925 Hz scan, with unknown configurability.
2. **Hover-state sample loss** — 14 % of reports, gate identified, mechanism not yet separated.

Both need the same class of instrument: **a probe on a pin.** No further reading of this firmware image will
distinguish them, and the campaign has now produced that conclusion from four independent directions.

---

## What this does not grant

No device interaction, no firmware write, no flashing, no protection change, no hardware modification. Local Git
operations only. The stock archive is unmodified and `bun run scripts/acq/verifyStock.ts` reports `0 findings`.
