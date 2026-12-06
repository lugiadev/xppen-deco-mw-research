---
id: XPD-RES-2026-12-06-p19-cl61-reconciliation
kind: research
title: "Four-way reconciliation: the frame is 10 bytes, the report is frame-locked, 2466 distinct reports is right — and the 19200 in the image is the host-commanded ASIC re-open rate, not the run baud; the run port is 115200, which is why the 4.716 ms reading was never a 9-byte reading"
scope: [firmware, usart2, baud, framing, rate, measurement-reconciliation]
lifecycle: active
reviewed: 2026-12-06
date: 2026-12-06
author: research sub-agent (independent re-derivation of the baud, the frame length and the report count)
method: "static disassembly of .scratch/fw/work/listing.txt against .scratch/fw/work/dump2.bin, plus an independent re-count of the four USBPcap windows with scripts/bench/parseUsbpcap.ts; the initialised-RAM image at 0x20000000 was hand-decompressed from its control bytes as well as read from scripts/fw/scatterLoad.ts; zero device I/O"
verification: "every address claim re-read from the raw Thumb bytes; every capture number recomputed from the .pcap files with a script written for this record (.scratch/recon.ts, .scratch/residue.ts); no claim below rests on a prior dossier"
verdict: "Claim 2 fails. The steady-state USART2 configuration is 115200 8N1 (image default 0x0001C200). 19200 (0x4B00) is written only by sub_8007604, a host-commanded ASIC close/re-open at that rate, reached only from the main loop's bit-29 branch, and bit 29 of that word is set only by a host HID output report (command 0xCC, or 0xB2 with payload 02 xx). Claims 1, 3 and 4 hold. The 4.716 ms period is the panel's own frame cadence with an idle gap, not a saturated wire, so it never discriminated 9 bytes from 10."
evidence:
  - "static: .scratch/fw/work/dump2.bin — 131072-byte AT32F415 image, file offset = address − 0x08000000"
  - "static: .scratch/fw/work/listing.txt — IDA 9.1 ARM Thumb listing, base 0x08000000"
  - "static: .scratch/fw/work/data0x20000000.bin — 1160-byte initialised-RAM image (scatter entry src 0x0800A830, dst 0x20000000, len 0x488, decompressor sub_8003E0C)"
  - "offline: artifacts/captures/p1-20261206T020502Z-usbpcap-win{A,B,C,D}.pcap — EP 0x83 interrupt-IN only, 9676 pen reports + 1 out-of-range report, re-counted read-only"
---

# The four-way contradiction closes on the baud, and the 19200 is real but mis-scoped

| # | claim | status | why |
|---|---|---|---|
| 1 | the pen frame is 10 bytes | **holds** | parser gate and `buf[9]` packing confirmed; the residue test survives once the mode-4 coordinate transform is inverted |
| 2 | USART2 runs at exactly 19200 | **fails** | 19200 is written only inside the host-commanded ASIC re-open sequence; the run configuration is 115200 |
| 3 | reports are frame-locked | **holds** | one builder, one call site, no timer, no re-send path |
| 4 | window B carried 2466 distinct reports (205.5/s) | **holds** | reproduced bit-exactly: 2466 distinct payloads in 12.001 s |
| — | the 4.716 ms period favours a 9-byte frame | **fails as inference** | the period is the panel's cadence plus idle; it constrains nothing about frame length |

The 7 % over-budget figure (`205.5 × 10 × 10 = 20 550 > 19 200`) is arithmetically correct and rests
on a premise that is not true of the run state. At 115200 the same traffic uses 18.3 % of the wire.

---

## 1. Instruments and what was re-read

* `.scratch/fw/work/listing.txt` — every address below was re-read out of the listing and, where the
  listing was ambiguous (jump tables, data islands), out of the bytes in `dump2.bin`.
* `.scratch/fw/work/data0x20000000.bin` — the decompressed initialised-RAM image. Its first dword is
  the run-mode baud. Decompressed independently by hand for the first bytes: control byte `0x11`
  (litLen 1, matchLen 1, zero-fill), then `0x73` (litLen 3, copy `C2 01`, then seven zero bytes) gives
  `00 C2 01 00` = `0x0001C200`. **verified**
* `scripts/bench/parseUsbpcap.ts` driven by a counter written for this record: total reports, distinct
  bit-exact 12-byte payloads, interval histogram, least-squares period, `X&3`/`Y&3` histograms, and the
  inverse of the mode-4 coordinate transform. **verified**
* Nothing in this record touched the tablet, `artifacts/blobs/`, `artifacts/stock/` or
  `artifacts/captures/`.

---

## 2. Claim 2 — the baud. What the image actually configures

### 2.1 The run configuration is 115200, and it is what the initialiser applies

The channel-1 configuration block lives at `0x20000000`; `sub_8004FAC` reads it as
`{u32 baud; u16 ctrl1; u16 ctrl2; u16 ctrl1; u16 ctrl1; u16 ctrl3}` — offsets `+0`, `+4`, `+6`, `+8`,
`+0xA`, `+0xC` — and writes `USART_BAUD` at `USART+8`. The initialised-RAM image reads:

```
0x20000000: 00 c2 01 00 00 00 00 00 00 00 0c 00 00 00 00 00   ; channel 1
0x20000010: 00 c2 01 00 00 00 00 00 00 00 0c 00 00 00 00 00   ; channel 2
```

i.e. **baud `0x0001C200` = 115200**, `ctrl2 = 0` (one stop bit), `ctrl3 = 0` (no flow control), and
`ctrl1` overlay `0x000C` = RE|TE, which `sub_8004FAC` merges as
`ctrl1 = (old & 0xE9F3) | 0x000C | 0 | 0` — 8 data bits, no parity, receiver and transmitter on.
**verified**

Init path, all of it before any host command:

* `sub_80067A4` registers the RX callbacks (`sub_8006B08` → channel 1 = `sub_8009878`, channel 2 =
  `sub_80098A6`), opens channel 2 at `0x080067D0`, then calls `sub_8007000(1)` at `0x08006806`.
* `sub_8007000` with `R0 = 1` runs the first-time branch at `0x08007096`: GPIOA pins, USART2 clock,
  then `sub_8004FAC(0x40004400, 0x20000000)` at `0x080070E2` — **BRR comes from the 115200 block.**
  With `PCLK1 = 36 MHz` that is divisor `19.53125` → mantissa 19, fraction 8, `BRR = 0x138`,
  115384.6 baud (+0.16 %). **verified**
* Channel 2 (`0x08007018` branch) opens `USART3` at `0x40004800` from `0x20000010` — also 115200.

`sub_8007000` is the only caller of `sub_8004FAC` (`0x08007074`, `0x080070E2`), and `sub_8004FAC` is
the only writer of `USART+8`. There is no second BRR writer anywhere in the image. **verified**

### 2.2 The 19200 literal, and the only path that reaches it

`sub_8006B28` has exactly one call site in the entire image:

```
08007612  MOVS            R0, #1
08007614  MOV.W           R1, #0x4B00        ; 19200
08007618  BL              sub_8006B28         ; -> *(u32*)0x20000000 = 0x4B00
0800761C  MOVS            R0, #1
0800761E  BL              sub_8007000         ; close+reopen USART2 at the new value
```

and that call site is inside `sub_8007604`, which is not an initialiser. In order:

1. `ctx[0] = 1` at `0x0800760A` — the parser's **handshake/13-byte state** (see §4.2 of
   `XPD-RES-2026-12-06-p9-protocol-complete`; while `ctx[0] != 0` the 58-case dispatch is unreachable).
2. `sub_8006F58(1)` at `0x0800760E` — the channel-1 **close** (disables the USART, deinits the pins,
   clears the open flag).
3. baud ← `0x4B00`, reopen (above).
4. GPIOA reset strobe with delays (`0x08007622`–`0x08007648`).
5. tail call `sub_80075E4`, which sends a **31-byte** payload from `0x0800A728`:

```
0x0800A728: 48 57 30 38 aa 55 55 aa ...   ; "HW08" then AA55 55AA
```

That is a vendor command to the ASIC, not a pen report; the sync word `AA 55 55 AA` is the same one the
USART3 bridge protocol uses. What the packet *means* (update mode, re-open, a rate change on the far
side) is **inference**. What is **verified** is the mechanical part: this is the only place in the
image where 19200 is ever selected, it is reached only from a host command, and the routine closes the
port, re-opens it at 19200, strobes the ASIC reset lines, and then waits in the 13-byte handshake
state (`ctx[0] = 1`) for the ASIC to echo the host's parameter.

Who reaches `sub_8007604`? One branch of the main loop:

```
08006644  LSLS  R0, R5, #2        ; bit 29 of the loop's flag word into the sign bit
08006646  IT MI
08006648  BLMI  sub_8007604
```

and `0x20000000` (bit 29 of that word) is produced only by the HID output-report dispatcher
`sub_800A29C`, in two of its arms. The `0xCC` arm:

```
0800a30a  CMP R1,#0xCC ; BEQ 0x0800A370
0800a370  MOVS R0,#0
0800a372  BL   sub_8008B68        ; ctx[6] = 0
0800a376  MOV.W R0,#0x20000000
0800a37a  B    loc_800A2D8        ; sub_80078F8(0x20000000)
```

`sub_800A29C` is the callback registered at `0x08006BC8`; it requires `report[0] == 2` and dispatches
on `report[1]`. The second arm is command `0xB2` whose payload begins `02 xx`
(`sub_800A29C` → `sub_8008754` at `0x0800A32C` → flag set at `0x08008768`, with `xx` stored in
`ctx[6]`). **19200 is reachable only from a host report, never from the panel and never at boot.**
**verified**

### 2.3 Consequence

The 19200 is real, demanded, and correctly computed — but it belongs to the host-commanded re-open, not
to the port the pen frames arrive on. The run path opens the port from `0x0001C200`. Nothing in the
image restores 115200 after that re-open because nothing needs to: `0x20000000` is RAM and the scatter
load reloads the image at every boot (entry `{src 0x0800A830, dst 0x20000000, len 0x488}` in the table
at `0x0800A810`). A re-open session leaves the MCU at 19200 with `ctx[0] = 1` until power is cycled.
**inference, from the two facts above**

And the re-open cannot have been in force during windows A–D: it forces `ctx[0] = 1`, and while
`ctx[0] != 0` the 58-case dispatch at `0x080099DE` is unreachable, so not one pen report could be
produced. Even if the handshake completed and cleared `ctx[0]`, the port would still be at 19200, and
§3.2 shows that a 1920 B/s port cannot deliver the 210.8 reports/s the captures contain. Both halves
of that are arithmetic, not preference.

---

## 3. The arithmetic, redone with the real run baud

### 3.1 PCLK1 is 36 MHz, and the BRR arithmetic in the earlier pass is right

`sub_8004CCC` clears `CFG[8:10]` then sets bit 10 (`0x08004D7A`, `0x08004D82`) → APB1 divider `0b100`
= /2. `sub_80049E4` reads the same field (`UBFX …, #8, #2` → table `{1,2,3,4}` shift at `0x0800A638`)
and returns `HCLK >> 2`. The PLL branch: `CFG[16] = 1` (PLL source HEXT), `CFG[18:21] = 4`, and the
getter adds the `+2` term for a non-maximal multiplier → ×6 on a 12 MHz HEXT = 72 MHz HCLK. So
`PCLK1 = 36 MHz`, `PCLK1/16 = 2.25 MHz`.

Both requested values then land exactly where the earlier pass said they would:

| request | divisor (`PCLK1/(16·baud)`) | BRR | actual |
|---|---:|---:|---:|
| 19200 | 117.1875 | `0x753` | 19 200.0 |
| 115200 | 19.53125 | `0x138` | 115 384.6 (+0.16 %) |

`OVER8` is `CTRL1[15]`; the CTRL1 merge at `0x08004FC4`–`0x08004FD4` is
`(old & 0xE9F3) | cfg[4] | cfg[8] | cfg[0xA]`, which **preserves** bit 15 from reset (0) and never
sets it. The divider is `/16` on every path. **verified** So the earlier BRR derivation was never the
problem — the premise "this is the run configuration" was.

### 3.2 The budget table

A mechanical consequence of the parser: `sub_800990C` is invoked once per received byte, and every
invocation that does not return early ends in `sub_8007108(1)` — `count = 0` plus a 256-byte zero fill.
The dispatch gate is `0x080099D8`:

```
080099d8  CMP R4, #0xA
080099da  BCS loc_80099DE      ; count >= 10 -> the 58-case dispatch
080099dc  POP  {R3-R7,PC}       ; count < 10  -> wait
```

and the only writer of the count outside the ISR is that flush (`0x08007118`). So **one report costs
exactly ten received bytes, always**, whatever the frame on the wire is.

| quantity | value | source |
|---|---:|---|
| bytes per report | 10 | gate `0x080099D8` + flush `0x08007108` |
| byte rate at 19200 8N1 | 1 920 B/s | 19200 / 10 |
| report ceiling at 19200 | **192.0 /s** | 1920 / 10 |
| window A reports | 2 534 in 12.010 s = **210.91 /s** | re-counted |
| window B reports | 2 531 in 12.001 s = **210.81 /s** | re-counted |
| window B distinct payloads | 2 466 in 12.001 s = **205.4 /s** | re-counted |
| over the 19200 ceiling | **+9.8 % (reports), +7.0 % (distinct)** | |
| frame wire time at 115200 | 868 µs | 10 B × 10 bits |
| observed frame period | 4.74 ms (mean interval) | 2 533 intervals / 12.010 s |
| wire duty at 115200 | **18.3 %** | 868 / 4740 |

The header itself settles it: a 10-byte frame at 19200 takes **5.208 ms** and cannot be produced faster
than one per 5.208 ms, while the host receives one every 4.74 ms. The device cannot report a frame it
has not finished receiving. There is no receiver-side loophole either: a USART clocked at 19200 spends
520 µs of its own bit clock assembling one 8N1 character, so it hands the parser at most 1 920 B/s
whatever the line is doing — a faster sender does not yield more characters, it yields garbage ones at
the same 1 920 B/s. At 115200 the frame occupies 868 µs of a 4.74 ms period — comfortable.
**verified**

---

## 4. Claim 1 — the frame is 10 bytes, and the residue test needed a correction

### 4.1 What the parser does, restated tightly

* ISR `0x08004EC4`: `buf[count] = USART2->DT; count++; call callback` — the callback runs **after** the
  byte is in the buffer and the count includes it (`0x08004ED6`–`0x08004EE6`). **verified**
* `sub_8009878` reads the count and calls `sub_800990C(0x200010C0, count)`. **verified**
* `sub_800990C`: if `buf[0]` is not a header (bit 7 clear) and `ctx[0] == 0` → flush; else wait for
  `count >= 9`; the `0xA0` class copies ten bytes; everything else waits for `count >= 10` and then
  reads `buf[0..9]`. **verified**
* Every path that proceeds ends at `0x08009920` → `sub_8007108(1)` = `count = 0`, `memset(buf, 0, 256)`.
  **verified**

Consequence for the stale-buffer escape in the ticket: `buf[9]` is **always the byte that made the count
10**, written microseconds earlier by the ISR, into a buffer that was zeroed at the last flush. There is
no cursor, no window and no way for `buf[9]` to be a leftover. The "inter-frame gap makes `buf[9]`
stale" hypothesis is dead on the code, not on the measurement. **verified**

### 4.2 The residue test, corrected for the mode-4 transform

The earlier pass compared `X & 3` / `Y & 3` of the **USB report** against the prediction "all zero".
That is not what the report carries. Every captured report has ID 2, which only the mode-4 arm of
`sub_80069A8` produces, and that arm at `0x080069DC`–`0x080069F4` rewrites the coordinates before the
report leaves the firmware (**inference from the report ID; the test below is run both ways so the
conclusion does not depend on it**):

```
X' = X * 0x9EC0 / 0x5750   = X * 40640 / 22352   (= 1.81818…)
Y' = Y * 0x6338 / 0x3692   = Y * 25392 / 13970   (= 1.81761…)
```

so the low two bits of the report are a scrambled image of the low two bits of the frame. The test was
redone both ways:

| reading | prediction if `buf[9]` is the next header | measured |
|---|---|---|
| report X is raw (`X' = X`) | `X' & 3 == 0` in every report | window A `783 / 1192 / 486 / 73` (residues 0..3), B `680 / 677 / 735 / 439`, D `325 / 595 / 1031 / 476` |
| report X is transformed, inverted back | every preimage must contain a multiple of 4 | window A: **2 140 of 2 534 reports have no multiple of 4 in the preimage**; B: 1 811 of 2 531; D: 2 086 of 2 427 |

The inverse is well posed: `X' = floor(20X/11)` has a preimage width of 0.55, and for the observed
coordinates it is a single integer (`X' = 18229` → `X = 10026`). The recovered raw `X` residues in
window A are `394 / 475 / 1353 / 312` — not all zero, in either reading. **A 9-byte frame is refuted by
measurement, in both branches.** The earlier conclusion was right; its arithmetic was not. **verified**

### 4.3 The packing, for the record

`X` is assembled at `0x08009A98`–`0x08009AB2` as high byte `(buf[2] >> 6) | (buf[1] << 1)` and low
byte `(buf[9] >> 2 & 3) | (buf[2] << 2)` — 7 bits from `buf[1]`, 7 from `buf[2]`, **2 from `buf[9]`**.
`Y` is the same shape with `buf[3]`, `buf[4]` and `buf[9] & 3` at `0x08009AC4`. `buf[9]` also supplies
the contact latch (bit 4) and the button field (bits 5–6) at `0x08009B42`. A 9-byte frame would have
no source for seven bits of the report (X low 2, Y low 2, contact 1, buttons 2). **verified**

---

## 5. Claim 3 — frame-locked, checked from both ends

Producer side. `sub_80069A8` — the function that builds the 12-byte report ID 2 — has **one** caller
in the image, `0x08009B5E`, inside `sub_800990C`. The other three `sub_8006934` call sites are
`0x0800692E` (in `sub_8006910`, the `F2 02 …` status frame, whose only caller is the main loop at
`0x080066D2`), `0x0800699E` (in `sub_8006962`, the `06`/`F0 02` feature frame, whose only caller is
`0x08007B76` in the bridge loop), and `0x0800996A`/`0x0800998E` (the handshake reply, reachable only
while `ctx[0] != 0`). None of those four is periodic and none is a USB completion callback. **verified**

Consumer side. `sub_8006934` hands the report to one of two transports, never both:

* `sub_8006BD4` → `sub_80087BC(0x20000024, buf, len)` — a single-producer/single-consumer ring
  (head/tail/size at `+4`, `+8`, `+0xC`), consumed by `sub_8008784`; or
* `sub_8009B74(0xF4, buf, len)` — a `55 56` framed packet on the USART3 link to the USB bridge chip,
  pushed into that link's TX ring at `0x200003CC` by `sub_8009D44`.

Neither transport re-sends on its own: the USART3 writer has no retry, no NAK handling and no timer,
and the ring is advance-on-write. A report can be **lost** (the slot model in
`XPD-RES-2026-12-06-p3-motion-degradation` gives 2 547 slots for window A against 2 534 delivered),
never duplicated from this side. **inference, from the absence of a retry path and from `2 466`
distinct of `2 531` in B**

That is the honest form of claim 3: **one host report per parsed frame, never more.** The "never more"
half is what the rate argument needs; the "~13 frames in 2 547 never arrived" half is a loss term the
arithmetic already absorbs.

---

## 6. Claim 4 — the count, recomputed

`bun run .scratch/recon.ts` over the four captures, using `scripts/bench/parseUsbpcap.ts`:

| window | reports | duration | rate | distinct (bit-exact) | distinct rate | mean interval | LS period |
|---|---:|---:|---:|---:|---:|---:|---:|
| A | 2 534 | 12.010 s | 210.91 /s | **488** | 40.6 /s | 4.741 ms | 4.7432 ms |
| B | 2 531 | 12.001 s | 210.81 /s | **2 466** | 205.4 /s | 4.744 ms | 4.7519 ms |
| C | 2 184 (+1 OOR) | 11.994 s | 182.01 /s | 2 179 | 181.6 /s | 5.494 ms | 5.5261 ms |
| D | 2 427 | 11.995 s | 202.25 /s | 1 615 | 134.6 /s | 4.944 ms | 4.8849 ms |

**2 466 confirmed, bit for bit.** The distinct count is a *lower* bound on the number of frames that
reached the parser (two frames can produce identical payloads when the pen dwells, and window A proves
it: 2 534 reports, 488 distinct). So window B alone certifies at least 2 466 distinct frames in
12.001 s = **205.4 frames/s**, against a hard 192.0 /s ceiling for a 10-byte parser at 19200. The
deficit is 7.0 %, and it is a count, not a timing estimate. **verified**

The interval histogram is worth stating once because it is what fooled the timing reading:

```
A: 3 ms:63 | 4 ms:1074 | 5 ms:888 | 6 ms:500   (+2 stalls of 37/38 ms)
B: 3 ms:58 | 4 ms:1075 | 5 ms:890 | 6 ms:498   (+2 stalls of 38/39 ms)
```

A constant 4.74 ms period quantised to the 1 ms USB frame would produce only 4 and 5 ms intervals. The
3 ms and 6 ms bins (≈22 % of intervals) say the panel's own cadence has about ±1 ms of jitter — which is
also why the least-squares period (4.743 ms) and the slot-grid period (4.716 ms) differ by 0.6 %.
Neither number is a wire measurement. **verified**

---

## 7. Why 4.716 ms never said "nine bytes"

The old inference was `4.716 ms × 19 200 bit/s = 90.55 bit-times ≈ 9 bytes`. That only holds if the
line is **saturated** — frames back to back with no idle. Nothing in the firmware or the captures
establishes saturation, and the captures refute it three ways:

1. **Rate.** Saturation at 115200 would be ~1 152 frames/s. The host sees 211.
2. **Rate at 19200.** Saturation with 10-byte frames is 192.0 /s. The host sees 210.8, and 205.4
   distinct. Both above the ceiling.
3. **Content.** A baud mismatch decodes to plausible-looking bytes (a 6× sample-rate error produces a
   byte every ~6 bit-times) and the parser would then re-align only by whole-buffer discard. The
   captures show smooth coordinates (window B: median |ΔX| 89 counts per interval, turning-angle
   cosine 1.00), which is what a correctly framed stream looks like and not what a decimated one does.

The coincidence is real and it is why the 9-byte reading existed: a saturated 9-byte frame at 19200
takes 4.6875 ms, and the measured mean is ~4.74 ms. But the parser cannot consume a 9-byte frame
without eating one byte of the next frame, and the report count then falls to 192 /s — the *count*
kills the 9-byte reading even in the one place the timing seemed to support it.

The consistent picture, all four facts at once:

* panel → USART2 at **115200 8N1**, 10-byte frame = 868 µs;
* panel paces its own frames at ~211 /s (4.74 ms), so the line is ~18 % busy and the remainder is idle;
* parser consumes exactly ten bytes per report and flushes, so report rate = frame rate = 211 /s;
* the host sees 210.8 /s, of which 205.4 are distinct, and the difference is loss, not duplication;
* `0x4B00` belongs to a different session (a host-commanded ASIC re-open, entered by `0xCC` or `0xB2 02 xx`).

No combination of the four claims needs a 9-byte frame or a saturated wire. **inference, but every
premise above is `verified`**

---

## 8. What would still overturn this, and the single measurement that closes it

Two things in this record are inference rather than bytes:

1. That the `0xCC` / `0xB2 02 xx` path never ran during windows A–D. The evidence is indirect: the
   USBPcap files contain **only** EP 0x83 IN completions (2 534 URBs, no control transfers at all), so
   the host's vendor commands are not in the capture; and a re-open would leave `ctx[0] = 1`, which
   makes the 58-case dispatch unreachable and would produce no pen reports at all.
2. That the report really passes through the mode-4 transform (§4.2 shows the conclusion does not
   depend on it, but the exact raw residue counts do).

**One measurement settles everything:** a logic-analyser or UART decoder capture of the USART2 RX line
(and ideally the ASIC reset pin) across one hover. Three numbers off that trace close it:

* the start-bit-to-start-bit time within a frame: **8.68 µs at 115200**, 52.08 µs at 19200;
* the gap between the tenth byte and the next frame's header: **≈3.87 ms if the panel paces and the
  port is 115200**, ≈0 if the line is saturated;
* the frame length in bytes.

If the trace shows 52 µs bit-times and no idle, the 9-byte reading is back and §3 is wrong. If it shows
8.68 µs bit-times with a ~3.9 ms gap, this record stands. That is a device-contact instrument and is
outside this record's scope.

---

## What this does not grant

This record is a reading of a firmware image and four packet captures. It authorises nothing: no device
write, no flash, no DFU entry, no baud change, no vendor request to a real tablet, no change to
`artifacts/`. §2.2 describes a host-commanded ASIC re-open path that exists in the compiled image; describing it
is not permission to invoke it, and invoking it would need an active decision granting `device-write`.
The 115200 finding is evidence about a configuration value, not a licence to change it, and it does not
establish that the panel would follow a different rate. No rate figure here is a target: 210.8
reports/s is what four twelve-second windows contained, measured off the host's interrupt pipe, and it
says nothing about what the digitiser can be made to do. What the 19200 mode does on the far
side is a hypothesis until someone puts a probe on the wire.
