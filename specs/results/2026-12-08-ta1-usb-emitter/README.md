---
id: XPD-RES-2026-12-08-ta1-usb-emitter
kind: research
title: "USB report emitter: SOF is already masked and dispatched, so the one-report-per-frame gate is replaced by a cached 4/2/1 divider clocked on the host's own 1 ms frame"
scope: [firmware, report-rate, usb, emitter, patch]
lifecycle: active
reviewed: 2026-12-08
date: 2026-12-08
baseline: XA-f6e8eb565043
evidence:
  - "static: artifacts/blobs/deco-mw/ic902-main-f6e8eb565043.bin @0x0800635C — `sub_800635C` writes GINTMSK = 0x80000800, then ORs 0x003C3818 and stores again (0x08006370..0x0800637A); bit 3 (SOFM, 0x8) is in that mask"
  - "static: artifacts/blobs/deco-mw/ic902-main-f6e8eb565043.bin @0x080054FE — the IRQ67 handler tests SOF with `LSLS R1,R5,#0x1C` / `BPL`, calls the registered callback at stack[+0xC] and clears the bit with `MOVS R1,#8 ; STR R1,[R0,#0x14]` at 0x0800550E"
  - "static: artifacts/blobs/deco-mw/ic902-main-f6e8eb565043.bin @0x08006B70 — `sub_8006B70` returns 1 (skip) when both rings at 0x20000038 and 0x20000024 read empty through `sub_8008824` (0x08008824); that is the one-report-per-frame gate"
  - "static: artifacts/blobs/deco-mw/ic902-main-f6e8eb565043.bin @0x08009F8C — class slot +0x1C, the only call to `sub_8006B40` in the image (0x08009FA0), busy byte 0x20000588 (literal at 0x08009FAC)"
  - "static: artifacts/blobs/deco-mw/ic902-main-f6e8eb565043.bin @0x08006B40 — both ring pops target 0x200015D4 (literal at 0x08006BC4), then `sub_800A140(0x200015D4, 0xD)` transmits"
  - "static: artifacts/blobs/deco-mw/ic902-main-f6e8eb565043.bin @0x08009E3C — `TBB` at 0x08009E4E, table 05 0A 1F 1F 1F 05 08 05 00 at 0x08009E52: data[0]=2 selects EP 0x83 with length 12"
  - "device: artifacts/captures/p1-20261206T020502Z-usbpcap-winA.pcap — 2,534 EP 0x83 reports in 12.010 s = 210.91 Hz, gap p50 4.991 ms, 488 distinct payloads, 80.74 % duplicates, longest identical run 283"
  - "device: artifacts/captures/p1-20261206T020502Z-usbpcap-win{A,B,C,D}.pcap — 9,677 reports; byte 0 = 0x02 on every one; byte 1 = 0xA0 (6,848), 0xA1 (2,828), 0xC0 (1); bytes 10-11 = 0x00 on every one"
  - "static: scripts/patches/emitter/sof.s, scripts/patches/emitter/emitter.s assembled with Keystone 0.9.2 and disassembled instruction by instruction with Capstone 5.0.7 by scripts/patches/emitter/assemble.py"
  - "offline: artifacts/builds/emitter-14469b923df1.bin — `bun run scripts/build/build.ts emitter` verification ok, 413 changed bytes, all declared; `py scripts/verify/capstone_verify.py` 144 checks, 0 failed"
---

# The emitter — XHW-01 (`IT850B`), AT32F415

Grades: **FACT** (read at a named address or measured from a capture on this disk), **INFERENCE**,
**NOT MEASURED**. No tablet was touched and nothing was flashed. `artifacts/blobs/` and
`artifacts/stock/` were read only.

## 0. The verdict in one table

| Question | Answer |
| --- | --- |
| Is SOF available? | **Yes, and stock already enables it.** `sub_800635C` programs `GINTMSK = 0x803C3818`; bit 3 is SOFM. The handler at 0x080054FE tests it, calls the registered callback and clears it. FACT. |
| Is the cadence clocked on the host or on a local timer? | **On the host.** Every USB SOF interrupt is one 1 ms frame. The divider counts frames, so the drift term is zero by construction rather than compensated. |
| Where is the selector? | **`0x200046E0`, one byte.** 0 native | 1 250 Hz | 2 500 Hz | 3 1000 Hz. |
| What happens when the sample goes stale? | After **64 ticks (64 ms)** the cached report is re-emitted with **byte 1 bit 0 cleared** — the hover/release class — instead of a frozen contact frame. |
| Are the report bytes still stock's? | **Yes, byte for byte.** The rings are popped into `0x200015D4` in stock's order and sent through stock's `sub_800A140`; nothing rewrites bytes 0..11 except the one bit in the stale path. |
| Does it build and verify? | `emitter-14469b923df1.bin`, sha256 `14469b923df1e87d7a1fd94dd8149d1df7769b7af46d24e20ba871e03b6e29fb`, build verification ok, 413 changed bytes all declared, Capstone verifier 144/144. |
| Was it run on hardware? | **No.** Below the `device-run` rung. Nothing in this dossier is a measurement of the emitter. |

## 1. The SOF finding, and why the hook sits where it does

The brief asked whether the OTG global interrupt is enabled and whether SOF is signalled. It is, and it
is signalled, and no configuration write is needed to make it so.

`sub_800635C` is the OTG init. It clears `GINTMSK` (`STR R1,[R0,#0x18]` with R1 = 0 at 0x08006364),
clears `GINTSTS` (`STR 0xBFFFFFFF,[R0,#0x14]` at 0x0800636A and 0x0800636E), then stores
`0x80000800` to `GINTMSK` at 0x08006374 and stores `0x80000800 | 0x003C3818 = 0x803C3818` at
0x0800637A. Decomposed, that mask is:

| Bit | Mask | Source |
| --- | --- | --- |
| 3 | `0x00000008` | **SOFM — start-of-frame** |
| 4 | `0x00000010` | RXFLVL |
| 11, 12, 13 | `0x00003800` | USBSUSP, USBRST, ENUMDNE |
| 18, 19, 20, 21 | `0x003C0000` | IEPINT, OEPINT, ISOIXFR, IPXFR |
| 31 | `0x80000000` | WKUPINT |

`sub_80052A4` dispatches on `GINTSTS & GINTMSK`, so SOF is dispatched. At 0x080054FE the handler does
`LSLS R1,R5,#0x1C ; BPL loc_8005514` — bit 3, the SOF arm — then loads the app's SOF callback from
`[0x20000234]+0xC`, calls it with the OTG object, and writes `8` to `GINTSTS` to clear the bit
(0x0800550E `MOVS R1,#8`; 0x08005510 `STR R1,[R0,#0x14]`). **The 1 ms host frame was already an
interrupt in stock firmware and nothing was using it as a clock.**

`GINTSTS` is sticky until written, and it is written once per frame by the handler itself, so reading
bit 3 at interrupt entry counts **exactly one tick per frame**: the first interrupt of a frame sees the
bit set, every later interrupt of the same frame sees it clear. That is the whole clock.

The hook is the IRQ67 body's own branch. The vector at `0x08003800 + 83*4` is `0x080050E9`, whose body is

```
080050E8  0148        ldr  r0, [pc, #4]        ; literal at 0x080050F0 = 0x20000628
080050EA  00f0dbb8    b.w  sub_80052A4         ; <- becomes  BL sof_tick  (0af089fa)
```

`sof_tick` runs with `r0` = the OTG object, does its work and returns by branching to `0x080052A4`, so
the entire handler — SOF test, callback, clear — stays stock bytes. The core base is read the way the
driver reads it, `[[0x20000628]+0xC]`, with `GINTSTS` at `+0x14` (the same two loads `sub_8006414`
makes at 0x08006414); no address is hard-coded that the driver could have moved.

An earlier draft hooked the SOF arm at 0x08005502 and called the registered callback through a register.
That was dropped for two reasons: an indirect call cannot be checked by the verifier, and it put the
cave's work between the SOF test and the handler's own clear. The entry hook does neither.

## 2. The selector and the state block

One page, above the initial stack pointer (`SP = 0x200046C0`, and 0x200046C0..0x20007FFF is free), clear
of the counters at `0x20007FF0`:

| Address | Field | Width | Meaning |
| --- | --- | --- | --- |
| `0x200046E0` | **mode** | u8 | **the selector**: 0 native, 1 250 Hz, 2 500 Hz, 3 1000 Hz |
| `0x200046E2` | sofTick | u16 | frames since boot, wraps at 65.5 s |
| `0x200046E4` | lastEmit | u16 | sofTick at the last queued frame |
| `0x200046E6` | cacheValid | u8 | 1 once a report has been captured |
| `0x200046E8` | cacheTick | u16 | sofTick the cache was refreshed on |
| `0x200046EC..0x200046F7` | cache | 12 B | the last complete report, verbatim |
| `0x200046FC` | magic | u32 | `0x31504458`, "XPD1" |

The block sits above the initial SP, so it is outside `.bss` and a cold boot leaves it whatever the
SRAM held. `sof_tick` therefore checks the magic on every entry and, on a mismatch, zeroes
`+0x00..+0x1B` and writes the magic. **The selector reads 0 after every boot**; a mode is set by
writing the byte while the device is running, which is what a debugger or a vendor command would do.
A stray value above 3 is clamped to 3 and written back.

Mode 0 is not an approximation of stock. It calls `sub_8006B40` itself, returns its return value, and
the only added work is copying the report into the cache so a later mode change starts warm. Timing,
gating and bytes are stock's.

## 3. The divider, the cache and the cadence

`emitter` replaces the single `BL sub_8006B40` at `0x08009FA0` — the only call to the gate in the
image (checked across the full listing). It is reached only when `byte_20000588` is 0, i.e. with no
transfer in flight, and its return value is what `sub_8009F8C` stores back into that byte.

| mode | period `1 << (3-mode)` | queue on | nominal rate |
| ---: | ---: | --- | ---: |
| 0 | — | `sub_8006B40`, stock gate | panel rate, 210.91 Hz measured |
| 1 | 4 | every 4th SOF | 250 Hz |
| 2 | 2 | every 2nd SOF | 500 Hz |
| 3 | 1 | every SOF | 1000 Hz |

The sequence in modes 1..3, in the order the cave executes it:

1. `refresh` — stock's two ring pops, ring A (`0x20000038`) then ring B (`0x20000024`), both into
   `0x200015D4` through `sub_8008784`, exactly as `sub_8006B40` does. A pop that lands copies 12 bytes
   into the cache and stamps `cacheTick = sofTick`.
2. Cadence — `sofTick - lastEmit` against the period. Below it, return 0 and leave the endpoint
   unarmed: the host's IN token for that frame is NAKed and the frame carries nothing. That NAK **is**
   the divider; it is why the skip path must not queue anything.
3. Freshness — `sofTick - cacheTick` against 64. Within the bound, the cached report is copied back to
   `0x200015D4` and sent.
4. Stale — beyond the bound, the cached report is sent with `byte[1] &= ~1`.
5. `sub_800A140(0x200015D4, 0xD)` — stock transmit: staging copy to `0x20001524`, EP 0x83, length 12,
   FIFO. The report is queued exactly as stock queues it.

Both counts are 16-bit and wrap; the differences are taken before the compare, so a wrap is invisible.

**The arming pulse.** The ring-empty gate suppressed the send; the endpoint then went unarmed and the
host's INs were NAKed in silence. A divider that skips frames puts the endpoint in that same state
deliberately, so something has to arm it again. That is `sof_tick`'s second job: on a SOF, when the mode
is not 0 and `byte_20000588` is 0, it calls `sub_8009F8C` with the OTG object. The class slot's own
state check (`[dev+0x112] == 3`) and its busy byte guard the call, and it runs after the handler has
already processed endpoint interrupts for this frame only in the sense that it runs *before* them on
the same entry — the pulse is the first thing that can arm a frame, and a completion pending in the
same entry sees a set busy byte and leaves it alone.

**Cost.** Mode 0 adds one SOF read, one magic compare and no arming. Modes 1..3 add two ring probes per
frame plus, on an emit tick, one 12-byte copy, one 12-byte copy back and the stock transmit path. The
measured stock report build is 642 cycles (C3); a pulse is well inside a 72 MHz slot of 1 ms, but this
is arithmetic, not a measurement.

## 4. Stale data — what happens when the panel stops

A repeated in-range frame is a pen that appears pressed at a fixed point. That is the defect the bound
exists to prevent, and 64 ms is 13 missed panel frames at the measured 4.739 ms interval — long enough
that no live panel reaches it, short enough that a dead link is visible in a human blink.

The stale frame is the cached report with **byte 1 bit 0 cleared**, and nothing else changed. That bit
is contact, from the capture: byte 1 is `0xA0` on 6,848 reports and `0xA1` on 2,828, and every `0xA1`
sample carries a non-zero pressure field while every `0xA0` sample carries 0 (`0x2000 & 0x1FFF = 0`).
Clearing it turns a pressed sample into the hover class the panel itself sends 6,848 times per capture
set. Position is not invented, pressure is not invented, no byte is written that the panel did not
send in some frame.

**This is a deviation from the brief and it is named deliberately.** The brief asked for the stock
`0xC0`/`0xF2` out-of-range codes. `0xF2` never appears in 9,677 captured reports, and `0xC0` appears
once — `02 c0 76 52 81 11 00 20 00 00 00 00`, with a real-looking position in it — so there is no
evidence of the byte pattern stock would synthesise for "out of range", and the firmware path that
produces it (the 0x80 default arm at 0x08009A50, kind 0xC0, R1 = 1) feeds a report builder whose output
for that state was not traced. Emitting a frame shape backed by one sample would be inventing a report
and calling it stock's. The contact-bit release is the strongest statement the evidence supports.

One more consequence worth stating: with no cached sample at all, the emitter sends **nothing**. A
zeroed 12-byte frame has byte 0 = `0x00`, which `sub_8009E3C` rejects before it reaches the endpoint, so
the invalid state is refused twice over rather than shipped.

## 5. What was built, and what was checked

Cave A, `sof_tick`, free flash `0x0800F600`, **110 bytes**.
Cave B, `emitter`, free flash `0x0800F700`, **300 bytes** (ends 0x0800F82C; the counters caves at
0x0800F400/0x0800F460 and headervalidate at 0x0800F4A0 are untouched, and `SCATTER_DATA` is not
entered by a single byte).

| Op | Address | Bytes | Stock -> build |
| --- | --- | --- | --- |
| SOF hook | `0x080050EA` | `0af089fa` | `00f0dbb8` (`B.W sub_80052A4`) -> `BL 0x0800F600` |
| cave A | `0x0800F600` | 110 | blank -> `sof_tick` |
| cave B | `0x0800F700` | 300 | blank -> `emitter` |
| gate hook | `0x08009FA0` | `05f0aefb` | `fcf7cefd` (`BL sub_8006B40`) -> `BL 0x0800F700` |

413 changed bytes, every one declared by the patch, all inside `0x08003800..0x0800AB07` or the free-flash
cave. Output:

```
artifacts/builds/emitter-14469b923df1.bin
sha256  14469b923df1e87d7a1fd94dd8149d1df7769b7af46d24e20ba871e03b6e29fb
size    131072   crc16/ccitt-false 0xa0d2
```

Verification, in the order it was run:

- `bun run scripts/build/build.ts emitter` — size ok, vector table `SP=0x200046c0 reset=0x08003985`,
  bootloader identical, settings identical, **413 changed bytes all accounted for**, every write in a
  writable region, stock identity `f6e8eb565043…`. `verification ok`.
- `py scripts/verify/capstone_verify.py artifacts/builds/emitter-14469b923df1.bin
  artifacts/blobs/deco-mw/ic902-main-f6e8eb565043.bin` — **144 checks, 0 failed.** Every branch in both
  caves lands on a decoded instruction at a halfword-aligned address, inside the image, and (for
  free-flash targets) on bytes this build wrote.
- `py scripts/patches/emitter/assemble.py` — Keystone assembled 110 + 300 bytes; Capstone decoded every
  byte as an instruction (no undecoded filler, no literal pool); every branch leaves a cave only to
  `sub_800A140`, `sub_8006B40`, `sub_8008784`, `sub_8009F8C` or `sub_80052A4`. `--check` re-assembles
  and fails on drift between `emitterBytes.ts` and the `.s` sources.
- `py scripts/verify/capstone_verify.py --self-test …` — **one check cannot fail**
  (`literal at 0x0800f43c holds an address`, whose corrupted-copy region check is also the only failure
  it observes). This is pre-existing: the identity build and the headervalidate build report the same
  single miss, so it is an instrument quirk, not a property of this build. Recorded rather than fixed:
  the verifier is a shared instrument and this dossier does not own it.

No cave byte was hand-encoded. `scripts/patches/emitter/*.s` are the sources;
`scripts/patches/emitter/emitterBytes.ts` is generated from them and is not edited by hand.

## 6. What is not measured, and what would settle it

- **The host's poll rate is an INFERENCE, not a measurement.** EP 0x83 declares `bInterval = 1` on a
  full-speed device, so the host asks once per 1 ms frame, and `XQ-04` records the same reading from the
  descriptor. The captures record completed transfers only (2,534 completions in 12.010 s), which cannot
  distinguish "the host asked and was NAKed" from "the host did not ask". A 1 kHz emitter therefore
  predicts 1,000 completed INs per second **if** the poll assumption holds, and that prediction has not
  been observed.
- **No timing was measured.** The pulse cost, the ISR load at 1 kHz and the effect on the USART2 RX
  interrupt are arithmetic, not instruments.
- **The stale path has never fired on hardware.** Its trigger — the panel going quiet for 64 ms while a
  contact frame is cached — is a failure mode, and firing it needs either a cable pull or a dead panel.
- **What would move this up the ladder:** flash the build (a `device-write`, gated), then capture
  EP 0x83 with the selector at 1, 2 and 3 and count completions per second against the SOF count read
  from the same run. `device-run` needs the completion rate and the report bytes to match the prediction;
  nothing less does.

## 7. Files

1. `scripts/patches/emitter/sof.s` — cave A: magic guard, SOF tick, arming pulse, tail branch into the handler.
2. `scripts/patches/emitter/emitter.s` — cave B: mode dispatch, ring refresh, divider, stale bound, transmit.
3. `scripts/patches/emitter/assemble.py` — Keystone assembly, Capstone branch verification, `emitterBytes.ts` generation and `--check`.
4. `scripts/patches/emitter/emitterBytes.ts` — GENERATED cave bytes; do not edit.
5. `scripts/patches/emitter/emitter.ts` — the patch: four ops, two hooks, two caves; registered as `emitter` in `scripts/build/patches.ts`.

## What this does not grant

This is evidence. It grants no device write, no flash, no DFU entry and no release: building the image is
not permission to put it on a tablet. The emitter is verified as bytes — assembled, disassembled, branched,
hashed — and nothing here is a measurement of the running device. Implementation on hardware runs from an
accepted plan and a `device-write` decision, never from a result dossier.
