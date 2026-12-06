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

## What this does not grant

No device interaction, no firmware write, no flashing, no protection change, no hardware modification,
no unauthorized artifact intake. Public-source research and offline analysis only.
