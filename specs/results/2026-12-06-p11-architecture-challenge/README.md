---
id: XPD-RES-2026-12-06-p11-architecture-challenge
kind: research
title: "Adversarial challenge to the architecture consensus: the HW08 anchor, the 19200 family rate, the dual-chip tier, and the 220 dots/s hinge"
scope: [hardware, transport, report-rate, firmware, method]
lifecycle: active
reviewed: 2026-12-06
date: 2026-12-06
baseline: "XA-f6e8eb565043 (code region byte-identical to XA-e9f12ebab458 across 0x000000..0x00B000)"
evidence:
  - "static: artifacts/blobs/deco-mw/ic902-main-e9f12ebab458.bin — sha256 e9f12eba…2711cd, 131072 B; re-hashed this session"
  - "static: artifacts/blobs/deco-mw/ic902-main-f6e8eb565043.bin — sha256 f6e8eb56…a4c850; 128 bytes differ, none inside 0x3800..0x00B000 (re-measured)"
  - "offline: artifacts/captures/p1-20261206T020502Z-usbpcap-win{A,B,C,D}.pcap — re-decoded this session with scripts/bench/usbpcapReader.ts"
  - "static: specs/results/2026-12-06-campaign-w3-digitiser-protocol/README.md — parser gates, baud call site, host command surface"
  - "static: specs/results/2026-12-06-hwcampaign-w13-siblings/README.md — stock vs patched rate table, OTD OutInit"
  - "static: specs/results/2026-12-06-hwcampaign-control/contradiction-ledger.md — CL-18, CL-24, CL-26, CL-46, CL-47"
  - "static: specs/devices/XHW-01-deco-mw.md — endpoint table, firmware acquisition chain"
---

Grades: **verified** (re-measured from the artifact this session), **inference**, **unknown**.
No device was touched. `artifacts/` was read only. Working scripts live in `.scratch/review/`.

---

## Summary

The consensus I was asked to break is **already superseded by its own record**: `CL-24` withdrew the
"single rate" reading, `CL-46` made `220 dots/s` the project's single hinge and left it open, and
`CL-47` proposed the baud probe that the brief still lists as a settled "no". So the brief is attacking
a position the repository no longer holds. That is itself the first finding.

Against the live record, four things hold and two break.

**Hold:** (i) `HW08` at `0x0800A728` is deliberate, not coincidence — I can now say that with a
quantitative census rather than a shrug; (ii) the link really is 19200 and the MCU really is a
fixed-rate slave, strengthened from "documented family rate" to "measured by the link working";
(iii) the wire frame really is at most 9 bytes, because 10 is arithmetically excluded by window B.

**Break:**
1. **The 9-byte frame that produces the "99 % of the wire" headline was never actually established
   at 9 — only at ≤ 9.** At 8 bytes the capacity is `240/s`, the link drops to `85.6 %` utilisation,
   and the whole "saturated wire" reading evaporates. Worse, an 8-byte frame is the *only* byte-aligned
   size that lets HW0868's documented `220 dots/s` fit on a 19200 8N1 link at all. The consensus's own
   two ceilings are not converging; they are over-constrained by 3.1 %, and the frame-length assumption
   is the slack that hides it.
2. **"Dual-chip, therefore an architectural tier" is an artefact of which firmware the community
   patched.** Within this family, single-chip devices ship at the *same* 200–266 RPS band as this
   dual-chip unit; they only exceed it under community custom firmware. A hard architectural ceiling
   also does not produce a rate that drifts 182–211 Hz with a climbing stall rate.

The single cheapest decisive observation remains a logic-analyser capture of PA2/PA3 at session open.
It is not available offline. The cheapest *free* correction is arithmetic, and it is in §7.

---

## 0. Corrections to the brief before anything else

| Brief says | Repository says | Source |
| --- | --- | --- |
| "Therefore the ~211 Hz measured rate is at ~96 % of a documented controller maximum" | True for windows A and B only; window C is 182 Hz = 83 % | `CL-24` |
| "Conclusion recorded: no firmware lever materially raises the rate" | `CL-46` records 220 dots/s as **open and outranking CL-24**; `CL-47` records the baud probe as **proposed, gated** | ledger |
| "the ~211 Hz measured rate" | There is no single rate: 210.99 / 210.90 / 182.17 / 202.33 Hz across four windows 12 s apart | re-measured, §6 |

Attacking the brief as written would be re-litigating a verdict the project already overturned. What
follows attacks the **live** chain, which is narrower and, in one place, still wrong.

---

## 1. (a) Is the `HW08` identification sound?

### 1.1 The coincidence hypothesis is dead. I measured it rather than asserting it.

`FACT` (`static:`, re-measured this session on `XA-e9f12ebab458`):

| Test | Result |
| --- | --- |
| `48 57 30 38` occurrences in the whole 128 KiB | 2 — `0x0A728`, `0x0A9EA` |
| `AA 55 55 AA` occurrences | 2 — `0x0A72C`, `0x0A9EE`; **both immediately follow a `HW08`** |
| Maximal alphanumeric runs ≥ 4 bytes in the application region `0x03800..0x0B000` | **71**, of which the large majority are code noise (`FAFGF`, `pGpGp`, `SNMMQH`, `AAaB`) and only five are real strings (`Config`, `Interface`, `ArteryTek`, `Custom`, `Deco`) |
| Four-byte sequences matching `[A-Z][A-Z][0-9][0-9]` — the shape of `HW08` — **in the entire 131 072-byte image** | **exactly 2**, at `0x0A728` and `0x0A9EA`. Both are `HW08` |
| Code references to `0x0800A728` | **exactly one**: literal-pool slot `0x075F8` (holds `28 a7 00 08`), loaded by `LDR r1,[pc,#0x10]` at `0x075E6`, then `MOVS r0,#1` / `MOVS r2,#0x1F` / `BL sub_80071A8` at `0x075EE` |

The honest version of the argument is *not* "four ASCII bytes are rare" — they are not, and there are
71 alphanumeric runs in the application region alone, most of them noise. The argument is that the
**shape** is rare: across the whole image, two four-byte sequences match `two capitals followed by two
digits`, and both are this same token, both followed by the same `AA 55 55 AA` magic. A shape that
occurs twice in 131 KiB, twice with the same suffix, zero times anywhere else, is not a lottery win.
The four bytes are deliberate, they are read **as data** (a 31-byte buffer handed to a blocking byte
loop), and they are not instruction fragments. `INFERENCE` → `verified`: the tag is real.

### 1.2 But the repo's own string-scan method is demonstrably fallible in this exact image

This is the part of `W8` I would put a red line through. At `0x08009D30` a plain ASCII scan reads
**"Decoo MW"** — eight bytes, `44 65 63 6f 6f 20 4d 57`. It is not a string. It is code, and the
neighbouring run at `0x08AF0` shows the mechanism plainly:

```
0x08AF0  80 06 03 01 30 30 30 30 30 30 30 30 30 30 00 00   ....0000000000..
0x08B00  44 65 63 6f 0b 80 06 02 6f 20 4d 57 01 46 18 48   Deco....o MW.F.H
```

`80 06 03 01` and `80 06 02` are `GET_DESCRIPTOR` setup packets living inside the instruction stream;
`Deco` and `o MW` are immediate operands either side of one. The string is assembled at runtime from
inline immediates, exactly as `XHW-01` records. **An ASCII run in this image can be pure coincidence and
I have a worked example of it.**

That does not damage the `HW08` finding — the `HW08` bytes are *loaded and copied*, not executed, which
the `0x075E6` chain proves. It damages the *method*, and `W3 §9` leans on the same scan ("ASCII strings
≥ 6 bytes, whole image") to conclude what is and is not in the firmware. Any future negative
("nothing in the image names the digitiser") inherits that fallibility.

### 1.3 The counter-hypotheses that survive

| Hypothesis | Status | Why |
| --- | --- | --- |
| `HW08` is an accidental magic number | **refuted**, §1.1 | uniqueness + shared magic + code reference |
| `HW08` is this board's hardware revision (`HW` = hardware, `08` = rev) declared *to* the panel | **open, low prior** | no code selects a config by this tag; a single literal with a single reference has no selector behaviour, and a board revision is normally reported to the *host*, not to a sensor |
| `HW08` is a **format/container marker**, not a part or a revision | **open, and under-weighted in the record** | the second copy at `0x0A9EA` sits in a data region with **zero references at all** — no 32-bit-aligned word anywhere in the 131 072-byte image points into `0x0800A8C0..0x0800AAA0` — and it carries a *different body* after the same 8-byte header. A header reused across two blobs with different bodies is the shape of a **format tag**, not a part number |
| `HW08` names the Hanvon EMR family (consensus) | **open, best fit** | it is the only reading that explains a 4-byte truncation of `HW0868`-style part numbers |

### 1.4 The circularity nobody has named

`W8 §2.1` lists "four independent fits and one gap", and the convergence dossier repeats the argument
as if it were corroboration: *every published number sits inside HW0868's envelope and outside HW0808's.*

That is not corroboration. HW0868 was selected **because** it fits those numbers, from a candidate set of
**two**, using the same five numbers. A post-hoc fit of one candidate against one data point in a
two-candidate set carries at most one bit of evidence, not five. The fifth "fit" (`10 mm` reading height)
is a **product spec from xp-pen.com**, not a measurement, so it is not independent of the numbers the
candidate is being tested against — it is the same number.

`INFERENCE`: the literal supports **the Hanvon `HW08` family**. It does not support **HW0868 over
HW0868's successors**, and no source in this repo names a part. `W8` already grades it "speculative";
the convergence dossier then *uses* it as if verified. That upgrade is the error.

---

## 2. (b) Is "19200 is the family rate" load-bearing?

### 2.1 The premise is stronger than the record claims, and I can strengthen it further

`W3 §1` records `sub_8006B28(1, 0x4B00)` at `0x08007618` as the **only** baud value in the image, with
`sub_8007000(1)` arming the port and no later re-arm restating a baud. I checked the surrounding claim
independently and it survives:

`FACT`: no 32-bit literal in the image equals 9600, 19200, 38400, 57600, 115200, 230400, 460800 or
921600. The baud is therefore passed as a 32-bit immediate (`MOVW/MOVT`), which is consistent with a
single call site and inconsistent with a table of selectable rates. `FACT`: `0x40004400` appears as a
literal exactly twice (`0x050CC`, `0x071A4`); the pool at `0x050CC` holds a five-entry table
`0x40004400, 0x40004800, 0x40004C00, 0x40005000, 0x40013800` — USART2/3, UART4/5, USART1 — so port
selection is table-driven and the rate is not part of the table.

So: **the MCU configures a fixed receiver at 19200 once, at pen-open, and has no auto-baud, no
re-lock, and no frame-error recovery path that re-learns a rate.** Under those conditions the link can
only deliver decodable frames if the panel is already transmitting at ~19200. The capture confirms it
does: 58-slot type dispatch decodes cleanly, coordinates move smoothly, pressure behaves.

That upgrades the premise from *"19200 because that is the family rate, per secondary sources"* to
**"19200 because a fixed receiver only works at the panel's rate, and it works"**. The premise is fine.
The label was the weak part, not the fact.

### 2.2 What the evidence does **not** say

"No auto-baud" says the **MCU** cannot adapt. It says nothing about whether the **panel** can. Those are
different ends of one wire, and the record conflates them in exactly one place — `CL-47`:

> Reconfigure USART2 to 115200 first, then send the 31-byte `HW08` init blob. If the panel locks to the
> new rate and responds…

**This probe cannot return a clean negative.** If the panel does not follow, the MCU goes deaf, the
parser never sees a valid preface, and the rim of the ring is flushed by `sub_8007108(1)` forever. The
observed result is *silence*. Silence is produced by every one of: panel did not follow; panel followed
but now needs an init it never got; panel followed and the MCU's divisor computation is wrong; init blob
was never delivered because the transmit path now runs at the wrong rate. `CL-47` cannot distinguish
them, and it costs a `device-write` cycle plus a recovery risk that `CL-17` already records as real.

**A strictly better probe exists and costs the same:** halve the rate (`9600`) instead of raising it,
keep everything else identical, and send the blob. The failure mode is again silence; the **success**
mode is unambiguous — the stream drops to ~96 frames/s and is visible in one 12 s capture. At 115200 an
adaptive panel either overshoots into garbage or lands somewhere unreadable; at 9600 an adaptive panel
can only land at 9600. The downward probe has a distinguishable positive and imposes no over-drive on
anything. If the panel follows *down*, the rate is negotiable and the whole `A1`/`A3`/`A4` family opens;
if it is silent, the panel is the clock master and only hardware-tier options remain.

Either way the probe is `device-write`-gated and not mine to run. **The methodological point stands:
`CL-47` as written cannot falsify its own hypothesis.**

### 2.3 The over-constraint — this is the part that actually breaks

`FACT`, trivial arithmetic, and the strongest single objection in this dossier:

```
9-byte frame, 8N1          90 bits
wire capacity @ 19200      19200 / 90        = 213.333 frames/s
HW0868 documented max                         = 220 dots/s
220 dots/s on that wire    needs 220 × 90      = 19,800 bit/s
available                                      19,200 bit/s
deficit                                          3.13 %
```

The convergence dossier presents `213.33` and `220` as **two independent ceilings 3 % apart with the
measurement sitting between them**, and reads that as design intent. The same three numbers read the
other way: **HW0868's documented maximum is 3.1 % above the maximum its own documented interface can
carry at the rate this firmware configures.** Two numbers that cannot both be satisfied are not
corroboration of one another.

This forks, and the fork is the campaign:

| Branch | Consequence |
| --- | --- |
| `220` is a **scan** rate and the `dots/s` column is a die spec, not a wire spec | the wire bound is the binding constraint and a faster link is worth something — `A1`/`A3`/`A4` live |
| `220` is a **transmission** rate | then 19200 is *below* the part's capability by 3.1 %, which is the strongest in-repo argument that 19200 is a conservative firmware choice rather than a family ceiling |
| frame is **8 bytes**, not 9 | capacity `240/s`, `220` fits comfortably, the link is `85.6 %` loaded, and the "99 % of the wire" headline is dead |

`CL-46` asks the first of these questions. Nobody has written down that **the two published numbers are
mutually unsatisfiable at the configured rate**, which is a stronger statement than "one of them might
be a scan rate".

---

## 3. (c) Is "dual-chip therefore slow" safe?

No. The inference is not merely uncorroborated — **the project's own sibling table refutes its logic.**

`FACT` (`W13 §1`, `W13 §3`), all single-chip `IC901`/`IC902`/`IC903` devices:

| Device | Silicon | XP-Pen headline | Stock measured | Community CFW |
| --- | --- | ---: | ---: | ---: |
| Deco Mini 7 | `IC901` single-chip | 220 RPS | ~220–240 Hz | **340 Hz** |
| Deco Fun XS | `IC902` single-chip | ≥200 RPS | ~240 Hz | 280 / 330 Hz |
| Deco 01 V3 | `IC902`/`IC903` | 220 RPS | 220–266 | **500 Hz** |
| Deco MW | `AT32F415` + `HW08xx` dual-chip | 200 RPS | **211 Hz** | none exists |

Read the *stock* column. The single-chip devices ship in the **same 200–266 band** as the dual-chip
unit. They only leave it under firmware somebody wrote.

That makes the causal claim backwards. What correlates with ">250 Hz" across this family is not
"single die" — it is **"a community member reverse-engineered the firmware"**. `IC901` is a well-mapped
MIPS32 part with three public CFW projects; the `UG904`/`AT32F415` platform has none, and `CL-17` says
the flash layout itself makes one dangerous. The comparison set is selected on the dependent variable.

Three consequences:

1. **"Stock rate ≈ silicon ceiling" is false in this family.** On `IC901` the gap between XP-Pen's
   headline and the achieved CFW rate was **+55 %**. A device sitting at 96 % of a *documented* number
   is therefore not evidence of a *die* ceiling; it is evidence that the product was configured to the
   same marketing band as everything else.
2. **A hard architectural ceiling does not produce a distribution.** `CL-24` records the rate varying
   182–211 Hz across 12 s with a stall rate climbing from 3/s to 30/s in window C. A tier boundary is
   a bound; a bound with a 16 % spread and a monotone drift is a control input. Something is modulating
   this rate and it has not been identified.
3. **Whether any dual-chip device exceeds 250 Hz is `unknown`, not "no".** The search behind `W13 §5`
   is honest about its reach ("across all inspected public sources") but the conclusion in the
   convergence dossier reads as a property of the architecture. It is a property of the corpus. I did
   not extend that corpus in this pass — no network tool in this session — so I record it as a gap in
   the evidence, not as a counter-example.

**Where the consensus survives:** the *classification* is right. This unit is dual-chip; the fast
siblings are single-chip; `XHW-01` is not silently one of them. The classification survives. The
**causal tier** built on top of it does not.

---

## 4. (d) Is `220 dots/s` over-read?

Three distinct problems.

**4.1 There is no test condition and no definition.** The vendor parameter table publishes a column
headed "max report rate", a value `220 dots/s`, and no measurement method, no register, no mode, no
temperature, no interface. `W8 §4` already notes that no rate *setting* is published for any candidate.
The number has the epistemics of a marketing row, not a datasheet electrical characteristic. `FACT`
about the document; `unknown` about the die.

**4.2 The exclusion of `HW0808` is definition-dependent and may be circular.** The argument is:
*measured 211 Hz exceeds `HW0808`'s `133 dots/s`, therefore `HW0808` is excluded.* That works only if
one "dot" means one frame on the wire.

I split the four windows by report type this session. `FACT` (`offline:`, re-decoded):

| Window | reports | type `0xA0` | type `0xA1` | `0xA0` pressure | `0xA1` pressure |
| --- | ---: | ---: | ---: | --- | --- |
| A | 2534 | 1616 (63.8 %) | 918 | **constant `0x2000` = 8192** | 8213..10991, varying |
| D | 2427 | 562 (23.2 %) | 1865 | constant `0x2000` | 8556..15495, varying |

So the stream is two interlaced classes: a hover class with a **pinned pressure word** and a contact
class with real pressure. If the vendor's "dot" counts only pressure-bearing records, window A's dot
rate is **76.4/s** and `HW0808`'s 133 is *not* excluded. If it counts every frame, 211 excludes it.
**The exclusion of the slower sibling rests on an undefined word.** That is a real hole, and it is
cheap to state even if it is not cheap to close.

**4.3 The 96 % figure mixes instruments.** The chain computes `210.91 / 220 = 95.9 %`. `210.91` is a
**host HID delivery cadence**; `220` is a **panel dot rate**. `R10` forbids exactly this substitution in
its second sentence. The like-for-like numerator is the *distinct-sample* rate on the wire, which is
`205.48 Hz` in window B (my re-measurement; see §6), giving `205.48 / 220 = 93.4 %` and
`205.48 / 213.33 = 96.3 %` of the wire. The error is small — 2.5 points — but it is the same class of
error `R10` was written to catch, and it is the class that produced the "99 % of wire" figure: at the
delivery rate the wire looks `98.9 %` full, which is impossible, because a wire cannot be fuller than
the samples it carries.

---

## 5. (e) Mechanisms nobody has considered

### 5.1 The host command surface has never been exercised — and the capture proves it

`FACT` (`offline:`, re-decoded this session). Across all four captures, the **only** packets that are
not `EP 0x83` completions are six records per file:

```
GET_DESCRIPTOR(DEVICE   )  bmRequestType 0x80 bRequest 0x06 wValue 0x0100 wLength 18
GET_DESCRIPTOR(CONFIG   )  bmRequestType 0x80 bRequest 0x06 wValue 0x0200 wLength 91
SET_CONFIGURATION          bmRequestType 0x00 bRequest 0x09 wValue 0x0001 wLength  0
```

**No `SET_REPORT`. No class request. No OUT URB on `EP 0x03`. Nothing on `EP 0x81` or `EP 0x82`.**
Zero host→device application traffic exists anywhere in `artifacts/`.

The leading benign explanation is that `captureP1.ps1` ran without OpenTabletDriver attached. But the
consequence is not benign for the argument:

- `W13 §1` records OTD's init report for this PID as `OutInit = "ArAE"` = `02 B0 04`.
- `W3 §7.2` records that `sub_800A29C` dispatches host byte `[1]` over `0xB0..0xB9`, plus `0xCC` and
  `0xFE`, and that `0xB0` writes `0x20000288[0]` = the **host report-format selector**, `0xB4` performs
  two opaque setting stores, and `0xB8`/`0xFE` raise events.
- Therefore **eight of nine opcodes on a live, host-reachable firmware surface are undriven in every
  artifact this project owns**, and the one opcode the vendor's own driver uses (`0xB0`) has never been
  observed on the wire here.

Every statement in the record of the form "the host cannot change anything" is an inference from
firmware structure. It has never been *tested*. And this is the one lever in the whole system that
needs no flash, no screwdriver and no gate above `device-write`-free operation: it is the interface the
official driver already talks to.

Risk is not zero and must be stated: `XHW-01` records a seven-minute wedge from a host-side
`HidD_GetIndexedString` loop on `MI_02`, recovered by one replug. Any sweep must be one command per
second, abort on the first missed report, and treat replug as the recovery — not `exit-dfu`, which has
**never succeeded on this unit, three attempts, three failures.**

### 5.2 The report-format selector changes what every bandwidth number means

`0xB0` selects one of three emit layouts (`W3 §7.2`): report id 9 (8 B), report id 7 (10 B) with a
`0x60/0xE0` remap, and report id 2 (12 B) with the ×1.818 scaling. All four captures are **layout 4
only**. Every bandwidth and utilisation statement in the campaign is written against one of three
layouts, and the other two have never been recorded. That does not change the USART2 wire; it changes
the `HID` side of every "the MCU is only 21 % busy" claim.

### 5.3 The one unexplained field in the only configuration frame

`FACT` (`static:`, re-measured): blob bytes at `0x0A728`, offsets `14..15` = `10 4b` → `0x4B10` = 19216.
`W3 §6.1` reads this as "one bit-rate step above 19200", graded low confidence.

I tested that field against the obvious alternative — that it is an integrity check — and it is not:
eight CRC-16 variants (CCITT-FALSE, XMODEM, X25, KERMIT, MODBUS, ARC, USB, DNP) across ten different
prefix lengths, plus 8-bit and 16-bit additive sums, produce no match for `0x4B10` or `0x104B`.
`0x4B10` is a **data field**.

It is also not a plausible divisor (no realistic `PCLK / 19216` yields a clock) and not a plausible baud
for a 16-bit baud register, because 19216 ≠ 19200 and no firmware writes its own divisor from a baud
register value. So the field is **unexplained**, it sits in the only frame that ever configures the
panel, and it is the only 2-byte field in this firmware that could name a rate. Nothing has tested it.
`W3 §8` is right that there is no rate register in the *code*; that is not the same as "there is no rate
field in the *blob*", and the blob is 23 bytes of which `04 00 00 00`, `d8 00`, `45 44` and the tail
zeros are equally unread.

### 5.4 The mechanism that actually matters, and nobody has named it

`W3 §2`, marked verified: *"Every parsed buffer is followed by `sub_8007108(1)`, which drains the port-1
ring — one buffered chunk yields at most one frame."*

If that is right, **the firmware's bridge is lossy by construction.** When the panel runs ahead of the
parser, the surplus frames are discarded, not queued. That has three effects nobody has drawn:

1. **It makes "the rate is the panel's" unfalsifiable from USB data.** A panel emitting 300 frames/s
   into a parser that services one frame per wakeup looks *identical at the HID endpoint* to a panel
   emitting 211.
2. **It is a live explanation for `CL-24`.** A climbing stall rate with a dropping emission rate is
   what a lossy drain looks like when the producer speeds up, not what a hard ceiling looks like.
3. **It relocates the measurement problem.** Any future rate work must instrument the RX ring or the
   wire. Instrumenting the HID endpoint measures the bridge, not the panel — which is the same error
   `R10` names, one layer deeper than the record currently applies it.

I have not independently disassembled `sub_800990C`'s drain in this pass; I am quoting a row the record
marks verified and drawing the consequence. **Flagging it as the highest-value thing to re-verify**,
because the conclusion is large.

---

## 6. Where the consensus survives, and what nearly broke it

I re-decoded all four captures with `scripts/bench/usbpcapReader.ts` rather than trusting `W16`. My
numbers agree with `W16` to within rounding:

| Window | completions | duration | rate | distinct payloads | distinct/s |
| --- | ---: | ---: | ---: | ---: | ---: |
| A | 2534 | 12.01 s | **210.99 Hz** | 488 | 40.63 |
| B | 2531 | 12.00 s | **210.90 Hz** | 2466 | **205.48** |
| C | 2185 | 11.99 s | **182.17 Hz** | 2180 | 181.76 |
| D | 2427 | 12.00 s | **202.33 Hz** | 1615 | 134.64 |

**Survives — no sample counter.** `FACT`: bytes 10 and 11 of the 12-byte report are constant `0x00` in
all four windows; a `+1 mod 256` census on either byte finds `0/2533` forward steps. Distinct-payload
counting is therefore a fair proxy for changed data. *What nearly broke it:* window B carries 2466
distinct reports in 12 s, which at a 10-byte frame would require `19,800 bit/s` of a `19,200` link.
I checked for the obvious escape — a per-report counter inflating "distinct" — and there is none, which
means the 10-byte hypothesis really is dead, not merely unlikely.

**Survives — the frame is ≤ 9 bytes.** *What nearly broke it:* `W3 §2` gate C is `count < 10 → return`,
and the `0xA0` path is admitted at 9 buffered bytes but **copies 10**. Those two facts together read
as "the frame is 10 bytes", which would make the measurement impossible. Resolved because gate C is a
**buffer-availability** gate, not a length decode, and because the report body is exactly
`type(1) + X(2) + Y(2) + P(2) + T(2) = 9`. **But note what that resolution does *not* say: it does not
say the frame is 9. It says 9 fits and 10 does not.** See §7.

**Survives — the rate is not compute-bound.** 211 Hz on a 72 MHz M4F running an RTX5 task is nothing;
`W3 §8`'s "0.22 % compute, 21 % USB" stands.

**Survives — the panel is a free-running stream, not change-gated.** `FACT`: in window A the pen moves
31 counts (≈0.28 mm) over 12 s and the device still emits 211 frames/s, 63.8 % of them hover frames with
a pinned pressure word. Nothing is suppressing idle output. That is consistent with a panel-paced frame
clock and inconsistent with any "the MCU only emits on change" story.

**Survives — no systematic doubling.** Consecutive-duplicate run lengths in window B: 2445 runs of
length 1 out of 2467. There is no 2× duplication that would let a 105 Hz wire masquerade as 211 Hz.
*What nearly broke it:* the first six frames of window B arrive as three identical pairs, which looks
exactly like doubling until you count the whole window — 64 duplicate pairs in 2531 reports, 2.5 %.

---

## 7. (f) The cheapest falsifying observation

**Ranked by cost per unit of falsification.**

**1. One logic-analyser capture of PA2/PA3, 12 s, during one session open. Not available offline.**
This single artifact settles five open questions at once, and no combination of cheaper observations
settles any of them:

| What it reads | What it falsifies |
| --- | --- |
| bit period on the wire | whether the link is 19200 *as configured*, or something else |
| bytes between type boundaries | **9 vs 8 vs 10** — the assumption the entire "99 % of wire" headline rests on |
| MCU→panel traffic in steady state | free-running panel vs polled slave — the `§5.4` lossy-bridge question |
| idle gap between frames | panel duty cycle vs saturated wire |
| panel's reply to the 31-byte blob | whether the blob is a command or a declaration |

**2. The free correction, done here.** Recompute the headline with the right numerator: `205.48`
distinct samples/s against `213.33` capacity is **96.3 %**, not `98.9 %`; against the documented `220`
it is **93.4 %**, not `95.9 %`. Available offline. Does not falsify the chain; removes 2.5 points of
overstatement and one `R10` violation.

**3. The 9600 probe (§2.2), `device-write`-gated.** Cheaper than `CL-47` in risk and strictly more
informative per cycle, because its positive outcome is distinguishable and its negative outcome is not
ambiguous in the way a 115200 probe's is.

**4. A host OUT sweep of `0xB0..0xB9`, ungated, reversible.** Does not need flash. Answers whether the
firmware surface does anything at all. The risk is the recorded `MI_02` wedge, so: one command per
second, abort on the first missed report, replug to recover, never `exit-dfu`.

**What I would actually do first, and it is free:** re-read `sub_800990C`'s index arithmetic to settle
the byte count **and** the `0xA0` path's 10-byte copy against the 9-byte gate. Those two facts are in
the artifact, in this repository, tonight. If the frame is 8 bytes, three dossiers need correcting and
the wire stops being the constraint. If it is 9, the over-constraint in §2.3 becomes the project's
sharpest open question instead of a footnote.

---

## 8. What this changes

| Claim in the record | Verdict after this pass |
| --- | --- |
| `HW08` is a deliberate tag, not coincidence | **strengthened** — census + code reference, §1.1 |
| `HW08` ⇒ Hanvon `HW08` family | **holds** |
| `HW08` ⇒ `HW0868` specifically | **weakened** — post-hoc selection from two candidates, §1.4 |
| link runs at 19200 and the MCU cannot change it | **strengthened** — fixed receiver + working decode, §2.1 |
| 19200 is "the family rate" and therefore a ceiling | **unsupported** — the configured rate is 3.1 % *below* what the documented part needs, §2.3 |
| frame is 9 bytes | **should be re-graded from "excluded 10" to "≤ 9, 9 assumed"**, §6/§7 |
| wire is 99 % utilised | **corrects to 96.3 %** at best, and to 85.6 % if the frame is 8, §4.3 |
| single-chip vs dual-chip explains the fast siblings | **refuted as stated** — stock single-chips sit in the same band; the split tracks CFW availability, §3 |
| 220 dots/s is a hard ceiling | **unknown and definition-dependent**, §4 |
| no firmware lever exists | **already superseded** by `CL-46`/`CL-47`; the live untested lever is the host command surface, §5.1 |

## What this does not grant

No device interaction, no firmware write, no flashing, no bootloader entry, no protection change, no
hardware modification, no logic-analyser attachment, no host OUT sweep performed, and no
`artifact-intake`. Every number above was read from `artifacts/blobs/` or `artifacts/captures/` or
recomputed from them; `artifacts/` was not modified. Nothing here raises the evidence grade of any
existing claim on its own: `HW0868` remains a candidate, `220 dots/s` remains an unconfirmed vendor
number, and the 19200 link remains unexplained rather than explained by this dossier.
