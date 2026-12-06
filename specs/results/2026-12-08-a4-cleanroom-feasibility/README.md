---
id: XPD-RES-2026-12-08-a4-cleanroom-feasibility
kind: research
title: "Clean-room application firmware for the IT850B: functional inventory, minimum viable replacement, vendor-command dependencies, and what full reconstruction buys over the stock design"
scope: [firmware, usb, usart2, hid, reconstruction, boot-state]
lifecycle: active
reviewed: 2026-12-08
date: 2026-12-08
baseline: XA-f6e8eb565043
evidence:
  - "static: .scratch/fw/work/dump2.bin — 131072 bytes, AT32F415, file offset = address − 0x08000000"
  - "static: .scratch/fw/work/data0x20000000.bin — 1160 bytes, decompressed from 0x0800A830 by scripts/fw/scatterLoad.ts; byte-exact against the bootloader's decoder (W6)"
  - "static: .scratch/fw/work/listing.txt — IDA 9.1, ARM Thumb, base 0x08000000; 660 recovered extents, 450 with bodies"
  - "static: specs/results/2026-12-06-app-static-architecture{,-2,-3,-4,-5,-6}/README.md"
  - "static: specs/results/2026-12-06-p9-protocol-complete/README.md"
  - "static: specs/results/2026-12-06-p18-mode-channel/README.md"
  - "static: specs/results/2026-12-06-hwcampaign-w6-bootloader/README.md"
  - "static: specs/results/2026-12-06-hwcampaign-control/contradiction-ledger.md#CL-17"
---

Grades: **FACT** (read from the bytes, address cited), **INFERENCE** (a reading of those bytes a second
decoding could overturn), **NOT MEASURED**. Nothing below was produced with the tablet connected.

---

## 0. What this covers, and five corrections to the record

Scope is the application firmware as a standalone embedded system: `0x08003800..0x0800AB07`, 29 447 bytes,
92-word vector table at `0x08003800`, initial SP `0x200046C0`. Host software is out of scope. Five things
had to be corrected before the inventory could be written; each is stated at the place the earlier record
got it wrong, and every one is a by-product of the scatter-load decompressor (`scripts/fw/scatterLoad.ts`)
landing after those passes were written.

**C1 — `bInterval` is recoverable, and it is 1.** Pass 6 concluded it was unrecoverable because the
descriptor is assembled in RAM. It is assembled *from* the `.data` block, and `.data` is compressed, not
absent. Decompressed, `0x20000070` holds the full 91-byte configuration descriptor: `bInterval = 1` on
`0x81`, `0x82`, `0x83`; `bInterval = 20` on `0x03` OUT. **FACT.**

**C2 — USART2 is at 115200 at boot and 19200 only after a host open.** The `.data` block carries
`115200` for both channel configs (`0x20000000`, `0x20000010`). `sub_80067A4` opens **both** ports at
boot (`sub_8007000(2)` at `0x080067D0`, `sub_8007000(1)` at `0x08006806`). Only `sub_8007604` — the
host-driven panel open — rewrites channel 1 to `0x4B00` (`MOV.W R1,#0x4B00` at `0x08007614`) before
restarting the port. Pass 5's 19200, and its 98.9 % line-utilisation figure, describe the *post-open*
state; the boot state is 115200. **FACT.**

**C3 — the report layout is host-selected, not fixed.** `cfg[0] = byte_20000288`, written by vendor
request `0xB0`, is read by `sub_8007534` (default 2) and branched on three ways in `sub_80069A8`:
`1` → report ID 9, `2` → report ID 7, `4` → report ID 2, anything else → no report at all. p18 recorded
`cfg[0]` as "stored, normalised once, otherwise inert"; it is the report-mode selector. **FACT.**

**C4 — the report builder runs in interrupt context and there is no queue.** `sub_80069A8` has one
caller, `0x08009B5E`, inside parser `sub_800990C`, which is reached from the USART2 RX interrupt. Decode,
transform, report build and USB FIFO push all happen in that ISR. Pass 6's "the caller of `sub_8009F8C`
is still unidentified" is answered by the descriptor table itself: slot `+0x1c` of the driver object at
`0x200001C0` holds `0x08009F8C`, and the object is populated from `.data`. **FACT.**

**C5 — the boot-state store is 2 KiB, not 1 KiB.** `sub_8007768` walks `0x0801C000..0x0801C3FF`, then
compacts into a second page at `0x0801C400..0x0801C7FF`. Sixty-four 32-byte records, two pages, not
32 × 32. Record: `[0]` key, `[1..29]` data, `[30] = 0xFF` valid marker, `[31]` = 8-bit sum of bytes 0..30
(`sub_800726C`). **FACT.**

---

## 1. Functional inventory

Every function the application performs that a replacement must also perform. "Contract" is what the
outside world observes; "implementation" is whether the stock code is understood well enough to rebuild
its behaviour rather than merely its effect.

| # | Function | Contract | Implementation | Missing before a rebuild |
|---|---|---|---|---|
| 1 | Boot, clock, C runtime | vector table, SP, jump into `main` | **FACT**: `SystemInit` sets HSE 12 MHz → PLL ×6 → 72 MHz, APB1 /2 → 36 MHz, ACR `0x12`, `VTOR = 0x08000000`; scatter-load: 721 B → 1160 B at `0x20000000`, then 0x4238 zero-fill at `0x20000488` | nothing |
| 2 | USB device core (OTG FS) | enumeration, EP0 control, reset, address, config, suspend/resume | **FACT** at register level: `0x50000000` core, `0x50000800` device block, `0x50000900 + 0x20n` IN EPs, `0x50000B00 + 0x20n` OUT EPs, `0x50001000 + 0x1000n` FIFOs; 21 wired IRQs; device state byte at object `+0x112` | the suspend/resume *policy* (state transitions are visible in `sub_8005BEC`/`sub_8005FA0`; the 100 ms timer's `sub_8007550` poll is the only slow path) — INFERENCE, not traced end to end |
| 3 | Descriptors and strings | exact 18 B device descriptor, 91 B config, 3 HID descriptors, 5 string descriptors | **FACT**: device `12 01 00 02 00 00 00 40 BD 28 36 09 00 00 01 02 03 01` at `0x2000023A`; config at `0x20000070`; strings at `0x200000CC..0x200001C0` | none |
| 4 | HID report descriptors | 177 B (MI_00), 113 B (MI_01), 36 B (MI_02) | **FACT**: at `0x200002AA`, `0x2000035B`, `0x2000004C`; decoded in §2 | none |
| 5 | Report assembly, 3 layouts | 8 B (ID 9), 10 B (ID 7), 12 B (ID 2) | **FACT**: `sub_80069A8` selects on `cfg[0]`; integer ×20/11 transform for ID 2; float path `sub_800A1B8` for ID 9 | none |
| 6 | Digitizer UART RX | 10-byte frames, no checksum, flush-per-frame | **FACT**: ISR `0x08004EC4` → ring `0x200010C0` (256 B, capped at 0xFE) → `sub_800990C`; 58-case `TBB` stride 2; field bit-ops in p9 §3 re-read and confirmed | none |
| 7 | Panel session / handshake | 13-byte frames, `state`/`hs_step`/`phase`/`done`, `M` echo | **FACT**: `0x200004F0[0..7]`, transitions at `0x08009930..0x08009994`; no timeout anywhere | what the panel *does* with it — NOT MEASURED |
| 8 | Panel open sequence | close, 19200, reopen, PA1 toggle, 100 ms, 1000 ms, 31-byte blob | **FACT**: `sub_8007604`; blob at `0x0800A728`, sent by `sub_80075E4` | blob semantics — NOT MEASURED |
| 9 | Mode byte `M` | `0xB2 02 MM` sets it, `0xCC` clears it | **FACT**: `sub_8008B68`, two call sites | what `M` means to the panel — NOT MEASURED |
| 10 | Vendor command surface | `0xB0..0xB9`, `0xB2`, `0xCC`, `0xF2`, `0xFE` on EP `0x03` | **FACT**: `sub_800A29C`, table in §3 | none |
| 11 | 32-byte raw pass-through | host → USART2, only while `M != 0` | **FACT**: `0x0800A2C8` → event `0x400` → `sub_8008B0C` → `sub_80071A8(1, buf, 0x20)` | whether the panel accepts it — NOT MEASURED |
| 12 | Button / shortcut keys | 11 slots × 8 B debounce records, 10 ms; report ID 6 at 100 ms | **INFERENCE**: scan structure (`sub_80095B0`: press/release counters 0xC8/0x2BC, states 1..5) is clear; the key→usage map is not | which GPIO maps to which HID usage — needs the pin table or a device run |
| 13 | Settings store | two 1 KiB pages, 32-byte records, checksum, compaction, app-side flash driver | **FACT** for format and checksum; **INFERENCE** for the compaction policy | whether the store ever holds per-unit calibration — the three records read at boot (`sub_80072E0`, `sub_8007314`, `sub_8007724`) are version/serial-shaped, not calibration-shaped |
| 14 | Identity string from panel | `0xA0` frame supplies 3 bytes → 6 hex digits in the USB serial | **FACT**: `0x080099A6..0x080099D2` → `0x20000170`, string `_20250725(xxxxxx)` | none, but it is a dependency: without a panel, the serial string is `xxxxxx` |
| 15 | USART3 command channel | `0x55 0x56` framed, 20 cases, descriptor getter | **FACT** structurally (`sub_8009BC4`, `sub_8009FB0`); it is live at 115200 from boot | whether anything ever speaks it — no caller is reachable from USB |

**Count: 15 functions.** Ten are understood well enough to reimplement against their contract (1–6, 8–11,
14). Three need more RE (7, 12, 13). Two are unknown in the only sense that matters (what the panel does
with 8, 9, 11 — recorded as NOT MEASURED, not as gaps in the code).

---

## 2. What the host actually sees

The three HID interfaces, decoded from the `.data` block. This is the whole interface contract; a
replacement that reproduces these bytes and the report layouts below is indistinguishable to a generic
HID stack.

| Interface | EP | Size | `bInterval` | Report ID | Layout |
|---|---|---|---|---|---|
| MI_00, `UP=0x0001` | `0x81` IN | 8 | 1 ms | 9 / 1 / 6 | ID 9: 3 buttons + 5 pad, X/Y 16-bit, pressure (`0x0D:0x30`) 16-bit. ID 1: 5 buttons + 3 pad, X/Y 16-bit signed, wheel, pan. ID 6: 8 modifier bits + 6 keycodes |
| MI_01, `UP=0x000D` | `0x82` IN | 10 | 1 ms | 7 | 4 status bits + 1 + 1 + 2 pad, X 16-bit (`0x1F40`/`0x0D55` physical), Y 16-bit, pressure 16-bit logical max `0x1FFF`, tilt X and Y 8-bit signed |
| MI_02, `UP=0xFF0A` | `0x83` IN | 12 | 1 ms | 2 | 11-byte input (usage `0x02`), 32-byte output (usage `0x03`) on `0x03` OUT (64 B, `bInterval` 20) |

On the wire the vendor report is `[0]=2, [1]=type, [2-3]=X, [4-5]=Y, [6-7]=pressure, [8-9]=tilt,
[10-11]=0`, matching the P1 captures. `type` in mode 4 is remapped from the parser's kind:
`0x60→0xA8`, `0x61/0xE1→0xA9`, `0xE0→0xA8`, everything else passed through (`0x08006A0C`-`0x08006A4E`).
X and Y are multiplied by `0x9EC0/0x5750` and `0x6338/0x3692` — both exactly 20/11 — so the panel's
22352 × 13970 field is stretched to 40640 × 25400. Pressure is the panel's 13-bit value plus the
`0x2000` bias, unmodified. Tilt is `clamp((b & 0x7F) − 0x40, −60, +60)`. **FACT.**

**Minimum viable replacement.** Reproduce in this order:

1. **Enumerate.** Device descriptor, 91-byte configuration descriptor, all three HID descriptors, the
   five strings. Nothing else is inspected by a generic stack.
2. **Answer `GET_DESCRIPTOR` for 0x01, 0x02, 0x03, 0x21, 0x22** with the same lengths. The descriptor
   handler's clamping is visible (`0x08009F38..0x08009F7C`): the host's `wLength` is capped at the
   descriptor's own length, so a short read is a protocol failure, not a truncated one.
3. **Accept `SET_CONFIGURATION`** and open `0x81`/`0x82`/`0x83` at 8/10/12 and `0x03` at 64.
4. **Emit report ID 7 on `0x82`** once per parsed panel frame, 10 bytes.
5. **Accept `0xB0`** and switch the layout, or the vendor interface stays silent forever.

That is the whole minimum. Everything else — `0xB2`, `0xCC`, `0xB4`, the handshake, the settings store,
the shortcut scanner, USART3 — is optional for enumeration and for a generic HID reader.

**What is *not* optional if the stock host driver is the reader:** `0xB0` with value 4. Out of reset
`cfg[0]` is 0 and normalises to 2, so the device emits report ID 7 on `0x82` and nothing on `0x83`. The
P1 captures show report ID 2 on `0x83`, which means the driver had already set mode 4. A replacement that
ignores `0xB0` enumerates perfectly and produces no vendor stream.

---

## 3. Vendor command surface — required, optional, and what breaks

Handler `sub_800A29C` (238 B), reached from the class-request path at `0x08009DB2`. It first tests
`bmRequestType == 0x02` (OUT, vendor, device) and returns for anything else, then splits on `M`.

| Request | Argument | Effect | Required? |
|---|---|---|---|
| `0xB0` | `wValue` low, masked `& 0x7F` | `cfg[0] = value` — **report layout selector** (1/2/4) | **Required.** Without it the vendor stream never starts |
| `0xB1` | — | nothing | optional |
| `0xB2` | `wValue` low `0x02` | `M = wValue` high; post event `0x20000000` → full panel re-open | optional for reports; see below |
| `0xB2` | `wValue` low `0x20`, high `0x01` | `cfg[2] = wIndex` low — axis-transform select in `sub_800A1B8` | optional, only affects report ID 9 |
| `0xB3` | — | nothing | optional |
| `0xB4` | `wValue` low `0x20` | copy 6 bytes `buf[8..13]` to `0x2000011E` (the identity/version block) | optional |
| `0xB4` | `wValue` low `0x10` | build and queue a 10-byte report ID 2 packet `… 02 B4 11 12` | optional |
| `0xB5`–`0xB7`, `0xB9` | — | nothing | optional |
| `0xB8`, `0xF2` | — | post event `0x10000` | optional |
| `0xCC` | — | `M = 0`; post event `0x20000000` | recovery path only |
| `0xFE` | — | post event `0x400` — re-send the 32-byte buffer to USART2 | optional; gated on `M != 0` |

**What breaks if `0xB2`/`0xCC` is never sent: nothing that a host can observe.** The device boots with
USART2 enabled at **115200**, parser state 0, `M = 0`, `cfg[0] = 0 → 2`. Frames decode, report ID 7 is
emitted on `0x82` at whatever rate the panel produces. Sending `0xB2 02 MM` closes the port, reopens it at
**19200**, toggles PA1, waits 100 ms, waits 1000 ms, sends the 31-byte blob, and then requires two 13-byte
panel frames before it returns to `state = 0`. For the duration — at least 1.1 s, unbounded if the panel
does not answer — the decoder is in handshake mode and drops ordinary frames, and there is no timeout
anywhere in the image.

So the open sequence is a **1.1 s blind window plus a permanent stall risk** in exchange for a baud drop
and a raw pass-through channel. It is not required for reports, and which of the two states the P1 capture
was taken in is now a decidable question rather than an open one — see §4.

`0xCC` matters only because it is the sole escape from a stuck handshake (`M != 0` swallows every command
except `B2 02 00`). A replacement with no handshake has no stuck state and needs neither.

---

## 4. What a replacement buys

**4.1 The rate ceiling is not where the record says it is.** Ten-byte frames at 8N1 are 100 bit-times.

| Baud | Frames/s | State |
|---|---|---|
| 19200 | 192.0 | after a successful `B2 02` open |
| 115200 | 1152.0 | boot default, and after `0xCC` |
| 230400 | 2304.0 | anywhere a replacement chooses to run |

Measured: 210.9 / 210.8 / 182.1 / 202.2 reports/s across four 12 s windows. 211 reports/s × 100 bits =
**21 100 baud minimum**, which is above 19200 and 18 % of 115200. Pass 5 read the capture as a saturated
19200 line at 98.9 % utilisation; that reading requires the capture to have been in the post-open state,
where it is arithmetically impossible. The capture is consistent with the **boot state at 115200, mode 4
selected by `0xB0`, no `B2 02` sent** — 18 % duty, 5.4× headroom, and the panel pacing itself. **INFERENCE**,
decidable with one capture that also records the control transfers.

Consequence: on this evidence the line was never the ceiling and raising the baud buys nothing on its own.
What it buys is headroom for a different framing (§4.3) and the removal of a 6× slowdown that the open
sequence imposes for no measured benefit.

**4.2 Removing the open sequence** recovers ≥ 1.1 s of dead time per open, removes the only unbounded
stall in the device, removes the 19200 downgrade, and removes the `M`-gated 32-byte hole. It costs the
panel-side effect of the 31-byte blob, which is NOT MEASURED and is the one thing that could make removal
unsafe.

**4.3 The frame is 60 % efficient and can be repacked.** 80 payload bits carry 48 bits of state (X 15, Y
14, P 13, tilt 7+7, status 4). Dropping the two tilt bytes gives 240 frames/s at 19200; dropping byte 9
by packing X/Y high bits into the spare bit 7 of `buf[1]`/`buf[3]` gives 213; a 6-byte delta frame gives
320. All are two-sided changes and none is available to the stock firmware, whose frame length is compiled
into a flush-per-frame parser.

**4.4 The pipeline can be made lossless and countable.** The stock has three silent loss paths and no
counter anywhere: the UART ring clears wholesale on overflow (`sub_8007108`, 256 B = 25 frames = 133 ms
at 19200, 22 ms at 115200), the report builder has one in-flight slot per interface and drops on the busy
flag (`sub_8009F8C` returns success), and the RTX flag latch merges events raised while a handler runs.
A replacement with a two- or four-deep IN queue, a truncate-and-flag ring, and a 16-bit sequence number in
report byte 10 removes all three and makes the fourth measurable. Byte 10 is already zero and unclaimed.

**4.5 The transform is free to change.** Stock applies `floor(raw × 20/11)` per axis, so one output count
is 0.55 panel counts and no resolution is lost — but the range is stretched to a device-specific 40640 ×
25400 that any host-side normalisation must assume. A replacement can emit raw 15/14-bit panel units,
keep the stretch, or apply a per-unit calibration, and can apply a pressure curve instead of the raw
13-bit-plus-bias value. Tilt can widen from ±60 to the descriptor's ±127 with no descriptor change.

**4.6 The RTOS can go.** One thread at priority 32 and three timers (10 ms, 100 ms, 10 ms) buy nothing the
application uses: the report path is entirely ISR-driven, the shortest `osDelay` is 50 ms, and the only
scheduled work is an 11-slot debounce scan. A superloop plus SysTick recovers the 1 ms tick quantisation,
the 512-byte thread stack, and the kernel's 0x800-byte pool.

**4.7 What a replacement cannot buy.** Anything panel-side. The report cadence, the meaning of `M`, the
effect of the 31-byte blob and the accepted header alphabet above `0xA0` are all downstream of a part with
no image in this repo. On the current evidence the panel emits ~211 frames/s and the MCU has never been
the constraint.

---

## 5. Risk surface

**5.1 The boot gate is one mask.** `0x08002BC8`:

```
LDR  R0,=0x08003800
LDR  R1,=0x2FFE0000
LDR  R0,[R0]          ; the candidate image's initial SP
ANDS R0,R1
CMP  R0,#0x20000000
BEQ  sub_8002E88      ; jump to the application
```

Any image whose first word, masked with `0x2FFE0000`, equals `0x20000000` is executed. That accepts an SP
anywhere in `0x20000000..0x2001FFFF` — the whole 128 KiB SRAM — with no alignment, no vector-table check,
no length, no CRC, no version. **FACT.** A malformed image that satisfies the mask executes; one that does
not is silently ignored and the device stays in the updater.

**5.2 Bricking vectors, ordered by recoverability.**

| Vector | Effect | Recovery |
|---|---|---|
| Bad application at `0x08003800` that still passes the SP mask | hard fault, watchdog absent, no USB | updater still runs on the next boot (the gate fails or the image faults before it can matter) → re-flash via `28BD:0xFFF1` |
| Bad application with a plausible SP and a corrupted vector table | same | same |
| Erase/program touching `0x08000000..0x08003420` | updater gone; `28BD:0xFFF1` never enumerates | **SWD only.** No in-system path |
| Erase/program touching `0x0801C000..0x0801C7FF` | settings store gone; app boots with defaults | re-seed, or accept defaults |
| Power loss mid-program at `0x08003800` | partial image; gate decides | updater |

The updater is a genuine recovery path: it enumerates independently of the application, and command 5
(`sub_8002E34`) performs the jump. But it has **no flash-read command** — command 4 is a range CRC only,
`u16 len` truncated — so an image cannot be read back out through it. Recovery depends on holding a known
good image, not on extracting one.

**5.3 CL-17 is the real hazard.** The updater's erase command erases **111 × 1 KiB from `0x08003800`**,
i.e. `0x08003800..0x0801F3FF`. That window contains the 2 KiB boot-state store at `0x0801C000`. Every
firmware update — including a correct one — destroys the store. **FACT**, from the command-2 handler.

Two consequences for a replacement. First, a clean-room image must either accept that its store is wiped
on every update or write it back after flashing. Second, the store's loss is not cosmetic: the app reads
three records at boot (`sub_80072E0` → 27 bytes, `sub_8007314` → 12 bytes, `sub_8007724` → compaction on
demand) and the version string `1.15.20251111181243` lives at `0x0801C0A8`. A replacement that depends on
a record the bootloader erases has a first-boot hole to design around.

**5.4 Nothing in the replacement may live above `0x0801C000`** if the store is kept, and nothing may
overlap `0x0801F400..0x0801FFFF` if the updater's future erase window is assumed to grow. The stock
application stops at `0x0800AB07`, leaving 69 KiB unused between it and the store.

**5.5 Silent-failure modes the stock has and a replacement can inherit.** The busy-flag drop, the
whole-ring clear, and the flag merge all return success. A replacement that copies the shapes without
copying the counters reproduces the same invisibility. This is the one place where "port the stock" is
worse than "rebuild the contract".

**5.6 The USB serial number is panel-supplied.** An `0xA0` frame writes three bytes into the `xxxxxx`
placeholder of the serial string. A replacement without the panel enumerates with a literal `xxxxxx`
suffix — same VID/PID, different serial, which is a different device instance on every host. Cosmetic for
HID parsing; not cosmetic for anything that keys on the serial.

---

## 6. Effort estimate, in components

Eleven components. "Ready" means the contract is clear and the implementation is understood well enough to
write a replacement without looking at the stock again.

| Component | State | Basis |
|---|---|---|
| Boot, clock, C runtime, scatter-load | **ready** | 258 B `SystemInit` + 100 B scatter walker, fully decoded |
| USB device core (OTG FS) | **ready** | register map and transfer primitives verified; a different stack is acceptable because the contract is standard USB |
| Enumeration: device/config/string descriptors | **ready** | all bytes recovered from `.data` |
| HID class layer, 3 interfaces | **ready** | 3 report descriptors decoded |
| Report assembly, 3 layouts, transforms | **ready** | `sub_80069A8`, `sub_800A1B8`, integer and float paths |
| Digitizer RX + ring + parser | **ready** | 58-case table, field bit-ops, flush semantics all verified |
| Panel open sequence | **ready to port, not to justify** | code fully mapped; purpose of the blob NOT MEASURED |
| Vendor command surface | **ready** | 12 live arms, table in §3 |
| Settings store | **needs one more read** | format/checksum verified; compaction policy and record semantics inferred |
| Shortcut-key scanner | **needs RE** | debounce state machine clear; 11-slot pin→usage map unknown |
| USART3 `0x55 0x56` channel | **optional; needs a decision** | structurally verified, live at 115200, no reachable caller — porting it is dead weight unless something speaks it |

Plus one gate that is not a component: **the panel's protocol**. Three questions decide whether a
replacement is a strict improvement or a regression — what `M` means, what the 31-byte blob does, and
what the panel's maximum frame rate is. None is answerable from this image. All three are answerable with
the tablet in the loop, and none of them blocks writing the host-facing 80 % of the firmware.

Largest unknown, stated plainly: **the panel.** Every host-facing behaviour is reconstructed to the byte;
the panel-facing half is a command surface whose replies the firmware never parses. A replacement can be
written tomorrow that enumerates identically and emits reports; whether it can emit *more* reports depends
on a part nobody has characterised.

---

## What this does not grant

This record is a reading of a firmware image and its decompressed data block. It authorises no device
operation, no flash, no DFU entry, no vendor request to a real tablet, no hardware modification and no
release. The `0xFE`/`M` pass-through and the `0xB2` open sequence are described as compiled behaviour;
describing them is not permission to exercise them, and exercising either needs an active decision
granting `device-write`. No rate or latency figure here is a target: 211 reports/s is what four 12-second
host captures contained, and §4.1 is an inference from arithmetic, not a measurement of the panel. The
stock archive and every blob under `artifacts/` are unmodified.
