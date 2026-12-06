---
id: XPD-RES-2026-12-06-hwcampaign-contradictions
kind: research
title: "Campaign contradiction ledger — every disagreement between sources, workers or model and measurement"
scope: [firmware, transport, hardware, report-rate]
lifecycle: active
reviewed: 2026-12-06
date: 2026-12-06
baseline: XA-f6e8eb565043
evidence:
  - "static: specs/results/2026-12-06-hwcampaign-control/README.md"
---

# Contradiction ledger

Every place two sources, two workers, or a measurement and a model disagree. A contradiction is kept
here until it is **resolved with evidence**; it is never closed by preference. Entries are numbered and
never reused.

Status: `open` / `resolved` / `superseded` / `unresolvable offline`.

---

## CL-01 — Duplicate reports versus a change-gating mechanism · **resolved**

| | |
|---|---|
| Claim A | `sub_8006B40` gates the send on a comparison, so the device does not re-send identical reports. |
| Claim B | The device re-sends identical reports. |
| Evidence | Four P1 captures measured directly: 79.3 % / 2.5 % / 0.2 % / 31.9 % duplicate ratio; longest identical run **283** (window A, 1.34 s). |
| Resolution | **B wins.** `sub_8008824` compares a ring's head and tail index — an emptiness test — not report content. The gate skips only when both rings are empty. Claim A is withdrawn; `XPD-RES-2026-12-06-campaign-synthesis` §5 is marked superseded. |
| Consequence | 211 Hz is an **emission** rate. Distinct content is motion-dependent (43.55–205.48 Hz) and is not a sample count. |

---

## CL-02 — "The wire is the bottleneck" versus "the digitiser is the bottleneck" · **superseded**

Both were argued across passes 5–6. Pass 6 reversed pass 5; the owner then correctly observed that a
stable cadence does not discriminate. Current position: the dichotomy is probably **false** — a 3-wire
UART with no flow control requires both ends at the same rate, so 19200 is a shared clock the MCU matches
to the digitiser. Under that reading both statements describe one constraint.

Status: the dichotomy is retired, but the **shared-clock inference itself is under adversarial test by
W9** and is not established. Do not cite it as settled.

---

## CL-03 — HID descriptor capture "1 ms" · **resolved twice, watch for a third**

| | |
|---|---|
| Claim A (pass 1) | `bInterval = 1 ms`, from a host descriptor capture. |
| Problem | That capture (`XA-376a67bc9faf`) has `absent: true`; its blob is not on this machine. Pass 6 therefore withdrew the figure as unsupported. |
| Claim B (pass 7) | `bInterval = 1` recovered from the firmware's own descriptor after decompressing `.data`. |
| Resolution | **B wins on independent evidence.** The decompressed 91-byte descriptor yields 1/1/1/20, and W1 reproduced it with a separately written decompressor. |
| Watch for | a coincidental `07 05 81 03 08 1c 01` byte run in a data table that *looks* like an endpoint descriptor with `bInterval=1` and decodes to an invalid `wMaxPacketSize`. It is noise. It has already nearly been cited once. |

---

## CL-04 — "No baud literal exists in the image" · **resolved**

True of the raw bytes, false of the image. 19200 is an instruction immediate (`MOV.W R1,#0x4B00`), and
115200 sits inside the LZ-compressed `.data`. The literal searches that produced this claim were
structurally incapable of finding either.

---

## CL-05 — `off_20001588` "never written" · **resolved**

Written at `0x08006E26` by `sub_8006E20`, a first-wins registrar. The symbol-search saw only the loads.
Fixed by building `scripts/fw/memAccess.ts`, a register-tracking store tracer.

---

## CL-06 — Where do `02 B2 02 01` / `02 B2 02 02` go? · **resolved**

W3 read them as digitiser commands; W4 read them as host-bound; the investigator's own "mode negotiation
handshake" reading agreed with W3. `sub_8006934` was read directly: it routes to `sub_8006BD4` (USB) or
`sub_8009B74` (the host `0x55 0x56` framing). **Both branches are host-facing.** W4 wins; the other two
readings are withdrawn.

---

## CL-07 — `sub_8008C3C`: checksum or not? · **resolved**

Six `LDRB` + `STRH` pairs widening bytes to halfwords. No arithmetic. Not a checksum. Consequence: the
digitiser link has **no integrity field**, so a corrupted or dropped frame is undetectable from the data.
This is why the "look for a sequence counter" line of inquiry came back empty.

---

## CL-08 — `sub_8009DC8` patches `wTotalLength`? · **resolved**

No. `STRH R0,[R1]` writes the caller's length local. Nothing writes the descriptor during enumeration,
which is exactly why its bytes are recoverable from the artifact at all.

---

## CL-09 — Is `sub_8006A60` the report-cadence function? · **resolved**

W5 called it that. It compares a tick count against `0x493E0` (300 000) and `0x1B773F` (1 800 000) —
300 s and 1800 s at 1 kHz — and sets an idle flag. It is an **idle-timeout / auto-sleep state machine**.
The inference built on it ("PA4 polled at 10 Hz, so pen data is polled") falls.

---

## CL-10 — Does a passive TX capture discriminate the two bottleneck hypotheses? · **resolved**

The investigator proposed it as the discriminating experiment. The owner objected that a
serialisation-limited transmitter produces the same clean stream. **The objection is correct**; the
experiment is withdrawn as a discriminator. Gap distribution fails for the same reason — it is quantised
by the 1 ms USB frame clock, which destroys any sub-millisecond structure.

---

## CL-11 — 19200: forced by the digitiser, or chosen by the author? · **open, and load-bearing**

`.data` configures **115200** for both UARTs; the pen-open path lowers USART2 to 19200. That is evidence
the author *chose* 19200, which is in tension with "19200 is forced by a fixed peer".

Not resolved. W9 is testing the shared-clock inference; W7/W12/W13/W14 may produce a documented reason for
19200 in the digitiser family. Until then, treat the shared-clock reading as the best available inference
and not as fact.

---

## CL-12 — Do independent measurements reproduce the recorded ones? · **open**

W16 is deriving rate, gap distribution and duplicate fraction from the captures with **no prior numbers
supplied**. If its figures diverge from `XPD-RES-2026-12-06-hwcampaign-baseline-reaudit`, the divergence is
the finding and the re-audit gets re-examined.

---

## CL-13 — The 211 Hz figure may be a host-stack artefact rather than a device property · **open**

Not previously considered. The captures are host-side; the USB stack coalesces and schedules. The 4/5/6 ms
trimodal gap distribution is consistent with device pacing **and** with host-side delivery quantisation.
W16 is asked to check what the capture timestamps actually represent before assuming 1 ms frame timing.

## CL-14 — Why the device range CRC always returned 0x0000 · **resolved**

This was the single largest unexplained fact of the acquisition phase: two read cycles returned a
131072-byte image whose device-side range CRC came back **0x0000** both times, which looked like a broken
or absent verifier.

It was neither. Command 4 parses its length field with **`LDRH.W`** — 16 bits. The request length
`0x20000` (131072) truncates to **`0x0000`**, and the CRC routine's first instruction pair is a
zero-length short circuit that returns 0 without touching flash.

**The firmware is correct. The request overflowed the field.** W6, verified from the bootloader
disassembly at `sub_80025AC`.

Consequences, both important:
- The range CRC **is a working oracle**, valid for `len <= 0xFFFF`. A 128 KiB image is verifiable as
  **32 sequential 4 KiB queries**, not one.
- Every earlier statement that "writes cannot be verified because the range CRC returns 0" is **wrong** and
  must be struck. Recovery suitability was downgraded on a false premise.

## CL-15 — "The tool said 0x86FF, my implementation says 0x50E5" · **resolved, false alarm**

W6 flagged this as an unexplained divergence and left it `unknown`. It is not a divergence.

Two dumps exist and they differ in **128 bytes**. CRC-16/CCITT (poly 0x1021, init 0x0000, no reflection,
no final XOR) over each:

| Image | CRC |
|---|---|
| `XA-e9f12ebab458` (dump 1) | **0x86FF** |
| `XA-f6e8eb565043` (dump 2) | **0x50E5** |

Recomputed independently here. The tool's `0x86FF` was over dump 1; W6 computed `0x50E5` over dump 2.
Both are correct, of different files. **The unknown is closed**, and the algorithm is confirmed to match
the firmware's own routine.

## CL-16 — "AT32F415 and Hanvon Ugee appear nowhere in the image" · **resolved**

Correct for an ASCII scan of the raw flash; **wrong for the decompressed image**. The bootloader's
decompressed RW data at `0x20000068` holds UTF-16 text:

`HK O_000000000000_Hanvon Ugee_Boot Loader_20211206(xxxxxx)_AT32F415_BootLoader`

So the silicon and vendor identity are present, in UTF-16, inside a compressed region. The first-read
dossier's negative finding was an instrument artifact of exactly the kind this campaign keeps meeting.

Corollary: **"IC 902" is absent** from both the raw image and the decompressed bootloader — it is a
vendor-tool label held entirely inside `xppen-tools.exe`. The 901/902/903 dispatch never came from the
device.

## CL-17 — A failed firmware update destroys the boot-state store · **open, and it changes the risk picture**

W6 found the boot-state parameters live at `0x0801C000` (32 records of 32 bytes; parameter id 1 is the
boot state; scratch page at `0x0801C400`). The erase path runs **111 pages ending at `0x0801F400`**, so
the top 3 KiB is spared — but `0x0801C000` is **inside the erase window**.

Therefore an interrupted or failed update takes the boot parameters with the application. That is a
recovery risk that was not previously recorded, and it is a reason to treat the settings block in the
preserved image as load-bearing rather than incidental.

Not yet reconciled with the observation that a 128-byte settings difference exists between the two dumps:
if those bytes are in the `0x0801C1DE..0x0801C27F` range, they are live boot-state data and their
contents matter.

## CL-18 — Frame size: 9 bytes or 10? · **resolved by arithmetic, 9 bytes**

W3 and W7 described a 10-byte frame. At 19200 8N1 that caps the link at **192.0 frames/s**, which is
*below* the measured 210.91 Hz emission — an immediate contradiction nobody had checked.

The discriminating count is the **distinct** report count, which cannot exceed the frame count:

| Window | Distinct in 12 s | 10-byte capacity (2304) | 9-byte capacity (2560) |
|---|---:|---|---|
| A | 523 | ok | ok |
| **B** | **2466** | **EXCLUDED** | ok |
| C | 2179 | ok | ok |
| D | 1652 | ok | ok |

**Window B carried 2466 distinct reports; a 10-byte frame can carry at most 2304.** The 10-byte reading is
impossible. Frames are **9 bytes or fewer**; the wire bound is **213.33 frames/s**.

W7's 192.0 figure is withdrawn. The earlier 91.6-bit computation (4.77 ms × 19200) was right.

## CL-19 — "15-bit absolute position" is pressure · **resolved**

Two independent witnesses: the field lands at `report[6..7]`, which OpenTabletDriver masks `& 0x1FFF` as
pressure; and `report[1]` is a type byte, with the firmware and OTD agreeing that `0xC0` = out-of-range
and `0xF2` = idle. My passes 2–5 labelled `ctx+0x12/+0x13` a 15-bit coordinate. **It is pressure.**

## CL-20 — 5080 LPI vs 110 counts/mm · **resolved**

Internal resolution is **110.0 counts/mm** (`22352/203.2` and `13970/127` agree) = **2794 LPI**,
0.0091 mm/count. The 5080 LPI in the P1 baseline is the host scale after the router's ×20/11 multiply.
**Any quantisation analysis built on 5080 LPI is off by 1.818×.**

## CL-21 — Does the vendor string identify the silicon? · **resolved**

No. `Hanvon Ugee` is a USB descriptor, not a supplier declaration. The UC-Logic/Ugee driver family is
USB-HID-only with no tty/baud/UART code, refuting that lineage **at the transport layer**. The controller
lead comes from the `HW08` init literal, not from the vendor string.

## CL-22 — The shared-clock claim conflates transmission with acquisition · **resolved against me**

W10 (GPT-6 Luna, max effort) raised the sharpest objection of the campaign and it is correct:

> "Matching UART baud does not show that the digitiser scan clock is shared or fixed."

I had been treating "the MCU matches 19200 to the digitiser" as though it settled the ceiling. It settles
something much smaller. Two rates are being confused:

| Rate | What sets it | Consequence |
|---|---|---|
| **Transmission** (bytes on the wire) | baud, and it must match at both ends | hard ceiling 213.33 records/s at 9 bytes |
| **Acquisition** (times the panel is scanned) | the digitiser's own scan engine | **entirely independent** |

A controller may scan at 400 Hz and transmit at 211 Hz, discarding or buffering the difference. Or scan at
211 Hz and transmit immediately. **The baud constrains what crosses the wire, not what the silicon
measures.**

So the correct statement is narrower than what I wrote: *the wire is 99 % utilised, and the wire limit is
213.33/s.* That is a statement about transport. It says nothing about the scan rate, and the scan rate is
what "genuine native report rate" means.

**H-K is demoted from "supported inference" to "unproven and too strong."** The remaining live question —
whether the controller measures faster than it transmits — is exactly the one the wire cannot answer.

## CL-23 — Is "220 dots/s" a scan rate or a transmission rate? · **open**

The HW0868 documentation says **220 dots/s**. "Dots" is ambiguous: coordinate samples, or transmitted
records? If it is a transmission rate, the controller's ceiling and the wire ceiling are adjacent by
design and the convergence in `XPD-RES-2026-12-06-hwcampaign-controller-convergence` is real. If it is a
scan rate, the controller could be measuring at 220 Hz and the wire is the sole transport limit — the same
arithmetic, a different causal story, and a different optimisation target.

Not resolved. W13 (siblings) and W11 (EMR physics) may settle it; a datasheet with a timing diagram would.

## CL-12 — Do independent measurements reproduce the recorded ones? · **resolved, they do**

W16 derived rate, gaps and duplicates from the four captures with **no prior numbers supplied**, using its
own parser. Comparison:

| Window | Re-audit rate | W16 rate | Re-audit dup | W16 dup |
|---|---:|---:|---:|---:|
| A | 210.91 | **210.91** | 79.3 % | **79.35 %** |
| B | 210.81 | **210.81** | 2.5 % | **2.53 %** |
| C | 182.01 | **182.09** | 0.2 % | **0.23 %** |
| D | 202.25 | **202.25** | 31.9 % | **31.95 %** |

Identical. Longest identical run 283 confirmed independently. **The measurement stands.**

Two definitional divergences, both understood and neither an error: W16 counts 2184 vs 2185 pen reports in C
because `parseUsbpcap.ts` bins a lone `byte1 = 0xC0` (out-of-range) report out of the pen count, and the p99
difference (20.002 vs 19.164) is nearest-rank versus interpolated. W16's point that the dropped report is the
last one before C's 119 ms silence is worth keeping — silently binning it hides the event.

## CL-24 — "The rate is ~211 Hz" is false: there is no single rate · **open, and it breaks the convergence claim**

W16's central finding, and it invalidates a conclusion two turns old:

| Window | Rate | Behaviour across 2 s buckets |
|---|---:|---|
| A | 210.91 | flat |
| B | 210.81 | flat |
| C | **182.09** | **falls 402 → 326, stalls climbing 3/s → 30/s** |
| D | 202.25 | **starts 372, climbs to 414** |

Same session, 12 seconds apart. **The emission rate varies by 16 % between windows and drifts within a
window.**

Consequence: the controller-convergence dossier's headline ("95.9 % of controller max, 98.9 % of wire max")
holds only for **A and B**. Window C sits at **83 % of the controller max and 85 % of the wire** — the wire
is *not* saturated there, and something else is binding. A fixed ceiling does not explain a rate that
drifts in both directions.

**This is now the most important open question in the campaign**, because it means there is a
state-dependent factor nobody has identified. Candidate explanations, none tested:

- adaptive scanning in the controller (rate varies with pen motion, pressure, or proximity);
- the controller degrading under a load condition, given C's stall rate climbs monotonically;
- host-side effects, though W16 argues the host is not the bottleneck (2 URBs, 12 µs re-arm);
- out-of-range / idle frames occupying wire time and displacing data frames.

## CL-25 — Only one endpoint ever carried traffic · **resolved**

`0x83` interrupt IN, **12 bytes every completion**, 9 677 completions, zero short, zero zero-length.
`0x81` and `0x82` are in the descriptor but received **no host URBs at all**; `0x03` OUT likewise idle.

So the mouse and digitizer interfaces are enumerated and unused in these captures. The 12-byte MI_02
stream is the entire pen data path observed.

## CL-26 — A sequence counter exists somewhere in the frame · **refuted**

W16 ran a `+1 mod 256` census across every byte offset and every 16-bit pair. Best candidate: 448 forward
steps against 519 backward. **No counter exists.** Combined with 283 consecutive byte-identical reports,
this closes the missing-sample question: **any claim about missing samples can only ever be about
delivery, never about sampling.**

## CL-27 — Two independent adversarial reviews converge on the same objection · **resolved, both upheld**

W9 (`gpt-6-luna`, xhigh) and W10 (`gpt-6-luna`, max) were run as separate adversarial passes with different
framings and neither saw the other's work. They reached the same verdict by different routes:

- **W10:** matching UART baud does not show the digitiser's scan clock is shared or fixed.
- **W9:** the captures measure **host USB completions**; they do not establish the native sample rate and do
  not prove the UART sets their cadence. The MCU's configured baud says nothing about the digitiser's TX
  signal, clock source, or tolerance.

Both are correct, and they are the same objection from two sides — one about *what the baud constrains*
(transmission, not acquisition), one about *what the capture observes* (host completions, not device
emissions). **H-K is withdrawn twice over.**

W9's sharpest line, worth keeping verbatim in effect: exact duplicate payloads support **host-visible
repetition**, not the stronger claim that every report represents a distinct device emission.

That is independent confirmation of CL-01 and a useful rephrasing: the duplicates finding survives entirely;
what it cannot support is inferring a sample count from a report count.

## CL-28 — Repository state · **resolved, benign, but a preservation risk worth naming**

W9 flagged that `git ls-files` returns zero, `git rev-parse HEAD` fails, and files show as untracked.

Verified and explained: `master` is **unborn** — there are zero project commits and the index is empty, as
documented since the first session. The **82 commits** that `git rev-list --all` reports are all
`refs/t3/orchestration-v2/checkpoints/...` — this harness's own session checkpoint refs, not project
history. No branch, no stash, no project refs of any kind.

So nothing is broken and nothing was lost. But it does mean:

> **The entire research record — dossiers, registries, scripts, manifests — exists only in the working
> tree. No project commit has ever been made.** The preserved 128 KiB firmware archive is additionally
> gitignored by design.

If those harness checkpoint refs are ever pruned or the working tree is reset, the record goes with them.
Committing is `owner` work under R3 (commit only when the owner asks), so this is flagged rather than acted
on.

## CL-29 — W15 requires >= 21091 baud; CL-18 requires 9-byte frames · **resolved in CL-18's favour**

W15 built the simulator and fitted the observed 210.91 Hz — but only at **>= 21091 bit/s with 10-byte
frames**. At the verified 19200 that leaves **9.104 bytes per frame** while its model says the parser needs
10. Its conclusion: the pass-5 arithmetic had "the right shape and the wrong byte count."

CL-18 concluded the opposite: frames are **9 bytes**, because window B carried 2466 distinct reports where a
10-byte frame supplies at most 2304.

**The two are incompatible. CL-18 wins, and the test that decides it is a loophole W15 left open.**

The only way window B's 2466 distinct reports could survive a 10-byte frame is if reports were not 1:1 with
frames — for example if the device alternated between two pending buffers, manufacturing "distinct" values
without new data. That is exactly what `sub_8006B40`'s two rings would allow. So I tested it directly:

| Window | Unique | lag-1 repeat | lag-2 repeat | lag-3 repeat |
|---|---:|---:|---:|---:|
| A | 488 / 2534 (19.3 %) | 79.4 % | 75.4 % | 72.7 % |
| **B** | **2466 / 2531 (97.4 %)** | 2.5 % | **1.7 %** | 1.2 % |
| **C** | **2180 / 2185 (99.8 %)** | 0.2 % | **0.0 %** | 0.0 % |
| D | 1615 / 2427 (66.5 %) | 32.0 % | 28.5 % | 26.7 % |

**No alternation.** If two buffers were alternating, lag-2 repeats would spike above lag-1; they fall below
it in every window, and window C has **zero** lag-2 and lag-3 repeats across 2185 reports. The distinct
counts are real payload values, not a buffer artefact.

2466 distinct reports in 12 s is 205.5/s. A 10-byte frame at 19200 supplies 192.0/s. **10-byte frames are
excluded by measurement.** Frames are 9 bytes or fewer, and W15's 21091-baud requirement is an artefact of
fitting the wrong byte count.

### And the baud cannot be the escape route

Checked: `sub_8004FAC` writes BRR = mantissa 117 + fraction 3/16 = 117.1875 into `USART2+8`, against a
2,250,000 Hz APB1/16 reference. `2,250,000 / 117.1875 = 19200` **exactly**. There is no rounding slack to
hide a higher rate in.

### What this leaves

The firmware's parser gates on **>= 10 bytes buffered in the ring** and decodes 10. With 9-byte frames that
gate is satisfied by ring occupancy, not by a single frame — consecutive frames overlap it. Whether the
parser consumes 9 or 10 bytes per dispatch is **not established**, and it is now a specific, checkable
question rather than a modelling assumption.

W15's other results stand and are unaffected.

## CL-30 — Every firmware-side parameter is worth zero · **resolved**

W15's sensitivity sweep is the most useful negative the campaign has produced:

| Parameter | Effect on achieved rate |
|---|---|
| `frameBytes` 10 -> 9 | **-88.93 Hz** |
| `overrunPolicy` (hold vs buffer vs drop) | **-85.35 Hz** |
| source rate below the knee | large |
| wake quantisation | **0.00 Hz** |
| service time (500 us) | **0.02 Hz** |
| sender context (thread vs ISR) | **0.00 Hz** |
| FIFO depth | **0.00 Hz** |
| source jitter | **0.00 Hz** |

**Every firmware-side knob the project has ever discussed is worth zero.** Only frame size, overrun policy,
and source rate move the number. That closes the entire firmware-optimisation question arithmetically, on a
model, and it agrees with every static finding.

## CL-31 — Two FCC IDs previously assumed to exist · **resolved, both wrong**

W17 corrected the premise carried since the first session:

- **`2AKDT-IT1060C` does not exist.**
- **`IT850B` has no standalone `2AKDT-IT850B`.** It is covered as a **family model** under
  `2AKDT-IT1060B` (2021-10-15, BALUN) and `2AKDT-IT1060B-C` (2022-05-15, NTEK).

Grantee `2AKDT` is **XPPEN Technology CO.** (FRN 0026040436); the manufacturer of record is
**Hanvon Ugee Technology Co., Ltd.** Both US filings hold Block Diagram, Schematics and Operational
Description under **long-term confidentiality** — the documents that would name the controller are not
public, and will not become public.

## CL-32 — Internal photographs were retrieved and then lost · **open, unrecoverable from here**

W17 found a route that worked where eleven FCC routes were blocked: the **Japan MIC Giteki / TELEC**
database at `www.tele.soumu.go.jp`, which publishes internal photographs for both certifications
(`210-170441`, `210-186422`), explicitly listing `IT850B` and declaring *"no difference between
Circuit, PCB Layout, and Electrical Parts of RF module"* against the tested `IT1060B`.

It extracted the JPEGs and reported that OCR could not read the laser-etched package markings, concluding
that human inspection was required.

**The images were never written to disk.** A full search of the repository and `.scratch/` finds zero
`.pdf`, `.jpeg` or `.jpg` files. They existed only in the worker's context and are gone.

Re-fetch attempted here: `https://www.tele.soumu.go.jp/` and `/giteki/` both return **403** from this
host. W17's session had a working `Referer`; mine does not.

**Consequence:** the one artifact that could convert H-R (HW0868) from inference to fact is unavailable,
and the route that produced it is closed from here. This is a procedural loss, not an analytical one —
the finding was real.

## CL-33 — What the photographs did establish, textually · **resolved**

Even without the images, the filings' text layers yielded:

- `BL-SZ2190321-601` §A.10: *"The RF Module is BGA SoC IC, can't be easily modified"* — the RF module is
  a BGA SoC, consistent with the Bluetooth side, not necessarily the digitiser.
- FPC antenna, 3.64 dBi; PIFA antenna, 0 dBi; RF chip on 3.3 V from a 3.7 V battery / 5 V USB-C.
- PCB silkscreen `CTRL_VER… 20210720` via OCR of an internal photo page.
- A `BGA SoC IC` close-up reference photo exists on page 48 of the 2021 test report.

**None of this identifies the digitiser controller.** The BGA SoC described is the radio side. **H-R remains
unconfirmed**, and the internal photos are the only public hope of confirming it.

## CL-34 — Why 19200? The author probably did not choose it · **substantially resolved**

This was CL-11: `.data` sets both UARTs to 115200 and the pen-open path lowers USART2 to 19200, which
looked like a deliberate authoring choice and sat in tension with "19200 is forced by a peer".

W14 found that **19200 8N1 is the documented interface rate of the Hanvon `HW08xx` EMR UART family**
(`HW0808`, and the `HWTP-070-H1-S1` module datasheet). External-source claim, not verifiable from this disk.

That reframes it cleanly:

| Reading | Now |
|---|---|
| the author *chose* 19200 for a design reason | **weakened** — it is the family's standard interface rate |
| 19200 comes from the controller family's specification | **supported** — documented for the family the `HW08` literal points at |

So the 115200 default is probably the MCU-side library default, and the 19200 override is the firmware
conforming to the panel's fixed interface. **That is a third independent line of support for H-R** — the
baud matches the family's documented rate, not just its name prefix.

It does **not** settle H-V (scan rate versus transmission rate). A family-standard 19200 interface says
nothing about how fast the controller samples.

## CL-35 — W14 repeats the 10-byte frame · **resolved, CL-29 governs**

W14's dossier describes the observed frame as **10 bytes** (13 mid-handshake). That is superseded: CL-29
established **9 bytes or fewer** by direct measurement — window B carried 2466 distinct reports where a
10-byte frame supplies at most 2304, and a lag-2/lag-3 alternation test excluded buffer interleaving.

Recorded rather than silently corrected, because the worker dossier stands as written. **CL-29 governs.**
This is the third instance of the same assumed-size error, now tracked in the worker ledger as a recurring
Pi-side and external-side hazard.

## CL-36 — Is this a Wacom clone? · **resolved: no, and the differences are specific**

W14 enumerated the divergences precisely, which is more useful than the similarities:

| Feature | Observed | Wacom IV/V/ISDv4 |
|---|---|---|
| Payload layout | axes in bytes 1-4 plus 9; pressure in 5-6 | X in 1-2, Y in 3-4, pressure in 5-6 |
| Header dispatch | 0xC0-0xF9, 58-case table | 0xC0-0xC3 for tool-enter only; 0xA0-0xA7 / 0xE0-0xE7 for pen |
| Tilt decode | `(x & 0x7F) ^ 0x7F` from 0x3F, clamp +/-0x3C | 0x40 sign bit, -64..+63 |
| Control channel | binary `HW08...` blob, `02 B2 02 0x` | ASCII `IT0` / `ST` / `BA19` |

**It shares bit-packing style with Wacom serial and shares neither its frame layout nor its command set.**
That is the shape of a vendor-family protocol that borrowed a packing convention — which is what W7 found
from the driver side. Both agree on the useful part: ISDV4-like encoding, non-Wacom framing.

**Consequence for capability assumptions:** the Wacom serial family has a documented transmit-rate command
(`IT0`..`IT5`). This device speaks none of it. A rate command existing in a sibling lineage is not evidence
of one here — exactly the discipline the owner's standing rule demands.


## CL-37 — AT32F415 has no auto-baud, and that closes the shared-clock gap · **resolved, H-K reinstated in a narrower form**

The whole shared-clock inference rested on an assumption nobody had checked: *the panel does not
auto-baud*. W12 checked the other half against primary documentation.

**AT32F415 supports no auto-baud.** `USART_CTRL1/2/3` and `USART_BAUDR` have no `ABREN` bit and no
auto-baud hardware; the divider is a fixed 16× oversampling fractional divider (max 4.6875 Mbit/s).
Verified against the AT32F415 Reference Manual Ch. 14 and `at32f415_usart.h`.

Combined with the already-verified facts (no flow control, no rate command in the protocol, no rate
command documented for any Hanvon `HW08xx` part):

> **Neither end can adapt. A baud change desynchronises the link rather than accelerating it.**

This is a better-grounded version of what W10 demolished. W10 was right that matching baud does not prove a
shared scan clock — and that objection stands. What survives is narrower and now evidence-backed: the
**transport** rate is fixed at both ends, so 19200 cannot be raised by editing the MCU constant.

**H-K's transport half is reinstated; its acquisition half stays dead.**

## CL-38 — 19200 as the family rate: two independent external sources · **resolved**

W14 and W12 reached it separately and neither saw the other's work:

- W14: `HW0808` / `HWTP-070-H1-S1` document **19200 8N1**.
- W12: `HW0808` (2009) — battery-free EMR, UART, **19200 8N1**, 7-byte MSB-sync frame, 133–200 dots/s.

Independent agreement, external sources. Still `I` grade rather than `V` — neither worker read a primary
datasheet on this disk — but two routes to the same number is meaningfully stronger than one.

## CL-39 — No selectable sample rate anywhere in the candidate set · **resolved, negative**

W12 across the full candidate table: selectable rates are documented only for **Wacom I2C**
(`W9013`/`W9019`/`W9021`, via `COM_SAMPLERATE_STOP`/`_START`/`_133` in Samsung `wacom_i2c.c`) and **Wacom
Protocol IV/V** (ASCII `IT0`, `SR`). **Not** documented for `W8001`/ISDV4, and **not** for any Hanvon
`HW08xx` part.

So: the capability exists in *other lineages* and in *other transports*, and is absent from this one. H-L is
weakened but not dead — absence in documentation is not absence in silicon, which is the owner's standing
rule.

## CL-40 — Where 211 Hz sits in the class · **resolved**

W11's survey, the campaign's best calibration:

| Device | Rate | Native? |
|---|---|---|
| Wacom Intuos Pro `PTH-x60` | 200 Hz | native |
| Hanvon Pentech `HW0868` | **220 dots/s** | native, documented |
| XP-Pen `G640` Rev A | ~250 Hz | native-ish |
| XP-Pen `G640` Rev B | ~200 Hz | caps **below** Rev A |
| Wacom One `CTC-4110WL` | 240 Hz | native |
| Huion `L310` | 467 Hz | **233 native, interpolated** |
| Huion `H420X` | ~400 PPS | **heavy EMA** |
| Veikk `S640 V2` | claims high | **throttles to 40 Hz on slow motion** |

**IT850B at ~211 Hz is at 96 % of its controller's documented 220 dots/s and roughly at Intuos Pro level.**
Marketing figures above ~250 Hz in this segment are frequently interpolation or smoothing, not acquisition.

**Consequence for the project's success criterion:** "match a competitor's report rate" is not a meaningful
target when several competitors interpolate. The genuine ceiling for this hardware is ~220 Hz and the device
is already there.


## CL-41 — The architectural comparison settles why this model is slow · **resolved**

W13's sibling survey produced the finding that closes the campaign's central question, and it is structural
rather than numeric.

**XP-Pen's fast models have no UART hop.**

| Tier | Architecture | Stock rate | Community firmware |
|---|---|---|---|
| **Deco MW (`IT850B`) — our device** | **dual-chip**: AT32F415 + separate `HW08xx` over **19200 8N1 UART** | 200–220 | none known |
| Deco M / L / LW (`IT850` / `IT1060`) | dual-chip, same family | 200–220 | — |
| Deco Mini 4 / 7 | **single-chip `IC901`**, direct EMR coil scan, no serial hop | 220+ | **340 Hz** |
| Deco Fun XS | single-chip | 220 | **330 Hz** |
| Deco 01 V3 | `IC902`/`IC903` single-chip | 220–266 | **500 Hz** |
| Star 03 / G640 Rev A | `800IC` single-chip | 230–266 | — |
| G640 Rev B | `IC903` single-chip | 233 | — |

**Every model that reaches 266–500 Hz is a single-chip direct-EMR scanner with no separate digitiser UART.**
Our device's 19200 hop is the architectural delta, and it costs roughly half the achievable rate.

This is the answer the campaign was built to find, and it is better than either hypothesis in the
transport-versus-digitiser argument:

- The **EMR sensing** is not the limit — the same vendor's silicon scans at 340–500 Hz.
- The **`HW0868` controller** is documented at 220 dots/s, and we measure 211. So *on this part* the
  controller caps first.
- The **19200 link** would cap at 213.33 anyway, and the two ceilings are within 3 % of each other.

**All three confluent at ~211–220 Hz.** The device is not badly tuned. It is the slower of two
architectures the vendor sells, and it is running at its own design maximum.

**Consequence for the project objective:** raising the report rate on `IT850B` is not a firmware problem, a
tuning problem, or a missing-command problem. It is a **hardware-tier** limit. The route to 340–500 Hz is a
different tablet.

## CL-42 — Vendor documentation equates report rate with sampling rate · **resolved**

W13 checked both language sites: English `xp-pen.com` uses "Report Rate (RPS)"; Chinese `xp-pen.com.cn`
prints `读取速度（Sampling Rate）` with the **same RPS figures**. So vendor material *does not distinguish them* —
which is exactly the conflation the project's R10 rule forbids, and it is coming from the vendor.

Technical sources do separate them: Hanvon's `HW0868` table lists `Max report rate: 220 dots/s` separately
from the excitation frequencies (167–667 kHz); and the community project `Sayrix/xppen-firmware` explicitly
cautions that its 240/280/330 Hz targets *"describe scan cadence, not guaranteed USB delivery rates."*

## CL-43 — We measure slightly above the vendor's claimed maximum · **resolved, worth noting**

Vendor claim for Deco MW: **200 RPS** (some regional pages say 220). Measured: **182–211 Hz**, flat at
~211 in two windows.

So the device performs at or slightly above its advertised maximum. That is consistent with a part running
at design limit and inconsistent with a part being throttled by a correctable firmware choice.

## CL-45 — Every transport architecture is capped by the same unknown · **resolved as a dependency, not an answer**

W8's transport study ranked all six architectures against **the same bottleneck**, and the ranking exposes
that the campaign has been treating one number as a fact when it is a hinge.

| # | Architecture | Best case | Gate | What caps it |
|---|---|---|---|---|
| A1 | raise USART2 baud | 213.3 → 220/s, **+3.1 %** | `device-write` | the 220 dots/s figure |
| A3 | shorter frames (5 B) | **384/s**, +80 % | `device-write` + controller mode | the 220 dots/s figure |
| A2 | I2C / SPI / USB | transport 990–10 870/s, **frame rate unchanged** | `hardware-mod` | the 220 dots/s figure |
| A4 | delta codec | 384/s, identical to A3 | `device-write` both ends | the 220 dots/s figure |
| A5 | direct USB, bypass MCU | **0/s**; ≤2 ms latency, unmeasured | `hardware-mod` | — |
| A6 | swap controller | 340–500/s plausible | `hardware-mod` | — |

**A2 is the clean negative:** a faster transport moves no frames per second, because the controller is not
transport-limited. Repacking *after* UART ingress cannot raise a ceiling set upstream — only a smaller
upstream frame can.

**A4 is the clean trap:** a stateful delta codec on a link with **no CRC, no sequence counter and no ACK**
(C16) buys a corruption mode, not a rate. There is nothing to recover a desynchronised stream against.

## CL-46 — "220 dots/s" is now the campaign's single hinge · **open, and it outranks CL-24**

CL-23 asked whether 220 dots/s is a **scan** rate or a **transmission** rate. P8's analysis makes that the
most consequential unresolved question in the project, because the two answers lead to disjoint futures:

| If 220 is a **scan** limit | If 220 is a **transmission** limit |
|---|---|
| nothing past 220 is possible on this hardware | 19200 is throttling the controller |
| A1, A3, A4 all gain ~0 | A3 (shorter frames) → **384/s**, A1 → more |
| only A6 (different hardware) helps | a firmware-negotiated mode could nearly double the rate |
| phase-3 objective is unreachable | phase-3 objective is live |

**Every architecture recommendation in P8 is conditional on this**, and P8 says so explicitly: all six are
models, not measurements.

## CL-47 — The falsification probe · **proposed, gated**

P8's best contribution is a cheap experiment that prices three architectures at once:

> **Reconfigure USART2 to 115200 first, then send the 31-byte `HW08` init blob.** If the panel locks to the
> new rate and responds, the baud is negotiable and A1/A3/A4 open. If it stays silent, the rate is the
> panel's and only hardware-tier options remain.

Rationale: many UART peripherals auto-detect baud from the first frame, and the init blob is a structured
30-byte preamble — the natural thing to synchronise on. This is a hypothesis, not a documented capability.

**Cost:** one constant change plus one device cycle. **Reward:** documented 3.1 %; informational, the entire
open proposition. **Recovery:** `XA-f6e8eb565043` in hand, and the bootloader's erase window does not touch
`0x0801C000`... except CL-17 records that it *does*. That risk stands and must be re-read before any patch.

Gate: `device-write`. Not authorized.

## CL-48 — Sensing and output cadence are NOT inherently coupled · **resolved, and it moves the hinge**

P7 retrieved Wacom's patents in full and quoted them, which let the arithmetic close on real numbers rather
than inference. The answer to "is EMR sensing cadence inherently coupled to output cadence" is **no**.

**The vendor's own numbers, same silicon, same panel, same pen:**

| Frame content | Rate |
|---|---|
| no tool ID in frame | **203 pps** |
| 8 bits of ID | 164 pps |
| 10 bits | 137 pps |
| 16 bits | 104 pps |

**A factor of 1.95 bought purely by what is scheduled into the frame.** Wacom's fix was to decimate the slow
channel to protect the fast one. Huion's `L310` proves the same decoupling from the other side: **233 Hz
native sensor, 467 Hz emitted** — the sensor runs twice the output rate.

### The physics, with numbers

| Quantity | Value | Source |
|---|---|---|
| Per-coil slot (transmit → ringdown → integrate → discharge) | **154.4 µs** | EP0967566A2: ≥50 µs saturation, ~100 µs attenuation, 4.4 µs integrator clear |
| Implied pen Q | ≈ 30–150 | from the 100 µs decay |
| Per-sample scan (7 coils × 2 axes in parallel) | **1.081 ms** | 7 × 154.4 µs |
| Telemetry per frame (1999 design) | 3.8 ms | 2 ms charge burst + 1.8 ms at 150 µs/bit |
| Total | 5.0 ms → **203 pps** | patent declares 203; model gives 204.9 — **0.9 % error from constants never fitted to the rate** |

Thirty-five years moved the per-coil budget from `448 µs` (1989, seven analog repeats) to `~130 µs` modern.
Essentially all of that came from **deleting the seven-fold average**, not from a faster front end.

### A premise correction that matters for A3

**Pressure costs frame time. Tilt does not.** Tilt is side-lobe asymmetry and costs *window width* — the
patent picks 7 coils because that is the pitch where both side lobes fall inside the scan. Window width costs
time, but tilt adds no phase to the slot and no bytes to the frame.

**Pressure is 76 % of the frame.** So if any field were worth decimating to buy position rate, it is
pressure — and that collides with the owner's constraint that pressure is preserved. Recorded as a tension,
not a recommendation.

## CL-46 — The hinge, moved: the wire now looks like the binding constraint

P7 supplies the number the campaign lacked. **The crossover where a ~925 Hz scan and a 90-bit frame balance
is 83,250 baud.** At 19,200 the link sits **4.3× below** that crossover.

| Evidence | Direction |
|---|---|
| Panel scan capacity implied by the slot budget: far above 213 Hz | wire binds |
| Frame content changes rate 1.95× in the vendor's own data | wire/scheduling binds, not physics |
| Huion L310: 233 Hz sensor → 467 Hz output | decoupling is a design choice |
| No ring flushes in the captures → sustained output ≤ 213.33 | panel paces itself to the link |

**These reconcile only one way:** the panel's *capacity* is far above 213 Hz, and its *sustained output* is
pinned to the link. That is a system designed around 19200 — which is consistent with 19200 being the family
interface rate (CL-34) and with the panel pacing itself to it.

**So H-AE is now supported by physics reasoning rather than speculation**, with the honest caveat that the
patents describe Wacom's implementation, not this vendor's. It is the strongest inference available and it is
still an inference.

## CL-49 — The experiment now has a discriminating design

P7 sharpened the probe beyond "does the rate rise":

> Raise the baud. **If the rate rises** → the wire was binding. **If the rate holds but ring occupancy falls**
> → the ceiling lives inside the digitiser chip and nothing in this protocol reaches past it.

The second outcome is as informative as the first, and it is the one nobody had thought to check. Both are
readable from the same capture if the firmware exposes ring occupancy — which `sub_8006FE8`/`sub_8006FD4`
already do.

Gate: `device-write`. Not authorized.

## CL-50 — Pressure is 13-bit semantic, 15-bit transport, and NOT scaled · **confirmed by direct read**

P5's core finding survives verification.

**The unpack, at `0x08009AD2`–`0x08009AE6`, read directly:**

```
08009ada  LDRB R1,[R5,#6]
08009adc  LDRB R0,[R5,#5]
08009ade  AND.W R1,R1,#0x7F
08009ae2  ORR.W R0,R1,R0,LSL#7
08009ae6  STRB.W R0,[R7,#(byte_20000512 - 0x200004F0)]
```

`pressure = (frame[5] << 7) | (frame[6] & 0x7F)` — a 15-bit transport slot, no clamp, no mask, no multiply.

`0x1FFF` appears in the initialised descriptor data at **`0x200003B2`** (P5 said `0x200003AF`; the value is
there, the offset is off by three — immaterial, but recorded).

**And the scaling hypothesis is refuted with data, not argument:** 9677 captured reports, max 7303, all
thirteen bits exercised, 1183 distinct values, smallest consecutive difference **1**, and `P & 3` odd in
**25.2 %** of samples. An `n×4` upscale forces `P & 3 == 0` throughout. It is not there.

**So the panel supplies 13-bit pressure and the host is told 8192 without scaling.** That is a real finding and
it removes the 4× discrepancy as an objection to HW0868 — the 2048 figure describes the **analogue** path,
while a digital pen digitises pressure pen-side and merely relays it.

## CL-51 — P5's bit-13 contact flag · **refuted on direct read**

P5 argued the semantic width was 13 bits because a contact flag is ORed into **bit 13** at `0x080069D2`,
proving bits 13–14 spare. The instruction there is:

```
080069c0  LDRB R1,[R4,#7]
080069c2  LDRB R2,[R4,#0xA]
080069d2  ORR.W R1,R1,R2,LSL#5
080069da  STRB R1,[R4,#7]
```

**A shift of 5, not 13**, combining two bytes into a 13-bit-wide repack. Not a flag landing in bit 13.

**The conclusion survives on other evidence** — the `0x1FFF` logical maximum and the live wire descriptor — but
this specific argument is withdrawn. Recorded because the difference between "a flag occupies bit 13" and "two
bytes repack across bits 5–12" is the difference between an inference and a misread.

## CL-52 — The 10-byte frame, fourth time · **resolved; promoted to a standing premise check**

P5 states frames are a fixed **10 bytes**, giving `10 × 10 = 5.208 ms` → **192 frames/s**, then notes the
measured 210.81 Hz is *above* that and explains it as "the host stream is republishing, not
one-report-per-frame."

**That explanation cannot hold.** Republishing a frame produces a **duplicate**. Window B has **2466 unique
of 2531 reports — 97.4 % distinct**, and lag-2/lag-3 repeat rates fall *below* lag-1, excluding buffer
interleaving. 2466 distinct values require at least 2466 distinct panel frames = **205.5/s**, which exceeds
the 192/s a 10-byte frame can supply. **10-byte frames are arithmetically excluded. CL-29 governs.**

This is the **fourth** independent worker to assume 10 bytes (after W7, W15, W14). It is now a systematic
error, not an individual one, and it has a mechanical cause: the parser *decodes* 10 bytes, so 10 looks like
the frame length everywhere in the source. It is not — the parser gates on ring occupancy and decodes 10 from
a stream whose frames are 9.

**Standing premise check, effective now:** any worker reasoning about frame size must test its assumption
against the distinct-report count before building on it. `2466 > 192 × 12 = 2304` is the one-line refutation
and it belongs in every brief that touches framing.

## CL-53 — The 98.9 % figure was wrong · **corrected to 96.3 %**

I have quoted "98.9 % wire utilisation" since pass 5, computed as `210.91 / 213.33`. That numerator is the
**emission** rate, which includes republished frames. The wire carries **distinct samples**, so the correct
numerator is the distinct rate: `205.48 / 213.33 = 96.3 %`. P11 caught it.

**All dossiers quoting 98.9 % are superseded.** The claim "the wire is ~99 % used" becomes "the wire is ~96 %
used, and the figure is contingent on a frame size that was never established" (CL-54).

## CL-54 — The 9-byte frame was adopted, never established · **reopened**

This is the sharpest catch of the campaign, and it invalidates the foundation of the wire-bound reading.

CL-18 killed the 10-byte frame by arithmetic — window B carried 2466 distinct reports in 12 s, and a 10-byte
frame supplies at most 2304. That established **≤ 9 bytes**. It did not establish **= 9**. I then used 9 to
produce 213.33 frames/s and treated the result as measured.

| Frame size | Capacity at 19200 8N1 | Utilisation at 205.48 distinct/s |
|---|---:|---:|
| 7 bytes | **274.3 /s** | 74.9 % |
| 8 bytes | **240.0 /s** | 85.6 % |
| 9 bytes | 213.3 /s | **96.3 %** |
| 10 bytes | 192.0 /s | **excluded** |

**And P6 independently supplies the deciding fact: the Hanvon family's *documented* frame is 7 bytes** — the
`HWTP-070-H1-S1` module spec gives 19200 8N1, bit-7 sync, 7+7+2 packing, 7 bytes total. Our frame is a
superset of that (P6), not a different architecture.

So the wire is plausibly at **75–86 %**, not 96 %. **At 8 bytes the wire stops being the constraint entirely,
and the panel becomes the limit.**

## CL-55 — The 220-vs-213 contradiction · **a real arity problem, previously read as convergence**

P11's arithmetic, which I should have done myself:

```
220 dots/s × 90 bit-times (9-byte frame) = 19,800 bit/s
available at 19200 8N1                   = 19,200 bit/s
                                          ------------
                              over by          3.1 %
```

**220 dots/s cannot fit on 19200 with a 9-byte frame.** I had been reading "213.33 and 220 are 3 % apart with
the measurement between them" as three numbers agreeing. They cannot both be satisfied — that is
**over-constraint, not corroboration**. Two mutually exclusive numbers do not confirm each other.

At 8 bytes: `220 × 80 = 17,600 < 19,200` ✓. At 7 bytes: `220 × 70 = 15,400` ✓.

**So either the frame is 7–8 bytes, or the 220 figure does not apply to this part.** Either way the
"convergence" story is dead and one of its premises must give.

## CL-56 — The parser drains the ring after every parse · **new, and it blinds the measurement**

P11: `sub_800990C` drains the ring after each parse. Combined with P4's finding of 100 × 13-byte rings at
`0x200027DC` / `0x200022C6` that never exceed two records in use:

> **The MCU→host bridge is lossy by construction. A faster panel would be invisible at the HID endpoint.**

This is the most consequential mechanism found in phase 3. It means **no USB-side measurement can establish
the panel's scan rate** — only a line capture on PA2/PA3 can. Every "we measured 211 Hz" conclusion is a
statement about what survived a lossy bridge, not about what the panel produced.

## CL-57 — Stalls are the source going quiet · **CL-24 substantially resolved, and it is not a host artefact**

P4 measured every gap over 8 ms across windows A/C/D — **224 of them — and all are followed by changed
payload.** Also: 45 % of gaps fall *below* the wire floor, and three deliveries landed inside one 4.6875 ms
period, so the host queue is at most two deep and is never the cause of a stall.

**Window C's 182 Hz is therefore the panel producing fewer frames, not the host losing them.** Candidate
mechanism: tracking loss during fast motion. That is a **sensing** behaviour, not a transport or firmware one,
and it is not avoidable by any patch.

**CL-24 is closed as "source-side, mechanism not yet identified".**

## CL-58 — The community lever is already spent · **decisive negative**

P10 found the actual lever every community firmware project pulls: **the USB `bInterval` byte in flash**
(siblings shipped 3–4 ms; the "500 Hz" Deco 01 V3 image is `03`→`01` at `0x0800C06C`, plus smoothing off) and
scan-loop arithmetic on **single-chip** parts.

**`XHW-01` already declares `bInterval = 1` on all three endpoints.** That lever is spent before we arrive.

And: **zero hits for `baud|uart|usart|19200` across all five community trees** — no project has ever touched a
digitiser UART, because the models they target have none. **No dual-chip XP-Pen has ever been made faster
publicly.**

## CL-59 — Two corrections from P6 that change the family picture

- **`HW0888` / `HW0888M` do not exist.** W12 asserted them; P6 could find them in no source (Bing, Sogou,
  Baidu, Mojeek, Wayback, vendor pages). **That assertion is withdrawn as unverified.**
- **The public `HW08xx` family is exactly two parts** — HW0808 and HW0868 — in the vendor's own Control IC
  listing, today and in the 2023 Wayback capture.
- **X/Y assemble to 16 bits (7+7+2), not 15.** My count was one short.
- **`0x5750 × 0x3692` is exactly 203.2 × 127.0 mm at 110 counts/mm** — the coordinate space and the field
  width agree on ~11.7 in.

## CL-60 — The sibling inference breaks · **dual-chip ≠ slow**

P11: stock single-chip devices ship in the **same 200–266 band** as dual-chip ones (Mini 7 ~220–240, Fun XS
~240, Deco 01 V3 220–266). They exceed 250 Hz **only under community firmware**. What correlates with >250 Hz
is *"someone reverse-engineered it"*, not die count.

And a hard ceiling does not produce a 182–211 Hz spread with a climbing stall rate. **The architecture-tier
explanation is withdrawn.**

## CL-61 — THE HARD CONTRADICTION · **open, unresolved, and it is now the campaign's centre**

Four claims cannot all be true. At most three can. This is stated as an unresolved contradiction rather
than resolved in either direction, because P9 explicitly declined to explain it away and I will not either.

| # | Claim | Evidence |
|---|---|---|
| 1 | **Frames are 10 bytes** | three independent proofs, P9 |
| 2 | **USART2 runs at exactly 19200** | BRR = 117 + 3/16 against PCLK1/16 → 19200.0; the literal `0x4B00` is in the config block |
| 3 | **Reports are frame-locked** (one report per panel frame) | `sub_80069A8` has exactly one caller, inside the parser |
| 4 | **≥205.5 distinct frames/s in window B** | 2466 distinct reports in 12 s, two independent parsers |

Arithmetic: `205.5 frames/s × 10 bytes × 10 bit-times = 20,550 bit/s` required. Available: **19,200**.
**Over by 7 %.** At the emission rate of 210.8/s it is over by 10 %.

### P9's three proofs for 10 bytes, which I am recording in full because they are strong

1. **The dispatch gate is `CMP R4,#0xA`** at `0x080099D8`, and the arm reads `buf[0..9]`. The `0xA0` class
   copies 10. The only 9 in the image is the G1 gate at `0x0800992A` (`count >= 9`) — and the `0xA0` path
   then memcpy's **10 off a 9-byte buffer**, which is an off-by-one bug in the firmware and almost certainly
   the origin of this project's persistent 9-byte reading.
2. **`buf[9]` carries live payload.** It supplies X bits 0–1, Y bits 0–1 and the contact latch. If it were
   the next frame's header, and headers have low nibble 0 or 1 (`0xA0`/`0xC0`/`0xE0`), then `X&3` and `Y&3`
   could only ever be {0,1}. Measured across 9677 reports in every window and both axes: **all four residues
   present** (window D `X&3` = 325/595/1031/476). **This alone refutes contiguous 9-byte framing.**
3. **No length field, no terminator, no checksum, no cursor.** The parser runs per byte from the ISR, wants
   the whole frame at offset 0, then calls `sub_8007108(1)` which zeroes `count` and memsets the 256-byte
   ring. Resync is whole-buffer discard, never a scan. There is nothing to scan forward for.

### The three possible resolutions, none yet excluded

| Resolve | Means | What would settle it |
|---|---|---|
| **The baud is not 19200** | BRR arithmetic is right but the clock is not 36 MHz, or a different BRR is loaded | read `USART2+8` and the live RCC registers **on the device** |
| **The frame is < 10 bytes** | P9's proof 2 has a hole — e.g. frames are not contiguous on the wire, so `buf[9]` can be payload even in a 9-byte frame | a line capture on PA2/PA3 |
| **Reports are not frame-locked** | something emits reports without a fresh frame | find the second emission path |

**P9's own note, kept verbatim in effect: the 205.5/s datum refutes *something*, and P9 chose to let it refute
the baud rather than the frame.** That is a defensible choice and it is not the only one. The instrument that
settles all three at once is a logic analyser on USART2 — passive, no device write, `hardware-mod` gated.

## CL-62 — A raw USART2 pass-through exists, gated on a host-settable mode byte · **NEW, and it is the biggest find of phase 3**

I previously recorded that the firmware has no mechanism to talk to the panel beyond the init blob. **That was
wrong.**

Compiling `sub_800A29C` end to end, P9 found:

- A **host-settable mode byte `M`** at `0x200004F6` — one writer, one call site.
- The panel must **echo `M` in `buf[8]`** of a 13-byte frame or the handshake never completes.
- The init blob at `0x0800A728` is **re-sent with `M` in place of the constant `0x55` at index 5** — so the
  blob is parameterised by mode.
- **While `M != 0`, any USB vendor request that is not `B2 02` copies 32 raw host bytes and `sub_8008B0C`
  writes them straight to USART2.**
- `M` is cleared on success, so the window is a negotiation — narrow, real, and compiled in.

**This is a host→panel raw byte channel that the firmware already implements and that no capture has ever
exercised** (P11: all four captures contain no `SET_REPORT`, no OUT URB beyond `SET_CONFIGURATION`).

**Consequences:**

1. The claim "the firmware offers no route to the panel" is **withdrawn.** There is a route, gated on `M`.
2. `M` selects something the panel must acknowledge — a negotiation, not a simple flag.
3. If `M` selects an operating mode, then **the panel has modes**, and H-L ("the panel may have modes the
   firmware does not use") goes from speculative to **structurally supported**.
4. The blob at index 5 changing from a constant to `M` means the panel is told the mode at open. Different
   modes likely change what the panel does.

**What is still unknown:** what `M` values exist, what they select, whether any is faster, and whether the
panel will accept a mode it is not expecting. None of that is knowable offline — but this is the first
concrete, firmware-implemented lever anyone has found, and it is not the baud constant.

## CL-63 — Protocol corrections from P9

- **`sub_8008C3C` is not a checksum and not merely a widening.** It writes 6 bytes as 6 halfwords into the six
  `x` placeholders of `_20250725(xxxxxx)` at `0x2000015C` — **it is the firmware version's serial suffix.**
- **Field widths actually used:** X **15 bits** (0..22352), Y **14 bits** (0..13970), pressure **13 bits**
  (0..8191) carried with a constant **+8192 bias** because `buf[5]` bit 6 is set in all 9677 samples.
  P6 said X/Y were 16 bits (7+7+2); P9 says 15/14 from the measured ceilings. **P9 has the measurements,
  P6 has the field arithmetic.** Recorded as a live discrepancy — X max 22352 needs 15 bits, so P9 is
  consistent with itself; P6's 16 is the transport width, P9's 15 is the semantic width.
- **All 9677 X/Y pairs fit `floor(raw × 20/11)` under those ceilings, zero exceptions** — which pins both the
  transform and the maxima independently of any descriptor.
- **Jump-table stride confirmed 2**, with IDA itself corrected: `0x08009A56` is not a table target, it is the
  fall-through of the default arm for `byte0 == 0x80`. Net **32 live headers** in `C0..F9` plus `0x80`,
  26 flush entries, 17 distinct kinds.

## CL-64 — CL-24 is NOT a slower clock: it is a 14.1 % slot loss · **resolved**

P3 overturned how this question was framed, and the reframing matters more than any single cause.

**A, B and C share the same report period to three decimals:**

| Window | Period | Rate |
|---|---:|---:|
| A | 4.716 ms | 212.06 Hz |
| B | 4.717 ms | 212.00 Hz |
| C | 4.716 ms | 212.06 Hz |

**C is not slower.** Its 182.09 Hz is `212.06 × 0.8588` — **359 whole report slots (14.1 %) that never
arrived**, distributed across 181 stall events spanning 2–25 nominal periods. The interval histogram has
**empty bins** (6→8 ms, 12→13 ms), so these are whole missing slots, not drift or jitter.

This supersedes my own framing of the phenomenon since pass 6. I had described "a rate that falls to 182 Hz
and drifts". There is no rate change. **There is a fixed cadence with dropped slots.**

## CL-65 — The stalls are neither host nor transport · **resolved**

P3 ran six checks and all six clear the host and the bus:

- bus busy 3.3 % at 182 Hz
- **82 % of 1 ms frames empty**
- two IN URBs pending through every stall
- `submits = completes`, zero alternation breaks
- identical device descriptor across all four files

**The loss is upstream of EP 0x83.** Confirmed independently of P4's finding.

## CL-66 — All five candidate mechanisms refuted · **resolved, negative**

| Hypothesis | Verdict |
|---|---|
| H1 motion-dependent throttling | **refuted for cadence** — identical period at 0, 90 and 605 mm/s |
| H2 out-of-range/idle frames displacing data | **refuted** — one `0xC0`, zero idle, in 9677 reports |
| H3 tracking loss and re-acquisition | **refuted** — turn cosine 0.99–1.00 at every stall boundary, no jump |
| H4 host-side artefact | **refuted** — six checks |
| H5 pressure/tilt telemetry interleaving | **refuted** — tip ⟺ pressure makes a flag-only report structurally impossible |

H1 survives only as a **partial** predictor of stall *rate* within C (`r = 0.63`), and it fails across
windows: window D moves 6× slower and stalls at the same 15/s. **Speed alone does not predict stalls.**

## CL-67 — One measurement resists the frame-drop model, and P3 said so · **recorded as a real anomaly**

Inside C, **the delivered coordinate advances one nominal period across a stall regardless of how long the
stall lasted.** In B and D the coordinate advances with elapsed time (8.2 periods over 8.1).

**Consequence P3 drew, and I accept:** the coordinate cannot be used to date a report, and any latency claim
built on coordinate continuity is unsupported.

**Consequence P3 did not draw, which I add as inference:** if the MCU were dropping buffered frames, the next
delivered coordinate would jump forward by the number of dropped frames — catch-up. In C it advances by one.
Combined with P4's measurement that the rings never hold more than two records, that reads as the panel
producing nothing during those intervals rather than the MCU discarding what it had.

**That is an argument for source-side, and it is an inference, not a measurement.** P3's own position —
"never emitted versus emitted-and-overrun is NOT MEASURED" — is the correct one to hold.

## CL-68 — The frame contradiction is now measurable, and the measurement favours 9 bytes

P3 supplies the number that sharpens CL-61:

> the report period is **91.0 bit-times** of a 9-byte 8N1 frame at 19,200 baud, to within **0.5 %**

`4.716 ms × 19,200 = 90.55 bit-times`. A 10-byte frame is 100 bit-times = **5.208 ms**.

| Reading | Predicted period at 19200 | Measured |
|---|---:|---:|
| 9-byte frame | 4.6875 ms | **4.716 ms** |
| 10-byte frame | 5.208 ms | off by **10.4 %** |

**For a 10-byte frame to arrive every 4.716 ms the line would have to run at ~21,200 baud**, not 19,200.

So CL-61 now has an explicit measurement on the 9-byte side that P9's static analysis must explain. P9's proof
2 (`buf[9]` carries X&3/Y&3 with all four residues) remains the strongest argument on the 10-byte side and has
not been refuted. **Both stand. They cannot both be right. Neither is withdrawn.**

**The reconciliation candidate with the most support:** frames are 10 bytes *and* the line is not at 19,200 —
which would mean the BRR derived from the config value is not the value actually loaded. That is testable by
reading `USART2+8` on the device and nowhere else.

## CL-69 — `M` is not a rate control, and it is better than one · **resolved**

P18 traced the whole channel and reached a verdict that is more useful than the lever I had hoped for.

**How it is set.** Vendor OUT, `bmRequestType=0x02`, **`bRequest=0xB2`, `wValue=0x02MM`** — low byte `0x02`,
`M` in the high byte. It is not a flag poke: `sub_8008754` writes `M` and then posts event `0x20000000`, which
runs the **entire panel open sequence** — `sub_8007604`: `F0=1`, USART2 → `0x4B00`, GPIO reset pulse, the
31-byte flash record at `0x0800A728`, `F2=1`. `0xCC` runs the same sequence with `M=0` forced.

**Correction to P9:** the `M` setter `sub_8008B68` has **two** call sites, not one — `0x08008764` (`B2 02`) and
`0x0800A372` (`0xCC`).

**Value semantics: none.** `M` is `0..255`, validated nowhere — no table, no range check, no per-value constant.
Four readers and **none branches on the value**: the `M==0` gate, `STRB M → 0x20000293` (record byte 8), the
echo compare `buf[8]==M`, and `M=0` on success. The only value with firmware meaning is `0`.

**The handshake is stricter than recorded.** 13-byte minimum; **panel byte 8 is the only byte read**; and it is
the **second** frame that matters — frame #1 arrives with `F1==0`, the ring is wiped, `buf[8]` reads `0x00` by
construction, so frame #1 only triggers the `M`-bearing RAM record (`0x2000028B`, 31 B). Frame #2 must carry
`buf[8]==M`.

**And there is no timeout, no retry and no watchdog.** On mismatch the ring is wiped and the state is unchanged.

## CL-70 — The safety property that must gate any future `M` experiment · **recorded, and it is a hazard**

> **While `F0 != 0` the firmware emits no HID reports at all.** Recovery is `B2 02 00` or a physical replug.

So probing `M` values is not a read-only gesture: **an unaccepted `M` leaves the pen dead until it is reset.**
Combined with CL-17 (the bootloader erase window covers the boot-state store at `0x0801C000`), any future
`M` experiment carries both a soft-loss and a hard-loss path. This is exactly the kind of prerequisite the
owner's governance requires to be documented *before* a proposal, not after.

## CL-71 — Why `M` cannot be a wire-rate control · **resolved**

`sub_8006B28(1,0x4B00)` is the **only** baud write in the image. It precedes the record and nothing revisits it.
A panel that changed its speed in response to `M` would become unparseable, because the MCU never re-derives BRR
after the handshake.

**So `M` is a panel-internal mode at most — and the firmware branches on it zero times, meaning its semantics
are entirely panel-side.** It is not a wire-rate lever, and CL-47's baud-negotiation idea is not reachable
through it.

## CL-72 — Better framing: `M` is a 256-value oracle · **new, and this is the useful result**

P18's reframing, which I am adopting: rather than a control, `M` is a **probe of what the panel accepts**.

Because the handshake requires the panel to echo `M` in byte 8 of frame #2, and because the firmware wipes the
ring on mismatch, each `M` value gets exactly one binary answer from the panel: **echo or silence.** That turns
256 values into 256 yes/no questions about panel-side state, with no protocol reverse-engineering needed.

**What it could reveal:** whether the panel has discrete operating modes at all; how many; whether they cluster
(value families suggest a bitfield); and whether any mode changes frame content, which is the only thing that
could change rate. **What it cannot do:** raise the wire rate.

**Cost:** one device cycle per value, each with a recovery step, and a dead pen on rejection. That is expensive
per bit — but it is a real measurement channel where I thought there was none.

## CL-73 — The pass-through is narrower than recorded

The raw channel is entered on `bmRequestType==0x02` ∧ `M!=0` ∧ ¬(`0xB2` with `wValue` low `0x02`). It copies
**32 bytes from `&buf[1]`** into a global at `0x20001565` and the task writes them to USART2 as one unframed
burst.

**Those are not 32 free bytes.** The layout is `[bRequest, wValueLE, wIndexLE, wLengthLE, data0..24]` — **7
request fields and 25 payload bytes**, with one 2-byte prefix unreachable. The buffer is **single-slot** and the
write is **deferred**, so back-to-back requests are lossy.

**I recorded "32 raw host bytes" in CL-62. That is corrected to 25 usable payload bytes, single-slot.**

## CL-74 — Firmware resampling is FEASIBLE; the constraint is placement, not capacity · **resolved**

P22 derived the budget from instruction counts rather than assuming it, and stated the today-baseline first so
the model is checkable: **642 cycles per report = 0.189 % of a 4.716 ms frame**, which independently reproduces
the "≈0.2 %" figure the campaign has quoted since pass 3.

| Scheme | cycles/report | % of 1 ms USB frame |
|---|---:|---:|
| today, at 211/s | 642 | 0.892 |
| lerp, dt divided | 53 | 0.074 |
| lerp, dt constant | 38 | 0.053 |
| Catmull-Rom cubic | 87 | 0.121 |
| extrapolation, 2-point | 44 | 0.061 |
| extrapolation, smoothed | 58 | 0.081 |

Assembled totals: **148 cy/ms (0.21 %) with the ring bypassed**, 393 (0.55 %) through the ring, 602 (0.84 %)
for a cubic in a thread. Worst case under a 3-cycle fetch penalty: **2.5 % of a frame**.

**Every capacity question closes by two orders of magnitude.** RAM 72 B against 14,656 B unclaimed; flash
≤ 900 B against 70,904 B contiguous at `0x0800AB08..0x0801BFFF`; bus 1.53 % of the FS frame at 15.33 µs per
transaction.

## CL-75 — The binding constraint is the emit clock, and the naive placement is silently wrong

The report is **already emitted from IRQ 67** (`sub_80052A4` → `[0x20000234]+0x5E4 → 0x1C` → `sub_8005B78` →
class slot `+0x1C` → `sub_8006B40` → …). Put the resampler there and **the emit clock is the poll clock** —
correct by construction.

Put it on a 1 kHz `osTimer` instead and you build a **second 1 kHz on HSE that disagrees with the host's by
60–550 ppm**, producing **one lost or doubled frame every 2 to 15 seconds**, through a single transfer
descriptor per endpoint that cannot hold two, past the busy gate at `0x20000588` that already suppresses
alternate invocations.

**Silent in both failure modes.** A resampler that emits 999 or 1001 reports per second forever, with no error
and no counter, is worse than no resampler.

## CL-76 — The FPU is never enabled · **correction to my assumption since pass 2**

P22 enumerates: **zero VFP mnemonics in 16,912 decoded lines**, all twelve SCB/NVIC literals checked and none
is `0xE000ED88`, and no `MOVW` builds `0xED88`.

**The Cortex-M4F's floating-point unit is never turned on.**

This corrects something I have asserted repeatedly: I described `sub_800A1B8` as a "floating-point coordinate
transform" and reasoned that "on an M4F with hardware FPU these are single-cycle-class instructions". If the
FPU is disabled, those operations run through the **software float library** — typically **50–100× slower**
than the single-cycle estimate.

**Consequences:**
- P22's cycle costs are correctly quoted integer, and integer is genuinely cheaper here anyway (`UDIV` 2–12
  cycles beats `VDIV` 14).
- **My per-frame compute figure (≈750 cycles) may be substantially low** if `sub_800A1B8` is software float.
  Not load-bearing — the wire is 90 % of latency and compute has three orders of magnitude of headroom — but
  the number was wrong and is flagged.
- **A resampler should be written in integer arithmetic**, which removes the question entirely.

## CL-77 — The boot-CRC worry is answerable from existing evidence, and the answer is reassuring

P22 named the one real risk: "whether the bootloader verifies the app CRC is unestablished; a grown image that
fails a checksum over `0x08003800..end` would not boot."

**That is already measured.** W6 characterised the boot gate at `sub_8002710`:

```
test (SP & 0x2FFE0000) == 0x20000000
  then PSP/MSP = SP, CONTROL = 0, BX reset vector
```

**A stack-pointer plausibility test. No version check, no checksum, no signature.** Any plausible SP gets
control.

So growing the application region does **not** risk a boot rejection by checksum. The risk that remains is the
ordinary one: a malformed image that does not run. W6 also established the erase window ends at `0x0801F400`
and **includes** `0x0801C000` (the boot-state store) — CL-17, still the real hazard.

**P22's `NOT MEASURED` is closed from the record, not from new work.**

## CL-78 — One device-only unknown decides whether the gate halves the rate

The busy gate at `0x20000588` (from `sub_8009F8C`) already suppresses alternate invocations at 211 Hz. At a
1 kHz emission target it could suppress half of them, giving 500 Hz rather than 1000 — or zero cost, depending
on whether the class callback fires per service or per poll.

**That cadence is not determinable offline.** It is the single measurement that decides whether the resampling
branch can reach 1 kHz at all, and it is device-only.

## CL-79 — CL-61 RESOLVED: claim 2 was wrong. USART2 was at **115200**, not 19200 · **resolved**

The four-way contradiction is broken, and the failing claim is the one I have treated as bedrock since pass 5:
"USART2 runs at exactly 19200."

**Verified directly, twice over:**

```
08006802  MOVS R0, #1
08006804  MOVS R4, #1
08006806  BL   sub_8007000        ← USART2 (channel 1) opened at BOOT
```

and the initialised config it reads: `00 c2 01 00` = **0x0001C200 = 115200**.

`sub_8006B28` — the only writer of the baud field — has **one** call site, `0x08007618` with `0x4B00` (19200),
**inside `sub_8007604`** (the pen-open routine). `sub_8007604` is reached **only** from the main-loop bit-29
branch, and bit 29 is set **only** by host HID output reports on `sub_800A29C`: command `0xCC`, or `0xB2` with
payload `02 xx`.

**So 19200 exists only after the host asks for it. At boot, and whenever the host has not sent that command,
USART2 is at 115200.**

### The arithmetic that makes this certain

At 19200, a 10-byte frame takes 5.208 ms → **192.0 frames/s ceiling**, and no receiver clocked at 19200 can
exceed it. Measured: **210.91 / 210.81 Hz**, and **205.4 distinct/s**.

**210.91 > 192.** The link cannot have been at 19200 during any capture. That is not an inference about scope;
it is arithmetic. Whatever the host did before the capture window, **the line was running at ≥ ~21,100 baud,
and almost certainly at the 115200 the boot path configures.**

### What that does to every conclusion built on 19200

| Claim | Status |
|---|---|
| "the wire is ~96 % utilised" | **withdrawn.** At 115200 a 10-byte frame is 868 µs; the panel paces at ~211/s, so the line is **~18 % busy** |
| "91.0 bit-times ≈ a 9-byte frame" | **withdrawn as numerology.** 4.716 ms × 19,200 was a coincidence at the wrong rate. At 115200 the same period is 543 bit-times — meaningless |
| "9-byte frames" | **withdrawn.** The count-based argument (2466 distinct in 12 s > 2304 at 10 bytes at 19200) also assumed the wrong baud. At 115200, 10-byte frames give **1152/s capacity** and 205.5/s is 18 % of it |
| "the wire is the binding constraint" | **withdrawn.** 5.5× headroom |
| P7's crossover at 83,250 baud | **we are already 1.4× ABOVE it** |
| A1 / A3 / A4 transport architectures | **pointless** — there is nothing to free up |
| CL-47's baud probe | **moot** — the fast path is already the default |

**CL-29, CL-52, CL-54, CL-65's bit-time reasoning: all built on 19200 and all now unsupported.** The
contradiction they were trying to explain does not exist.

## CL-80 — The real picture: the panel paces itself, and the wire is wide open

| Quantity | Value |
|---|---|
| Baud during capture | **115200** (boot default) |
| 10-byte frame on the wire | 868 µs |
| Measured inter-report period | 4.716 ms |
| Frame busy fraction | **18.4 %** |
| Capacity at 115200, 10-byte frames | **1152 frames/s** |
| Measured | 211/s |

**The panel sends 10 bytes, then idles ~3.85 ms.** That is exactly the "paced, not saturated" signature P19
predicted, and it is now confirmed by two independent routes — the boot configuration and the arithmetic that
excludes 19200.

**The ceiling is entirely panel-side.** P7 measured the panel class as capable of ~925 Hz scan; this one paces
at 211/s. The wire could carry 5.5× more and is doing nothing.

## CL-81 — And a second operating state exists that nobody has exercised

The firmware implements **two distinct states**:

| State | Trigger | Baud | Blob sent | Reports observed |
|---|---|---|---|---|
| **Default / unopened** | boot | **115200** | no | **yes — 211/s, what all four captures show** |
| **Opened** | host `B2 02` or `0xCC` | 19200 | yes, `HW08` 31-byte | never observed |

So the vendor's open sequence **lowers** the link to 19200 — a 192/s ceiling — while the unopened state runs at
115200. The vendor's "200 RPS" claim is consistent with the *opened* state's 192/s ceiling.

**The unopened state is faster on the wire and is the one our captures measured.** That is the opposite of what
the campaign assumed for twelve turns: I treated the opened/19200 state as the real operating mode and the
115200 default as vestigial. It is the other way round — **115200 is the live streaming state, and the open
command is a mode transition we have never observed.**

## CL-82 — What this reopens

**P18's `M` channel is now the most interesting thing in the project again**, and on better grounds than before.
`M` is set as part of the open sequence, the panel must echo it, and the open sequence is *the only thing that
changes the link*. If a mode transition can change the baud from 115200 to 19200, **a mode transition may also
change the panel's pacing.** That is now the single strongest hypothesis for raising the rate.

**And it is testable without guessing:** the open command is at `B2 02 MM`; the panel's answer is byte 8 of
frame 2. The 256-value oracle (CL-72) now has a much better reason to exist.

**The settling measurement changed too.** P19 asked for a line capture to distinguish 8.68 µs bit-times (115200)
from 52.08 µs (19200). With the arithmetic above, that question is already answered: it must be 8.68 µs. A
capture would confirm it and would measure the **inter-frame gap**, which is the panel's pacing signature —
~3.85 ms if it is pacing itself.

## CL-83 — Resampling: FEASIBLE, EVALUATED, and **not worth building** · **branch closed**

P22 said it fits. P21 said it does not pay. Those are different questions and both are now answered.

**Best algorithm at each target, mean delivered-cursor error vs exact truth at 1100 mm/s:**

| Target | Best | Error | Stock | Delta |
|---|---:|---:|---:|---:|
| 250 Hz | bounded causal extrapolation | 2.524 mm | 5.030 mm | **−2.51** |
| 500 Hz | same | 1.268 mm | 3.535 mm | **−2.27** |
| 1000 Hz | same | 0.854 mm | 3.213 mm | **−2.36** |

**48 of 51 rows strictly better than stock**, 3 ties (stationary). First and second order are within 0.077 mm
of each other — the simpler kernel wins.

Then the three findings that make the gain irrelevant:

**1. The bracketed cadence ceiling is 250 Hz, and it saturates at the delivered information rate.** At a 1000 Hz
target the interpolator emits **182.0/s in window C** and supersedes **81.8 %** of its own work. A "1000 Hz
interpolated stream" is **arithmetically impossible** on a one-report-per-frame drain. The causal ceiling is
1000 Hz, but its residual lag is `v × 0.5 ms` — the floor of the whole branch.

**2. Interpolation cannot help stalls, and the deficit is now in millimetres.** Across window C's stall runs,
**3.00 periods elapse while the coordinate advances 1.01** — **8.54 mm of pen travel is missing at the median
run and 28.48 mm at p95.** The reconstruction is being asked to smooth a coordinate sequence that is already
that far short of the pen.

**3. The direction-change gate is structurally blind.** Its turn cosine reads **exactly 1.000** at every turning
sample and **−1.000** one slot later. Detecting a reversal from the report stream cannot be built within the
budget — so bounded extrapolation will overshoot at reversals by **2.750 mm**, against 2.921 mm of lag removed.

## CL-84 — The decision is settled by the owner's own configuration

`XB-01` records **OpenTabletDriver's `HoverBridgeResampler` at 1000 Hz** in the owner's live profile, and **all
four captures were taken below it.**

So the host is already resampling to 1000 Hz on this device. A firmware resampler would receive the same input
and could produce the same set of outputs — **it has no informational advantage, and it would add the MCU's
buffering latency ahead of a filter that already exists and can be tuned.**

The only consumer that gains is a **raw-HID reader that bypasses OTD** — and for that, a host-side predictor is
the right answer too, because it can be updated without flashing anything.

## CL-85 — Correction: the wire is 200 counts/mm, not 110

`110 counts/mm` cannot apply to wire counts: window C's coordinates would span **300.7 mm on a 203.2 mm panel**.
The wire is **200 counts/mm**; 110 counts/mm is the *physical* scale after the transform.

This matters for every millimetre figure in this dossier and in P6's geometry. Recorded as a live discrepancy
between the wire scale and the physical scale — both numbers are real, they measure different stages.

## CL-86 — CL-24 closes in millimetres

P21 quantified what P3 and P4 found qualitatively: during window C's stalls, wall-clock time advances **3.00
periods** while the coordinate advances **1.01**, leaving **8.54 mm median / 28.48 mm p95** of pen travel
unreported.

**That is missing samples, not lag, not jitter, and not a host artefact.** The panel stops producing during the
stall and resumes — and the resumption does not catch up, which is why the coordinate only advances one period
regardless of stall length.

**CL-24 final status: source-side sample loss, quantified. Not releasable by firmware.**

## CL-87 — Stalls are NOT periodic · **refuted on four independent tests**

The most valuable negative of phase 3. If stalls were scheduled — a 10 ms/100 ms timer collision, frequency
hop, or recalibration — there would be a lever. There is not.

| Test | Result |
|---|---|
| Rayleigh, 10 ms | C `R = 0.101, Z = 1.86, p = 0.156` |
| Rayleigh, 100 ms | `p = 0.311` |
| Occupancy spectrum vs shuffled-gap null | `p = 0.652` at 10.6 ms, `p = 0.657` at 100.6 ms |
| Slot-ordinal residues N = 2..64 | best N = 37, Bonferroni **2.27** |

One ~250 ms envelope survives (`p = 0.002`) but dies under whole-grid correction (`p = 0.299`) — and its
spectrum rank-correlates **0.569** with the pen's own speed spectrum. **It is the hand, not a scheduler.**

P19's static read agrees: the report builder has one call site, no timer, no re-send path.
**There is no 10 ms/100 ms collision to find.**

## CL-88 — The gate is HOVER STATE, and the ratio is enormous · **the real result**

> **2 holes in 9,677 had the nib down at both ends. 0.15 holes/s pooled, against 7.2/s in hover.**

That is roughly **48×**. Pen-down is essentially clean; hover is where the losses live.

**And speed does not survive cross-window.** Window D hovers at **83 mm/s** and loses **18.30 holes/s**; window C
moves at **616 mm/s** and loses **17.64/s**. Nearly identical loss rates at 7.4× the speed. **Speed is not the
variable. Hover is.**

This supersedes the motion-degradation framing that has named this question since pass 6. It was never about
motion. It is about the pen being out of contact.

## CL-89 — Stalls cluster in time, and the predictor is the previous hole

`P(hole | n good slots since last hole)` = **0.494 / 0.341 / 0.225 / 0.086 / 0.032** for n = 0/1/2/3/4–6.

A **~14 ms recovery transient**, present in all three speed bands (0.692 / 0.324 / 0.063), with the bump at
**9× / 6× / 3×** each band's own post-recovery rate. Nothing else approaches this. Best sample-level feature is
200 ms mean speed at **AUC 0.660** — and its paired control moves only +16.6 mm/s on a 786 median, about 2 %.

So: **one hole makes the next one much more likely, for about 14 ms.** Whatever the panel is doing when it
stalls, it keeps doing it briefly.

## CL-90 — The coordinate is stale-held, not delayed

**Coordinate advance is exactly one period in 76 % of window C's holes, at every stall length k.**

A delayed fresh sample would advance by k. A stale hold advances by one. **The data during a stall is not late —
it does not exist.** This independently confirms P3's anomaly and P21's 8.54 mm median deficit.

## CL-91 — Two mechanisms survive; this instrument cannot separate them

USART2 runs at 115200 with **82 % of the wire idle**, so **MCU buffer overflow is excluded**. No host or transport
setting, no timer, no count gate, no frequency hop above 1 ms (residual −1.5..+1.9 ms, no trend), no timebase
step (offset 383 µs both sides of a hole). 181/181 holes had a read pending throughout.

| Mechanism | Signature |
|---|---|
| **The panel stops sending 1–3 frames** | line goes idle |
| **One character is lost and `sub_800990C` resyncs** | costs exactly one report — matches the 1-slot signature of **60 %** of holes |

Both must now also explain the 14 ms recovery shape.

**The decisive measurement is unchanged in kind and different in parameters:** a UART trace of USART2 RX across
one hover — **do the ten bytes arrive during a hole?**
- **Yes** → firmware-reachable, and a resync or framing fix could recover up to 14 % of reports.
- **No, the line goes idle in step** → nothing this repository can patch.

## CL-92 — Correction to the slot accounting, and to my own earlier threshold

P20 recomputed the slot ordinals by accumulating `round(dt/b)` rather than rounding absolute time, making every
count **invariant to the fitted period** (forcing 4.668 or 4.716 on window D gives identical 2,568 slots, 141
missing, 49 holes).

It also showed that my earlier `dt > 6 ms` threshold reports **352 events summing to 518 missing slots against a
measured 359** — an impossible account. The corrected slot definition reproduces P3's numbers exactly.

**Anything in this ledger that quoted a `dt` threshold count is superseded by the slot-ordinal accounting.**

## CL-94 — OTD's filter inventory, with latency per stage · **resolved**

P23 read the source. Only one filter is unconditional, and it costs nothing:

| Stage | Added latency | On by default |
|---|---:|---|
| core passthrough | 0 | **yes** |
| `PressureRewriteFilter` | 0 | **always** |
| `AsyncPositionedPipelineElement` (base of every async filter) | 0.5 ms (≈ 0.5·T hold) | only with a plugin |
| **`Temporal Resampler`** — Kalman velocity + constant-accel, Prediction Ratio 0.5, 1000 Hz | **2.36 ms** at 212 Hz (`(1−r)·P`) | no |
| `HoverBridgeResampler` (owner's fork, live here) — same + bounded hover glide, ≤60 ms, tip-up only | 2.36 ms | no |
| `MeL` / `MeLInterp` | <1 ms + tick | no |
| `Reconstructor` | **0**, noise gain 2× | no |
| `Hawku Smoothing` (2 ms default) | ≈2.5 ms | no |
| `Hawku Noise Reduction` (median of 10) | **47 ms** | no |
| `Devocub Antichatter` | ≥ `Latency` | no |
| `Bezier` / `Spring` | ≥ +P | no |

**Upstream default is zero filters.** The owner's profile carries the resampler plus a hover bridge.

## CL-95 — Firmware resampling costs ~9× the host equivalent, and it is paid by everyone

| Placement | Cost |
|---|---|
| **Host tick** (`AsyncPositionedPipelineElement`) | **0.5 ms** — 9.5 % of the 5.25 ms floor |
| **Firmware bracketing** | **+4.72 ms before the wire**, paid by every consumer at once |

The host also knows *when the value is consumed*. The MCU does not know the poll phase, the URB re-arm, the tick
or the frame — its predict-ahead carries a **≥5.25 ms unmodelled horizon**. And R4 already refuted the
direction-change gate, so a firmware resampler gets exactly two settings, neither of which can be declined
without a flash.

**Verdict confirmed: host-side, off by default, per profile. Nowhere on this machine.**

## CL-96 — On the osu! lazer path, every filter is invisible *and most reports are discarded*

`OpenTabletDriverHandler` builds `AbsoluteTabletMode` with an **empty `Elements` list**, so passthrough is
`true` and the entire filter table is bypassed. Each report lands in `PendingInputs`, drained **once per frame**
— so at a 240 Hz game frame rate, **~3 of every 4 reports from a 1000 Hz stream are superseded before anyone
sees them.**

**This is the most practically important line in P23.** If the game thread consumes at 240 Hz, no amount of
1000 Hz resampling reaches the aim. It also means the resampling the owner currently runs is on the
*daemon/pointer* path, not the lazer path.

## CL-97 — NEW LEVER: a device-side frame counter in two bytes that are already free · **verified empty, not yet proposed**

P23's closing suggestion, and it checks out. **Report bytes 10 and 11 are `0x00` in all 9,677 captured reports
across all four windows** — verified directly, one distinct value each.

And critically: **the firmware builds the 12-byte report from the 10-byte panel frame.** Those two bytes are not
reserved by the panel; they are the firmware's own output. So the firmware could populate them **without any
panel cooperation at all.**

**What it would buy:**
- exact sample identity and ordering for the host, ending inference from timing alone;
- a way to tell **frames that never parsed** from **frames that parsed but were then lost** — which is precisely
  CL-91's unresolved fork, and it would resolve it **from the host, in real use, permanently** rather than with a
  one-off probe;
- removal of the 1 ms URB quantisation ambiguity and the **15 ppm** offset the host predictors currently absorb.

**Cost:** a few cycles per report, **zero added latency**, no scheduling change, no new buffer. Any host that
ignores the bytes sees identical behaviour.

**Why this is a better lever than a resampler:** a resampler buys 2.3 mm of cursor smoothness at 4.72 ms of
latency paid by everyone. A counter buys **measurement** at zero latency, and measurement is what this campaign
has been short of for twenty turns.

**Design note:** to distinguish the CL-91 fork the counter must increment at the point where the distinction
lives — on each **successfully parsed frame** — with a second counter for **ring resyncs/flushes**. One counter
alone cannot separate "the panel stopped" from "we lost a character".

**Gate:** `device-write`. Not authorized, and it needs the CL-17 recovery analysis first.

## What this does not grant

No device interaction, no firmware write, no flashing, no protection change, no hardware modification,
no unauthorized artifact intake. Public-source research and offline analysis only.

## CL-93 — P23's first run: a manual stop, not a worker failure · **recorded, nothing to resolve**

The original P23 run terminated as `interrupted`. **It was stopped by the owner after the worker got stuck in
tooling, and the same child thread was resumed** (run ordinal 2, live since 09:19:56).

**This is an owner intervention, and it must not be recorded as an automatic timeout or a worker failure.**
Distinction matters for the worker ledger, which grades reliability: a worker stopped for hanging is evidence
about tooling friction, not about analytical reliability.

**A second, duplicate brief was dispatched by the coordinator in the same window and has been cancelled** — it
would have written the same dossier path as the resumed run. The resumed run is the live one.

## CL-99 — "Serialisation is 90 % of latency" versus 0.868 ms · **resolved, and the model was doubly wrong**

The owner flagged this, correctly. P4's latency decomposition said "one frame turn is 90 % of it" with a
4.6875 ms serialisation term. CL-79 then established the link runs at **115200**, where a 10-byte frame
serialises in **0.868 ms**. Both numbers cannot be right.

**P4 was wrong on two counts:** it used 9 bytes at 19200 (4.6875 ms) when the frame is 10 bytes at 115200, and
it conflated the **inter-sample period** with **serialisation time**.

### The corrected decomposition, and the two metrics that must stop being merged

| Component | Value | Grade |
|---|---:|---|
| Serialise 10 B at 115200 | **0.868 ms** | V |
| RX ISR + parse | < 0.020 ms | V path |
| Build + queue + FIFO | ≈ 0.002 ms | I |
| Wait for USB IN token (`bInterval` 1) | 0…1.0 ms, mean 0.500 | V bound |
| Host URB re-arm | 0.013 ms p50 | V |
| **Transport latency** (measured → host) | **1.403 ms mean / 1.903 ms max** | I |
| Panel pacing wait (sample taken → transmission) | 0…4.716 ms, mean 2.358 | V period |
| **Data freshness** (measured → host) | **3.761 ms mean / 6.619 ms max** | I |

**Serialisation is 62 % of transport latency and 23 % of freshness age. Panel pacing is 63 % of freshness.**

### Why the distinction matters for the reopened work

It means "90 % of latency is the wire" was wrong, **and** that the dominant freshness term is the panel's own
inter-sample interval — which is precisely what a resampler cannot create and a higher panel rate would fix.

## CL-100 — The +4.72 ms resampling penalty was one algorithm's cost, not resampling's cost

P23 measured "firmware brackets = +4.72 ms before the wire" and that number was used to reject firmware
resampling. **It is the cost of lookahead interpolation**, which must hold frame N until frame N+1 arrives before
it can emit anything between them.

**A newest-sample emitter adds zero bracketing latency**: it emits the most recent complete sample at each tick
and discards nothing. Its added latency is the tick only.

So the rejection was of **one algorithm**, not of firmware resampling. The owner is right to reopen it, and the
distinction belongs in the record: **bracketing costs a period; holding costs nothing.**

## CL-101 — One-report-per-frame is a design choice, not a hardware constraint

The stock firmware builds one report per parsed frame, from one call site. Nothing in the USB stack, the
endpoint, or the descriptor requires that: endpoint `0x83` is an interrupt IN with `bInterval = 1`, the bus is
18 % utilised, and the MCU has three orders of magnitude of compute headroom.

**"One report per frame" is an implementation decision that no measurement constrains.** Recorded because it was
being treated as architecture.

## CL-102 — The "925 Hz class capability" figure is retired · **resolved, it overstated by 2–4.4×**

P7 derived 925 Hz from the EMR slot budget and it has been quoted since as "this class can scan at ~925 Hz, so
211 Hz must be pacing". C2 recomputed it with all the terms present:

| Model | Arithmetic | Result |
|---|---|---:|
| **1 axis**, 7 coils, position only | 7 × 154.4 µs = 1080.8 µs | **925.2 Hz** |
| **2 axes**, 7 coils, position only | 2161.6 µs | **462.6 Hz** |
| **2 axes + 3.8 ms telemetry** (1999 design) | 5961.6 µs | **167.7 Hz** |
| Candidate part documented | 220 dots/s = 4545.5 µs | leaves **2383.9 µs** telemetry budget |
| **Observed** | 211 Hz = 4739.3 µs | — |

**925 Hz was a single-axis, position-only number with no second axis and no telemetry term.** It overstates the
two-axis position-only bound by **2.00×** and the observed rate by **4.38×**.

**211 Hz is 95.9 % of the candidate part's documented 220 dots/s and 45.6 % of the two-axis position-only
bound.** With the documented part's own budget leaving 2.38 ms for telemetry, the observed 211 Hz is
**essentially the part's specification being met**, not a throttled device.

**What actually binds is coordinates + telemetry on a fixed sequencer period** — not the coil loop, not the
clock, not the wire.

## CL-103 — Clock scaling is not the lever for the panel; sequencer depth is · **resolved**

C2's mechanism argument, and it is the cleanest available:

- `gaomon-s620-cfw` runs a **72 MHz core with a 130 µs slot** — that is **9,360 clocks per slot**. The clock is
  not scarce; the slot is. That project's route to speed is **alternating axes**, not raising the clock.
- HW0808 and HW0868 carry **4/8 MHz** and **8/16 MHz** crystals respectively. Their documented rates (133 and 220
  dots/s) are not a /2ⁿ rung of either crystal: 4, 8 and 16 MHz all land on 244.14 Hz, and 220 sits in the dead
  gap between 244.14 and 122.07. 220 needs a ÷5 and a ÷11 — a **programmed counter**, not a divider chain.
- The excitation set (167–667 kHz) has no arithmetic relationship to 220, and a shorter carrier would trend the
  rate **up**, not hold it.

**So: the scan cadence is a sequencer decision, not a clock function.** Raising the controller's clock would not
raise its sample rate.

## CL-104 — Independently confirmed: 19200 is a mode, not the baseline

C2 reaches CL-79 independently and adds a free falsifier:

> Run the device in the 19200 (opened) state and measure. If pacing falls to **≤ 192 frames/s**, the wire limit
> is real and the states are coupled. If pacing holds near **211 with periodic ring clears** at `sub_8007108`,
> the link and the scan are independent domains and the 5.46× headroom is **unusable**.

That experiment needs no new capability — only the existing open command.

## CL-105 — Clock scaling buys nothing, and the tier list is USB-shaped · **resolved**

Two results from C3, both decisive for the clock branch.

**The hypothesis is confirmed.** The five supported tiers are exactly the SYSCLK values from which 48 MHz USB
Full Speed derives by a clean divider (÷1.0, ÷1.5, ÷2.0, ÷2.5, ÷3.0). **The tier list is the set of USB-clean
frequencies, not a performance ladder** — which answers "why not 150 MHz" without invoking power or thermals.
Every tier is reachable from the 12 MHz HSE with an integer multiplier (×4, ×6, ×8, ×10, ×12), needs no
`PLLXTPRE`, and keeps USB exact.

**And none of them buys a sample:**

| Quantity | Value |
|---|---:|
| Stock per-report compute | 642 cycles = **0.189 %** of a frame at 72 MHz |
| Emission rate at which the MCU would bind | **188,324 rep/s** at 72 MHz |
| Worst-case fetch model | 37,383 rep/s — still 37× the USB ceiling |
| **USB Full Speed ceiling**, one IN endpoint | **1,000 rep/s** |
| Panel's own cadence | 211 rep/s |
| **Panel inter-sample interval, 72 → 144 MHz** | **4.739 ms → 4.739 ms** |

**The MCU would not become the constraint until ~188,000 reports/s — 188× the USB ceiling and 892× the panel's
rate.** A 1,000 Hz emitter with a cubic resampler costs **0.735 %** of 72 MHz and **0.368 %** of 144 MHz. Every
redesign item C3 priced (cubic, linear, smoothed extrapolation, parser rewrite, DMA RX, per-frame timestamp,
bare-metal SOF scheduler) fits inside 1 % at **48 MHz**, the lowest tier.

**Clock scaling is closed. It cannot help, and the numbers say so by two orders of magnitude at the lowest
supported tier.**

## CL-106 — A3 regressed on CL-79 and reintroduced the 9-byte frame · **recorded, CL-79 governs**

A3's acquisition-pipeline dossier carries a "correction" that **reverses the settled finding**:

> "the 115200 / 18 % figure is the pre-override default ... the operating rate is 19200 and stock sits at 98.9 %
> of it"

**That is wrong, twice.**

| A3's premise | Arithmetic | Verdict |
|---|---|---|
| operating rate is 19200 | 10-byte frame at 19200 = **192.00 records/s** | measured emission **210.91 Hz** — **impossible** |
| "\2213.3 nine-byte records/s" | 19200 / (9 × 10) = 213.33 | **but the frame is 10 bytes** (CL-61, three independent proofs) |
| "98.9 % of it" | 210.91 / 213.33 | a 9-byte-at-19200 artifact; 210.91 / 1152 = **18.3 %** |

**CL-79 governs.** The link cannot have been at 19200 during any capture, because 210.91 > 192.00. This is the
**fifth** appearance of the frame-size error and the **second** attempt to re-open the 19200 conclusion after it
was arithmetically closed.

### But A3's central conclusion survives, on a different argument

A3 concludes that **stock already minimises freshness age** — a 1 kHz emitter re-sending a held sample moves 5×
the traffic, 79.9 % byte-identical, and lands *worse* (2.96 ms vs 0.964 ms) with the held sample's own age
unchanged.

**That conclusion does not depend on the wire rate.** It follows from the emit path alone: the report leaves at
the first IN token after the frame lands, so emitting more often adds duplicates without producing a fresher
newest sample. The panel sets freshness; the emitter cannot improve on it by firing more often.

**So: the reasoning is refuted, the conclusion stands.** Recorded separately so a later reader does not discard a
correct result along with a wrong derivation — and does not inherit the wrong derivation to reach it.

### What A3 contributes that is new and sound

- **SOF as the timebase is drift-free by construction** — the 1 ms Start-Of-Frame *is* the host's clock, so
  clocking an emitter from it has a zero drift term rather than a compensated one.
- **If a local timer is unavoidable, make emission idempotent** — always emit the freshest sample, never the queue
  head — so a clock slip produces a duplicate rather than a lost sample: 30 ppm becomes 0.9 duplicate slips per
  30 s instead of a dropped report.
- **Metadata error is ppm × age**: 0.6 µs at 20 ms on HSE, 200 µs on HSI — which is why only an HSI-clocked design
  needs SOF discipline at all.
- **DMA and bare-metal move CPU, not bytes.** DMA saves 0.12 pp of a 99.4 %-idle core and needs an IDLE-line
  harvest; a half-buffer harvest costs **+66.7 ms** of latency because latency = buffer bytes / 1920 B/s.
  Bare-metal saves 0.28 pp and the pen path was never on RTX, so output is bit-identical.

## CL-107 — Mechanism (b) is REFUTED, and every resync parser recovers ZERO · **resolved, builds cancelled**

This is the most consequential negative of the campaign, and it arrives just in time to prevent a wasted build.

**Eight parsers were run against 43,000 injected character drops.**

| Parser | Quiet fill (free bits 0) | Loud fill (free bits 1) |
|---|---:|---:|
| P0 stock | 1.8919 lost / 0.8919 phantom | 15.1315 lost |
| P1 scan-forward | 1.8919 — **zero gain** | 16.3630 |
| P2 header-validated | 1.8919 — **zero gain** | **1.9048** |
| P3 ring-occupancy | 1.8919 — **zero gain** | 16.3630 |
| P4 budgeted | 1.8919 — **zero gain** | 16.3630 |
| P5 anchored | **1.0000 / 0.0000** | 24.9354 (goes blind) |

**P1–P4 recover zero reports, to four decimal places — not "few", zero.** The ring never holds more than 10
bytes on any stream, so **discard policy is irrelevant**; only *when a frame ends* pays. P5's gain is 47.1 % of
the *data* loss and **0 % of the visible gaps**, because stock already loses exactly one slot and fills the slot
before it with a wrong coordinate, while a perfect parser loses the same slot and fills nothing.

### Mechanism (b) is dead

"The panel lost a character and the parser resynchronised" fits the arithmetic (0.83 %/char → 181 lost
characters → 181 holes) and fits the one-slot signature (cost is exactly 1.0000 visible slots at all ten byte
positions). **It dies on two independent grounds:**

1. **Shape.** A memoryless channel predicts `P(empty | prev empty) = 0.02`. Measured is **0.50**. The channel is
   **anti-clustered by a factor of 26**, and the parser holds no cross-frame state that could produce that.
2. **Hole length.** The model produces 290 one-slot holes and 7 longer. Window C has **109 and 72** — including a
   **25-slot hole** a cost-1 event cannot construct.

### What replaces it: a suppression state with ~14 ms relaxation

Feeding the measured hazard back in reproduces **40–45 % of holes at k ≥ 3** against a measured **39.8 %**.
This converges exactly with P20's independent finding of a **~14 ms recovery transient** and its hazard curve
`0.494 / 0.341 / 0.225 / 0.086 / 0.032`.

**So the loss is a recoverable-looking state, not a corrupted character.** Something enters a suppressed
condition and relaxes out of it in ~14 ms.

### Consequence for the implementation sprint

| Build | Decision |
|---|---|
| **`counters`** | **unchanged — still the right build.** It is what distinguishes the two mechanisms from the host |
| **Build B (`resync`)** | **CANCELLED.** Its entire justification was "mechanism (b) is firmware-fixable". Mechanism (b) is refuted, and five of eight resync variants recover exactly zero. Shipping it would add complexity and risk for no measured gain |

**This is the negative that saved the sprint.** A patch had been designed, simulated and queued on a premise
that turned out to be false.

## CL-108 — BUILD-BLOCKING: the code cave at `0x0800AB08` is not free flash · **open, binary invalidated**

Independent verification found that the `counters` build's code caves were placed in flash that **already has
an owner**. This is precisely the failure the owner's §4 warned against: *"Do not trust unused-looking flash or
RAM regions without establishing ownership."* The caves were chosen by looking for `0xFF` bytes. That is not
ownership — it is the absence of a writing hand.

**Verified directly from the stock image:**

```
scatter table @ 0x0800A810, 16-byte entries
  entry 0: src=0x0800A830  dst=0x20000000  len=0x488  (1160)  fn=0x08003E0C  (LZ decompressor)
  entry 1: src=0x0800AB08  dst=0x20000488  len=0x4238 (16952) fn=0x0800A4C0  (plain word copy)
```

**The source of scatter entry 1 is exactly our cave address.** Every boot, `sub_8003DE8` copies **16,952 bytes
from `0x0800AB08` into RAM `0x20000488`** — the stack region, which ends at the initial `SP` of `0x200046C0`.

So the current `counters` binary does two things it should not:

1. **It corrupts the boot-time initialisation of the stack region** — 88 bytes of ARM code are copied into
   `0x20000488..` where `0xFF` was expected. That region is the bottom of the stack; it is *probably* never
   touched, and "probably" is exactly what this project does not accept.
2. **It relocates itself into RAM at every boot**, occupying stack space with executable bytes.

**The binary is invalidated.** It must be rebuilt with caves in genuinely unowned flash and re-verified.

## CL-109 — My own verification tool was vacuous · **resolved, and the lesson is mine**

The independent audit found three defects in `scripts/verify/capstone_verify.py`:

1. **The literal parser reads `0x38]` and throws**, so **zero literal checks ever ran** — yet the tool printed
   `ok` and reported `VERIFICATION PASSED`. The three literal addresses I quoted as verified were never checked.
2. It counted the three literal-pool words as **6 instructions**.
3. `check(tgt < APP_LO or tgt > APP_HI or True, …)` **can never fail**.

**This is the second time in one session that my verifier silently skipped a check and reported success.** The
first was the split-instruction bug, which I fixed. This one I did not catch, because I trusted my own output.

**The standing rule this creates:** a verifier's own coverage must be demonstrated, not assumed. A check that
cannot fail is not a check. Every assertion needs a negative test proving it fires.

## CL-110 — "The single sender call" is wrong · **resolved**

The build's documentation and my own ledger say `sub_8006934` has **one** call site. The audit found **five**:

```
0x0800692E   0x0800699E   0x08006A54   0x0800996A   0x0800998E
```

Only `0x08006A54` is inside `sub_80069A8`. The other four push 10-byte messages from a non-overlapping slot.

**Consequence for the telemetry:** `seq` counts frames through **one** of five message paths, not all message
traffic. A reader modelling `Δseq` as "all reports" would be wrong. The ratio is still valid — it counts parsed
frames on the pen path — but the description was false and is corrected here.

## CL-111 — RECOVERY NOT ESTABLISHED · **the release gate fails**

The recovery assessment returns an explicit negative, and it is decisive rather than cautious.

### The program command verifies nothing

`cmd 3` at `0x08002D36`: after `BL sub_80024A6` at `0x08002DD0`, **`R0` is destroyed at `0x08002DDE` and never
tested.** The store path `sub_80005F0` polls after writing and then `loc_8000B76` clears `PG` **without reading
the poll result** — so `PGERR` (2), `WRPTERR` (3) and a timeout (5) are all invisible.

`sub_80024A6` returns `(status == 0)` computed via `CLZ`/`LSRS` at `0x08000ACE`, **which is always 0**.
`sub_80023F8` (erase) returns 0 unconditionally.

**Two silent-skip paths — a bad chunk `sum8` at `0x08002D7E` and an out-of-range write at `0x08002DAE` — both
still reply `{3, 1}` success.**

> **"Successful flash" means the framing was well-formed. It does not mean the bytes landed.**

### Two boot outcomes, and only one is recoverable

The SP gate either returns cleanly (`0x0800271E`) or does `BX` and **never comes back** (`0x08002740`). There is
**no watchdog** (`0x40003000` appears nowhere in the image) and `HardFault_handler` is `B .` at `0x08000A2C`.

### Correction to CL-17

CL-17 recorded that an erased boot-state store boots the application. **That stands, but the framing was too
generous.** `R5` is re-derived every pass at `0x08002AD8..0x08002AF0`, all three exits go to `0x08002A66`, and
`byte_20001C1A` is always 1.

> **A bad write leaves the device serviceable *if and only if* the application's SP word is not plausible.**
> If the SP word *is* plausible but the application is broken, the bootloader is gone.

### The four failure modes

| Mode | Verdict |
|---|---|
| Unsuccessful update | **unknown**, window-dependent |
| Invalid application execution | **impossible to recover** |
| Lost runtime enumeration | **impossible to recover** |
| Settings preservation | partially possible, **lossy** — the erase takes the settings at page 98 **before a byte is written** |

### The exact missing prerequisite

**A `cmd 3` write into blank store slots followed by a hand power-cycle**, in the three-step form the dossier
specifies. It is **not** a single latch write: `sub_80026D0` returns the *first* valid id-1 record, so a naive
`state = 1` append is confounded by the existing record at `0x0801C240` and would prove nothing.

**And no host implementation of the framed protocol exists in this repository at all** — every operation shells
out to the vendor CLI, whose writes are labelled `FFF3` and whose `dfu` drives `MI_02`, the wrong interface,
proven inert.

### Preservation versus programming

Two different facts, previously run together:

- **The image** preserves the bootloader and all 2 KiB of `0x0801C000..0x0801C7FF` — verified on every build.
- **Programming** erases pages 98–99 of that store **first**.

## CL-112 — Build E has the same cave-ownership defect · **open**

`headervalidate` places its 42-byte cave at `0x0800AB60`. Verified against the scatter table:

| Cave | Address | Inside scatter source `0x0800AB08..0x0800ED3F`? |
|---|---|---|
| Build A builder | `0x0800AB08` | **yes** |
| Build A receive | `0x0800AB4C` | **yes** |
| Build E | `0x0800AB60` | **yes** |

**Both builds are invalidated by the same defect.** The pipeline's `writable-region` check only tested
`0x08003800..0x0800AB07 or a declared cave` — and a cave was accepted wherever it was declared, so the check
never examined whether the declared region was owned. **The check let the defect through by construction.**

Build E is otherwise clean: 46 changed bytes, 11 branches verified by Capstone *and* a second decoder in the
test, seven checks pass, no overlap with Build A. **Its machine code is sound; its placement is not.**

## CL-113 — SOF was live in stock all along · **resolved, and it changes what "drift-free" means**

The stock firmware already enables Start-Of-Frame interrupts. Verified at `0x08006370`–`0x0800637A`:

```
LDR  R1,=0x80000800
LDR  R2,=0x3C3818
STR  R1,[R0,#0x18]      ; GINTMSK = 0x80000800
LDR  R1,[R0,#0x18]
ORRS R1,R2
STR  R1,[R0,#0x18]      ; GINTMSK = 0x803C3818   -> bit 3 (SOFM) = 1
```

**Bit 3 of `0x803C3818` is set.** The OTG controller raises IRQ 67 once per 1 ms host frame, and
`sub_80052A4` tests and clears that bit at `0x080054FE`/`0x0800550E`.

**Consequence: a drift-free 1 kHz timebase never needed a second oscillator.** The host's own frame clock was
available to the firmware the whole time. Every earlier discussion of "clock drift is an engineering problem"
was solving a problem that did not exist — SOF *is* the host clock.

## CL-114 — First build that actually changes report cadence

`emitter-14469b923df1.bin`, sha256 `14469b923df1e87d7a1fd94dd8149d1df7769b7af46d24e20ba871e03b6e29fb`,
131,072 bytes, CRC `0xA0D2`, **413 changed bytes all declared**, **144 Capstone checks, 0 failures**.

| | |
|---|---|
| Selector | `0x200046E0` u8: **0 native · 1 250 Hz · 2 500 Hz · 3 1000 Hz** |
| Divider | `period = 1 << (3 − mode)` → 4 / 2 / 1 |
| Mechanism | a skipped frame returns 0 and the host's IN is **NAKed** — the NAK *is* the divider |
| Hook | `0x08009FA0`, the only `BL sub_8006B40` in the image, becomes `BL emitter` |
| SOF hook | `0x080050EA` becomes `BL sof_tick`; **the whole stock handler stays byte-identical** |
| Caves | `0x0800F600` (110 B) and `0x0800F700` (300 B), Keystone-assembled from `emitter.s` and `sof.s` |
| Report bytes | **0–9 never altered** — only which frame is presented, and when |

**This is the first build that changes emission rate rather than adding instrumentation.** 250/500/1000 Hz are
reachable, and the mechanism is measured rather than asserted — a NAK is a protocol-level observable.

### Stale handling, and a named deviation

Beyond **64 ticks (64 ms ≈ 13 missed panel frames)** the cached report is emitted with **byte 1 bit 0 cleared** —
contact off, position untouched. That prevents a frozen in-range cursor.

**Deviation, stated rather than hidden:** the brief asked for the `0xC0`/`0xF2` idle codes, but neither has a
measured byte pattern in the captures (`0xF2` absent entirely, `0xC0` once in 9,677). **No idle frame was
synthesised**, because inventing one would be fabricating a protocol message.

## CL-115 — Resampling revisited: bounded causal extrapolation wins BOTH axes · **resolved, and it reverses the earlier rejection**

The resampling branch was closed twice on the grounds that it bought accuracy at a latency cost. **That was the wrong
comparison.** Measured over 17 trajectories at three cadences:

| Target | Extrapolation error | Hold error | Delta | Lag: extrap / hold |
|---|---:|---:|---:|---|
| 250 Hz | **1.414 mm** | 2.825 mm | −1.412 | **1.21 / 4.07 ms** |
| 500 Hz | **0.896 mm** | 2.138 mm | −1.242 | **1.18 / 3.71 ms** |
| 1000 Hz | **0.666 mm** | 1.990 mm | −1.325 | **1.20 / 3.92 ms** |

**There is no latency/accuracy crossover in the causal family.** It wins both, because a hold's positional
error *is* its staleness (3.92 ms) and a predictor's lag is one millisecond of wire. **It removes 2.8 ms of
latency while improving accuracy.**

### The distinction that matters, and it is where the old rejection went wrong

**0 of 51 rows favour a resampler at the sample instant. 48 of 51 favour it at the display instant** (3 stationary
ties, 0 losses).

> At the instant the device *measured*, the truth is already known and any manufactured value is strictly worse.
> A resampler's entire value is in the **3.7 ms of every 4.716 ms that carry no report.**

The earlier rejection asked "does it improve the reported coordinate?" — the answer is **no, and it is no precisely
because the question was aimed at the measured instant.** The right question is "does it improve the coordinate
between reports?" — and the answer is yes, by ~1.3 mm, at lower lag.

### Interpolation: correctly NOT shipped, for the right reason

On a frame-locked emitter, the instant described and the instant sent are the same millisecond, so **a bracket can
never close** — interpolation degenerates to an exact hold on all four windows at all three cadences. Bought with a
one-period hold-back it brackets 95 % of emissions at **6.13 ms lag against the hold's 3.92**.

**Its defect is not accuracy — it reconstructs a missing report 5.8× better than a hold. Its defect is that you
have to wait for it.**

### The gate on every model number

**Synthetic-to-real ratio: extrapolation 1.10 (transfers), bracketed interpolation 0.23.** A synthetic path
understates interpolation's real error **4×**, because a real stall advances 1.01 periods while 3.00 elapse.

> **Any interpolation argument built on synthetic data is optimistic by a factor of four.** That is now a standing
> caution for this project.

### The bound, and the cadence crossing

- **Bound: 4 mm.** Inert below 848 mm/s; binding only in the flick regime. At 1100 mm/s the peak reversal overshoot
  never exceeded **0.53× the hold's own worst error at the same moment** — so the overshoot objection does not
  survive measurement either.
- **Cadence: 500 Hz is the knee.** 250→500 saves 1.50 mm (hold) / 1.14 mm (extrap); 500→1000 saves 0.32 / 0.48.
  Above 1000 Hz there is no frame to gain.

## CL-116 — Track B: the framed protocol exists, and it has nine silent-failure paths

The host-side protocol is implemented (`scripts/bootloader/`, 14 modules, 71 tests) and every byte is cited to a
disassembly address and re-decoded with Capstone before being written.

| cmd | request | reply | what the reply actually is |
|---|---|---|---|
| 1 info | `{01}` | `{01,01,00}` len 3 | the only reply with room for a second field |
| 2 erase | `{02}` | `{02}` len 1 | the status byte at `0x08002D32` sits **outside** the length set at `0x08002D1C` |
| 3 program | `{03, records…}` | `{03}` len 1 | walker loop-exit at `0x08002E3A` — **same reply for written and skipped** |
| 4 range CRC | `{04, addr:u32, len:u16}` | `{04, crc_lo, crc_hi}` | `LDRH.W` at `0x08002E1E` — **the only instrument on the device** |
| 5 finalize | `{05}` | none | `0x08002BAC` never returns on a passing gate |

### The nine-row silent-failure matrix

| # | Injected | Host sees | Device state | Caught by | Recoverable |
|---|---|---|---|---|---|
| 1 | record `sum8` wrong | `{03}` | 32 B never written | cmd 4 | yes |
| 2 | record below `0x08003800` | `{03}` | nothing written | cmd 4 | yes |
| 3 | program, no erase | `{03}` per frame | every non-blank word PGERR'd | cmd 4 | yes |
| 4 | one OUT report dropped | silence | whole frame's span missing | cmd 4 / missing ack | yes |
| **5** | **skipped record above the SP word** | **`{03}`** | **gate still passes, jumps into `0xFF`** | **nothing** | **no** |
| 6 | cmd 5 on an erased app | silence | gate refused, stays in DFI | re-enumeration | yes |
| 7 | one page erase fails | `{02}` | page keeps its content | cmd 4 vs blank CRC | yes |
| 8 | cmd 4 over `0x20000` | `{04,00,00}` | unchanged | nothing | n/a |
| **9** | **store before/after erase** | `{02}` | **records gone, no read path** | fingerprint only | **no** |

**Row 5 is the one-way door, isolated and named.** A single skipped record above the SP word leaves the boot gate
passing into erased flash. **Nothing detects it.** That is exactly the failure the release gate was worried about,
and it is now a specific, testable condition rather than a general unease.

**Row 8 reconstructs the vendor's own recorded failure.** The length field is 16-bit; `0x20000` truncates to
`0x0000`; CRC of zero bytes is `0x0000`. **`XA-e9f12ebab458`'s "Device range CRC: 0x0000" was never a firmware
fault** — independent confirmation of CL-14, arrived at from the host side.

### Settings preservation, resolved in detail

Erase is `sub_80023F8(0x08003800, 0x6F)` — 111 pages ending `0x0801F400`. **The store's two pages are pages 98–99
of that run**, so both are wiped, *including the state-3 record the same command writes first at `0x08002D22`*.

`sub_80026D0` returns the **first** valid match over 32 slots of page 1 only; page 2 is a journal replayed at
`0x08002810`. **So a restored id-1 record is shadowed by anything appended below it later — and `cmd 5` appends
exactly that.**

### What still needs hardware or vendor support

OUT ring depth (the `0x20000224` initialiser is absent; depth guessed at 4) · what a rejected word program does to
the word · the GPIO read twice at `0x080029F8`/`0x08002A2E` (which signal, which polarity) · whether early
application re-arms the latch · erase and program timing · whether the bootloader answers after a full erase ·
any byte-exact read-back · the vendor tool's real frame sequence.

## CL-117 — UDIV is stock firmware code. My "largest unverified risk" was not a risk.

The RC dossier named `UDIV` as its largest unverified risk:

> "The stock image contains **zero divides** and no `__aeabi_idiv`; `rc_extrap` adds an instruction
> class that has never executed on this silicon."

**That premise was false.** Two `UDIV` instructions sit in the stock image:

```
0x08000c9c   b3 fb f2 f2   udiv r2, r3, r2
0x0800478e   b1 fb f0 f0   udiv r0, r1, r0
```

### Why the original scan found zero

The scan was a **linear** disassembly of the whole image. The image interleaves code with literal
pools, so a linear Thumb sweep desynchronises and never reaches these instructions as instructions.
A zero from a linear sweep is evidence about the sweep, not about the image. **This is the same defect
class as CL-108** (own verifier was vacuous): a check that cannot fail is not a check.

### Corrected position

- `rc_extrap` contains **2** divides; stock contains at least **2** `UDIV` and **0** `__aeabi_idiv`
  calls in the linear listing, so the hardware path is exercised by the vendor's own code.
- `UDIV` is therefore **not** an untested instruction class on this silicon. The risk is retired, not
  mitigated — it was never real.
- The corrected residual risk is narrower and honest: the *specific operand ranges* `rc_extrap` feeds
  `UDIV` are unexercised, which is an arithmetic question already covered by the bounded-extrapolation
  argument, not a silicon question.

Every other statement in the RC's cave holds: nothing was flashed, and every behavioural figure is a
model over captured data.

### The audit rule this earns, again

**A disassembly-derived "zero" must name its traversal.** Linear sweep, recursive descent from the
vector table, or a specific address range — because linear and recursive disagree on any image with
interleaved data, and the version that silently misses code is the one that reports confidence.

## CL-118 — Live hardware disagrees with the simulator in two places

First contact between the Recovery Fortress and the real IT850B. Two discrepancies, both caught by
measurement rather than by review.

### The vendor OUT report is 33 bytes, not 64

The live descriptor for `MI_02` reports `usage ff0a:1, in=12, out=33`. A report ID byte plus a
32-byte payload. The firmware agrees: `sub_800A29C` reads `LDRB R0,[R0] ; CMP R0,#2` — report ID
**2** — then `[R1]` as the command and `[R2]` as its argument, so the wire frame is `02 B9 <mode>`.

`apps/louise` was built against **65 bytes**, inherited from the bootloader's 64-byte framed
collection and never checked against a descriptor. `WriteFile` rejects a report whose length does
not equal the declared output length, so **that build would have failed every mode change on real
hardware while passing all 165 mock-based tests.** Corrected to 33 in `frame.ts`, and the constant
now carries the measurement.

The bootloader's framed protocol really is 64 bytes with **no** report ID — the two interfaces are
different and the confusion came from assuming they matched.

### `0xF2` exists

The RC dossier recorded "**0xF2 absent**, 0xC0 once in 9,677 reports" and concluded no idle frame
could be synthesised. That was true of the corpus and false of the device.

Ten seconds of read-only capture on an idle tablet produced **2 reports, both `0xF2`, at ~5000 ms
intervals**: `02 f2 01 64 01 00 00 08 01 40 00 00`. It is a heartbeat, and the capture corpus
contained none because every capture was taken with the pen active.

**The RC decision stands** — synthesising that heartbeat on our own clock would be inventing a
device behaviour we cannot reproduce. What changes is the premise: the frame is not absent, it is
simply only emitted when nothing else is happening.

### The independent-recovery answer

The vendor bootloader is entered by the **running application** (`HidD_GetIndexedString(0xC8)`), so
it is not independent of it. The boot decision at `0x080029C4` is made from the settings store via
`sub_80024C0(state, 0xF)` and reaches `sub_8002710` only on the DFU branch; setting that state
requires either a live application or a programming write.

**Therefore: no software-only independent recovery path exists on this unit.** The only mechanism
that survives a dead application is the AT32F415 system-memory bootloader, entered by asserting
`BOOT0` across a reset — a physical pin, behind the case, never exercised on `XHW-01`.

## CL-119 — The erase worked; the restore worked; the classifier lied twice

### What actually happened during the "unconfirmed erase"

The journal said `erase: no reply to cmd 2`. A read-only `cmd 4` map of all 32 × 4 KiB spans
afterwards settled it:

| Region | Result |
|---|---|
| `0x08000000..0x08002FFF` | **matches stock** — bootloader intact |
| `0x08003000` | differs (straddles intact bootloader tail + erased app head) |
| `0x08004000..0x0800AFFF` | **erased, all `0xFF`** |
| `0x0800B000..` | matches stock (blank there) |
| `0x0801C000` | **erased** — the settings store, exactly as row 9 predicted |

**The erase had completed.** `cmd 2` simply does not reply — the reply `{02}` the disassembly
implied is either absent or arrives after any sane timeout. Treating silence as failure was the
error, and it cost a session.

### The restore

Because the flash was already blank, no second erase was needed. Programming the archived stock
image straight over the blank region worked on the first pass:

```
39 frames programmed
verify-body: every 4 KiB span matched
arm-sp: reset vector at +4, SP last
verify-head: matched
finalize: device left the bus (error 1167 on the next read) — the expected exit
→ 28BD:0936 re-enumerated with all five collections, 12-byte pen interface present
```

**Total downtime: one session.** The bootloader was never damaged because the erase window starts
at `0x08003800` and the program range was bounded to the stock image's own content extent.

### The two classifier defects

1. **`ERROR_GEN_FAILURE` on the transition read was read as "not delivered".** Windows' own PnP
   journal showed ten successful `0936↔FFF1` transitions in 22 minutes. The firmware posts event
   bit 30 from `0x08009FFE` when the `0xC8` string request arrives — the *request* is the signal.
2. **`Bun.sleepSync` blocked the event loop**, so promise callbacks never ran and every spin-wait
   reported a timeout after the I/O had already succeeded. Replaced with straight-line
   `WaitForSingleObject` + `GetOverlappedResult`.

### Corrections to the record

- The bootloader window is **~10.75 s**, not "8–10 minutes".
- `FFF1` declares **no report ID item**; Windows exposes byte 0 as a zero-ID slot and the 64 framed
  bytes follow. Report ID is `0x00`, and the frame goes at offset 1.
- **A replug is not required** for re-entry. `4a9c482`'s latch conclusion was wrong. The replug that
  appeared to fix it was recovering a wedged host stack.
- `cmd 2` does not report its own success. Erase must be confirmed by reading back, never by waiting.

### The rule this earns

**A destructive command whose reply is silent must be verified by reading the result, not by
waiting for an acknowledgement.** The erase was complete and was reported as failed; a fragile
recovery procedure was nearly attempted twice because of it.

## CL-120 — The RC dereferenced a configuration word as a pointer, on every USB interrupt

`rc-e8443d821d31` is retired. It is not a performance regression; it is a crash.

### The defect, instruction for instruction

Stock at `0x08006414` begins with the object pointer **already in r0**:

```
08006414  c068        ldr r0, [r0, #0xc]    ; r0 = [object + 0x0C] = OTG MMIO base (0x50000000)
08006416  0121        movs r1, #1
08006418  4069        ldr r0, [r0, #0x14]   ; GINTSTS
```

The RC's `sof_tick` at `0x0800F62C` prepends one load:

```
0800f62c  40f22860    movw r0, #0x628
0800f630  c2f20000    movt r0, #0x2000       ; r0 = 0x20000628
0800f634  0068        ldr r0, [r0]           ; r0 = *(0x20000628)   <-- NOT A POINTER
0800f636  0028        cmp r0, #0
0800f638  14d0        beq 0x0800f664
0800f63a  c068        ldr r0, [r0, #0xc]     ; dereferences a configuration word
0800f63c  4069        ldr r0, [r0, #0x14]    ; GINTSTS read from a wild address
```

Stock uses `0x20000628` as the object **base**; the RC loads the word *at* that base and then treats
that word as a pointer. The extra `ldr r0,[r0]` is the whole bug.

### Why it enumerated and then died

`*(0x20000628)` is zero immediately after reset, so `cmp r0,#0 ; beq` takes the "no SOF" path and the
device boots normally — which is why it enumerated as `28BD:0936` with all five collections.
Stock's own USB initialisation then writes configuration fields into that object, making the word
nonzero. **The next USB interrupt dereferences it.** The fault lands in `HardFault_handler`, which is
`B .` at `0x08000A2C` — an infinite loop with no watchdog, no USB service, no recovery.

That is the observed sequence exactly: enumerate, work for a moment, then vanish from the bus.

### The second defect

`refresh` at `0x0800F898` pushes `{r4,lr}` and all three exits (`0x0800F8B6`, `0x0800F8D4`,
`0x0800F8D8`) pop only `{pc}`, loading the saved `r4` into PC and leaking the return address.
`loadStale` repeats it at `0x0800F958`. Separately `rc_emit` pushes 28 bytes against an 8-byte
aligned SP. This one only reaches the cadence path — but defect 1 runs in **every** mode, including 0.

### Corrections to my earlier reasoning

- **My "uninitialised selector RAM" hypothesis was wrong.** There is a magic guard at
  `0x0800F60C–0x0800F62A`: `0x200046FC` is compared with `0x31504458`, and on mismatch the first
  seven words are cleared before the magic is written last. It runs before the first emit. Selector
  initialisation was not the defect, though it is still conditional on a matching magic.
- **My host-side claim was wrong twice over.** MI_02's error 121 is consistent with the USB
  interrupt never returning, not with a host transport problem.

### Why 660 tests passed

The TypeScript model began with initialised state and a supplied mode, fed already-decoded arrivals,
and assumed successful USB delivery. The patch tests checked byte layout, branch targets and equality
to a previous cave. The 270 Capstone checks passed on these exact bytes. **None of them executed the
integrated interrupt path, checked stack balance, or ran reset with retained SRAM.**

### Rule earned

**A verifier that re-encodes the bytes it just wrote is not a verifier.** Every check confirmed the
patch matched its own source; none asked whether the source was correct. Differential testing against
stock behaviour, at instruction level and with real register state, is the only thing that would have
caught this.
