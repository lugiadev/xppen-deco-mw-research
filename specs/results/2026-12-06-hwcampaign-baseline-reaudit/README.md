---
id: XPD-RES-2026-12-06-hwcampaign-baseline-reaudit
kind: research
title: "Baseline capture re-audit — change-gating is refuted by measurement, and the 19200 rate is a shared clock the firmware cannot move"
scope: [report-rate, usb, transport]
lifecycle: active
reviewed: 2026-12-06
date: 2026-12-06
baseline: XA-f6e8eb565043
evidence:
  - "device: artifacts/manifests/XA-0f845c07784c-p1-a.md"
  - "device: artifacts/manifests/XA-3e8862e5299b-p1-b.md"
  - "device: artifacts/captures/p1-20261206T020502Z-usbpcap-winA.pcap"
  - "static: specs/results/2026-12-06-campaign-synthesis/README.md"
---

Grades: **verified** (measured from the capture files or read from disassembly), **inference**,
**unknown**.

Three corrections, all of them mine, and one of them changes the campaign's conclusion.

---

## 0. The P1 captures were never missing

The synthesis and four earlier passes reasoned about the ~211 Hz figure while treating the underlying
captures as unavailable. They are not. `XA-0f845c07784c` carries `blob:
artifacts/captures/p1-20261206T020502Z-usbpcap-winA.pcap`, `absent: false`, and four windows (A–D) sit on
disk at 248 KB each, with a working parser at `scripts/bench/parseUsbpcap.ts`.

The only genuinely absent capture in this project was the *descriptor* capture `XA-376a67bc9faf`. That one
absence was generalised to the timing captures without checking. **Reading the wrong file was avoidable,
and the measurements below should have been the first thing done, not the last.**

---

## 1. Change-gating is refuted — the device re-sends identical reports freely

Measured across all four windows:

| Window | Pen packets | Duration | Report Hz | **Distinct Hz** | **Duplicates** | Jitter p50 / p99 | Longest identical run |
|---|---:|---:|---:|---:|---:|---|---:|
| A | 2534 | 12.01 s | 210.91 | **43.55** | **79.3 %** | 4.99 / 6.01 ms | **283** |
| B | 2531 | 12.00 s | 210.81 | 205.48 | 2.5 % | 4.99 / 6.02 ms | 16 |
| C | 2185 | 11.99 s | 182.01 | 181.59 | 0.2 % | 5.00 / 20.00 ms | 2 |
| D | 2427 | 12.00 s | 202.25 | 137.64 | 31.9 % | 4.99 / 10.01 ms | 206 |

**Window A: 79.3 % of reports are byte-for-byte identical to their predecessor, with a single run of 283
consecutive identical reports — 1.34 seconds of it.**

The synthesis claimed "the device does not re-send identical reports" and drew from that the conclusion
that 211 Hz is a rate of genuinely distinct data. Both halves are wrong. The device re-sends freely, and
therefore **211 Hz is the emission rate, not a distinct-data rate.**

### Where the reading went wrong

`sub_8008824` was described as a content comparison returning 1 on "equal". It is:

```
08008824  LDRD.W R1,R0,[R0,#(dword_200003D0 - 0x200003CC)]   ; R1=[+4], R0=[+8]
08008828  SUBS   R0,R1,R0
0800882a  CLZ.W  R0,R0
0800882e  LSRS   R0,R0,#5                                     ; 1 if the two dwords are equal
```

Two adjacent dwords — a **head index and a tail index of a receive ring**. `sub_8006B70` returns 1 when
both rings are *empty*, and `sub_8006B40` skips only in that case. The gate is "nothing pending", not
"content unchanged". Passing it re-sends whatever is in the buffer, identical or not.

**The claim is withdrawn. The synthesis's §5 is wrong and this record supersedes it.**

---

## 2. What the captures do establish — and it is useful

**Inter-report gaps are quantised by USB frames and are essentially identical in all four windows:**

| Window | 4 ms | 5 ms | 6 ms | 3 ms | mean gap |
|---|---:|---:|---:|---:|---:|
| A | 1074 | 888 | 500 | 63 | 4.77 ms |
| B | 1075 | 890 | 498 | 58 | 4.77 ms |
| C | 875 | 704 | 388 | 29 | 4.90 ms |
| D | 995 | 796 | 472 | 83 | 4.79 ms |

A trimodal 4/5/6 ms distribution around a **4.77 ms** mean is exactly a 4.69 ms period sampled by a 1 ms
USB frame clock. `4.77 ms × 19200 = 91.6 bit-times` against 90 for a nine-byte frame.

**The emission period barely moves between windows even though the distinct-data rate varies by 4.7×**
(43.55 to 205.48 Hz). The device emits at its own fixed cadence and simply repeats itself when the pen
produces nothing new. That is a *fixed-rate stream*, and it is consistent with the digitiser streaming
continuously rather than with any change-triggered behaviour.

**Also captured:** the pen reports arrive on **endpoint `0x83`** (decimal 131) in every window — i.e.
`MI_02`, the 12-byte vendor interface — matching the parser's `mi02-12b` mode and the opened endpoint
sizes. One loose end from the earlier passes is closed.

---

## 3. The conclusion that changes: 19200 is a shared clock

The synthesis framed the ceiling as "the 19200 wire **or** the digitiser", and proposed a baud-change
experiment to separate them. On reflection that framing is wrong, and the owner's correction points at
why.

**A 3-wire UART with no flow control requires both ends to run at the same rate.** The MCU's rate is
programmable. The digitiser's is not — there is no command in the entire protocol that sets it, and the
digitiser is never asked for anything. Therefore:

> The MCU configures 19200 **to match the digitiser**. The digitiser is the clock master. The firmware
> cannot move it, and raising only the MCU's divisor would destroy the link rather than speed it up.

Under that reading **"the wire" and "the digitiser" are not two hypotheses — they are one constraint
viewed from two sides**: the digitiser's own serial output rate. The dichotomy that the last three passes
argued about dissolves.

This is an inference, not a measurement. It rests on two verified facts — no flow control, and no rate
command — plus one reasonable assumption, that a peer on a plain UART is not auto-bauding. It could be
wrong if the digitiser auto-detects baud or if there is an unknown mode command.

### What that does to the proposed experiments

| Experiment | Previous assessment | Corrected |
|---|---|---|
| Passive TX capture with MCU silent | "would discriminate" | **does not discriminate.** A source-paced digitiser and one whose transmitter is serialisation-limited produce identical clean streams at the line rate. The owner is right. |
| Gap distribution / jitter analysis | — | **does not discriminate.** It is quantised by the USB frame clock, which destroys any sub-millisecond structure that could tell the two apart. |
| Baud-change experiment | "~50 % it helps" | **probably breaks the link.** If 19200 is matched to a fixed peer, raising the MCU divisor desynchronises the UART entirely. Its value is now diagnostic rather than optimising: if raising the MCU baud yields garbage, the rate is the digitiser's. |
| A mode/rate command | believed to be absent | **still the only real lever**, and still believed absent from the protocol. |

**Only a change that the digitiser itself honours can raise the rate.** That requires knowing what the
digitiser accepts — which is exactly what the hardware-identification and protocol-lineage research is
for, and it is the live front of this campaign.

---

## 4. Revised model

| Quantity | Value | Grade |
|---|---|---|
| Emission rate | ~211 Hz (182–211 across windows) | V |
| Emission period | 4.77 ms mean, USB-frame quantised | V |
| Byte-time budget at 19200 | 91.6 bits vs 90 for a 9-byte frame | V |
| Distinct-data rate | 43.55 – 205.48 Hz, motion-dependent | V |
| True independent sample rate | **≤ emission rate, unknown** | U |
| Change-gating | **does not exist** | V |
| Flow control | none, either channel | V |
| Rate command to digitiser | none in the protocol | V |
| Digitiser's native output rate | **unknown — the whole question** | U |

**The honest summary:** the device emits a fixed-rate stream at 211 Hz that repeats itself when the pen
is idle, and stops repeating when it moves. About 4.7 ms of data goes out per report, which is 1.1 % more
than a nine-byte frame takes on the wire. Whether the digitiser *could* emit faster is not observable from
anything on this disk, and — given that the MCU cannot command it and cannot pace it — is not
changeable by any firmware modification that has been identified.

---

## What this does not grant

No device operation, no firmware write, no protection change, no hardware modification. The P1 captures
were read as files; no USB traffic was generated. The stock archive is unmodified and
`bun run scripts/acq/verifyStock.ts` reports `archive intact — 0 findings`.
