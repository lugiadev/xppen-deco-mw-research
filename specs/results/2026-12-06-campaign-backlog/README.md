---
id: XPD-RES-2026-12-06-campaign-backlog
kind: research
title: "IT850B research campaign — persistent backlog, dependency graph and stopping conditions"
scope: [firmware, report-rate, transport, usb]
lifecycle: active
reviewed: 2026-12-06
date: 2026-12-06
baseline: XA-f6e8eb565043
evidence:
  - "static: specs/results/2026-12-06-app-static-architecture-6/README.md"
  - "static: specs/results/2026-12-06-app-static-architecture-5/README.md"
  - "static: artifacts/manifests/XA-533566435270-deco-mw-app-callgraph.md"
---

# Research campaign backlog

A checkpoint, not a conclusion. Rewritten each Workflow. Every row carries its dependency, so a later
session can resume without re-deriving the map.

---

## 0. Standing correction carried into this campaign

Pass 6 argued that a stable one-bit margin implies a **source-limited** digitizer on a line sized to
fit it. That argument was overstated and is **withdrawn as a discriminator**.

A saturated serial link does not imply ring overflow or framing errors. A transmitter that paces
itself — or buffers — produces a perfectly stable stream sitting exactly at the serialisation ceiling.
**Source-limited and transport-limited systems are observationally identical from the host at
saturation.**

Both hypotheses stand. The discrimination must come from evidence about the *transmitter's ability to
know it should slow down*, not from the shape of the cadence. That is what B-CAMPAIGN-4 below
investigates.

---

## 1. Backlog

Status: `open` / `active` / `done` / `blocked`. Evidence grade: V verified, I inference, E estimate.

| ID | Item | Depends on | Status |
|---|---|---|---|
| C1 | Recover endpoint `bInterval` | — | **done** — `bInterval=1` on all three IN EPs, 20 on EP 0x03 |
| C2 | USART3 liveness | — | **done** — **LIVE**. `sub_8007000(2)` at `0x080067CE` at boot, 115200, IRQ 39 enabled. Zero-baud hypothesis dead |
| C3 | Decode the full 58-case digitizer dispatch (`sub_800990C`, `0xC0..0xF9`) | — | **done** — W3; three of my readings corrected in §3c |
| C4 | Establish whether the firmware can pace the digitizer at all (flow control, ACK, window) | — | **done — NO.** No HW flow control, no SW flow control, no poll, no credit. W4 |
| C5 | Report-sender dispatcher + EXINT table installer | — | **done** — chain verified: IRQ 67 → `sub_80052A4` → `[0x20000234]`→`0x20000208`, slot +0x0C = `sub_8005B78` → `otg[0x5E4]`+0x1C = `sub_8009F8C`. EXINT table at `0x200015E4` is `.bss` and **never written** — no handler exists for any event id |
| C6 | Resolve which endpoint the pen frames leave on, and the frame→report cardinality per endpoint | C3, C5 | blocked |
| C7 | Cross-check UART saturation against frame composition and any surviving capture | C1, C3 | blocked |
| C8 | Build the quantitative model for both surviving bottleneck hypotheses | C1, C4 | blocked |
| C9 | Establish digitiser controller identity / protocol lineage from protocol shape alone | C3 | blocked |
| C10 | Enumerate offline-feasible optimisation strategies and grade each | C8 | **done-ish** — only one lever survives: the USART2 baud constant |
| C11 | Independent challenge pass over every conclusion resting on a negative search | all | active |
| C12 | **Re-audit every prior "does not exist" claim against the compressed-data finding** | — | active |
| C13 | Find the OTG object method that invokes `sub_8005B78` | — | **done** — `[0x20000234] = 0x20000208`; that table's slot +0x0C is `sub_8005B78`. Pointer verified in the decompressed `.data` |
| C14 | 19200 forced by peer or chosen by author | — | **substantially answered** — it is the Hanvon HW08xx family interface rate (CL-34) |
| C14a | **Decode the `02 B2 02 01` / `02 B2 02 02` handshake** | C3 | **done — NOT a digitiser handshake.** Host-bound via `sub_8006934` → `sub_8006BD4` / `sub_8009B74`. Mode-selector lead fully withdrawn |
| C15 | Does USART3 have a peer? Nothing transmits on ch2 until a frame arrives | C2 | active |
| C29 | Reconcile the 220 dots/s controller max with the 211 Hz measurement | — | **done** — 95.9 % of controller max, 98.9 % of wire max |
| C30 | **Separate acquisition rate from transmission rate** — the central open question | — | **active** — CL-22, CL-23 |
| C31 | Quantify host/game-side latency (W10's E1, ranked highest value per effort) | — | **active, unexplored** |
| C32 | Explain the 182–211 Hz variation | — | **open** — the one thread that could still change the verdict |
| C33 | Does the controller adaptively scan (rate vs motion/pressure/proximity)? | C32 | active |
| C34 | Host USB completions vs device emissions — bound every inference drawn from the captures | — | **done, W9** — captures cannot establish native sample rate |
| C35 | Preserve the research record: zero project commits exist | — | **owner: act** — R3 forbids committing unasked |
| C36 | Does the parser consume 9 or 10 bytes per dispatch? The remaining model unknown | — | **active** |
| C37 | PA3 logic-analyser capture — settles frame length, source rate, overrun policy AND baud in one pass | — | **blocked: hardware-mod** |
| C38 | Re-fetch the TELEC internal photographs and read the chip marking by eye | — | **blocked: 403 from this host; images lost** |
| C39 | Workers must persist retrieved binary artifacts to a named path, not describe them | — | **standing process rule** |
| C16 | **Does any digitiser frame carry a sequence counter or timestamp?** | C3 | **done — NEGATIVE.** No counter and no checksum anywhere on the digitiser link |
| C17 | Reconcile change-gating with observed duplicate payloads | — | **done — gating does not exist.** P1 measured directly: 79.3 % duplicates in window A |
| C18 | Reassess the discriminating experiments | — | **done** — passive capture and jitter analysis both fail to discriminate; only a digitiser-honoured change would |
| C19 | Identify the digitiser controller | — | **answered (inference)** — Hanvon Pentech **HW0868**, 220 dots/s. W8. Physical confirmation still needs a photo |
| C20 | Characterise the bootloader region | — | **done** — W6. 12.4 KiB bare-metal, 210 fns, 5 framed commands, **no** digitiser interface, **no** read command, **no** RDP check |

---

## 2. Dependency graph

```
C1 ─┐
C3 ─┼─► C6 ─┐
C5 ─┘       ├─► C8 ─► C10
C4 ─────────┘
C1 ──► C7
C3 ──► C9
           all ──► C11
```

---

## 2a. Method correction — read this first

**Initialised data on this firmware is stored COMPRESSED** (Keil scatter-load, two entries at
`0x0800A810`, decompressor `sub_8003E0C`, reimplemented in `scripts/fw/scatterLoad.ts`).

Consequence: **any conclusion of the form "X does not exist", reached by scanning the flash image for a
literal value, is suspect by construction.** Two such conclusions have already been overturned
(`off_20001588` "never written"; "no baud literal exists"). Every remaining negative-search claim in
`specs/results/2026-12-06-app-static-architecture-*` must be re-audited (C12) before it is relied on.

Decompress first, then search.

## 3. Known-good ground truth (do not re-derive)

| Fact | Value | Grade |
|---|---|---|
| Firmware baseline | `XA-f6e8eb565043`, sha256 `f6e8eb565043…` | V |
| Application region | `0x08003800..0x0800AB07` | V |
| Kernel | RTX5 `V5.5.3`, tick 1000 Hz | V |
| Threads | exactly one (`"main"`, prio 32) + three `osTimer`s (10/100/10 ms) | V |
| Core clock | **72 MHz**; APB1 36, APB2 72 | V |
| USART2 | **19200 8N1**, set by `MOV.W R1,#0x4B00` at `0x08007614` | V |
| Measured cadence | ~4.74 ms → **91.0 bits/report** vs 90 bits of 9-byte frame | V |
| USB endpoints opened | `0x81`@8 `0x82`@10 `0x83`@12 `0x03`@64 | V |
| EXINT | two pins (PA4, PB8), 11 registrations, `table[id]` at `0x200015E4` | V |
| Report sender | `sub_8009E3C`, dispatch on payload byte 0: 1/6/9→EP81, 2→EP83, 7→EP82 | V |
| Per-frame compute | ~750 cycles of a 337,500-cycle budget (0.22 %) | E |
| **USB bInterval** | **1 ms on EP 0x81 / 0x82 / 0x83; 20 on EP 0x03** | V |
| **USART default baud** | **115200 both channels; pen path lowers USART2 to 19200** | V |
| `.data` | compressed at `0x0800A830`, 721 B → 1160 B at RAM `0x20000000` | V |
| Driver table slot +0x14 | `sub_8009D90` (endpoint stall) — **not** a report path | V |
| Driver table slot +0x1C | `sub_8009F8C` (report sender), dispatched by `sub_8005B78` | V |
| **USART3** | **115200, live at boot, IRQ 39 prio 5, PB10/PB11** | V |
| **Flow control, both UARTs** | **none.** `cfg+6=0` → 1 stop bit (8N1); `cfg+0xC=0` → CR3 bits 8/9 (RTSE/CTSE) never set | V |
| USART2 cfg struct | 115200 default; `sub_8007604` overrides to 19200 at pen-open only | V |

---

## 3a. What "no flow control" does to the central question

Verified: **neither UART ever asserts hardware flow control.** `sub_8004FAC` merges the caller's
`cfg+0xC` into CR3 under mask `~0x300`, and the only cfg struct on the device has `+0xC = 0`. RTSE and
CTSE are never set. The `cfg+6 = 0` STOP field confirms 8N1.

What that does **not** settle, and the distinction is the whole argument:

- It proves the **MCU** never asks the digitiser to slow down. The digitiser cannot be held back by
  RTS/CTS.
- It does **not** prove the digitiser runs free. A transmitter with an internal FIFO that drops on full
  emits exactly the same clean 213 frames/s as a source-paced one. **That is the owner's correction and
  it stands.**
- Therefore **a stable cadence cannot discriminate the two hypotheses.** The discriminating evidence has
  to be *inside the frame payload* — a counter, a timestamp, or a coordinate discontinuity that betrays
  a dropped sample. That is item **C16**, and it is the only offline route left to the central question.

## 3b. The two outbound digitiser frames are handshake replies, not init constants

`sub_800990C` writes the two known command words into the context and transmits them in response to
specific incoming frames:

| Trigger | Command written | Bytes on the wire |
|---|---|---|
| extended frame (≥13 B), `frame[8] == 0`, `ctx[2] == 1` | `0x0102B202` | `02 B2 02 01` |
| extended frame, `frame[8] == ctx[6]` | `0x0202B202` | `02 B2 02 02` |

(`0x0102B202` and `0x0202B202` are little-endian immediates stored at `ctx+0x12` then pushed by
`sub_8006934`. Verified at `0x0800995E` and `0x08009980`.)

**This changes C14.** These are not one-shot initialisation values written at open — they are
**replies**, emitted when the digitiser sends a particular frame. That is the shape of a mode-negotiation
handshake, and a handshake with a `01`/`02` argument is the shape of *selectable modes*.

If the digitiser has modes, it may have a faster one, and the route to it is the very command the
firmware already knows how to send. **This is now the most promising lead in the campaign** and it moves
C14 from "blocked on a device" to "partial-answerable offline": W3's 58-case decode should show what the
triggering frame type is and what `01`/`02` select.

Not established: what the modes are, whether any is faster, or whether the argument is a mode at all.
The framing is consistent with a mode selector; consistency is not proof.

## 4. Blocks that are known and accepted

- `bInterval` is **not** on this disk: config descriptor is built in RAM, capture blob is
  `absent: true`. C1 is the only remaining offline route.
- No digitiser part number or vendor string exists in the image.
- Any experiment that changes baud or commands a digitiser mode needs `owner:device-write`, and
  `XD-06`/`XD-07` are spent with `grants: []`.

---

## 5. Stopping conditions

Control returns to the owner only when: the objective is met to the limit of reproducible evidence;
every offline path is exhausted and the next step genuinely needs new external evidence or a grant; or
a governance/quota limit intervenes. A finished Workflow, a written dossier, or a green test suite is a
**checkpoint**, not a stop.

---

## 3c. Three corrections from W3, each re-verified here

**(a) `sub_8008C3C` is not a checksum.** Six `LDRB` + `STRH` pairs — it widens 6 payload bytes into 6
halfwords at `0x20000170`. Zero arithmetic. Re-read at `0x08008C3C`. Consequence: **the digitiser link
has no integrity field at all**, so a corrupted or dropped frame cannot be detected from the data —
which is also why C16 came back negative. My "checksum" label from passes 2-3 is withdrawn.

**(b) The 58-entry table is halfword-scaled.** `TBB.W [PC,R2]` at `0x080099EC` implies base `0x080099F0`
and byte offsets, but offset `0x26` then lands at `0x08009A16` — *inside* the table. Under 2x scaling it
lands at `0x08009A3C`, which IDA itself annotates `jumptable cases 193,225` (0xC1 -> index 1). Both of
W3's cited entries resolve only under 2x. **Empirically confirmed: IDA mis-rendered a halfword table
branch as `TBB`.** Every case number I quoted from that table in passes 3-5 is offset-wrong by 2x.

**(c) The 9/13 gates are on bytes buffered in the ring**, not on frame length. My "short frames >= 9,
extended >= 13" was a misreading of a ring-occupancy test.

## 3d. The initialisation blob, and what it leaves standing

W3 found a **31-byte configuration blob at `0x0800A728`**, plaintext in flash, sent blocking at
pen-open. First four bytes `48 57 30 38` = **`HW08`**, then `AA 55 55 AA` — a signature and a sync
pattern. Present at that address in the image.

So the complete outbound set to the digitiser is three things, not two:

1. a 31-byte `HW08`-headed blob, blocking, at pen-open;
2. `02 B2 02 01`, gated on `ctx[2]`;
3. `02 B2 02 02`, gated on `ctx[6]`.

**W3's rate verdict is a clean negative: no rate, period, divider, mode or area register exists, and no
branch on any received byte changes timing.** With (a) and (c) above, the firmware has **exactly one
lever over digitiser throughput: the USART2 baud constant.** That is now the whole optimisation surface.

## 3b. WITHDRAWN — the `02 B2 02 01` / `02 B2 02 02` frames are host-bound, not digitiser-bound

The "mode negotiation handshake" reading in the previous revision of this backlog is **wrong and is
withdrawn.** `sub_8006934` — the router those words are handed to — was read directly:

```
0800693a  BL   sub_8007550          ; USB device-state poller
0800693e  CBZ  R0, .noUsb
08006948  B.W  sub_8006BD4          ; ← USB host path
.noUsb:
0800694c  BL   sub_80074A0
08006950  CBZ  R0, .ret
0800695c  B.W  sub_8009B74          ; ← 0x55 0x56 host framing, cmd 0xF4
```

Both branches are **host-facing**. Neither reaches USART2. So those two command words are
notifications *to the PC*, not commands to the panel.

This resolves a disagreement between two workers (W3 called them digitiser commands; W4 called them
host-bound) in W4's favour, and it takes my own `§3b` with it. Recorded because the wrong version was in
the record for one revision and a later session would otherwise inherit it.

**Consequence — the digitiser receives exactly one thing for the whole session:** the 31-byte
`HW08`-headed blob at pen-open, plus one `0x5F` byte on a counter-gated retry. Nothing else, ever. The
firmware issues no periodic request, no acknowledgement, no window, no credit, and no pause.

## 3e. W1 and W4 verdicts, and the one correction to my own instrument

**W1 — `bInterval` re-derived independently.** A second, separately written decompressor produced the
same 721→1160 bytes, and the four values are confirmed from a different direction: the HID-descriptor
offsets `0x82/0x9B/0xB4` and report-length clamps `0xB1/0x71/0x24` are hard-coded in `sub_8009E98` and
land exactly on the reconstruction. Two independent methods, one answer.

**W1's correction to me:** `sub_8009DC8` does **not** patch `wTotalLength`. `STRH R0,[R1]` writes the
caller's *length local*, not the descriptor. The descriptor is never written during enumeration, which
is precisely why its bytes are readable from the artifact. My "patches wTotalLength" claim is
withdrawn.

**W4 — pacing, four verdicts:**

| | Verdict | Evidence |
|---|---|---|
| (a) hardware flow control | **no** | CR3 bits 8/9 ORed with a constant zero; and the pins are spent elsewhere — PA0/PA1 drive a pulse at pen-open, PB13/PB14 are host-protocol outputs |
| (b) software flow control | **no** | RX ISR is byte-blind; parser tests only `0x55`/`0xA0`/length; ring overwrites silently |
| (c) poll / request | **no** | four USART2 transmissions in total, none of them a request |
| (d) free-running from the MCU side | **yes** | |

**W4's sharpest point, and it is correct:** `98.9 %` is *frame shape, not pressure*. Ninety bit-times of
frame plus one idle bit is simply what back-to-back transmission looks like when both ends run 19200.
Reading it as saturation **assumes** the sender is faster before measuring. And with zero flow control a
genuinely faster sender would **overrun** — the MCU ring clears wholesale — rather than presenting a
clean 213 frames/s. That is an argument against strong H-TRANSPORT; it is not proof of H-SOURCE, because
a controller with its own dropping FIFO is still indistinguishable from here.

## 3f. W5 integrated, one label of W5's corrected here

**W5's chain is verified.** `0x20000234 = 0x20000208`, and that table's slot `+0x0C` is `0x08005B79`
= `sub_8005B78`+1. Confirmed directly in the decompressed `.data`. So the report path is:

```
IRQ 67 → sub_80050E8 → sub_80052A4 → [0x20000234] slot +0x0C → sub_8005B78
       → otg[0x5E4] + 0x1C → sub_8009F8C → sub_8006B40 → … → endpoint
```

The report is emitted **from the USB interrupt**, on endpoint service.

**W5's label for `sub_8006A60` is wrong and is corrected here.** W5 called it "the report-cadence
function". It is not: it compares a tick count against `0x493E0` (300 000) and `0x1B773F` (1 800 000) —
300 s and 1800 s at the 1 kHz tick — and sets a flag at `byte_2000158C`. It is an **idle-timeout /
auto-sleep state machine**. The inference built on it ("PA4 is polled at 100 ms, so pen data is polled")
falls with it. The GPIO polls are housekeeping; the data path is USART2 throughout.

**New finding that makes the measurement trustworthy:** `sub_8006B40` gates every send through
`sub_8006B70`, which compares the two pending-report rings with `sub_8008824` (returns **1 on equal**,
`CLZ>>5`) and **skips when nothing changed**. The device does not re-send identical reports. So the
~211 Hz figure is the rate of genuinely distinct report content — a real sample rate, not a USB artefact.

## 3g. MEASURED 2026-12-06 — change-gating refuted, dichotomy dissolved

The P1 captures were never missing. Four windows (A–D) at `artifacts/captures/p1-*.pcap`,
`absent: false`, with a working parser. Measured:

| Window | Report Hz | Distinct Hz | **Duplicates** | p99 jitter | Longest identical run |
|---|---:|---:|---:|---|---:|
| A | 210.91 | **43.55** | **79.3 %** | 6.01 ms | **283** |
| B | 210.81 | 205.48 | 2.5 % | 6.02 ms | 16 |
| C | 182.01 | 181.59 | 0.2 % | 20.00 ms | 2 |
| D | 202.25 | 137.64 | 31.9 % | 10.01 ms | 206 |

**Change-gating does not exist.** `sub_8008824` compares a ring's head and tail index — an emptiness
test — and `sub_8006B40` skips only when both rings are empty. Passing the gate re-sends the buffer
whether or not it changed. The synthesis §5 claim is withdrawn.

**Consequence: 211 Hz is the emission rate, not a distinct-data rate.** Distinct content varies 4.7x with
pen motion while the emission period holds at **4.77 ms mean**, quantised 4/5/6 ms by the USB frame
clock — identical in all four windows. \`4.77 ms x 19200 = 91.6 bits\` against 90 for a nine-byte frame.

**The dichotomy dissolves.** A 3-wire UART with no flow control needs both ends at the same rate. The MCU
is programmable, the digitiser is not (no command sets it, nothing is ever requested from it). So the MCU
configures 19200 **to match the digitiser**. "The wire" and "the digitiser" are one constraint — the
digitiser's own serial output rate — and raising the MCU baud alone would break the link, not speed it.

**Discriminating experiments, corrected:** a passive TX capture does **not** discriminate (owner is
right — a serialisation-limited transmitter emits the same clean stream). Gap/jitter analysis does not
discriminate either; it is USB-frame-quantised. **Only a change the digitiser itself honours can raise
the rate**, which is why hardware identification is now the live front.

## 6. Phase 3 — performance-limit exploration (2026-12-06, reopened by owner)

The owner does not accept closure. Phase 2's conclusions describe the **known stock architecture**, not
necessarily the hardware's absolute ceiling. The following are recorded as **distinct** and must not be
conflated: stock manufacturer rating, firmware-imposed limits, protocol-imposed limits, documented
controller performance, absolute physical limits. **HW0868 remains a candidate, not a finding.**

| ID | Direction | Status |
|---|---|---|
| P3 | CL-24 motion degradation | **done** — NOT a rate change; 14.1 % whole-slot loss at an identical 4.716 ms cadence; upstream of EP 0x83; H1–H5 all refuted |
| P4 | Latency decomposition | **done** — 4.71 ms theoretical / 5.25 ms realistic; wire is 90 %; <0.25 ms available from firmware |
| P5 | Pressure discrepancy | **done** — 13-bit at the panel, 8192 on the wire, **no scaling**; gap does not disprove HW0868 |
| P6 | HW08xx family | **done** — family is TWO parts; HW0888 does not exist; documented frame is 7 B |
| P7 | EMR sensing vs output coupling | **done** — NOT coupled; frame content sets rate (1.95x in vendor data); crossover 83,250 baud |
| P8 | Alternative transport architectures | **done** — all six capped by the 220 dots/s hinge; A2 is a clean negative, A4 a trap |
| P9 | Protocol completion | **done** — 10 B (3 proofs), stride 2, serial-suffix not checksum, **and the `M` mode pass-through** |
| P10 | Community firmware | **done** — the lever is the `bInterval` flash byte, already spent here; no UART work exists |
| P11 | Independent challenge | **done** — broke 4 conclusions; found bridge lossiness (CL-56) |
| P19 | **Reconcile CL-61: 10-byte static proof vs 90.55-bit measured period** | — | active, campaign centre |
| P20 | What gates the 2–25-period stalls in window C? | — | active |
| P18 | `M` mode negotiation | **done** — not a wire-rate lever (CL-71); usable as a 256-value **oracle** (CL-72); no watchdog, dead pen on reject (CL-70) |
| P17 | CL-61 | **resolved by P19** — see CL-79 |
| P16 | STANDING PREMISE: frame size must be tested against distinct-report count before any reasoning builds on it | active |
| P15 | CL-46: scan limit or transmit limit | **superseded by CL-61** |
| P12 | Alternative legitimate sources for the lost TELEC internal photographs | queued |
| P13 | Validate/expand the discrete-event simulator against competing hypotheses | queued |
| P14 | Motion-dependent acquisition behaviour in the digitiser itself (motion → scan strategy) | queued |

### Performance targets under study

Recorded as research objectives, **not promised outcomes**: stable stock-rate delivery during rapid motion;
latency and jitter reduction; genuine native throughput above 220 / 250 / 330 / 500 Hz; 1000 Hz as the
theoretical USB Full-Speed transport target. Genuine new coordinate information always outranks repeated,
interpolated or predicted reports. Spatial accuracy, pressure, tilt, hover, active area and existing
functionality are preserved constraints.

### Repository baseline

Owner authorized local Git. Initial baseline commit **`54d26fe6e1baf8079250b710663c419b39d91e23`**
(198 files, 24 635 insertions) records governance, 18 dossiers, control registries, tooling, simulator and
all four P1 pcaps. Firmware blobs and stock mirrors remain excluded by design. No remote publication.

**Off-machine backup of the stock firmware remains outstanding and is `owner:` work.**

## 7. Phase 3b — adaptive resampling (fallback branch) · 2026-12-06

Owner instruction: add firmware-side adaptive resampling as a **dedicated fallback research branch**. Native
report-rate improvement remains the **primary objective**; resampling is complementary at best and is not a
reason to abandon native-throughput work.

### The constraint that governs the whole branch

> **A resampled report is not an independent physical sample.**

A 1000 Hz resampled stream carries **212 Hz of information** and must be labelled that way wherever it
appears. This is the project's R10 rule applied to output frequency: a rate names its instrument. Any dossier,
claim or table that presents an interpolated cadence without stating the underlying information rate is
defective.

**No output may imply that interpolation creates measurements.** The honest framing is: resampling redistributes
existing information in time; it does not add any.

### Why the branch is reachable at all

The bus already has the headroom: endpoint `0x83`, `bInterval = 1`, **1000 reports/s available and unused**,
against 212 reports/s emitted. So an emission-rate increase is mechanically possible even though the information
rate cannot rise. That asymmetry is exactly what makes the branch worth studying — and exactly what makes it
easy to misrepresent.

### Work items

| ID | Item | Status |
|---|---|---|
| R1 | Linear interpolation between bracketing real reports | **done** — measured; beats a plain hold only at 250 Hz |
| R2 | Higher-order (cubic / Catmull-Rom / Hermite) | **done** — cubic within 0.077 mm of linear; ship the simpler kernel |
| R3 | Bounded extrapolation from the last 2–3 samples, with distance and time bounds | **done** — bounded causal extrapolation is the best scheme at every target |
| R4 | Adaptive prediction — velocity/acceleration gated, disabled on direction change | **REFUTED** — turn cosine 1.000 at the turn, -1.000 one slot later; gate cannot be built |
| R5 | Hybrid: interpolate when a next sample exists, extrapolate only inside a bounded window, hold otherwise | **done** — hybrid evaluated |
| R6 | Missing-slot compensation for window C's stall pattern | **refuted** — cannot help stalls: 8.54 mm median / 28.48 mm p95 of travel is simply absent |
| R7 | Target cadences 250 / 500 / 1000 Hz | **done** — 250 / 500 / 1000 evaluated |
| R8 | Feasibility | **done** — FEASIBLE; 38-87 cy/report; constraint is placement not capacity |
| R9 | Comparison against OpenTabletDriver-side resampling | **done** — OTD runs `HoverBridgeResampler` at 1000 Hz; captures taken below it |

### Metrics every evaluation must report

Added latency (primary disqualifier), positional error at real sample instants in mm at 110 counts/mm, jitter
p50/p95/p99, overshoot on abrupt direction change (**measured, not asserted**), stability under noise and when
stationary, and behaviour during a stall versus steady motion.

### The disqualifier to watch

Anything that **buffers ahead** to interpolate is suspect by construction: it trades measured latency for
predicted smoothness, in a device whose realistic latency floor is already 5.25 ms and whose wire is 90 % of
that. A resampler that cannot be turned off and overshoots on direction change is a liability, not a feature.

### Standing note

`P23` examines whether OpenTabletDriver already provides equivalent benefit host-side. If it does, firmware
resampling adds latency for nothing on the OTD path and matters only for raw-HID consumers — and "it belongs
host-side, or nowhere" is a legitimate conclusion this branch is allowed to reach.

## What this does not grant

No device operation, no write, no protection change, no hardware modification.
