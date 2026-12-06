---
id: XPD-RES-2026-12-06-campaign-w4-pacing
kind: research
title: "The MCU cannot pace the digitiser: USART2 has no CTS/RTS, no XON/XOFF and no poll, so 98.9 % is frame shape rather than line pressure"
scope: [firmware, transport, report-rate, serial]
lifecycle: active
reviewed: 2026-12-06
date: 2026-12-06
baseline: XA-f6e8eb565043
evidence:
  - "static: specs/results/2026-12-06-campaign-unlock-scatterload/README.md"
  - "static: scripts/fw/scatterLoad.ts"
  - "static: specs/results/2026-12-06-app-static-architecture-6/README.md"
  - "device: artifacts/manifests/XA-f6e8eb565043-deco-mw-main-flash-second.md"
---

Grades: **verified**, **inference**, **unknown**.

Inputs treated as given, not re-derived: the 19200 8N1 link under test is USART2 (`0x40004400`),
channel 1; the measured cadence is one 9-byte frame per 91.0 bit-times. Everything below is a
register-level statement and holds regardless of which device is wired to the port.

---

## 0. The one question

A stable cadence is produced by both candidate explanations. The discriminator asked of the firmware
is narrower: **can this code make the sender slow down at all?** Three mechanisms exist for that —
hardware flow control, software flow control, and a request/response protocol in which the sender only
emits when asked. Each is checked below, and the answer to all three is no.

---

## 1. CR3 is `0x0000` on both channels and no code can change it — verified

`sub_8004FAC` @ `0x08004FAC` is the only routine that writes CR2 and CR3. Its merge, instruction by
instruction:

| Register | Instructions | Effect |
|---|---|---|
| CR2 `+0x10` | `08004fb4 LDRH R0,[R1,#6]` · `08004fb6 LDRH R1,[R4,#0x10]` · `08004fb8 BIC.W R1,R1,#0x3000` · `08004fbc ORRS` · `08004fc2 STRH` | `CR2 = (CR2 & ~0x3000) \| halfword[cfg+6]` — clears bits 12/13, then ORs the **whole** halfword from the struct |
| CR1 `+0x0C` | `08004fc4..08004fd4`, mask `0xE9F3` | `CR1 = (CR1 & 0xE9F3) \| cfg[+4] \| cfg[+8] \| cfg[+0xA]` — clears RE(2), TE(3), PEIE(9), PS(10), M(12) |
| CR3 `+0x14` | `08004fd6..08004fe0` | `CR3 = (CR3 & ~0x0300) \| halfword[cfg+0xC]` — clears bits 8/9, then ORs the struct field |
| BRR `+0x08` | `08004fe2..08005040` | computed from PCLK (`sub_80049E4` reads RCC CFGR) and `cfg[+0]` |

The register offsets are not assumed: `sub_8004F7E` @ `0x08004F7E` selects its target register from a
field index (`08004f8a UBFX.W R4,R1,#5,#3`; index 1 → `+0x0C`, index 2 → `+0x10`, else `+0x14`), which
fixes `+0x0C` as CR1, `+0x10` as CR2 and `+0x14` as CR3. That `+0x14` bits 8/9 are RTSE/CTSE is the
STM32F1-family definition; the AT32F415 is documented against the same USART map — **inference** on
the bit meaning, **verified** on which bits the routine touches.

The struct itself, from the scatter-load image (`scripts/fw/scatterLoad.ts`, whose output is anchored
to the independently captured `09 02 5B 00 …` configuration descriptor):

```
0x20000000  00 c2 01 00 | 00 00 | 00 00 | 00 00 | 0c 00 | 00 00
            baud 115200    +4      +6      +8      +A=RE|TE  +C = 0x0000   ← USART2
0x20000010  00 c2 01 00 | 00 00 | 00 00 | 00 00 | 0c 00 | 00 00
            baud 115200    +4      +6      +8      +A=RE|TE  +C = 0x0000   ← USART3
```

**`cfg+0xC` is `0x0000` on both channels.** Therefore `CR3 = (0 & ~0x300) | 0 = 0`: RTSE = 0,
CTSE = 0, and equally HDSEL = 0, IREN = 0, SMEN = 0, DMA bits 6/7 = 0. `cfg+6` is also `0x0000`, so
CR2 carries no STOP/LINEN configuration.

Nothing can overwrite it afterwards — **verified**:

- the image contains exactly four code references to `0x20000000`: `08006b30`/`08006b36`
  (`sub_8006B28`, which stores a 32-bit baud at `cfg+0` only), `08007068` (loads the pointer as
  USART2's cfg), `080070de` (loads `cfg+0x10` as USART3's cfg);
- no literal `0x2000000C` or `0x2000001C` exists anywhere in the image;
- no code forms an `+0xC` offset from that base — `sub_8006B28` is the only function that
  pointer-arithmetics it, and it uses `+0x10` (to reach channel 2's slot), never `+0xC`;
- the struct's only initialiser is the scatter-load entry whose output is dumped above.

**Verdict (a): hardware flow control cannot be asserted on USART2 — or on USART3.** Not "is not
currently asserted"; `RTSE`/`CTSE` are never set by any reachable path.

---

## 2. The flow-control pins are ordinary GPIO — verified configuration, inference on the pin map

`sub_8007000` brings up a channel. Both branches, in order:

| arg | calls | register effect |
|---|---|---|
| 1 (USART2) | `0800709a sub_8006C94(0x26,5)` · `0800709e sub_80047D2(1,4)` · `080070a6 sub_8006ECA(1,4,1)` · `080070cc sub_80049B4(1,1)` · `080070d4 sub_8004984(0x20000,1)` | store-clock message `{0x26,5,…}`; APB2ENR/CRM `\|= 1<<4` (twice); AFIO clock `\|= 1`; APB1ENR `\|= 1<<17` |
| 1 (USART2) | `080070be sub_8006EA4(0x40010800,2,0)` · `080070c8 sub_8006EA4(0x40010800,3,1)` | **GPIOA pin 2, pin 3** |
| 1 (USART2) | `080070e2 sub_8004FAC(USART2,0x20000000)` · `080070f0 sub_8004F7E(USART2,0x525,1)` · `080070f8 sub_8004F30(USART2,1)` | cfg merge; CR1 `\|= RXNEIE`; CR1 `\|= UE` |
| 2 (USART3) | `08007020 sub_8006C94(0x27,5)` · `0800702a sub_80047D2(1,8)` · `08007032 sub_8006ECA(1,8,1)` · `08007056 sub_80049B4(1,1)` · `0800705e sub_8004984(0x40000,1)` | store-clock message `{0x27,5,…}`; APB2ENR/CRM `\|= 1<<8` (twice); AFIO; APB1ENR `\|= 1<<18` |
| 2 (USART3) | `08007048 sub_8006EA4(0x40010C00,10,0)` · `08007052 sub_8006EA4(0x40010C00,11,1)` | **GPIOB pin 10, pin 11** |
| 2 (USART3) | `08007074 sub_8004FAC(USART3,0x20000010)` · `08007082`, `0800708a` | cfg merge; RXNEIE; UE |

Mode decode, derived from `sub_8004268` (the CRL/CRH nibble writer) rather than assumed:

| helper | argument | CRL/CRH nibble | meaning |
|---|---|---|---|
| `sub_8006EA4(port,pin,0)` | — | `0xA` = MODE 10, CNF 10 | **AF push-pull output, 2 MHz** |
| `sub_8006EA4(port,pin,1)` | — | `0x4` = MODE 00, CNF 01 | **input floating** |
| `sub_8006E78(port,pin,1)` | mode index 1 | `0x1` = MODE 01, CNF 00 | **GP push-pull output, 10 MHz** |

So the four pins that carry data are `PA2` = AF output, `PA3` = input, `PB10` = AF output,
`PB11` = input. Mapping those to TX/RX is **inference** from the STM32F1-family default pinout
(`PA2`/`PA3`, `PB10`/`PB11`), and it is supported by the direction assignment: the only AF *outputs*
in the image sit on the pins the family calls TX.

**No CTS or RTS pin is ever programmed as an alternate function.** `sub_8006EA4` has exactly four call
sites in the whole image — the four listed above. Every other pin configuration uses
`sub_8006E78(port,pin,1)` or a bare BSRR write:

| site | pin | use |
|---|---|---|
| `0800871a`, `08008722` | GPIOA 0, 1 | **USART2's CTS/RTS pair, as plain outputs** |
| `08006828` | GPIOA 12 | output |
| `08006af6`, `08006f14` | GPIOA 5, 7 | outputs |
| `08008722` | GPIOB 2 | output |
| `080068d6`, `080068f4` | GPIOB 14, 13 | **USART3's CTS/RTS pair, as plain outputs** |
| `0800a168` | GPIOB 15 | read as an input, never as AF (`sub_8006E34`) |

`PA0`/`PA1` are not idle decoration. `sub_8007604` (pen open) drives them as a wake/reset pulse
before the first frame — **verified**:

```
0800762c  BLX sub_8006EDA        ; PA0 = 1
08007634  BLX sub_8006EDA        ; PA1 = 0
08007636  MOVS R0,#0x64 ; BL sub_8008630   ; 100 ms
08007642  BLX sub_8006EDA        ; PA1 = 1
08007644  MOV.W R0,#0x3E8 ; BL sub_8008630 ; 1000 ms
08007650  B.W sub_80075E4        ; then the 31-byte frame
```

`PB13`/`PB14` are driven by host-protocol state (`byte_200004AC`), not by any USART.

**Verdict (a), restated at pin level:** the two pins that would have to be `CTS`/`RTS` to make hardware
flow control possible are spent on a handshake pulse and a host-protocol line. Even if `CTSE`/`RTSE`
were set, no ready signal is wired to them.

---

## 3. Software flow control: absent — verified by absence

- The receive ISR `sub_80004EC4` @ `0x08004EC4` is byte-blind: read DR (`sub_8005048`), store into the
  256-byte ring `unk_200010C0` at `byte_2000054E`, increment with a wrap at `0xFF`
  (`08004ee8..08004ef0`), call the per-byte callback `off_20000554` (installed by
  `sub_8007138(1, sub_8009878)` at `08006b0e`). No value test, no echo, no reply.
- The frame parser `sub_8000990C` tests only protocol bytes: `0x55` header (`080099b0`), `0xA0`
  (`080099a2`), and length bounds `9` / `0xD` (`0800992a`, `08009948`).
- A byte-pair scan of the entire 128 KB image for 16-bit `CMP Rn,#0x11` / `#0x13` returns 31
  candidates; the ones inside disassembled code are all elsewhere — `0x08009C00` is a 20-case switch
  bound in the host-side packet parser, `0x0800667A` is a counter compared against `0x13`. Nothing in
  the USART paths, nothing anywhere that tests a received byte for `XON`/`XOFF`.
- No window or credit exists either: the ring has no backpressure, and an overflow silently overwrites
  (`08004ee8..08004ef0`). Transmit is a busy-wait on TXE (`sub_8004F44(uart,0x80)`), which throttles
  only the MCU's own writing.

---

## 4. Everything the MCU ever sends on the 19200 link — verified enumeration

`sub_80050E0` @ `0x080050E0` is the **only** instruction sequence that writes a USART data register
(`BFC.W R1,#9,#0x17` then `STRH R1,[R0,#4]`). Its only callers are `08007170` and `08007190`, inside
`sub_800715C` (blocking send of one byte, channel argument). `sub_800715C` is reached from three
places; the block sender `sub_80071A8` from four. The complete set of MCU → USART2 transmissions:

| # | site | payload | trigger | grade |
|---|---|---|---|---|
| 1 | `080075ee` (`sub_80075E4`) | 31 B constant at `0x0800A728` | tail of pen-open `sub_8007604` | verified |
| 2 | `0800766a` (`sub_800765C`) | 31 B RAM at `0x2000028B`, byte `+2` patched | parser: received frame `[8] == 0` while state == 1 (`08009950..0800995a`) | verified |
| 3 | `080075d6` (`sub_80075C4`) | 1 B `0x5F` | pen-session task, gated on pen flags and two counters (`08007b1e..08007b2e`) | verified site; recurrence **unknown** |
| 4 | `08008b1e` (`sub_8008B0C`) | 32 B from a caller buffer | state machine `08006594`, only while pen flags are set | verified |

None of them is a poll in any evidenced sense: no transmission is contingent on a report *not* having
arrived, no report is preceded by a request, and no acknowledgement is sent per report. #3 is the only
candidate for anything periodic, and it is a bounded retry pulse — `sub_80075C4` increments
`byte_200004F4` on every send, and the supervisor re-initialises the port once that counter reaches
`0xB`. Whether the pulse repeats at a fixed interval in steady state is **unknown** and does not
change the flow-control answer, because a 1-byte emission neither gates nor credits the sender.

**Correction to the working premise — verified.** The two `02 B2 02 01` / `02 B2 02 02` words that
were read as the initial digitiser frames are not sent on the 19200 link. They are assembled into a
**host-bound** payload: `0800995e LDR R0,=0x102B202` and `08009980 LDR R1,=0x202B202` are stored at
`0x20000502` and handed to `sub_8006934`, which routes to USB HID (`sub_8006BD4`) or to the USART3
`0x5655` framing (`sub_8009B74`). The constants live at `0x08009B6C`/`0x08009B70` for exactly that
purpose. The frames that actually leave on USART2 are #1 and #2 above.

---

## 5. Verdicts

- **(a) Hardware flow control on USART2 — no.** `RTSE`/`CTSE` are cleared and ORed with a constant
  `0x0000`; the pins that would carry `CTS`/`RTS` are configured as plain GPIO and used for a handshake
  pulse. *verified*
- **(b) Software flow control — no.** No `XON`/`XOFF` handling, no credit window, no pause/resume, no
  backpressure anywhere on the receive path. *verified*
- **(c) Polling the digitiser — no.** The MCU never asks for data. It parses whatever arrives, per byte,
  in an ISR plus a per-byte callback, and its four transmissions are one-time or condition-driven.
  *verified*
- **(d) Free-running from the MCU's perspective — yes.** Nothing this firmware executes can inform the
  sender that it should slow down. *verified as a capability statement about the firmware; the
  device's actual behaviour is not established here*

---

## 6. What this does, and does not, say about H-TRANSPORT vs H-SOURCE

Three things follow and one thing does not.

**Follows, first:** any reading in which the cadence is *MCU-driven* is dead. There is no request that
could set a period, no acknowledgement that could space frames, no gate that could throttle them. A
stable 91.0-bit period cannot be produced by this code's transmit activity.

**Follows, second:** the "98.9 % of serialisation" figure is arithmetic about frame shape, not a
measurement of pressure. Nine bytes at 8N1 is 90 bit-times; a frame that repeats every 91.0 bit-times
is one frame plus one idle bit. If both UARTs in the link run at 19200 — the ordinary design when two
UARTs talk to each other — then 98.9 % is simply what a back-to-back 9-byte frame looks like, and the
percentage says nothing about whether the sender *wanted* to go faster. Reading it as saturation
requires assuming the sender is faster than the line before the measurement starts.

**Follows, third:** and that assumption has a cost, because with no flow control a sender that is
genuinely faster than the line does not present a clean cadence — it overruns. A source clocked
marginally faster than 19200 would collide with its own previous frame, and the MCU's single-byte
receive register would produce overrun and framing errors, not 213 clean frames per second. So
H-TRANSPORT, in its strong form ("the digitiser would go much faster, the link only just keeps up"),
predicts a failure mode this firmware has no mechanism to prevent and no trace of a handler for.
This is an argument, not a proof: the digitiser may hold a FIFO, may drop silently at its own end, or
may be clocked at almost exactly the line rate by design.

**Does not follow:** that H-SOURCE is correct. The absence of flow control is necessary but not
sufficient evidence for it. A self-paced controller is exactly as consistent with this firmware as a
paced one would be, because this firmware could not pace anything if it tried. What the static
evidence removes is one *specific* transport story — "the MCU throttles the digitiser, therefore the
rate is the MCU's choice" — and one *specific* source story — "the cadence is the MCU requesting
reports". Everything else remains open, and the discriminator is now the digitiser's own timing, which
no amount of firmware reading will supply.

What would settle it, in ascending cost: re-run the existing 19200 setting against a capture of the
digitiser's TX line with the MCU's TX disabled (separates "sender's period" from "line's period"
without touching firmware); or the baud experiment the campaign already has open — the same struct
holds 115200 on the same port, one field away. If the cadence is unchanged at a higher baud, the
source owns the clock; if it tightens toward the new serialisation time, the line was the limiter at
19200. Both are `device:` instruments.

---

## 7. Coverage and open items

- The text listing covers `0x08003970`–`0x0800A4C0` (all functions at or above that address). The
  `0x08000178`–`0x08003970` region — C runtime, reset path, USB core — was checked only by raw-byte
  scans of the dump, not line by line. Every USART-touching function is in the listed range, so the
  flow-control conclusions do not rest on the unscanned region.
- **Unknown:** the interval, if any, of the `0x5F` pulse (#3) in a steady pen session; whether
  `PA0`/`PA1` are a reset, a power enable or a wake line; which physical device sits on each of
  `USART2`/`USART3` (the task premise is taken as given); the digitiser's own baud and clock source;
  whether the `0x4B10` (19200) halfword inside the `0x0800A728` frame is a rate hint to the far side
  — it is present and it is not explained here.
- **Inference retained:** family bit meanings on `+0x14`; the `PA2`/`PA3`, `PB10`/`PB11` signal map.
  Both are consistent with the direction assignment the firmware itself makes, and neither is needed
  for the verdicts above.

---

## What this does not grant

No device operation was performed and no firmware modification was made. Everything here was read
from the local dump and listing; no port was opened, no baud was changed, no write was issued. Nothing
in this dossier authorises a device write, a baud change, or a flashing operation, and no conclusion
about the digitiser's behaviour is claimed beyond what the firmware's own capability allows.
