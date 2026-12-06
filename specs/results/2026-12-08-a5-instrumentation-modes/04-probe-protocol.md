---
id: XPD-RES-2026-12-08-a5-instrumentation-modes-probe
kind: research
title: "Probe protocol for the 256 values of M: transport, ordering, per-value recovery and the stopping rule"
scope: [firmware, digitiser, mode-channel, probe-design, device-write]
lifecycle: draft
reviewed: 2026-12-08
date: 2026-12-08
part: probe-protocol
baseline: XA-f6e8eb565043
evidence:
  - "static: XA-f6e8eb565043 — sub_800A29C (handler), sub_8008754 (B2 02), sub_800990C (handshake), no watchdog anywhere in the image"
  - "static: specs/results/2026-12-06-p18-mode-channel/README.md — state block, no timeout, recovery = B2 02 00"
  - "static: specs/results/2026-12-06-p10-community-firmware/README.md — the vendor init report is an interrupt OUT on EP 0x03, report ID 2"
  - "static: specs/results/2026-12-06-p11-architecture-challenge/README.md §5.1 — a host-side string loop wedged this unit once; one replug recovered it"
  - "static: specs/devices/XHW-01-deco-mw.md — the unit under test"
---

# Probing M without bricking the afternoon

## 1. The hazard, stated as it actually is

Four properties compose into a trap, and each one alone would be survivable.

| Property | Value | Grade |
| --- | --- | --- |
| no timeout anywhere in the image | the handshake waits forever | FACT — no `IWDG`/`WWDG` reference, no counter on `0x200004F0` |
| no retry of the record | `sub_800765C` has one caller | FACT |
| while `F0 != 0` no HID input report is emitted at all | every frame goes to the handshake block and returns before the report parser | FACT |
| while `M != 0` every vendor request except `B2 02` is forwarded raw to USART2 | so nothing else can be commanded during the wait | FACT |

The result: an `M` the panel will not echo leaves a tablet that enumerates, answers control requests,
and produces no input reports at all, until it is reset in software or unplugged.

**FACT — the recovery command cannot hang on its own success test.** `M = 0` completes the handshake
on the first 13-byte frame whatever that frame contains, because the success comparison reads byte 8
of a ring that was just wiped and therefore always reads `0x00`. The one thing that can defeat the
recovery is a panel that stops answering the reset pulse entirely. So the recovery is reliable against
every failure except the one that would also need a replug.

**INFERENCE (high confidence) — the recovery is not state-restoring.** `B2 02 00` re-runs the open
sequence and then sends the *RAM* record with `0` in the mode slot. That record differs from the flash
record in three bytes (Part B §2), so after the first recovery the panel is running on a configuration
it did not boot with. Only a power cycle restores the flash record. **This is the single most
important design constraint in the protocol**, and it is why the probe runs in blocks with a replug
between them rather than as one long sweep.

## 2. Which pipe carries `B2 02 MM`

Two readings exist and they prescribe different wire traffic.

**Reading A — vendor control OUT.** `sub_800A29C` is reached from the data-stage dispatcher
`sub_8009DA0` with a 64-byte buffer, and its first test is `buf[0] == 0x02`, read by P18 as
`bmRequestType`. On this reading the command is an EP0 control transfer with `bmRequestType 0x02`,
`bRequest 0xB2`, `wValue 0x0002 | (M << 8)`.

**Reading B — interrupt OUT report on EP 0x03.** The same 64-byte buffer is exactly the OUT endpoint's
`wMaxPacketSize`; `buf[0] == 0x02` is the report ID; `buf[1]` is the command byte dispatched over
`0xB0..0xB9`; and the vendor's own host stack sends its init report this way —
`uclogic_ugee_v2_probe_endpoint = 0x03`, payload `02 B0 04 00 …`, ten bytes. On this reading the
command is a ten-byte OUT report:

```
02 B2 02 MM 00 00 00 00 00 00
```

**Reading B is better supported.** It explains the report-ID byte, the 0xB0..0xB9 dispatch, the
64-byte endpoint-sized buffer, and the ten-byte shape the firmware itself queues to the panel. Reading
A requires a vendor control request whose `bmRequestType` is `0x02`, which is a vendor request to an
*endpoint* recipient — legal, but an odd choice next to a vendor interface that already has an OUT
endpoint.

**Falsifier, cheap:** capture the stock driver's OUT traffic from cold boot. If the ten-byte `02 B0 04`
appears on EP 0x03 and nothing appears on EP0 beyond standard requests, Reading B is confirmed. Until
then the protocol below sends Reading B and keeps Reading A as the fallback, distinguished by one
probe: send `02 B2 02 00`; if `EP 0x83` traffic continues uninterrupted, the write never reached the
handler and the fallback is correct.

## 3. Preconditions

1. **Telemetry installed** (Part A). Without the counters, "did M change anything" degrades to an
   impression of the report rate, and every result is weak.
2. **A stock baseline capture**, before any write: ≥ 20 s of EP 0x83 traffic at two pen behaviours
   (stationary hover and slow sweep), so the clean-run waste rate and the frame period are known.
3. **Driver detached.** No OpenTabletDriver, no vendor app. The probe owns the device, and a second
   writer would make the stream uninterpretable.
4. **Capture on EP 0x83 and EP 0x03 simultaneously**, with arrival timestamps. The device-to-host
   channel is the only ground truth during a stuck state.
5. **A power switch on the USB path** — a switchable hub is enough. "Replug" must be one action, not a
   decision.
6. **One recovery image in hand** and a verified flash path. This is a `device-write` with a
   documented, recoverable failure mode; anything less is not a probe.

## 4. The protocol, in the order it should be run

### Stage 0 — passive (no gate)

Capture a cold boot with the stock driver attached, from before the first `SET_CONFIGURATION`. Answer
one question: **does the shipping host ever send `B2 02`?** Every capture this project owns starts
after the driver's init, so this is genuinely unknown, and it decides whether `M` is a dormant path or
a live one. Cost: one replug and a filter.

### Stage 1 — the control probe, M = 0

One `02 B2 02 00`, then 5 s of capture, then compare the frame period and the waste rate against the
baseline.

This is the cheapest device-write in the project and it answers a question nothing else can: **do the
three differing bytes between the flash record and the RAM record do anything at all?** If the period
moves, the record carries timing and every later probe needs a paired control. If nothing moves, the
record is inert and the rest of the probe is clean.

It also validates the transport (Reading B versus Reading A) for free: a command that reaches the
handler resets the link, and a link reset is visible as a short gap in EP 0x83 traffic even when the
handshake completes instantly.

### Stage 2 — instrument the handshake (flash, separate build)

Blind probing treats acceptance as a black box. It does not have to be. The handshake reads exactly
one byte of the panel's reply, and a small patch can publish it:

at `0x08009996`, before the handshake block returns, build one report carrying
`[frame index, buf[8], F2]` and queue it on the normal path. Two bytes of payload, the same slot the
telemetry uses, a different tag. The cost is a code cave and one branch inside a block that already
exists; the risk is that it changes the very path being measured, so it must be a separate build from
the telemetry build and it must be validated on `M = 0` first, where the answer is known.

With this in place the probe stops being blind. A rejected value no longer produces silence and a
guess; it produces a stream of `(frame n, echo x)` reports, and the panel's answer is read directly
rather than inferred from a blackout.

**This is the recommended path.** Everything below works without it, and is written so that it does.

### Stage 3 — canonical sweep (9 values)

Order: `01, 02, 04, 08, 10, 20, 40, 80, FF`.

Rationale for that order rather than ascending: the two candidate models of the acknowledgement
predict different outcomes for *small* values and the same outcome for *large* ones. If the panel
echoes only supported values, the supported set is far more likely to be `{0,1,2}` than `{0,0xFF}`;
starting at `01` therefore maximises the chance that the first contested probe is informative rather
than the ninth. Single-bit values cover the space in nine probes, which is enough to distinguish
"echoes everything" from "echoes a small set" from "echoes nothing above zero".

### Stage 4 — full enumeration, only if earned

Run only if Stage 3 shows a non-trivial pattern (some accepted, some not, in a structure that is not
"all"). A sweep of 256 values costs 256 recovery cycles, and if Stage 3 shows every value accepted
the sweep cannot produce new information — the oracle is a liveness check and the useful question has
moved to *effect*, which is measured per value, not enumerated.

## 5. Per-value procedure

Every value gets the same nine steps, in this order, with no variation. The timings are the host's
job because the firmware has no timer of its own.

| # | Step | Timeout | On timeout |
| --- | --- | --- | --- |
| 1 | confirm the stream is live: ≥ 20 reports in the last 200 ms | 200 ms | **abort the block**, do not send the value |
| 2 | record `seq`, `waste`, period from the last 500 ms | — | — |
| 3 | send `02 B2 02 MM` once | — | — |
| 4 | wait for EP 0x83 traffic to resume | 400 ms | step 5 |
| 5 | **recovery**: send `02 B2 02 00` once | — | — |
| 6 | wait for traffic | 400 ms | step 7 |
| 7 | **second recovery**: send `02 B2 02 00` again (idempotent) | — | — |
| 8 | wait for traffic | 400 ms | step 9 |
| 9 | **power cycle**, wait for enumeration, re-baseline against Stage 0 | 5 s | **stop the campaign**; the device is in a state no host action resolves |

Two rules about step 4, both learned from the mechanism rather than from taste:

- **Do not treat the recovery ack as the success signal.** The `02 B2 02 02` frame is emitted by the
  parser on success, and P18 §6.5 leaves it unresolved whether it travels to the host or only to the
  panel. The one unambiguous signal is that EP 0x83 starts delivering 12-byte report-ID-2 frames
  again. Wait on that.
- **400 ms is ten frame periods.** The handshake costs a port close, a baud rewrite, a GPIO reset
  pulse with two delays, two 31-byte blocking writes at 19200 (16 ms each), and one panel frame
  round-trip. Ten periods is generous without being idle; a longer wait buys nothing because there is
  no timeout to outlast.

## 6. Block structure, and why there is a replug in it

Commands are grouped into blocks of eight values. Each block opens with the `M = 0` control and closes
with a power cycle.

```
[replug] → baseline → 00 (control) → v1 … v7 → [replug] → baseline → …
```

The reason is §1: the first recovery of a block moves the panel from the flash record to the RAM
record, permanently, until power is removed. Measuring across that transition without controlling for
it would attribute a record change to a mode value. Opening each block with `M = 0` makes the first
data point of every block directly comparable to the last, and the replug makes the state at the start
of a block identical to the state at the start of the campaign.

## 7. Stopping rule

Stop the campaign, write up what was seen, and do not resume on a hunch, when any of these fires:

1. **Three replug strikes in any ten probes.** A value that needs a power cycle is a value that put
   the panel somewhere the firmware cannot retrieve it from. Three in ten means the risk is climbing
   faster than the information.
2. **Two consecutive values recover only after a power cycle.** Same argument, tighter.
3. **Any value leaves the stream malformed after a successful recovery** — reports arriving, but with
   coordinates that fail a continuity check for more than 2 s. That is a panel that came back in a
   different frame format, and the parser is now mis-reading it.
4. **Baseline drift above 5 % across three consecutive blocks.** The recovery perturbation is
   confounding the measurement, and every subsequent number is uninterpretable.
5. **Any recovery takes more than two attempts plus a power cycle.** The device is in a state no host
   action resolves; stop and reflash before touching `M` again.

A stop is not a failure. Five of the six outcomes in §8 are answers.

## 8. The outcome table

| Observation | Reading |
| --- | --- |
| every canonical value resumes the stream | echo-as-ack (Part B §4). The acceptance oracle is a liveness check; the mode space is unobservable this way; move to per-value *effect* measurement or stop |
| a small set resumes, the rest need recovery | echo-as-selection. The accepted set is the mode space. Record it and stop — the remaining 247 values cannot be accepted either |
| one value resumes and the period changes | the byte selects a profile with a timing consequence. Re-measure with telemetry; this is the only positive result for the campaign |
| every value resumes and nothing changes | `M` is vestigial on this part. That is a real answer and it retires the lever |
| no value resumes, all recover with `B2 02 00` | either every value is rejected (unlikely) or Reading A is wrong and no write reached the handler. Re-run Stage 1 on the other transport before concluding |
| a value needs a power cycle | the panel accepted the record and stopped answering the reset pulse. Stop; this is the boundary of the mechanism |

## 9. What this protocol cannot establish

- **It cannot prove the panel ignores a byte.** "No observable effect" is a statement about the
  instruments on the day: period, frame shape, waste rate. A mode that changes something nobody
  measured is invisible.
- **It cannot distinguish a rejected value from a lost write.** Both produce silence. Stage 2 is the
  only instrument that separates them.
- **It cannot undo the record change.** Every accepted value leaves the panel on a RAM record until
  the next power cycle, and the last probe of a session is the state the device will be in for the
  next session's baseline unless the operator replugs deliberately.
- **It does not make the command safe.** It makes the *sequence* safe: bounded exposure per value, a
  defined recovery, and a stopping rule that fires before the failure mode becomes unknown.

## What this does not grant

This document is a protocol, not a permission and not an execution. No vendor request was issued, no
value of `M` was sent, no flash was written, no USB traffic was generated. Running any stage of the
probe is a device write under R4 and needs an active decision granting `device-write`; Stage 2
additionally needs a flash plan, a recovery image and a `hardware-mod`-free path to the bootloader.
The protocol's own worst case is a tablet that enumerates and streams nothing until it is unplugged,
and that case is documented rather than trusted. Results are evidence; work runs from an accepted
plan, never from a result.
