---
id: XPD-RES-2026-12-06-p8-alternative-transports
kind: research
title: "Deco MW alternative transports: what a wider link between the AT32F415 and the digitiser could buy"
scope: [transport, uart, i2c, spi, usb, digitiser, report-rate, feasibility]
lifecycle: draft
reviewed: 2026-12-06
date: 2026-12-06
baseline: XA-f6e8eb565043
evidence:
  - "static: specs/results/2026-12-06-campaign-w3-digitiser-protocol/README.md"
  - "static: specs/results/2026-12-06-app-static-architecture-6/README.md"
  - "static: specs/results/2026-12-06-hwcampaign-w12-components/README.md"
  - "static: specs/results/2026-12-06-hwcampaign-control/contradiction-ledger.md"
  - "static: specs/results/2026-12-06-hwcampaign-w10-altarch/README.md"
  - "static: specs/results/2026-12-06-hwcampaign-w8-hardware/README.md"
  - "static: specs/results/2026-12-06-campaign-backlog/README.md"
  - "static: specs/results/2026-12-06-hwcampaign-w16-capture/README.md"
  - "static: specs/devices/XHW-01-deco-mw.md"
---

# Deco MW alternative transports: what a wider link could buy

**FACT (scope).** Offline analysis of XHW-01, the wired IT850B, against `XA-f6e8eb565043`. No device
contacted, no blob written, nothing reflashed. Every rate below is a **model**, not a measurement.

**The proposition under test.** A capability absent from the AT32F415 firmware is not thereby absent
from the digitiser controller. So this dossier does **not** conclude "no rate command, therefore 211 Hz
is the ceiling". Per architecture it asks: *if the controller is more capable than this firmware uses,
what would a wider or different link buy, as arithmetic, and what would prove it worthless?*

The uncomfortable result up front: **every transport change is capped by the same unknown — the
controller's scan cadence — and the only documented figure for that is 220 dots/s.** There the present
19200 link is within 3.1 % of the cap. Transport work is insurance against one number being wrong, not
a route to 500 Hz.

## 1. Fixed quantities (the arithmetic base every later figure inherits)

| Quantity | Value | Grade |
|---|---|---|
| Link | USART2, 19200, 8N1, 3-wire, no flow control, PA2/PA3 | FACT (`XA-f6e8eb565043`; W3, W8) |
| Bits per byte on the wire | 10 (1 start + 8 data + 1 stop) | FACT (8N1) |
| Byte capacity | 19200 / 10 = **1 920 B/s** | arithmetic |
| Frame size on the wire | 9 bytes or fewer (≤10 buffered per dispatch) | FACT — CL-29 governs over W14's 10-byte reading |
| 9-byte frame duration | 90 / 19200 = **4.6875 ms** | arithmetic |
| 9-byte ceiling | 1 / 0.0046875 = **213.33 frames/s** | arithmetic |
| Measured host cadence | 210.81–210.91 Hz on `MI_02`, 4.77 ms mean | FACT (P1 windows; host-instrumented) |
| Independent scans/s | **NOT MEASURED** | — |
| Controller candidate | Hanvon Pentech HW0868, `Max report rate: 220 dots/s` | INFERENCE (H-R, unconfirmed by part marking) |
| Controller UART rate | `HW0868` baud **unknown in public docs**; 19200 documented only for `HW0808` and the `HWTP-070-H1-S1` module | FACT (W12 §1, §4; CL-34, CL-38) |
| MCU UART ceiling | 4.6875 Mbit/s, 16× oversampling, **no auto-baud** | FACT (AT32F415 RefMan Ch.14 per W12 §4) |
| Controller host interfaces | UART, I2C, SPI, USB FS; FW update via UART/I2C/USB | FACT (public Hanvon table, W12 §3) — availability, not routing |
| Frame integrity | **no CRC, no sequence counter, no ACK** | FACT (C16, NEGATIVE) |
| Digitiser-bound writes from this firmware | one 31-byte `HW08 AA 55 55 AA …` init blob at pen-open; nothing else | FACT (W3 §2; C14a — `02 B2 02 0x` is host-bound, mode-selector lead withdrawn) |

Frame capacity is linear in bytes; state the ladder once:

| Frame bytes | ms @ 19200 | ceiling/s | Δ vs 9 B |
|---|---|---|---|
| 4 | 2.0833 | 480.0 | +125 % |
| 5 | 2.6042 | 384.0 | +80.0 % |
| 6 | 3.1250 | 320.0 | +50.0 % |
| 7 | 3.6458 | 274.3 | +28.6 % |
| 8 | 4.1667 | 240.0 | +12.5 % |
| 9 | 4.6875 | 213.3 | — |
| 10 | 5.2083 | 192.0 | −10.0 % |

Mean motion-to-next-sample wait under uniform phase is half a period. At 213.33/s that is **2.344 ms**;
at 220/s it is 2.273 ms; at 384/s it is 1.302 ms; at 640/s it is 0.781 ms. Those four numbers price
every architecture below.

## 2. A1 — Raise the UART rate

**What changes.** One constant in the MCU: the `0x4B00` divisor written once to `sub_8006B28` for
channel 1 (W3 §6, pass-5 §USART2). The peer must land on the same divisor by a documented rate command
(none for any `HW08xx` part, CL-39), auto-baud (absent on the MCU side, undocumented on the controller),
or a clock/strap profile (no evidence).

**Compatibility constraints.** The MCU imposes nothing: 4.6875 Mbit/s ceiling, and 115200 from the
36 MHz PCLK1 divisor is exact. The controller imposes the unknown; a unilateral change against a
crystal-locked divisor produces framing errors, not speed. `HW0868` runs a 4–24 MHz core on an 8 or
16 MHz crystal (W12 §3), and any UART on either clock generates standard rates — *electrical*
feasibility is not the question. Mode and protocol are.

**Expected benefit, arithmetic.**

- Documented envelope only: 213.33 → 220 frames/s = **+6.67 frames/s (+3.1 %)**, and mean
  motion-to-sample wait 2.344 → 2.273 ms, a saving of **0.071 ms**.
- Holds identically at 38400, 57600, 115200 or 460800. Extra baud buys nothing once the link stops
  binding: at 115200 the 9-byte ceiling is 1280/s, which a 220 dots/s part cannot fill. **The baud
  number is irrelevant; the peer's agreement is everything.**
- If the controller scans faster than 220, A1's upside is set by its true cadence and **cannot be
  bounded from any evidence on this disk** — unbounded above 220, no middle estimate available.
- Downside if the peer does not follow: **0 frames/s and a dead link**, recoverable only by reflashing
  a known-good image (`XA-f6e8eb565043`).

**A1′ — the one cheap probe worth naming.** The 31-byte `HW08` blob is sent at pen-open and is the
only digitiser-bound write. A patched firmware could send that blob at 115200 and then reconfigure
USART2 to 115200, costing ~2.7 ms of blob time at ten bits per byte. If the controller learned the rate
from that blob, the link survives. If it did not, the link dies at pen-open in a way that is obvious
within one second. **Speculation:** a controller that accepts a magic-prefixed init packet *could*
implement rate discovery from it; nothing on this disk says any `HW08xx` part does, and no public
`HW08xx` doc mentions auto-baud. Grade the probe as a falsification test, not a design.

**Prerequisites.** Firmware patch (one constant, or constant + post-blob reconfig) → `device-write`.
Recovery image on hand. A way to restore after a dead link, since a dead link may also mean a dead
HID path if the firmware waits on the digitiser.

**Evidence gaps.** Whether `HW0868`'s UART accepts any rate but one; whether a strap or config profile
selects it; whether 220 dots/s counts acquisition or transmission (CL-42 — the vendor conflates them).

**What would prove it infeasible.** A passive UART trace showing the controller framing-error-free at
19200 only, or a controller whose clock derives 19200 as its sole legal divisor; or the A1′ probe
producing no frames after the blob. Any of those retires the whole family permanently.

## 3. A2 — Use a different interface the controller already exposes

**What changes.** The link moves off PA2/PA3 onto the MCU's I2C or SPI pins; the controller's matching
pins must be *routed*, which is not the same as *existing*; and the controller must be told, at boot or
by command, that the selected interface is the host interface.

**Arithmetic, per interface, 9-byte frame.** I2C at 100 kHz, one read per transaction with an address
phase: START (1) + address+ACK (9) + 9 × 9 bits (81) + STOP (1) = **92 bits** → **1 087 reads/s**; with a
1-byte register pointer, 101 bits → **990/s**. I2C 400 kHz → 4 348/s; Fast-mode+ 1 MHz → 10 870/s.
SPI: 72 bits + CS gap → 13 888/s at 1 MHz, 138 888/s at 10 MHz (illustrative, no documented rate).
USB FS: 64 B per 1 ms frame = 64 000 B/s → **7 111 nine-byte frames/s**.

**The cap that governs all four.** Each removes the wire; none removes the scanner. Against a documented
220 dots/s part every line above is *capacity never asked for*, and the frame rate lands at 220/s
regardless — at 32× to 65 000× the need. A2 is a wire fix for a wire that is not the binding constraint.

**Compatibility constraints.** I2C on `HW0868` is evidenced by an out-of-tree `hanvon0868` I2C driver
(W12 §3) — a protocol exists *somewhere*, not on this board. If the part streams UART at reset, the
mode comes from a strap pin, a boot-time pin sample, or a command; none documented, and guessing a mode
pin is a hardware-mod with a bricking path. I2C also inverts the wire relationship: the MCU becomes
master poller, so its polling jitter enters the position-age budget. UART streaming has no such term.

**Prerequisites.** Board-level knowledge of `HW0868` pinout and strap behaviour; routing (hardware mod);
controller firmware/mode support; MCU firmware rewrite of the receive path plus a 256-byte ring →
transaction-buffer redesign (`0x200010C0`, W4).

**Evidence gaps.** Which `HW0868` package pins this board uses; whether the panel FPC carries the
alternative bus; whether any mode-select strap exists; the `hanvon0868` driver's register map, which is
for someone else's board.

**What would prove it infeasible.** Continuity from the controller's I2C/SPI pins to nothing; a
part-marking read confirming a different part; or a documented `HW0868` mode table with UART as the only
host-streaming path.

## 4. A3 — Reduce per-frame overhead

**What changes.** Two independent things, and they are not the same project:

1. The controller emits a shorter frame (position-only), with pressure, tilt and status on a slower
   cadence or a separate frame type.
2. The MCU parser learns it. The present parser cannot: gate A requires `count ≥ 9` before any parse and
   gate C requires `count ≥ 10` before dispatch, and bytes 5–8 decode into pressure and tilt
   (W3 §2, §4). A 5-byte frame would never satisfy a gate, and dropping fields would break the current
   field map at offsets `+0x0E`–`+0x15` (arch pass 6).

**Can the protocol shrink?** The field budget argues yes on paper: two 15-bit absolute axes are 30 bits,
so a pure-XY frame is ≥ 4 bytes plus a type byte unless the type packs into a spare coordinate bit.
Today's frame already spreads X/Y across `[3]`, `[4]>>6`, `[5]<<7 | [6]&0x7F` and puts pressure and tilt
in `[9]`, `[2]>>6`, `[7]`, `[8]` — *already* dense, with tilt and pressure sharing byte space. That is a
fact about the field map, **not** evidence that a shorter frame type exists in the controller's set.

**Expected benefit, arithmetic.** A 5-byte position frame at 19200 → 384.0/s (+80.0 %), mean
motion-to-sample wait 2.344 → 1.302 ms, saving **1.04 ms**. A 6-byte frame with a pressure snapshot →
320.0/s (+50.0 %), saving 0.781 ms. Both assume the scanner produces samples at those rates. At 220/s the
shorter frame raises the *ceiling* to 384 while *output* stays 220 — a 74 % idle line.

**Compatibility constraints.** A new type must keep bit 7 set in byte 0 (`0x80..0xFF`) and must not
collide with the ignored ranges `0x81..0x9F` / `0xA1..0xBF`. The dispatch table has 58 slots, so a new
type means new firmware on both ends. A position-only stream also loses tilt continuity during pen-down
unless tilt rides at a lower rate — acceptable for osu!standard, a regression for drawing, and the owner
has to accept that explicitly.

**Prerequisites.** Controller-side frame-mode support (**undocumented, no evidence**); controller
firmware or a mode command; MCU parser and report-mapping rewrite; both ends change together, so the
first half-built version leaves the tablet non-functional.

**Evidence gaps.** Whether the `HW08` init blob's trailing fields encode frame mode — W3 §6 flags a
31-byte literal as *exactly* where a mode or rate word would live, and grades the reading as inference.
Whether `HW0868`'s other interface datasheets show a shorter report form. What the 220 figure counts.

**What would prove it infeasible.** The blob decoded and every byte accounted for with no mode field; or
a controller that only ever emits the one 9-byte form; or a shorter frame producing no measurable rate
change on a patched device.

## 5. A4 — Compression or delta encoding on the link

**What changes.** Both ends need a stateful codec: the controller encodes, the MCU decodes. That means
controller firmware — for which a programming path is documented (`FW update via UART/I2C/USB`, W12 §3)
and for which no recovery image exists anywhere on this disk.

**Headroom first.** At 213.3 frames/s × 9 bytes = 1 920 B/s, occupancy is **100.0 %** with zero idle.
No slack exists for a codec's control bytes: compression pays inside the same 1 920 B/s a shorter frame
already exploits. A3 and A4 are one budget.

**What a stateful protocol could achieve.** Model per-sample cost as 1 header + ceil(bits(ΔX)+bits(ΔY))/8
+ 1 pressure. At 5080 LPI and 200 samples/s: 20 in/s → 0.1 in/sample → **508 counts/axis (10 bits)**;
5 in/s → 127 counts (7–8 bits). A tuned delta frame is 5 bytes at ordinary speed, 6 in fast flicks —
**384/s and 320/s, the same numbers as A3's plain 5- and 6-byte frames**. Keyframes on reversals cost
more. **Delta yields no ceiling above a shrunk absolute frame on this grid.**

**The disqualifier.** The link has **no CRC, no sequence counter and no ACK** (C16, NEGATIVE). One lost
byte decodes into silently plausible wrong coordinates until the next keyframe, undetectably. Absolute
framing self-heals on the next `0xC0..0xF9` header byte. That trades a measurable rate for an
undetectable corruption mode at zero gain over A3.

**Prerequisites.** Controller firmware authorship with no datasheet, no toolchain, no recovery path;
codec design; MCU decoder; a keyframe policy; a resynchronisation policy the wire cannot signal.

**What would prove it infeasible.** Any lossy interval in a passive trace that would have corrupted a
delta decoder; or simply A3 delivering the same rate with absolute frames.

## 6. A5 — Direct host-to-digitiser, bypassing the AT32F415

**What changes.** The controller's USB FS pins must reach the host; the host must enumerate a device whose
descriptors are currently the MCU's; and the MCU must stop owning the pen interface. Today the MCU owns
enumeration and merges pen data, buttons and the vendor interface into a HID composite (0x28bd:0x0936;
W6 descriptor work).

**Expected benefit, arithmetic — the honest number is zero rate.** The scanner is unchanged; whatever it
scans, it scans. USB FS capacity is 64 000 B/s against a 220 dots/s × 9 B = 1 980 B/s need — 32×
headroom, so transport is not why anything is slow. What A5 *could* remove is MCU staging latency: one
USB frame (1 ms) plus MCU service time, **unmeasured**. W10 put C1's hypothetical queue saving at 2 ms
with its input flagged. Treat as ≤2 ms, unverified, not a rate.

**Compatibility constraints.** (a) Interface selection: a part that streams UART at reset will not
enumerate on USB without its own mode change. (b) The controller's USB descriptor behaviour is unknown —
it may present a vendor interface with no HID, which no game reads. (c) Buttons, dial and the vendor
interface are MCU-side functions; bypassing the MCU loses them unless the controller forwards equivalent
data. (d) Both USB devices cannot share DP/DM without a switch, and a switch is a hardware state machine
that fails at exactly the moment a pen-down occurs mid-handover.

**Prerequisites.** Hardware mod (route DP/DM, provide the 1.5 kΩ pull-up as a device, or a mux);
controller mode/config; a host driver or HID-compatible descriptor set; firmware change on the MCU to
release the interface.

**Evidence gaps.** Whether the controller's USB pins are routed at all; whether the part's USB is device
or host; whether it enumerates standalone; what it would report.

**What would prove it infeasible.** No continuity from controller USB pins; no enumeration with the MCU
held in reset; or a descriptor set the host cannot bind.

## 7. A6 — Keep the sensing surface, change the controller (speculation-lite)

**What changes.** The `HW08xx` controller is replaced by one whose host interface and scan cadence are
better, keeping the coil grid, the pen (passive LC resonator, X3 Elite stylus) and the enclosure.

**What is knowable.** Sibling single-chip XP-Pen parts reach 340–500 Hz on the same vendor's silicon
(CL-41), so EMR coil sensing at 340–500 Hz is not physically exotic. Passive EMR's per-sample floor is
the transmit burst plus tank ringdown plus integration time per loop times the number of loops in the
tracking window (W11 §2.1: 5×5 to 7×7 desktop windows), with a serial telemetry window for pressure and
tilt. Nothing about 220 Hz looks like a law of the technology.

**What is not knowable from this disk — unknowns, not risks.** Coil count and geometry; whether the RX
analogue front end lives on the panel FPC or in the controller; excitation voltage and frequency
(`HW0868` documents 167/333/400/500/533/561/592/667 kHz, so the drive must match panel resonance);
coil multiplexing topology; whether the panel carries an integrated mux; whether the pen is analogue or
digital (a digital pen carries its own ADC, which moves ownership of pressure resolution); and whether
the 31-byte init blob is a calibration payload no replacement could reproduce.

**Grade.** **Speculation-lite.** The claim "the grid is passive and could be redriven" is plausible and
unverified. The claim "a replacement controller would work" is not supported by any evidence here. The
load-bearing missing artifact is a PCB or panel photograph showing the coil and AFE topology, which is
what C38 was chasing and did not get.

## 8. Gate map — what each architecture needs

| Architecture | Current firmware, no writes | Firmware patch (`device-write`) | Controller firmware | Physical access (`hardware-mod`) |
|---|---|---|---|---|
| A1 raise baud | **nothing** (change is inert) | yes — divisor constant, or constant + post-blob reconfig for A1′ | none, peer must follow by its own means | none |
| A2 I2C/SPI/USB | **nothing** | MCU receive path rewrite (only after the wire exists) | mode/config | **yes** — routing, and a mode-strap guess |
| A3 shorter frames | **nothing** | parser gates, field map, report mapping | frame-mode support (undocumented) | none |
| A4 delta codec | **nothing** | decoder | encoder, no toolchain, no recovery image | none |
| A5 direct USB | **nothing** | release interface, merge buttons elsewhere | descriptor/mode behaviour | **yes** — DP/DM routing |
| A6 new controller | **nothing** | full re-target | n/a | **yes** |

**Read this table honestly:** under the current gates — no device writes, no hardware modification — **no
architecture in this dossier changes the frame rate by one sample.** All six are analysis only until a
gate opens. What *is* available at zero gate cost is measurement: the host-side captures already exist,
and the remaining offline questions (the baud struct's init value, the blob's 31 bytes, the report
mapping) are static work.

## 9. Ranking — documented benefit per gated prerequisite

| Rank | Architecture | Documented best-case rate | Gated prerequisites | Failure mode | Verdict |
|---|---|---|---|---|---|
| 1 | **A1** (+A1′ probe) | 213.3 → 220/s, **+3.1 %**, 0.071 ms | 1 constant + 1 unknown peer behaviour | link desync, recoverable by reflash | Cheapest possible. Worth almost nothing unless the owner's proposition is right — which is precisely why it is the right first probe. |
| 2 | **A3** | → 384/s at 5 B, **+80 %** | controller frame mode + MCU parser | half-built pair leaves no working link | Largest defensible upside that does not touch the board. Two undocumented unknowns stand in front of it. |
| 3 | **A2** | transport 990–10 870/s; **frame rate unchanged** | routing + mode + MCU rewrite | bricked mode strap | Removes the wire entirely; if the scanner is 220/s it buys nothing and costs a reflow. |
| 4 | **A4** | 384/s — **identical to A3** | both-end codec on undocumented silicon | silent coordinate corruption on an unacknowledged wire | Strictly dominated by A3. Do not build. |
| 5 | **A5** | **0/s**; ≤2 ms latency, unmeasured | routing + descriptors + buttons | no HID binding, lost controls | Worst benefit-per-prerequisite in the set. |
| 6 | **A6** | 340–500/s plausible | panel topology, full re-target | unknown coil/AFE unknown | The only route to a genuinely higher rate. Also the only one that is not really a transport question. |

**The single most promising requiring no hardware modification: A1**, and specifically A1′ as a
falsification probe rather than a performance change. One constant, no reflow, no new part, and the
owner's open proposition — *does the controller support more than this firmware uses?* — becomes a binary
observation in one device cycle. Documented reward 3.1 %; informational reward, the entire question.

**Corollary.** If A1′ fails, A3 and A4 lose their peer — a controller that refuses a new rate is unlikely
to accept a new frame type — and the survivors are A2/A5/A6, all hardware-tier. One probe prices three
architectures.

## 10. Cheapest discriminating evidence, in order

1. **Decode the 31-byte `HW08` blob.** Offline, free. Whether a mode or rate word sits in it opens A3 or
   retires the family; W3 §6 already names it the file's most loaded literal.
2. **Read the `0x20000010` init value and the USART2 baud struct's runtime write.** Offline. Confirms the
   divisor is one write nothing else touches — A1's blast radius.
3. **Host-side latency accounting on existing P1 captures** (W10's E1, backlog C31 — unexplored). No gate.
   Prices A5's only real benefit and is independent of any transport change.
4. **A1′ probe on hardware.** `device-write`. One cycle, binary answer, recovery image in hand.
5. **Passive UART trace with a logic analyser.** `hardware-mod` (C37). Settles frame length, source
   cadence, overrun policy and rate in one pass — highest information, most gated.

## What this does not grant

**FACT (scope of work).** This dossier is offline analysis. It grants no device contact, no probe, no
baud or clock change, no frame-mode experiment, no controller firmware work, no flashing, no hardware
modification, no artifact intake and no purchase. A1 and A1′ need a `device-write` decision; A2, A5 and A6
need `hardware-mod`; A3 and A4 additionally need controller-side work with no recovery path documented.
None of the rate figures above is a measurement: 213.3/s is arithmetic on a documented divisor, 220 dots/s
is an inference from an unconfirmed part identification, and independent scans/s on XHW-01 remain **NOT
MEASURED**. A number without an instrument is not a measurement.
