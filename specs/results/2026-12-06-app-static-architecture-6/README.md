---
id: XPD-RES-2026-12-06-app-static-architecture-6
kind: research
title: "IT850B application, pass 6: bInterval is not recoverable from the artifact, the frame-to-report mapping is many-to-one by construction, and the 98.9 % figure is re-read as a sized line rather than a throttled stream"
scope: [firmware, report-rate, transport, usb]
lifecycle: active
reviewed: 2026-12-06
date: 2026-12-06
baseline: XA-f6e8eb565043
evidence:
  - "static: specs/results/2026-12-06-app-static-architecture-5/README.md"
  - "static: artifacts/manifests/XA-376a67bc9faf-deco-mw-usb-hid-descriptors.md"
  - "static: artifacts/manifests/XA-533566435270-deco-mw-app-callgraph.md"
  - "device: artifacts/manifests/XA-0f845c07784c-p1-a.md"
---

Grades: **verified**, **inference**, **unknown**.

---

## 0. What this pass is for, and the one conclusion it reverses

Pass 5 established USART2 at 19200 8N1 and computed 98.9 % line utilisation. The natural reading was
"saturated line, therefore the wire is the ceiling." This pass tests that reading against frame
composition and finds it **weaker than pass 5 stated** — not wrong in arithmetic, but wrong in what it
implies. §4 is the argument; it is the most important thing here.

---

## 1. `bInterval` is not recoverable from this artifact — stated as a blocker

This is a negative result and it has cost, so it is documented properly.

The configuration descriptor is **not** a flash blob. `sub_8009DC8` returns a pointer into RAM and
patches one field:

```
08009dc8  MOVS R0,#0x5B          ; wTotalLength = 91
08009dca  STRH R0,[R1]
08009dcc  LDR  R0,=unk_2000004C
08009dce  ADDS R0,#0x24          ; → 0x20000070
08009dd0  BX   LR
```

So the 91-byte descriptor lives at **RAM `0x20000070`** and is assembled at runtime. Searches of the
flash image for its byte signature all return nothing:

| Pattern | Meaning | Result |
|---|---|---|
| `09 02 5B 00` | config header with total length | **none** |
| `03 01 00 80` | bNumInterfaces / value / iConfig / attributes | **none** |
| `03 01 00 80 23` | same, with bMaxPower 0x23 from the manifest | **none** |
| `09 04 00 00` | interface descriptor 0 | **none** |

The original host capture (`XA-376a67bc9faf`) decodes it but its blob is `absent: true` on this
machine, and its manifest records the header (`09025B000301008023`) without the endpoint bodies.

**Therefore the endpoint `bInterval` values are unknown and the USB polling constraint is unverified.**
The figure "1 ms" that has circulated since pass 1 is **not supported by anything currently on this
disk**. It may be right; nothing here establishes it.

Consequence: the **drop-on-busy risk cannot be sized**. Pass 5 ranked it the only plausibly active loss
mechanism. That ranking stands, but its probability does not, because it turns on a number I cannot
read.

### A trap I nearly walked into

Scanning for endpoint descriptors by the `07 05` prefix produced:

```
0x0800A883   07 05 81 03 08 1c 01
```

which decodes to bEndpointAddress `0x81`, bmAttributes `0x03` (interrupt), then `wMaxPacketSize =
0x1C08` — **7176 bytes, invalid**. So it is coincidence in a data table, not a descriptor. The
neighbouring `09 02 5B 13` and `09 04 0F 99` are likewise noise.

A reader hunting a supporting citation for "1 ms" would have taken `81 03 08 … 01` and rebuilt the
entire claim on it. `bInterval = 1` is exactly the value that pattern appears to show. **It is
coincidence and it is not evidence.**

---

## 2. The frame→report mapping is many-to-one *by construction*

The question "does one UART frame produce one USB report" has a structural answer, and it is **no**:

- `sub_800990C` writes into a **shared context** (`byte_200004F0`). It does not build or queue a report.
- The main loop wakes on a **thread-flag latch**, services each set bit once, and returns to waiting.
- `osThreadFlagsWait` clears exactly the bits it returns. Bits raised while a handler runs survive to
  the next iteration; bits raised while a bit is already pending **merge**.

So N frames arriving between two wakeups produce **one** service of the pen bit, regardless of N.

In practice this is 1:1 because the loop is three orders of magnitude faster than the frame period
(§5). But that is a **timing margin, not a guarantee**. The code contains no per-frame accounting
anywhere — no sequence number, no counter, no queue depth.

**This means any future measurement of "reports per second" must be read as "services per second",
and any optimisation that raises the frame rate must first verify the consumer keeps up.**

---

## 3. The driver table: only one slot is ever consulted

`unk_200001C0` has exactly **two** references in the entire image:

| Site | Use |
|---|---|
| `0x08009D54` | `LDR R2,[R0,#0x14]; BX R2` — the only read |
| `0x0800A0E0` | passed as the registration target to `sub_8005ABE` |

No other field of that struct is read anywhere. So the driver object is filled once at USB init and
exactly one slot — `+0x14` — is ever invoked. That slot's target comes from a descriptor passed as
`&unk_20000250`, which is itself runtime-initialised, so the target is **not statically resolvable**.

`sub_8009D54` calls it as `(otg, 0x83)` — second argument is an **endpoint number**. A hook invoked
with an endpoint number is a per-endpoint service call (prime/flush), not a report builder.

**Bit-19 status after this pass:** still no producer, still statically unreachable, and now with a
better reason to believe that is *correct rather than surprising* — because the hook looks like
maintenance, not emission. The report path proper runs
`sub_8009F8C → sub_8006B40 → sub_800A140 → sub_8009E3C → sub_80051F8`, and the caller of
`sub_8009F8C` is still unidentified. **Unresolved.**

---

## 4. Re-reading 98.9 %: a sized line, not a throttled stream

Pass 5 said: 98.9 % utilisation ⇒ the wire is the ceiling ⇒ raising the wire raises the rate. That last
arrow does not follow, and there is a test that discriminates.

**If the digitizer were faster than the line**, the excess would have to go somewhere. The firmware's
overflow behaviour is `sub_8007108` — **clear the entire 256-byte ring**. A producer outpacing the line
would therefore produce:

- periodic wholesale ring clears,
- bursty, irregular report cadence,
- and byte-level framing errors on the line.

**If the digitizer emits at its own natural rate and the line was sized to carry it**, we would see
exactly what is measured: a **stable** ~4.74 ms period with **one bit** of slack.

The measurement is the second. 91 bits observed against 90 bits of frame — a 1.1 % margin held
steadily, not a saturating line losing data.

**Revised reading:** 19200 is most likely *chosen to match* the digitizer's output rate, not a
bottleneck clamping a faster source. Under that reading, **raising the baud yields nothing at all**,
because the digitizer, not the wire, sets the cadence.

This does not contradict pass 5's arithmetic. It contradicts its **inference**, and it moves weight
back to the candidate pass 5 had demoted: the digitizer's own event rate.

| Reading | Predicts | Consistent with a stable 1-bit margin? |
|---|---|---|
| Line-bound (pass 5) | ring clears, irregular cadence, framing errors | **no** |
| Digitizer-paced, line sized to fit (this pass) | stable period, small constant margin | **yes** |

Both remain formally possible. The second is better supported by the shape of the data.

---

## 5. Processing headroom, quantified rather than assumed

Core: **72 MHz**, 1 cycle = 13.9 ns (pass 5, `XQ-06`). Frame period at 19200 8N1, 9 bytes:
**4.6875 ms** = 337,500 cycles.

| Stage | Estimated cost | Basis |
|---|---|---|
| USART2 RX ISR entry + byte fetch | ~60 cycles | push, register read, ring store, pop |
| Frame assembly + `sub_800990C` parse | ~300 cycles | 604 bytes of Thumb, single dispatch |
| Flag set (`sub_80078F8`) | ~40 cycles | indirect through thread handle |
| Main-loop wake + bit test | ~80 cycles | RTX wait return + shift/test |
| Coordinate transform `sub_800A1B8` | ~120 cycles | 2 float muls + range branches, M4F FPU |
| Report build + FIFO push | ~150 cycles | 3 words, 12-byte report |
| **Total per frame** | **≈ 750 cycles** | |
| **Share of budget** | **0.22 %** | 750 / 337,500 |

**Headroom factor ≈ 450×.** Even a 10× underestimate of instruction counts leaves two orders of
magnitude spare. This is now a measured claim rather than "negligible".

Consequence: **processing cannot be the ceiling, and no plausible patch to processing changes the
rate.** The only way compute becomes relevant is if the frame rate rises by ~100×, which would require
an implausible digitizer.

Ring headroom, restated with the correct frame size: 256 bytes ÷ 9 = **28 frames = 131 ms** at the
stock rate.

---

## 6. Digitizer protocol — what is reconstructed

On USART2, parser `sub_800990C` (604 bytes), RX callback chain `sub_8004EC4` → ring `0x200010C0`.

**Framing**

- Short form: total length **≥ 9**. Extended form: **≥ 13**.
- Byte 0 is read with `LDRSB`; a negative value (≥ `0x80`) marks a header.
- `0xA0` is a distinct type: 10-byte payload then `sub_8008C3C` over it (checksum).
- All other values dispatch on `byte0 − 0xC0` through a **58-case** jump table covering `0xC0..0xF9`.

**Decoded fields** (context `byte_200004F0`)

| Offset | Source | Reading |
|---|---|---|
| `+0x0E/0x0F` | `[9]>>2`, `[2]>>6` | pressure / secondary |
| `+0x10/0x11` | `[4]>>6`, `[3]` | coordinate pair |
| `+0x12/0x13` | `[5]<<7 │ [6]&0x7F` | 15-bit absolute coordinate |
| `+0x14/0x15` | `[7]`, `[8]` | tilt, `EOR 0x7F` centred, clamped ±0x3C |

**Outbound** — exactly two frames are ever written to the digitizer: `02 B2 02 01` and `02 B2 02 02`
(`0x0800995E`, `0x08009980`). Four bytes, `0x02` start marker, `0x0A` length field. Nothing re-sends
them, nothing varies them.

**Initialisation sequence** (as established in pass 5): host vendor command `B2 02` → `sub_800A29C` →
`sub_8008754` → flag `0x20000000` → main loop bit 29 → `sub_8007604` → baud 19200 → `sub_8007000` →
USART2 up.

**Controller identity: unknown.** Nothing in the image names a digitizer part. Searches for `Hanvon`,
`Ugee`, `Wacom`, `ELAN`, `Goodix`, `HID-IC` and similar return nothing; the only vendor strings are
`ArteryTek` and `Custom HID` (USB stack identifiers) and `RTX V5.5.3` (kernel). The `0xA0`-tagged
frames with a 15-bit packed coordinate and a ±60° tilt field are consistent with a Hanvon-lineage
protocol, but consistency is not identification and is graded **inference at best, unverified**.

**Rate configurability: unresolved.** The two outbound frames are the only lever, and their semantics
are unknown. There is no sample-rate register, no mode table, no acknowledgement handshake, and no
retry. If the digitizer's rate is set by `02 B2 02 0x` and `0x01`/`0x02` are two speeds, then the
firmware already picks one — that is a testable hypothesis with a device cycle and is not testable
offline.

---

## 7. USART3 and the alternative paths

`sub_8006B28` is called **exactly once** in the image, for channel 1 (USART2, 19200). Channel 2's
config at `0x20000010` is never written by any identified path, so its baud field is whatever the
`.bss`/`.data` init leaves — and no baud literal exists in flash in any of the six shapes searched.
If that field is zero, `sub_8004FAC`'s `UDIV` by it cannot produce a valid BRR and **USART3 cannot
function**.

That matters because the `0x55 0x56` command parser (`sub_8009BC4`) — and therefore the
descriptor dispatcher `sub_8008834` it feeds — runs on USART3. If USART3 is dead in this build, that
whole branch is **dormant code carried over from the vendor SDK**, which would explain several
oddities at once: a descriptor builder reachable only from a UART, and no runtime caller for it.

**Not proven** — the `.data` initial value is not readable statically. But it is now a specific,
falsifiable hypothesis rather than a loose end, and it would tidy up a lot if true.

---

## 8. What would move this forward, cheapest first

| # | Action | Resolves | Cost |
|---|---|---|---|
| 1 | Recover any surviving copy of the `XA-376a67bc9faf` capture, or re-derive `bInterval` from the bound descriptor set | drop-on-busy probability | free, if a copy exists anywhere |
| 2 | Search the RAM descriptor builder in the USB stack for the byte-by-byte writes into `0x20000070` | `bInterval` without any device | offline, bounded |
| 3 | Deterministic read of the `0x20000010` init value | whether USART3 is live | offline, needs the `.data` copy routine |
| 4 | A device cycle at a raised baud, observing whether cadence changes | **the line-vs-digitizer question, definitively** | needs patch + `device-write` |
| 5 | Frame-level timing from a capture with inter-frame gaps visible | line-bound vs paced | needs a capture |

Items 1–3 are offline and within the existing constraints. Item 4 is the only one that settles the
central question and it is gated.

---

## 9. Optimisation opportunities, re-graded after this pass

| # | Change | Benefit | Re-graded |
|---|---|---|---|
| O1 | Raise USART2 baud | none **if** §4's reading is right | **downgraded from "coin flip" to "probably nothing"** |
| O2 | Determine the digitizer's mode space (`02 B2 02 0x`) | the only route to a real gain | **upgraded to the primary target** |
| O3 | Drop/report counters | turns silent loss into measurement | unchanged, cheap |
| O4 | Deeper EP in-flight queue | removes drop-on-busy | **probationary** — cannot be sized without `bInterval` |
| O5 | Truncate-and-flag instead of clear-on-overflow | preserves partial data | unchanged, only under stress |
| O7 | Byte-granular FIFO push | 2 bytes/report on a 10-byte frame | irrelevant |

**The centre of gravity has moved from the wire to the digitizer's mode space.** That is a worse
position than pass 5 implied — it needs the device — but it is the position the evidence supports.

---

## What this does not grant

No device operation, no write, no protection change, no hardware modification. Everything above is
derived from a preserved artifact. `XD-06`/`XD-07` remain `active` with `grants: []`; every sensitive
gate class is ungranted. The stock archive is unmodified and `bun run scripts/acq/verifyStock.ts`
reports `archive intact — 0 findings`.
