---
id: XPD-RES-2026-12-06-hwcampaign-controller-convergence
kind: research
title: "Controller identified as Hanvon Pentech HW0868 (220 dots/s), payload confirmed as Wacom ISDV4 encoding, and the measured rate lands at 96 % of the controller maximum and 99 % of the wire"
scope: [hardware, transport, report-rate]
lifecycle: active
reviewed: 2026-12-06
date: 2026-12-06
baseline: XA-f6e8eb565043
evidence:
  - "static: artifacts/manifests/XA-0f845c07784c-p1-a.md"
  - "device: artifacts/captures/p1-20261206T020502Z-usbpcap-winA.pcap"
  - "static: specs/results/2026-12-06-hwcampaign-w7-lineage/README.md"
  - "static: specs/results/2026-12-06-hwcampaign-w8-hardware/README.md"
  - "static: specs/results/2026-12-06-hwcampaign-baseline-reaudit/README.md"
---

Grades: **verified**, **inference**, **unknown**.

---

> **QUALIFIED 2026-12-06.** The convergence below holds for windows **A and B only**. W16's
> independent recomputation shows the rate **is not constant**: window C runs at **182 Hz** — 83 % of the
> controller max and 85 % of the wire — with a stall rate climbing 3/s to 30/s. A fixed ceiling does not
> explain a rate that varies 182–211 Hz and drifts within a window. See **CL-24**. The arithmetic here is
> correct; its generality is not.

## 1. The controller: Hanvon Pentech HW0868 — inference, strong but not confirmed

W8's identification, graded **speculative but well-supported**:

| Property | HW0868 | Source |
|---|---|---|
| Class | EMR "AIO tablet controller", single die, BGA169, 0.18 µm, 3.3 V | vendor documentation |
| Scan points | 92 | vendor documentation |
| Host interfaces | **I²C, USB, UART** | vendor documentation |
| Pen support | analogue **and** digital | vendor documentation |
| **Max rate** | **220 dots/s** | vendor documentation |
| Sibling | HW0808 — 133 dots/s, 2048 LPI, ±20° tilt | excluded on its own datasheet |

What holds it up:

- The firmware's **only** digitiser configuration literal, at `0x0800A728`, begins `48 57 30 38` = ASCII
  **`HW08`**. `HW08xx` is Hanvon Pentech's entire documented EMR controller family.
- The USB manufacturer string is `Hanvon Ugee`; UART is a documented HW0868 interface; the link is
  USART2 8N1.
- Every published number for this class sits inside HW0868's envelope and outside HW0808's: 5080 LPI
  (0808 = 2048), ±60° tilt (0808 = ±20°), ~200 RPS claimed (0808 = 133), 10 mm read height (0808 = 15/5).
- A third-party project (Patchouli) states of XP-Pen X3 technology that "the tablet runs on an IC called
  Hanvon HW0868" — no model named, so this corroborates the family, not the part.

**What is not established:** that this exact unit carries that exact die. Confirming it needs a
photograph of the sensor-FPC connector area (BGA169 0.5 mm marking plus an adjacent 8/16 MHz crystal).
That is `hardware-mod` territory.

### The FCC route, and what it settled

`2AKDT-IT1060B` lists **`IT850B` among its series models** — the owner's model designation, in a public
certification record, with identical circuit/PCB/electricals to the filing's tested unit. That confirms
the model is covered by that grant.

It does **not** name the silicon: Block Diagram, Schematics and Operational Description are
**metadata-only** for this filing, and the internal photographs (3 pages, `BL-SZ2190319-AI`, captioned
"MAIN BOARD TOP VIEW / RF Chip") have no reachable image, only a text layer.

Access note for future sessions: `fccid.io`, `fcc.report`, `fccid.ai`, `device.report`, `fccinsights`,
`www.fcc.gov/oet/ea/fccid`, `apps.fcc.gov` exhibit endpoints and several proxies all returned 403/429/522.
**`r.jina.ai` fronting `fccid.io` worked** and exposes exhibit lists, grants and PDF text layers. Do not
repeat the blocked list.

---

## 2. The payload is Wacom ISDV4 encoding — bit-identical

W7 matched the pen payload against open-source driver parsers rather than by eye:

| Element | Observed | Wacom ISDV4 / W8001 `parse_pen_data()` |
|---|---|---|
| X/Y assembly | four 7-bit bytes at fixed shifts | same shifts, bit-identical |
| Low bits per axis | two bits from a trailing flag byte, same bit positions | identical |
| Tilt | two 7-bit fields, **64 = flat** | identical |

And the **coordinate space matches Hanwang Art Master**: the firmware divides by `0x5750`/`0x3692`, and
`hanwang.c` declares the Art Master III 0906 with `max_x = 0x5757`, `max_y = 0x3692` — Y exact, X within
7 counts of 22352 (**0.03 %**), both 1.6000 aspect.

So this is a **Wacom-ISDV4-derived payload in a proprietary XP-Pen frame**, sized to Hanwang Art Master
geometry. The framing itself (`0xC0|code` over 58 codes, binary `02 Bx`, a dedicated `0xA0` class) matches
nothing public — a clean negative.

**The UC-Logic / Ugee lineage is refuted at the transport layer**: that family is USB HID only. There is
no tty, baud or UART code anywhere in `hid-uclogic*`. The vendor string `Hanvon Ugee` is a USB descriptor,
not a supplier declaration.

---

## 3. Two corrections to my own field map

**The "15-bit absolute position" is pressure.** W7's cross-check against open input stacks is decisive:
the field at context `+0x12/+0x13` lands in `report[6..7]`, which OpenTabletDriver masks `& 0x1FFF` as
pressure. And `report[1]` carries the digitiser's *type* byte — OTD classifies `0xC0` as out-of-range and
`0xF2` as idle, and the firmware independently emits `0xC0` on an out-of-range buffer plus a periodic
`02 F2` frame. Two independent witnesses agreeing on one code space.

So the frame mapping is:

| Report byte | Meaning |
|---|---|
| `[1]` | type code (`0xC0` out-of-range, `0xF2` idle, …) |
| `[2..3]` | X |
| `[4..5]` | Y |
| `[6..7]` | **pressure** (not position) — 15 bits |
| `[8..9]` | tilt |

My passes 2–5 labelled `+0x12/+0x13` as a 15-bit coordinate. It is pressure. Withdrawn.

**Resolution is 110.0 counts/mm, not 5080 LPI.** `22352/203.2` and `13970/127` both give 110.0
counts/mm = **2794 LPI**, 0.0091 mm/count. The 5080 LPI figure in the P1 baseline is the *host* scale
after the router's ×20/11 multiply, not the panel. **Any quantisation analysis built on 5080 LPI is off
by a factor of 1.818.**

---

## 4. Frame size is settled by arithmetic, and it kills a 10-byte assumption

W7 computed a wire bound from a **10-byte** frame: `19200/(10×10) = 192.0` frames/s. That would cap the
link below the measurement. Testing it against the capture data:

| Window | Distinct reports in 12 s | 10-byte capacity | 9-byte capacity |
|---|---:|---:|---:|
| A | 523 | 2304 ok | 2560 ok |
| **B** | **2466** | **2304 — EXCLUDED** | 2560 ok |
| C | 2179 | 2304 ok | 2560 ok |
| D | 1652 | 2304 ok | 2560 ok |

**Window B carried 2466 distinct reports in 12 seconds. A 10-byte frame at 19200 8N1 can carry at most
2304.** The 10-byte hypothesis is arithmetically impossible; frames must be **9 bytes or fewer**, giving a
capacity of 2560.

So the wire bound is **213.33 frames/s**, not 192.0 — which restores agreement with the measured 210.91 Hz
and with the earlier 91.6-bit computation.

---

## 5. The convergence — the headline

Two independent ceilings, both documented or derived, both essentially at the measured value:

```
measured emission          210.91 Hz
9-byte wire capacity       213.33 frames/s    →  98.9 % utilised
HW0868 documented max      220 dots/s         →  95.9 % of controller maximum
```

**The device is running at 96 % of its controller's documented maximum, and the serial link is 99 %
utilised carrying it.** The two limits are within 3 % of each other, and the measurement sits between
them.

This is the most informative single result of the campaign, and it reframes everything:

- The design is **not** leaving performance on the table through firmware inefficiency.
- The 19200 rate and the ~211 Hz stream are **matched to each other and to the silicon**.
- There is no meaningful headroom to recover by tuning a constant. Raising the baud cannot exceed 220
  dots/s, and 220 dots/s is only **4.3 %** above the current rate.
- **The maximum achievable genuine native report rate for this architecture is approximately 220 Hz**, and
  the device is already delivering ~211.

If that identification is right, the answer to "what is the ceiling" is: **~220 Hz, and the device is at
96 % of it.** The remaining 4 % is the only prize, and it is smaller than the measurement uncertainty.

**Confidence caveat, stated plainly:** the 220 figure is a **vendor documentation** number for a part that
has not been physically confirmed on this unit. If the actual controller is a different HW08xx variant,
the ceiling moves. HW0808 would be 133 dots/s — *below* the measured rate, which would exclude it. So the
measurement itself argues against the slower sibling and for HW0868.

---

## 6. What this does to the optimisation question

| Option | Verdict after this |
|---|---|
| Raise USART2 baud | **worth ≤ 4.3 %** even if the controller followed perfectly; it probably cannot |
| Any firmware scheduling change | **worth 0** — 0.22 % compute, 21 % USB utilisation |
| Digitiser mode command | **none documented on any candidate**; the only configurable field is the excitation set (167–667 kHz carrier), which is *not* a rate control and must not be quoted as one |
| A faster device | the only route to materially more than 220 Hz |

And a note on the Wacom-serial lineage that matters for method: that family's protocol 4 does have an
ASCII `IT0\r` "transmit at max rate" command, plus `ST`/`SP` flow, `SR`/`IN0` continuous-vs-incremental
and `ZF1` Z-filter. **This device speaks none of it** — it uses binary `02 Bx`. That proves such a
register *can* exist in a digitiser of this class; it is not evidence this one has it. Keeping that
distinction is the whole difference between a lead and an assumption.

---

## What this does not grant

No device interaction, no firmware write, no flashing, no protection change, no hardware modification.
Public-source research and offline analysis only. The stock archive is unmodified and
`bun run scripts/acq/verifyStock.ts` reports `archive intact — 0 findings`.
