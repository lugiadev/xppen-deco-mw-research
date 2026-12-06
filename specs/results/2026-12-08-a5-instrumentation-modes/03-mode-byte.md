---
id: XPD-RES-2026-12-08-a5-instrumentation-modes-mode
kind: research
title: "The M byte: what the two records say, what a Hanvon-class mode byte plausibly selects, and how large the mode space can be"
scope: [firmware, digitiser, mode-channel, hanvon, hw08xx, protocol]
lifecycle: draft
reviewed: 2026-12-08
date: 2026-12-08
part: mode-byte
baseline: XA-f6e8eb565043
evidence:
  - "static: XA-f6e8eb565043 — sub_8007604 (open), sub_800765C (RAM record), sub_800990C (handshake), 0x0800A728 (flash record)"
  - "static: .scratch/fw/work/data0x20000000.bin @0x28B..0x2A9 — the RAM record; three bytes differ from flash, read byte-exact for this dossier"
  - "static: specs/results/2026-12-06-p18-mode-channel/README.md — writers, readers, no timeout"
  - "static: specs/results/2026-12-06-p6-hw08xx-family/README.md — HW0808/HW0868 catalogue, 133/220 dots/s, carrier set, 32 KiB program memory"
  - "static: specs/results/2026-12-06-p10-community-firmware/README.md — every public init formant and the host parsers' tag dispatch"
  - "static: specs/results/2026-12-06-p11-architecture-challenge/README.md §5.3 — 0x4B10 is a data field, not a checksum"
---

# What M could mean, and what the firmware already tells us

## 1. Corrections to the brief, before anything is built on it

Three statements in the task framing do not survive the artifact. They change the probe, so they go
first.

| Brief says | Artifact says | Grade |
| --- | --- | --- |
| the 31-byte blob is re-sent with `M` replacing the constant `0x55` at index 5 | `M` lands at **index 8**, which is `0x00` in both records; indices 5 and 6 are the constant `55 55` and are never touched | FACT — `0x08007664` stores to `0x20000293`, which is `0x2000028B+8` |
| the re-sent blob is the flash blob at `0x0800A728` | it is a **different record**, a RAM copy at `0x2000028B`, and it differs from the flash record in three bytes regardless of `M` | FACT — byte compare below |
| USART2 runs at 115200 | the run configuration is 115200 (`0x0001C200`); 19200 (`0x4B00`) is written only by the host-commanded re-open, which is the path `B2 02` takes | FACT — P19 §2 |

The third one matters for the probe: **the negotiation deliberately drops the link to 19200 first.**
The panel is being re-opened on a slower wire, and the MCU's baud is written before the record is
sent and never revisited. Any `M` that changed the panel's wire rate would therefore desynchronise
the link at the first frame, and the firmware would be left holding a half-open handshake it cannot
parse out of. That is a structural argument, not a statistical one.

## 2. The two records, byte exact

```
flash 0x0800A728:  48 57 30 38 aa 55 55 aa 00 00 00 00 00 00 10 4b 04 00 00 00 00 00 d8 00 00 45 44 00 00 00 00
ram   0x2000028B:  48 57 30 38 aa 55 55 aa 00 00 00 00 00 00 10 3a 04 00 00 00 00 80 d0 00 00 45 44 00 00 00 00
differing indices: 15  4b -> 3a      21  00 -> 80      22  d8 -> d0
```

| Index | Flash | RAM | Reading | Grade |
| --- | --- | --- | --- | --- |
| 0–3 | `48 57 30 38` | same | ASCII `HW08` — the family name | FACT for the bytes, INFERENCE for the meaning |
| 4–7 | `aa 55 55 aa` | same | sync/magic; index 5 is **not** a `M` slot | FACT |
| **8** | `00` | **`M`** | the mode byte; `0x00` at power-on | FACT |
| 14–15 | `10 4b` | `10 3a` | LE `0x4B10` = 19216 versus LE `0x3A10` = 14864 | FACT for the bytes, **UNKNOWN** for the meaning |
| 16 | `04` | `04` | — | UNKNOWN |
| 21–22 | `00 d8` | `80 d0` | LE `0x00D8` = 216 versus LE `0xD080` = 53376 | UNKNOWN |
| 25–26 | `45 44` | same | ASCII `ED` | INFERENCE |

Two things follow, and both matter for the probe.

**FACT — the panel does not treat the record as identity.** It accepts the flash record at open and a
*different* record milliseconds later, in three bytes, and the link comes up. So at least those three
bytes are parameters, not a signature. The vendor shipped a device that always sends both records in
that order, which means the stock panel has been running on the RAM record — not the flash record —
for every session anyone has ever captured.

**INFERENCE (low confidence) — index 15 is a timing word.** `0x4B10` is sixteen above one probable
baud step, which is the reading W3 offers and grades low. `0x3A10` is not a nearby rate of anything,
so the "one step off 19200" story does not extend to the second record, which weakens it. What can be
said without guessing: index 15 is a two-byte field in the only frame that configures the panel, it
changes between the two records, and P11 §5.3 refuted the checksum reading with eight CRC-16 variants.
A probe that measures the frame period after `B2 02 00` tests whether that field does anything, with
no unknown value ever being sent.

## 3. What a mode byte plausibly selects in this class of digitiser

The public record for the family is thin, and thin is the honest word for it.

**FACT — the family's documented interface has no mode register.** Hanvon Pentech publishes two EMR
control ICs, `HW0808` (2009) and `HW0868` (2012). The older module line has a published protocol:
seven-byte ERT frames at 19200 8N1, bit-7 sync, `7+7+2` packed X/Y, 10-bit pressure, no tilt. The
`HW0868` datasheet documents transports, 92 configurable scan points, 133/220 dots/s and a
167–667 kHz carrier set — and **its UART protocol is firmware, not silicon**, which is why no public
frame spec exists for it and why a vendor-private mode byte is entirely plausible on that part.

**FACT — the host-side init formants are not mode bytes.** OpenTabletDriver and the kernel's
`hid-uclogic` write `02 B0 04` (87 configs), `02 B0 02` (15) and `02 B1 04` (1). In this firmware
`0xB0` writes `cfg[0]` — the host report-format selector, whose values are exactly the three layouts
`sub_80069A8` dispatches on (1, 2, 4) — and `0xB1` does nothing at all. The captured stream is report
ID 2 in 9677 of 9677 reports, so the field device is running layout 4, which is what `02 B0 04`
selects. **`M` is not in that chain and cannot be**: while `M != 0`, every request except `B2 02` is
forwarded raw and the format selector is unreachable.

Five candidate semantics survive, ranked by the evidence rather than by plausibility in the abstract:

| # | Candidate | For | Against | Confidence |
| --- | --- | --- | --- | --- |
| 1 | **host/profile identifier** — a code the panel checks against its own model table | the record already carries two model-ish ASCII fields (`HW08`, `ED`); a mode byte next to them is where a profile id would sit | none, except that no public source names one | medium |
| 2 | **pen-technology selector** — analog versus digital pen | `HW0868` supports both and the family line crosses that transition; a two-record negotiation is how you would tell a panel which to expect | nothing in the frame layout changes between pen types, and tilt is already in every frame | low |
| 3 | **scan/rate profile** | the family documents rate ceilings (133/220) and a carrier set; a slower profile is how you would support an older pen or save power | no public mode table; and the firmware cannot follow a wire-rate change (§1) | low |
| 4 | **report-format selector** | the negotiation frame is 13 bytes and the data frame is 10, so the panel demonstrably has more than one frame shape | the steady-state parser needs exactly ten bytes and clears the ring otherwise; a persistent format change would produce garbage, not a product | very low |
| 5 | **leftover from a sibling product** | the stock driver never sends `B2 02` in any capture; a dormant path is a path somebody stopped using | unfalsifiable from the artifact alone, and "dormant" is not "meaningless" | medium |

One red herring deserves naming because it is genuinely confusing: Hanvon Pentech's 2025 patent
`CN120295518A` describes a dual-mode coil scan with variables it calls `M` (fine, four-coil groups)
and `N` (coarse, seven-coil groups). That `M` is an internal scan parameter, not a host byte. The
collision is a coincidence of notation and nothing more.

## 4. How large is the mode space likely to be?

The firmware answers this indirectly, and the answer is uncomfortable for the "256-value oracle"
framing that earlier passes proposed.

**FACT — the firmware's only meaningful value is zero.** `M = 0` is not a mode; it is the value that
makes the handshake complete on the first frame, because the first frame's byte 8 is read from a ring
that was just wiped and therefore always reads `0x00`. The firmware never sends a non-zero `M` on its
own. Its complete knowledge of the mode space is: zero, and "whatever the host said".

**FACT — the acknowledgement is a strict echo of the byte just written.** `0x08009974` compares
`buf[8]` against `M` and nothing else. Two physical designs produce that behaviour:

- **echo-as-ack.** The panel mirrors the last configuration byte it received, as a commit token. Every
  value succeeds. The acceptance test measures liveness, not legality, and the mode space is
  completely unobservable through it.
- **echo-as-selection.** The panel echoes a *supported* value, normalising or refusing the rest. The
  accepted set is the mode space, and the oracle works as earlier passes hoped.

Three details point at the first. The success path fires on a buffer the panel never wrote (the wipe),
so the protocol is designed to complete on *any* frame whose byte 8 happens to match — a design that
only makes sense if the byte is a token. The record sent at open already carries `0`, so the panel's
power-on configuration is "0" and the negotiation is a re-apply, not a negotiation. And the firmware
carries no table, no range check and no per-value timing anywhere, which is what a device doing a
membership test would need on its own side only if the *host* were expected to enumerate — and the
vendor's own host never sends the command at all.

**INFERENCE (medium confidence) — the acceptance oracle partitions nothing.** If that is right, the
number of modes is unknowable by acceptance and knowable only by effect: a value's meaning is what the
stream does afterwards. That is why the telemetry in Part A is a prerequisite for Part B rather than a
parallel workstream — with the counters in place, "did M change anything" becomes a measurement; without
them it is an impression of the report rate.

**And the honest bound on the space:** either the panel has a small set of profiles (2–4, the usual
number for a pen-technology or rate switch) or it has one (0, meaning the byte is vestigial on this
part). A 256-value mode table on an ASIC whose vendor never exercises the command is not credible, and
a probe designed around 256 meaningful answers will spend its risk budget learning that.

## 5. What would settle it, cheapest first

| Question | Instrument | Gate |
| --- | --- | --- |
| does the stock driver ever send `B2 02`? | a cold-boot USB capture that includes the driver's first `SET_CONFIGURATION` | none — passive |
| does the panel echo a value it does not like? | the instrumented handshake in `04-probe-protocol.md` §5, which publishes byte 8 of every negotiation frame | `device-write` + flash |
| does `B2 02 00` change the panel's frame period? | telemetry before/after one recovery command | `device-write` + flash |
| what do indices 15 and 21–22 do? | the same measurement, one record variant at a time | `device-write` + flash |
| what does the panel do with `M = x`? | `04-probe-protocol.md` | `device-write`, one value at a time |

## What this does not grant

No device was contacted, no vendor request was issued, and no value of `M` was sent anywhere. The
records above are read from the preserved flash image and its decompressed RAM image; the family
claims are read from public pages cited in P6 and from the host drivers cited in P10. `M` is not
established as a performance lever, a rate control or a mode selector — it is established as an
unvalidated byte with a strict echo test and no timeout, which is exactly why the probe in the next
file is written the way it is. Results are evidence; work runs from an accepted plan, never from a
result.
