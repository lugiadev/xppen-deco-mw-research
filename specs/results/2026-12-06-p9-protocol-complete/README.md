---
id: XPD-RES-2026-12-06-p9-protocol-complete
kind: research
title: "USART2 digitiser protocol, independently reconstructed: a 10-byte fixed frame, a stride-2 58-case dispatch, 7+7+2 coordinate packing, 13-bit pressure, and a host-driven negotiated mode byte that gates a raw 32-byte panel pass-through"
scope: [firmware, usart2, protocol, digitiser, framing, dispatch, session-state]
lifecycle: active
reviewed: 2026-12-06
date: 2026-12-06
author: research sub-agent (independent reconstruction; prior records read only after the disassembly was decoded, for contradiction checking)
method: "static disassembly of .scratch/fw/work/listing.txt, arbitrated byte-for-byte against .scratch/fw/work/dump2.bin; field map validated against 9677 reports from the four USBPcap windows; zero device I/O"
evidence:
  - "static: .scratch/fw/work/dump2.bin — 131072 bytes, AT32F415, file offset = address − 0x08000000 (XA-f6e8eb565043 lineage)"
  - "static: .scratch/fw/work/listing.txt — IDA 9.1, ARM Thumb, base 0x08000000; every address claim below re-read from the raw bytes at 0x080099D8..0x08009B70"
  - "static: .scratch/fw/work/data0x20000000.bin — 1160 bytes of initialised RAM (0x20000000..0x20000487), decompressed by scripts/fw/scatterLoad.ts"
  - "offline: artifacts/captures/p1-20261206T020502Z-usbpcap-win{A,B,C,D}.pcap — 9677 interrupt-IN reports on EP 0x83, re-counted here with scripts/bench/usbpcapReader.ts (read-only)"
---

Grades used below: **verified** (read from bytes or counted), **inference** (a reading of those bytes
that a second decoding could overturn), **unknown** (not determinable from this image).

---

## 0. Where the parser sits, and why that decides framing

The digitiser link is USART2 at `0x40004400`, channel 1 of a two-channel UART driver.

* ISR `0x08004EC4` reads the data register, stores the byte at `0x200010C0[count]`, increments the
  byte counter at `0x2000054E`, then calls the callback slot at `0x20000554`. If the new count would
  reach `0xFF` it is written as `0` instead, so the ring holds at most 255 bytes and the poller can
  never observe `0xFF`. **verified**
* `0x08006B08` registers the callback: `sub_8007138(1, sub_8009878+1)` and
  `sub_8007138(2, sub_80098A6+1)`. **verified**
* Callback `sub_8009878` is the whole of the receive path:

  ```
  count = *(u8*)0x2000054E
  if (count == 0xFF) return sub_8007108(1)      // dead branch, count is capped at 0xFE
  return sub_800990C(0x200010C0, count)          // the parser
  ```

  **verified**

Consequence that governs everything in §1: **the parser runs once per received byte, in interrupt
context, and it is handed "however many bytes are in the buffer right now".** It is not handed a
stream with a read cursor.

`sub_8007108(1)` is not a "consume N bytes": it is

```
*(u8*)0x2000054E = 0;
memset(0x200010C0, 0, 0x100);
```

**verified**. Every successful parse ends by flushing the entire ring. There is therefore no
incremental consumption and no cursor: a frame must begin at offset 0 of a freshly flushed buffer,
and the parser wants the whole frame present at once.

---

## 1. Frame boundaries — the answer is 10 bytes

### 1.1 What the parser needs before it will decode

| Gate | Address | Condition | Class it governs |
|---|---|---|---|
| G1 | `0x0800992A` | `count >= 9` | everything |
| G2 | `0x080099D8` | `count >= 10` | the 58-case dispatch class |
| G3 | `0x08009A...` onward | reads bytes `[0]..[9]` | the 58-case dispatch class |

`0x080099A0` (the `0xA0` class) is reached from G1 only, then immediately does
`memcpy(0x200004F8, buf, 10)` at `0x080099B4`. So on a 9-byte buffer that path over-reads one byte
past the count. That is an off-by-one in the firmware, not a 9-byte frame — and it is, as far as this
record can tell, the origin of the "frame is 9 bytes" reading in the earlier dossier. **verified**

### 1.2 A frame ends when ten bytes are present, and is then thrown away with the buffer

There is no length field, no terminator and no checksum. The three ways this parser decides it has a
frame are:

1. **Ten bytes buffered** with `buf[0] & 0x80` set (`LDRSB` at `0x08009914`, negative → header path).
2. The decode reads exactly `buf[0..9]` and writes the context block at `0x200004F0`.
3. It then calls `sub_8007108(1)` — flush everything, count back to zero.

If `buf[0]` has bit 7 clear **and** the session state `*(u8*)0x200004F0` is zero, the parser does not
skip one byte and retry: it flushes the whole ring (`0x08009920` → `sub_8007108(1)`). **Resynchro-
nisation is whole-buffer discard, not a scan for the next header.** A frame that is short, long or
corrupt is only ever detected by the header byte; nothing else is checked. **verified**

The one exception is the handshake state (`ctx[0] != 0`), where *any* byte is accepted as the start of
a 13-byte frame (§4.2).

### 1.3 Why `buf[9]` is payload and not the next header

The 58-case class reads four things out of byte 9:

| bits of `buf[9]` | destination | meaning |
|---|---|---|
| 0..1 | `0x20000510` bits 0..1 | Y bits 0..1 |
| 2..3 | `0x2000050E` bits 0..1 | X bits 0..1 |
| 4 | `0x20000516` (via the `0x70` mask) | contact latch |
| 5..6 | the same mask | button bits, not otherwise decoded |

**verified** from `0x08009A9A`–`0x08009B54`.

If the frame were 9 bytes, `buf[9]` would be the *next* frame's header. The four capture windows
contain only three tags — `0xA0` and `0xA1` overwhelmingly, and one `0xC0` — which come from headers
`0xC0/0xE0`, `0xC1/0xE1` and `0x80` (§2). Every one of those five header values has low nibble `0` or
`1`. So under a 9-byte frame, `X & 3` and `Y & 3` could only ever be 0 or 1.

Measured over 9677 reports:

| window | n | `X & 3` = 0 / 1 / 2 / 3 | `Y & 3` = 0 / 1 / 2 / 3 |
|---|---:|---|---|
| A | 2534 | 783 / 1192 / 486 / 73 | 399 / 884 / 322 / 929 |
| B | 2531 | 680 / 677 / 735 / 439 | 608 / 677 / 731 / 515 |
| C | 2185 | 602 / 549 / 608 / 426 | 598 / 597 / 584 / 406 |
| D | 2427 | 325 / 595 / 1031 / 476 | 454 / 448 / 369 / 1156 |

All four residues occur, in every window, in both axes. **A 9-byte frame is refuted by measurement.**
`buf[9]` is payload, the frame is 10 bytes, and the parser's own two gates agree with that. **verified**

### 1.4 The rate arithmetic that motivated the 9-byte reading, and what it actually implicates

The firmware requests 19200 baud and the request is not decorative:

* `sub_8007604` writes the literal `0x4B00` (= 19200) into the baud field of the channel-1 config
  block at `0x20000000` before initialising the port. **verified**
* `sub_8004FAC` turns that field into a divisor from the *live* RCC registers (`sub_80049E4` reads
  `RCC_CFG` at `0x40021004` and PLL registers, and returns APB1CLK at struct offset +8). At 36 MHz
  APB1 that is mantissa 117, fraction 3 — BRR `0x753`, 19200.0 exactly. **verified**

Then 19200 8N1 = 1920 B/s and a 10-byte frame caps the link at **192.0 frames/s**, while the four
capture windows re-counted here give **210.9 / 210.8 / 182.1 / 202.2 reports/s** (12.0 s each, EP 0x83,
report ID 2, 12 bytes). Three windows sit above the 10-byte ceiling.

That is a real contradiction, but it is a contradiction about the **line rate or the report-to-frame
ratio, not about the frame length**, because the frame length is settled twice over (§1.3, §1.1):

* `10 bytes × 10 bits × 210.8/s = 21 080 baud` is required. The firmware asks for 19 200.
* Reports are frame-locked, not timer-locked: `sub_80069A8` — the only function that builds a
  position report — has exactly one caller, `0x08009B5E`, inside this parser. And the windows show
  only 0.2–2.5 % lag-1 repeats, so it is not re-sending a stale report on a timer.

So one of three things is true, and this record cannot separate them offline:

1. APB1 is not what `sub_80049E4` computes (a register-layout or divisor error would move the real
   baud while leaving BRR "correct" for the assumed clock);
2. the link is not 8N1 as assumed; or
3. the panel-to-device direction is not the only source of these reports.

**What settles it:** a logic-analyser capture of the USART2 TX/RX pins across one hover, measuring
byte time. That is a device-contact instrument and is outside this record's scope. Recorded as the
open item it is, not as a licence to call the frame 9 bytes.

---

## 2. The 58-case dispatch — stride 2, and the table in full

`0x080099DE` computes `R2 = byte0 − 0xC0`, bounds-checks `R2 <= 0x39`, and executes
`TBB.W [PC, R2]` at `0x080099EC`. Thumb-2 `TBB` uses `Align(PC,4)` where `PC` is the instruction
address + 4: **base = `0x080099F0`**, and the target is `base + 2 × table[index]`.

**Stride 2 is required. Stride 1 is impossible.** With stride 1 the 58 byte values would resolve to
`0x080099F0 + value`; entry 6 is `0x1D`, which would land at `0x08009A0D` — inside the `DCB` block
itself. 46 of the 58 land in the middle of a 2-byte instruction or inside the table. With stride 2
every one of the 58 lands on a 2-byte instruction boundary (`MOVS` or `B`). **verified from the raw
bytes `0x080099F0..0x08009A29`.**

One correction to the listing's annotations: IDA labels `0x08009A56` "jumptable 080099EC cases
192,224" **and** labels `0x08009A74` with the same case list. Only `0x08009A74` is a table target —
both 0xC0 and 0xE0 carry table byte `0x42`. `0x08009A56` is the fall-through of the **default** arm
when `byte0 == 0x80`; everything else outside `0xC0..0xF9` is discarded. **verified from the bytes.**

| byte0 | tbl | target | kind written to `0x2000050D` |
|---|---|---|---|
| C0 | 42 | 9A74 | A0 |
| C1 | 26 | 9A3C | A1 |
| C2 | 28 | 9A40 | A2 |
| C3 | 2A | 9A44 | A3 |
| C4 | 2C | 9A48 | A4 |
| C5 | 2E | 9A4C | A5 |
| C6, C7 | 1D | 9A2A | — flush |
| C8 | 36 | 9A5C | A6 |
| C9 | 38 | 9A60 | A7 |
| CA–CF | 1D | 9A2A | — flush |
| D0, D2, D4, D8 | 1E | 9A2C | E0 |
| D1, D3, D5, D9 | 20 | 9A30 | E1 |
| D6, D7, DA–DF | 1D | 9A2A | — flush |
| E0 | 42 | 9A74 | A0 |
| E1 | 26 | 9A3C | A1 |
| E2 | 3A | 9A64 | 22 |
| E3 | 3C | 9A68 | 23 |
| E4 | 28 | 9A40 | A2 |
| E5 | 2A | 9A44 | A3 |
| E6, E7 | 1D | 9A2A | — flush |
| E8 | 2C | 9A48 | A4 |
| E9 | 2E | 9A4C | A5 |
| EA–EF | 1D | 9A2A | — flush |
| F0 | 3E | 9A6C | A8 |
| F1 | 40 | 9A70 | A9 |
| F2, F4, F8 | 22 | 9A34 | 60 |
| F3, F5, F9 | 24 | 9A38 | 61 |
| F6, F7 | 1D | 9A2A | — flush |
| 80 | (default arm) | 9A56 | C0, with `R1 = 1` |
| 81–BF, FA–FF | (default arm) | 9A50 → 9920 | — flush |

Every non-flushing arm is three or four instructions: set `R0` to the kind, set `R1` to 0, branch to
`0x08009A74`. **All 32 live headers in `0xC0..0xF9`, plus `0x80`, run the identical field extraction.**
The header byte carries the event class and nothing else — no length, no counter, no checksum.
**verified**

### 2.1 The canonical kind set, and the contact state it drives

`0x08009A82`–`0x08009A94` derives a three-valued contact state from the *parity* of the kind:

```
r0 = (kind & 1) ? 2 : 1;              /* LSLS r0,r0,#31; MOV.W r0,#2; IT EQ; MOVEQ r0,#1 */
if (R1 != 0) r0 = 0;                  /* R1 is 1 only on the 0x80 arm                     */
*(u8*)0x20000530 = r0;
```

Exactly: bit 0 clear → 1, bit 0 set → 2, `0x80` frame → 0. `0x20000530` is consumed by `0x08008C74`,
which on a transition to 2 clears GPIOA bit 7 (`sub_8006F38`) and on a transition to 0 sets it
(`sub_8006F28`), with a 5-count hold. So:

| `0x20000530` | kinds that produce it | reading |
|---|---|---|
| 0 | header 0x80 only | pen absent / out of range |
| 1 | A0 A2 A4 A6 A8 22 60 (even) | in range, no button |
| 2 | A1 A3 A5 A7 A9 23 61 (odd) | in range, button/tip |

**verified** for the arithmetic; **inference** for the one-word reading of each state.

Also at `0x08009A78`: the kind actually stored is `kind & 0xFE` whenever the *previous* kind was
`0xC0`. The first frame after an out-of-range frame therefore always reports as the even member of its
pair. That is the only place the parser alters a value it was sent. **verified**

---

## 3. Every field, with the bit operations and the addresses

Context base `ctx = 0x200004F0`. All writes below are `STRB` of an 8-bit value; the 16-bit fields are
two adjacent bytes that are read back with `LDRH` by the report builder. **verified**

| wire | operation (as compiled) | destination |
|---|---|---|
| `buf[1]` | `(buf[1] << 1) \| ((buf[2] >> 6) & 1)`, truncated to 8 bits | `0x2000050F` X high |
| `buf[2]` | `(buf[2] << 2) \| ((buf[9] >> 2) & 3)`, truncated to 8 bits | `0x2000050E` X low |
| `buf[3]` | `(buf[3] << 1) \| ((buf[4] >> 6) & 1)`, truncated | `0x20000511` Y high |
| `buf[4]` | `(buf[4] << 2) \| (buf[9] & 3)`, truncated | `0x20000510` Y low |
| `buf[5]` | `(buf[5] << 7) \| (buf[6] & 0x7F)`, truncated for the low byte | `0x20000512` P low |
| `buf[5]` | `buf[5] >> 1`, later `\|= contact << 5` by the report builder | `0x20000513` P high |
| `buf[7]` | `clamp((buf[7] & 0x7F) − 0x40, −60, +60)` | `0x20000514` tilt X |
| `buf[8]` | `clamp((buf[8] & 0x7F) − 0x40, −60, +60)` | `0x20000515` tilt Y |
| `buf[9]` | `(b & 0x70) ? ((b & 0x10) ? 1 : hold) : 0` | `0x20000516` contact |

The tilt clamp is compiled as an `EOR #0x7F` / `RSB #0x3F` / compare pair (`0x08009AEA`–`0x08009B12`)
that is equivalent to a signed `(v − 64)` with a `±60` clamp; the equivalence is **inference**, the
instruction sequence is **verified**. It is corroborated: across 9677 reports the tilt bytes never
leave `[−18, +59]`, inside the clamp.

### 3.1 Assembled widths

```
X16 = ((buf[1] & 0x7F) << 9) | ((buf[2] & 0x7F) << 2) | ((buf[9] >> 2) & 3)
Y16 = ((buf[3] & 0x7F) << 9) | ((buf[4] & 0x7F) << 2) | (buf[9] & 3)
P16 = (buf[5] << 7) | (buf[6] & 0x7F)
```

The `buf[2] >> 6` term written into the X high byte is redundant-but-consistent with the `buf[2] << 2`
term: bit 6 of `buf[2]` arrives as bit 8 of X by both routes. `buf[1]` bit 7 and `buf[2]` bit 7 never
reach X at all — the `STRB` truncates them. So the wire packing is **7 + 7 + 2 bits**, 16 allocated.

**Widths actually used, as opposed to allocated:**

| field | allocated | used | basis |
|---|---|---|---|
| X | 16 bits | **15 bits** (0..22352) | device's own advertised maximum, §3.2 |
| Y | 16 bits | **14 bits** (0..13970) | same |
| pressure | 15 bits | **13 bits** (0..8191) | `buf[5]` bit 6 constant 1 in 9677 samples; advertised max `0x1FFF` |
| tilt X/Y | 7 bits each | 7 bits, clamped ±60 | §3 |

### 3.2 The scale factor proves the maxima

`sub_80069A8` (mode 2, the default) multiplies X by `0x9EC0` and divides by `0x5750`, and Y by `0x6338`
and divides by `0x3692` (`0x080069DC`–`0x08006A00`). Both ratios are exactly **20/11**. And:

```
0x5750 = 22352  0x9EC0 = 40640   ratio 20/11
0x3692 = 13970  0x6338 = 25400   ratio 20/11
```

`0x9EC0`, `0x6338` and `0x1FFF` are also the three values the firmware returns in the capability reply
to host command 1 (`0x08009CB4`–`0x08009CBA`). **verified**

I tested the hypothesis against every sample: for all 9677 (X, Y) pairs in the four windows, X is
reachable as `floor(raw × 20 / 11)` for some integer `raw <= 22352`, and Y as the same for
`raw <= 13970` — **zero exceptions in 9677 reports**. That is what confirms, independently of the
descriptors, both the 20/11 transform and the two ceiling values.

The pressure ceiling `0x1FFF` (8191) is 13 bits, and the observed pressure never goes below 8192:
`buf[5]` bit 6 is set in every one of the 9677 samples, so the value the firmware assembles is
`8192 + p` where `p` is the panel's 13-bit pressure. The report builder passes it through without
subtracting the bias. **inference** — the arithmetic is verified, the claim that bit 6 is a flag rather
than the top pressure bit rests on it being constant across the whole corpus, which a device run with
a lighter touch could break.

---

## 4. The session state machine

### 4.1 The context map

| addr | name | writer | meaning |
|---|---|---|---|
| `0x200004F0` | `state` | `sub_8007604` (→1), parser (→0) | 0 ready, 1 opening/handshaking |
| `0x200004F1` | `hs_step` | parser `0x0800993E` (→1) | 0 = first 13-byte frame still owed |
| `0x200004F2` | `phase` | `sub_80075E4` (→1), `sub_800765C` (→2) | which blob has been sent; never returns to 0 |
| `0x200004F3` | `done` | parser `0x08009994` (→1) | handshake completed once |
| `0x200004F4` | `idle` | parser (→0), `sub_80075C4` (`++`) | frames since the last valid one |
| `0x200004F5` | `id_seen` | parser `0x080099B0` (→1) | a 0xA0 frame has been received |
| `0x200004F6` | `mode` | `sub_8008B68` | the negotiated mode byte M |
| `0x200004F7` | `last_hdr` | parser `0x08009A76` | previous raw header byte |
| `0x200004F8..0x20000501` | | parser `0x080099B4` | 10-byte copy of the last 0xA0 frame |
| `0x20000502..0x2000050B` | | parser `0x08009964`, `0x08009988` | 10-byte host notification buffer |
| `0x2000050C..0x20000517` | | parser + `sub_80069A8` | the 12-byte HID report buffer |

**verified** for every writer; **inference** for the names.

### 4.2 The 13-byte frame (only while `state != 0`)

When `state != 0`, the parser branches away from the normal class at `0x0800992E` and requires
`count >= 13`. It then:

1. On the first pass (`hs_step == 0`): set `hs_step = 1`, flush, return. The frame itself is *not*
   decoded — it is discarded to establish that a frame boundary was seen.
2. On later passes it reads `buf[8]` only:
   * if `buf[8] == 0` and `phase == 1`: send the blob with `M` substituted (`sub_800765C`), set
     `phase = 2`, send the 10-byte notification `02 B2 02 01 …` to the host, flush;
   * if `buf[8] == M` and `phase == 2`: set `state = 0`, `mode = 0`, `done = 1`, send
     `02 B2 02 02 …` to the host, flush.

So the handshake is a three-frame exchange and **the panel must echo the mode byte**. Nothing else in
the frame is inspected. **verified**

### 4.3 The two 4-byte words are host traffic, not panel traffic

`0x0102B202` and `0x0202B202` are `STR.W` to `0x20000502` and then handed to `sub_8006934` with
length 10. `sub_8006934` dispatches to the **host**: `sub_8006BD4` (HID report) when the USB stack is
up, otherwise `sub_8009B74` (a `55 56`-framed packet on channel 2). On the wire that is report ID
`0x02` with `B2 02 01` / `B2 02 02` in bytes 1..3 — a phase notification to the PC, not a command to
the digitiser. **verified**

This corrects the earlier record's statement that these two words are the only frames ever written to
the digitiser. **The complete set of writes to USART2 is:**

| # | payload | site | when |
|---|---|---|---|
| 1 | 31-byte blob `48 57 30 38 AA 55 55 AA …` (`0x0800A728`) | `sub_80075E4` | immediately after the port opens |
| 2 | the same blob with byte[5] replaced by `M` | `sub_800765C` | panel's first 13-byte frame with `buf[8] == 0` |
| 3 | the single byte `0x5F` | `sub_80075C4` | idle path, `state == 0 && id_seen == 0`, counted in `idle` |
| 4 | a 32-byte buffer at `0x20001565` | `sub_8008B0C` | only when `state \| id_seen != 0`, driven from a host vendor request (§5.2) |

Nothing else writes channel 1. **verified**

### 4.4 What the 31-byte blob does

Laid out as the bytes at `0x0800A728`:

```
00  48 57 30 38            "HW08"
04  AA 55 55 AA            magic; index 5 (the first 0x55) is the slot M overwrites
08  00 00 00 00 00 00      six zero bytes
0E  10 4B
10  04 00 00 00
14  00 00 D8 00
18  00 45 44              "ED" at index 25
1B  00 00 00 00
```

Those are the literal bytes; the firmware never parses the blob's content back, so what the panel
does with it cannot be read out of this image. Two facts about it are solid: it is sent twice, and the
only byte that ever differs between the two sends is index 5. **verified** for the bytes and the diff;
**unknown** for the panel-side effect.

The second send is also the trigger for `phase = 2`, and the panel's echo of `M` is the only thing
that completes the handshake. So index 5 is a parameter the panel acknowledges — a negotiated value,
whatever it means.

---

## 5. Alternative modes: what the firmware actually supports

This is where the earlier record's "nothing varies them, no acknowledgement handshake" is wrong. There
is a handshake, there is a parameter, and there is a pass-through.

### 5.1 The mode byte is set by the host, not by the firmware

`ctx[6]` (`0x200004F6`) is written by exactly one function, `sub_8008B68`, which has exactly one call
site, `0x08008764` inside the `B2` command dispatcher `sub_8008754`. That dispatcher is reached from
the USB vendor handler `sub_800A29C` on two paths:

* **`bRequest = 0xB2`**, where its payload is `{0x02, M}`: `sub_8008754(setup+2, wLength−2)` at
  `0x0800A322`; the dispatcher sees command `2` and calls `sub_8008B68(M)` (`0x08008764`), then fires
  event `0x20000000`.
* **The `B2 02`-prefixed form** at `0x0800A2B4`–`0x0800A2C6`, which routes the same dispatcher — and
  therefore the same `02 M` payload — with the length reduced by two.

Event `0x20000000` reaches `sub_8007604` and therefore re-runs the whole open sequence with the new
`M`. There is also a **`bRequest = 0xCC`** arm (`0x0800A370`) that calls `sub_8008B68(0)` and fires the
same event — a reset to the neutral mode, accepted only while `M == 0`.

The firmware never picks a value. It ships with `M = 0` (BSS) and does not validate the range. And
because `sub_8008B68` has no other caller, **no command in the `55 56` namespace on USART3 can write
`M` at all.** **verified**

One more consequence worth stating plainly: on a successful handshake the parser writes `state = 0`
**and** `M = 0` (`0x08009982`, `0x08009984`). `M` is therefore a one-shot that lives only for the
duration of a negotiation.

The default handshake therefore sends `0x55` (the constant) then `0x00`, and the panel must echo
`0x00`. Any other value of `M` is a mode the firmware would never send on its own — it only sends what
the host told it to send. **inference**, on verified bytes.

### 5.2 With `M != 0`, the host gets a raw 32-byte channel to the panel

At `0x0800A2A0`–`0x0800A2DC`:

```
if (setup[0] == 2) {
    M = sub_800750C();                       /* = *(u8*)0x200004F6 */
    if (M != 0) {
        if (setup[1] == 0xB2 && setup[2] == 2)  sub_8008754(setup+2, wLength-2);  /* command */
        else {
            memcpy(0x20001565, setup+1, 0x20);   /* 32 raw bytes from the host */
            fire event 0x400;
        }
    }
    ...
}
```

and in the main loop, event bit 10 (`0x400`, tested as `LSLS r0, r5, #0x15` at `0x0800664C`) reaches

```
sub_8008B0C(0x20001565)  →  sub_80071A8(1, 0x20001565, 0x20)
```

which writes **32 arbitrary bytes to USART2**. **verified** end to end.

So: in `M == 0` (the shipping default, and the state after every completed handshake) the host cannot
address the digitiser at all. While `M != 0` — that is, during a mode negotiation, or for as long as a
negotiation is stuck because the panel would not echo — the host can push any 32-byte sequence it
likes. That is not a hypothetical: it is compiled in, gated, and reachable from the app through a
standard vendor request. The window is narrow but it is real, and `sub_8008B0C`'s own enable test
(`state | id_seen != 0`, `0x08008B16`) is satisfied by a stuck handshake on its own.

What this does **not** establish: that any particular 32-byte sequence means anything to the panel.
The firmware does not decode the panel's reply to it, and there is no panel-side image in this repo.

### 5.3 The 0xA0 frame is an identity frame, not a position frame

`byte0 == 0xA0` takes a different arm entirely (`0x080099A0`):

```
memcpy(0x200004F8, buf, 10);
hex6(0x200004F8, buf + 6, 3);        /* three bytes → six ASCII hex digits */
*(u8*)0x2000050E = 0;
*(u8*)0x200004F4 = 0;
sub_8008C3C(0x200004F8);             /* six bytes → six halfwords at 0x20000170 */
```

`sub_8008C3C` is `LDRB`/`STRH` six times into `0x20000170..0x2000017B`. It is **not** a checksum. The
destination is the six `x` placeholders of the UTF-16 string at `0x2000015C`:

```
2000015C  5F 00 32 00 30 00 32 00 35 00 30 00 37 00 32 00 35 00 28 00   "_20250725("
20000170  78 00 78 00 78 00 78 00 78 00 78 00 29 00 00 00               "xxxxxx)\0"
```

which is one of the strings behind the USB string descriptors (the neighbouring strings are
`_Hanvon Ugee` at `0x20000142` and `_UG904_BPH0813B-A(AT32F415)1K` at `0x2000016A`). **verified**

So a `0xA0` frame supplies the three bytes that become the device's serial suffix. It also sets
`id_seen`, which suppresses the `0x5F` heartbeat and satisfies one half of the enable test for the
pass-through of §5.2 — but that pass-through additionally needs `M != 0`, so an identity frame on its
own is not enough. **verified**

### 5.4 The honest answer to "is there an alternative protocol mode?"

**Yes on the device side, unknown on the panel side.**

* The firmware accepts a much wider header alphabet than the captures show: 32 live header values
  across four families (`C0–C9`, `D0–D9`, `E0–E9`, `F0–F9`) plus `0x80`, mapping onto 17 distinct
  kinds. Four captures exercised three kinds. **verified**
* The firmware has a host-settable, panel-acknowledged mode byte, and a 32-byte raw channel that only
  exists when that byte is non-zero. **verified**
* The firmware has a second host-facing report format (report ID 9, `0x0800A1B8`) reachable through
  report mode 1, and a third (mode 4, `0x08006962`) — both selected by host command `0xB0`, neither
  present in the captures. **verified**
* There is **no** evidence of a baud, sample-rate or report-rate register anywhere in the image. No
  code path writes a baud other than 19200 for channel 1 (`0x4B00` at `0x08007614`), and no code path
  reads or writes anything that looks like a rate divisor after init. **verified by exhaustion of the
  write sites.**

"The panel cannot" is not supported by any of this, and is not claimed.

---

## 6. Information rate, and what would have to change

**Present frame: 10 bytes = 80 bits on the wire** (8N1, so 100 bit-times).

| bytes | content | bits |
|---|---|---|
| 0 | header: event class only | 8 (≈5 of information; 33 of 256 values accepted) |
| 1–2 | X, 7+7 of it | 16 (15 used) |
| 3–4 | Y, 7+7 of it | 16 (14 used) |
| 5–6 | pressure, 13 of 15 | 16 (13 used) |
| 7 | tilt X, ±60 | 8 (7 used) |
| 8 | tilt Y, ±60 | 8 (7 used) |
| 9 | X hi 2, Y hi 2, 3 button bits, 1 spare | 8 (4–7 used) |

Payload is 48 bits of position/pressure/tilt in 80 bits of frame: **60 %**, and 27.8 bits of that is
X and Y alone.

At 19200 8N1 the hard ceiling is **192.0 frames/s** and therefore 192 position samples per second,
whatever the panel can produce. The measured 182–211 reports/s sits at or above that ceiling — see
§1.4, which is why the line rate is the open question, not the frame.

To carry more position samples, one of these has to give, in ascending order of how much of the frame
it costs:

1. **Drop the tilt bytes** (16 bits): 8-byte frame → 240 frames/s at 19200, a 25 % gain. Costs tilt,
   which the HID descriptors already declare as a separate 7-bit field and which a patch could
   synthesise as zero.
2. **Drop byte 9** by packing the 2+2 high bits into the spare bit of `buf[1]`/`buf[3]` (both have
   bit 7 unused): 9-byte frame → 213 frames/s, +11 %, and it is the only change here that the panel
   would have to make.
3. **Delta-encode X and Y.** Consecutive-sample deltas in the captures are small (§1.3 windows show
   stationary or slow motion), so a 12-bit delta pair plus a 13-bit pressure and 8 bits of status fits
   in 6 bytes → 320 frames/s. This is a protocol change on both sides and has no support in the
   firmware today.
4. **Raise the baud.** 38400 with the present frame gives 384 frames/s and needs no format change at
   all — but the firmware would have to be patched at `0x08007614`, and whether the panel follows is
   unknowable from this image.

Every one of those is a two-sided change: the firmware can only read what the panel sends. The
firmware-side cost is small in all four cases — the parser is one function and the flush-per-frame
architecture means a shorter frame is a changed constant, not a new state machine. **inference**

---

## 7. What is still open, ranked by what would close it

| # | open | closed by |
|---|---|---|
| 1 | The real USART2 line rate (19200 configured vs ≥ 21100 implied) | logic analyser on the TX/RX pins, one hover |
| 2 | What `M` means to the panel | device run: set `M` via vendor request `B0/B2`, watch the frame rate and header alphabet |
| 3 | Whether the 32-byte pass-through is accepted by this panel | device run, gated |
| 4 | The `D0`/`F0` header families — what produces them | panel firmware, or a device run that provokes them |
| 5 | Whether `buf[5]` bit 6 is a flag or the top pressure bit | a capture at the lightest possible touch; the corpus has it constant |

---

## What this does not grant

This record is a reading of a firmware image and four packet captures. Nothing here authorises a
device write, a flash, a DFU entry, a baud change, a vendor request to a real tablet, or any change to
`artifacts/`. §5.2 describes a pass-through that exists in the compiled firmware; describing it is not
permission to exercise it, and exercising it needs an active decision granting `device-write`. §1.4
records a contradiction this record could not close; it is a prompt for an instrument, not evidence
that the frame is shorter, that the baud is higher, or that either can be changed safely. No rate
figure here is a target: 210.8 reports/s is what four twelve-second windows contained, measured off
the host's interrupt pipe, and it says nothing about what the digitiser can be made to do.
