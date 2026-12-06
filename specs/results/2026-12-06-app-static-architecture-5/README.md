---
id: XPD-RES-2026-12-06-app-static-architecture-5
kind: research
title: "IT850B application, pass 5: USART2 runs at 19200 8N1, SystemCoreClock is 72 MHz, and the serial line — not the digitizer — is the measured ceiling"
scope: [firmware, report-rate, transport, latency]
lifecycle: active
reviewed: 2026-12-06
date: 2026-12-06
baseline: XA-f6e8eb565043
evidence:
  - "static: specs/results/2026-12-06-app-static-architecture-4/README.md"
  - "static: artifacts/manifests/XA-533566435270-deco-mw-app-callgraph.md"
  - "static: artifacts/manifests/XA-366727b52228-deco-mw-app-facts.md"
  - "device: artifacts/manifests/XA-0f845c07784c-p1-a.md"
  - "device: artifacts/manifests/XA-3e8862e5299b-p1-b.md"
---

Grades: **verified** (read from disassembly, arithmetic closed), **inference**, **unknown**.

---

## 0. The headline, and where it came from

**USART2 — the digitizer link — is configured for 19200 baud, 8N1.** Verified from an instruction
immediate, not inferred:

```
sub_8007604:                        ; pen open
  08007606  LDR  R0,=byte_200004F0  ; pen context
  0800760a  STRB R1,[R0]            ; mark active
  0800760e  BL   sub_8006F58        ; channel 1 line control
  08007612  MOVS R0,#1              ; channel 1 = USART2
  08007614  MOV.W R1,#0x4B00        ; *** 19200 ***
  08007618  BL   sub_8006B28        ; store baud into the channel config
  0800761c  MOVS R0,#1
  0800761e  BL   sub_8007000        ; bring the UART up
```

`sub_8006B28(ch, value)` stores `value` at `0x20000000` (ch 1) or `0x20000010` (ch 2) — that is the
channel config whose `[0]` field `sub_8004FAC` divides into the BRR calculation. **`sub_8006B28` is a
baud setter, not a callback registrar**; pass 4 said otherwise and that is corrected here.

This was proposed as an unverified hypothesis and it has survived contact with the bytes. The
arithmetic below follows from it, not the reverse.

---

## 1. The number closes the gap

8N1 is ten bits per byte. 19200 baud gives **1920 bytes/s**.

| Frame size | Frames/s | Period |
|---|---|---|
| 9 bytes (short form, 90 bits) | **213.33** | **4.6875 ms** |
| 10 bytes (the `0xA0` form, 100 bits) | 192.00 | 5.208 ms |
| 13 bytes (extended form) | 147.69 | 6.771 ms |

Measured baseline: **~4.74 ms / ~211 Hz**.

```
4.74 ms × 19200 bit/s = 91.0 bits per report
```

**Ninety-one bits.** A 9-byte 8N1 frame is ninety bits. The observed period is one bit — one tenth of
a byte — longer than the theoretical back-to-back 9-byte frame.

That is not a coincidence, and it is not a loose fit. It means the line is carrying **continuous
back-to-back 9-byte frames with essentially zero inter-frame gap**: utilisation
`211 / 213.33 = 98.9 %`.

**The serial line is saturated.** Whatever the digitizer can produce, USART2 at 19200 cannot carry
more than 213 frames/s, and the device is running at 98.9 % of that.

### What this does to the candidate set

| Candidate | Before | Now |
|---|---|---|
| **B5 serialisation on USART2** | standing, unquantified | **leading, quantified, near-saturated** |
| B1 digitizer event rate | leading | **not required to explain the ceiling** — the line binds first |
| B2 USB frame pacing | refuted | refuted (unchanged) |
| B6 RTOS tick | refuted | refuted (unchanged) |
| Coalescing / flag merge | mechanism found | present but irrelevant while the line is the constraint |
| Ring overflow, busy drop | mechanisms found | loss amplifiers, not the rate |

The honest statement: **the observed ceiling is explained by the serial link at 19200, at 98.9 %
utilisation, without needing any assumption about the digitizer at all.** That is the strongest
supported claim this project has produced on the report-rate question.

What it does **not** establish: how fast the digitizer could go if the line were faster. It may be
capable of far more, or 213 Hz may be its own limit and 19200 was chosen to match. **That distinction
decides whether the ceiling is fixable in firmware.** It is not answerable from this image.

---

## 2. SystemCoreClock = 72 MHz — derived, not read

`sub_8004BD8` is `SystemCoreClockUpdate`. It reads `CRM_CFG` (`0x40021004`), selects on `CFG & 0xC`,
and for the PLL path decodes:

- `PLLSRC` = `CFG & 0x10000` → source = HSE
- `PLLXTPRE` = `CFG & 0x20000` (tested by `LSLS #0xE`) → HSE or HSE/2
- multiplier = `UBFX(CFG, 0x12, 4)` + 2 (or +1 when the field reads `0xF`)
- `SYSCLK = base × multiplier`

`SystemInit` (`sub_8004CCC`) writes `CFG = (CFG & 0x1FC0FFFF) | 0x110000`:

- bit 16 `PLLSRC` = 1 → HSE
- bit 17 `PLLXTPRE` = 0 → HSE not divided
- bits [21:18] = `0b0100` = 4
- field ≠ `0xF` → offset +2 → **multiplier 6**
- `SYSCLK = 12 MHz × 6 = 72 MHz`

Cross-check: `sub_800A084` accepts exactly 48/72/96/120/144 MHz, and `0x44AA200` = 72 MHz is in that
list. **Two independent routes to the same number.** HSI is 8 MHz (`0x7A1200` in the HSI branch) and
HSE is 12 MHz (`0xB71B00`) — both read off the update routine, so the constants are not guessed.

Consequences: **APB1 = 36 MHz**, APB2 = 72 MHz. USART2/3 are on APB1 → their input clock is 36 MHz.
`sub_8004FAC` confirms this by special-casing `0x40013800` (USART1, APB2) to read a different clock
field from the same descriptor.

**`XQ-06` is answered.** Per-report headroom: two float multiplies plus a 3-word FIFO push at 72 MHz is
sub-microsecond. Compute was never the constraint and now that is quantitative rather than assumed.

---

## 3. The report path, and the bit-19 contradiction — revised reading

Pass 4 found bit `0x80000` has no producer and concluded `sub_8009D54` is statically unreachable.
That stands as a static fact. Chasing the digitizer path has now produced a better explanation of the
*runtime* path, which changes what `sub_8009D54` must be.

**The digitizer is opened by a host command.** In `sub_800A29C` — the vendor OUT-command handler —
case `0xB2` with sub-byte `0x02` forwards to `sub_8008754`, which sets thread flag `0x20000000`
(bit 29). The main loop's bit-29 branch calls `sub_8007604` — the routine in §0 that sets 19200 and
brings USART2 up.

```
host → EP 0x03 OUT → sub_800A29C (cmd B2 02) → sub_8008754 → flag 0x20000000
  → main loop bit 29 → sub_8007604 → baud 19200 → sub_8007000 → USART2 live
  → digitizer streams → RX ISR → ring → parser sub_800990C → …
```

So the pen link is **enabled by the host**, not autonomously by the device. That matches the observed
behaviour that a tablet which is not being read returns nothing.

**What remains unexplained is narrower than pass 4 stated.** `sub_8009D54` calls
`driver[0x14](otg, 0x83)`. `0x83` is an *endpoint number*. A hook invoked with an endpoint number is a
**flush/prime** call, not a report builder. The plausible reading is that `sub_8009D54` is a
maintenance path (prime EP 0x83 after configuration) that this firmware simply never triggers, while
the real reports leave through `sub_8009F8C` → `sub_8006B40` → `sub_800A140` → `sub_8009E3C`
reached from a different caller I have not yet located.

**Not resolved. Recorded as the leading open item.**

---

## 4. Loss mechanisms, judged

Three mechanisms are now verified. The question the owner asked is whether they lose *samples*, so
each gets a judgement rather than a mention.

**(a) Thread-flag coalescing.** RTX flags are sticky and OR-accumulated; two events raising the same
bit between wakeups merge into one service. **Does it lose pen samples?** Only if two UART frames are
parsed inside one loop iteration. At 19200 a frame arrives every 4.69 ms; the loop's work per wakeup is
a few thousand cycles at 72 MHz, well under 4.69 ms. **Unlikely to trigger in normal operation** — but
it is unconditional and there is no counter, so a single slow handler (a float path, a USB descriptor
build) can silently swallow a sample. It is a latent defect, not an active one.

**(b) UART ring overflow.** 256-byte rings, flush on `0xFF`, and `sub_8007108` **clears the whole
ring** on overflow rather than truncating. 256 bytes = 28 nine-byte frames = 131 ms of headroom at
19200. **Does it lose samples?** Only after 131 ms of the consumer being starved. Because the loop is
flag-driven and fast, this should not fire in steady state. It would fire on a blocking call in the
consumer. **Latent, with a large margin.**

**(c) USB busy drop.** `sub_8009F8C` drops a send when the interface busy flag is set and returns 0.
**Does it lose samples?** Here the arithmetic bites: the interface admits **one report in flight**, and
the line produces one frame every 4.69 ms. If the host polls slower than 4.69 ms, reports queue behind
the busy flag and are **dropped silently**. So this is the one loss mechanism that can be *active* —
and it depends on `bInterval`, which is exactly the value that pass 1 recorded as 1 ms from a capture
whose blob is now missing.

**So the three mechanisms, in order of real risk: (c) active-if-`bInterval` is slow, (a) latent and
unbounded, (b) latent with a 131 ms margin.**

---

## 5. Quantitative bottleneck model

All figures from §0–§2 unless marked.

| Stage | Rate limit | Utilisation at 211 Hz | Verdict |
|---|---|---|---|
| Digitizer production | unknown | — | **not binding, or exactly binding — indistinguishable** |
| USART2 serialisation @19200 8N1 | **213.33 frames/s** | **98.9 %** | **binding** |
| RX ISR `sub_8004EC4` entry | ~1 µs at 72 MHz | <0.03 % | free |
| Ring buffer 256 B | 28 frames of burst | — | 131 ms margin |
| Parser `sub_800990C` | <2 µs at 72 MHz | <0.05 % | free |
| Flag latch | one service per bit per wake | — | lossy, counter-less |
| Coordinate transform `sub_800A1B8` | two FP muls | negligible | free at 72 MHz |
| FIFO push `sub_800652E` | 3 words, word-padded | negligible | free |
| USB EP in-flight | **one** | — | drop-on-busy |
| USB frame pacing | 1 ms nominal | — | needs `bInterval` |

**The model has one hard ceiling at 213.33 and one soft ceiling at the USB side.** Everything else is
three orders of magnitude away from mattering.

Predicted throughput if the serial rate were raised, holding everything else:

| Baud | 9-byte frames/s | vs measured 211 Hz |
|---|---|---|
| 19200 (stock) | 213.33 | **current** |
| 38400 | 426.67 | 2.0× |
| 57600 | 640.00 | 3.0× |
| 115200 | 1280.00 | 6.0× |
| 230400 | 2560.00 | 12.1× |

These are **serialisation ceilings only**. They are upper bounds, not predictions of achieved rate,
because the digitizer's own maximum is unknown and may bind far below 1280.

---

## 6. Optimisation opportunities

Each with prerequisite and uncertainty, as asked. None is recommended yet — the second row is the one
that decides whether any of this is worth doing.

| # | Change | Expected benefit | Prerequisite | Uncertainty |
|---|---|---|---|---|
| O1 | Raise USART2 baud (`MOV.W R1,#0x4B00` → higher) | ceiling scales linearly per the table above | patch + flash; `device-write` grant | **digitizer may not follow.** If it is fixed-rate, no gain at all. **This is the gate.** |
| O2 | Determine the digitizer's maximum output rate | decides whether O1 has any value | device-side measurement or a datasheet | may be unobtainable |
| O3 | Add a report counter / drop counter | converts silent loss into a measurement | patch | none technically |
| O4 | Deepen the EP in-flight queue (more than one) | removes drop-on-busy if `bInterval` is slow | patch + host tolerance | USB FS allows queueing; risk unknown |
| O5 | Replace clear-on-overflow with truncate-and-flag | preserves partial data under stress | patch | only matters if (b) ever fires |
| O6 | Reduce ring overflow headroom need | marginal | — | not worth it; 131 ms is ample |
| O7 | Byte-granular FIFO push instead of word | saves 2 bytes/report on a 10-byte frame | patch | irrelevant at any plausible rate |

**O1 without O2 is a coin flip.** The measured 98.9 % utilisation proves the line is saturated; it
does **not** prove the digitizer is faster than 213 Hz. A device that emits exactly one report per
4.69 ms and a device emitting as fast as the wire allows look *identical* from the host side at
saturation. Separating them needs either the digitizer's datasheet or a cycle where the baud is raised
and the result observed.

---

## 7. Still open

1. **The `sub_8009D54` / bit-19 question** — now narrowed to "which caller drives `sub_8009F8C`",
   not "is the report path dead".
2. **The `0x200015E4` table installer** — the per-id EXINT handlers are still unnamed, so the pen
   event id is still unknown.
3. **USART3's baud** — `sub_8006B28` is called exactly once, for channel 1. Channel 2's config is
   never explicitly set, which means it comes from `.bss`/`.data` and is probably zero. Whether
   USART3 is used at all at runtime is unresolved; if its baud is genuinely 0 the channel cannot
   function, which would mean the `0x55 0x56` parser is unreachable in practice.
4. **`bInterval`** — needed to size the drop-on-busy risk; the original capture blob is absent.

---

## 8. Method note

The baud was found by searching for the value as an **instruction immediate** after two data-shaped
searches returned nothing. `MOV.W R1,#0x4B00` does not encode `0x4B00` anywhere in the image as data —
a literal-value scan of the binary was structurally incapable of finding it. The lesson is the same one
pass 4 taught: the instrument, not the artifact, was the limit.

---

## What this does not grant

No device operation, no write, no protection change, no hardware modification. Everything above is
derived from a preserved artifact. `XD-06`/`XD-07` remain `active` with `grants: []`; every sensitive
gate class is ungranted. The stock archive is unmodified and `bun run scripts/acq/verifyStock.ts`
reports `archive intact — 0 findings`.
