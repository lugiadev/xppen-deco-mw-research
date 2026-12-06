---
id: XPD-RES-2026-12-08-c3-headroom-value
kind: research
title: "What headroom buys: the five-tier arithmetic prices a 144 MHz build at 0.31 % of a core for 1 000 Hz emission, and moves the panel's 4.739 ms interval by zero"
scope: [firmware, clocks, report-rate, latency]
lifecycle: active
reviewed: 2026-12-08
date: 2026-12-08
baseline: XA-f6e8eb565043
evidence:
  - "static: specs/results/2026-12-06-p22-resample-feasibility/README.md"
  - "static: specs/results/2026-12-06-hwcampaign-control/contradiction-ledger.md"
  - "static: specs/results/2026-12-06-campaign-w2-usart3/README.md"
  - "static: specs/results/2026-12-06-campaign-w4-pacing/README.md"
  - "static: specs/results/2026-12-08-arch-campaign/README.md"
  - "static: specs/questions/XQ-06-system-clock.md"
---

# Headroom value — XHW-01 (`IT850B`), AT32F415

Grades: **FACT** (read at a named address, or closed by arithmetic), **INFERENCE**, **ESTIMATE**
(method stated), **NOT MEASURED**. The carrier is scaled below; the source is not. Both sides are
priced.

## 0. The answer, before the arithmetic

| Quantity | Value | Grade |
| --- | ---: | --- |
| Stock per-report compute | **642 cycles / 135 462 cycles·s⁻¹** | FACT (P22 ledger) |
| As a share of a 4.716 ms frame | **0.189 %** at 72 MHz | FACT |
| Emission rate at which the MCU binds, nominal | **188 324 rep/s** at 72 MHz | FACT arithmetic |
| Emission rate at which the MCU binds, worst fetch model | **37 383 rep/s** at 72 MHz | ESTIMATE |
| USB Full Speed ceiling, one IN endpoint | **1 000 rep/s** | FACT (1 ms frame grid) |
| Panel's own cadence | **211 rep/s** | FACT (device) |
| A 1 000 Hz emitter + cubic resampler, whole pipeline | **0.735 %** of 72 MHz | FACT arithmetic |
| Same, at 144 MHz | **0.368 %** | FACT arithmetic |
| Panel inter-sample interval, 72 → 144 MHz | **4.739 ms → 4.739 ms** | FACT arithmetic |

Every tier is reachable, exact, and USB-clean. Not one of them buys a sample.

---

## 1. The carrier, scaled — 642 cycles at five tiers

`1 ms = f` cycles, so `4.716 ms = 4 716 × f` cycles.

| Tier | Frame budget (cycles) | 642 cycles in µs | % of frame | % of core at 211/s |
| ---: | ---: | ---: | ---: | ---: |
| 48 MHz | 226 368 | 13.3750 | **0.2836 %** | 0.283 % |
| 72 MHz | 339 552 | 8.9167 | **0.1891 %** | 0.188 % |
| 96 MHz | 452 736 | 6.6875 | **0.1418 %** | 0.141 % |
| 120 MHz | 565 920 | 5.3500 | **0.1134 %** | 0.113 % |
| 144 MHz | 679 104 | 4.4583 | **0.0945 %** | 0.094 % |

The whole spread is **0.19 %**. Scaling from 72 to 144 MHz is worth **4.46 µs per frame** — against a
frame the panel has already decided is 4 716 µs long. That is the entire prize, and §7 shows where it
lands.

## 2. PLL arithmetic from the 12 MHz HSE

`HSE = 12 MHz` is FACT (`0xB71B00` is the only crystal constant in the image). `SystemInit`
(`sub_8004CCC`) writes `CRM_CFG = (CFG & 0x1FC0FFFF) | (field << 18) | (1 << 16)`: bit 16 `PLLSRC`=1
selects HSE, bit 17 `PLLXTPRE`=0 leaves it undivided, bits [21:18] carry the multiplier field, and
`SystemCoreClockUpdate` decodes **multiplier = field + 2**. The shipped `0x110000` therefore means
field 4 → ×6 → 72 MHz, which is FACT.

| Tier | Mult | Field [21:18] | Exact SYSCLK | APB1 (÷2) | APB2 (÷1) |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 48 | ×4 | 2 | 12 × 4 = **48 000 000** | 24 MHz | 48 MHz |
| 72 | ×6 | 4 | 12 × 6 = **72 000 000** | 36 MHz | 72 MHz |
| 96 | ×8 | 6 | 12 × 8 = **96 000 000** | 48 MHz | 96 MHz |
| 120 | ×10 | 8 | 12 × 10 = **120 000 000** | 60 MHz | 120 MHz |
| 144 | ×12 | 10 | 12 × 12 = **144 000 000** | 72 MHz | 144 MHz |

All five are integers from 12 MHz with a 4-bit field (max field 15 → ×17 → 204 MHz, so 144 is well
inside the encoding). **No tier needs `PLLXTPRE`, no tier needs a fractional multiplier, and no tier
is unreachable.** The 150 MHz variant *is* unreachable this way (×12.5) and is not a tier.

## 3. Flash wait states — one verified anchor, four steps of inference

`FLASH_ACR = 0x12` at `0x08004D60` is FACT: latency field `0b010` = **2 wait states**, prefetch bit 4
set. That is the 72 MHz anchor. The remaining tiers follow the family's 24 MHz-per-step ladder —
**INFERENCE**, not read from a datasheet on this disk:

| Tier | Wait states | Δ vs 72 MHz |
| ---: | ---: | ---: |
| 48 | 1 | −1 |
| 72 | **2** | 0 (FACT) |
| 96 | 3 | +1 |
| 120 | 4 | +2 |
| 144 | 5 | +3 |

Fetch cost is the one honest unknown and it is applied as a sensitivity rather than assumed. P22 §2.1
bounds a prefetched Thumb-2 core at 1.0–3.0 cycles per instruction; at the pessimistic 3.0 the 642
becomes 1 926 and the 144 MHz build still costs **0.284 %** of a frame. **The conclusion in §0 does
not depend on the fetch model.**

## 4. USB Full Speed — 48 MHz at every tier

USB FS requires exactly 48 MHz at the peripheral. `sub_800A084` compares the runtime
`SystemCoreClock` against exactly those five constants and **selects a matching divider**; that
five-way selection is the evidence the divider steps exist on this part (FACT that it selects; the
divider encoding itself is not decoded here).

| Tier | Divider | USB clock | Exact? | Fractional step? |
| ---: | ---: | ---: | --- | --- |
| 48 | ÷1.0 | 48.000000 | yes | no |
| 72 | ÷1.5 | 48.000000 | yes | halves |
| 96 | ÷2.0 | 48.000000 | yes | no |
| 120 | ÷2.5 | 48.000000 | yes | halves |
| 144 | ÷3.0 | 48.000000 | yes | no |

**No tier makes 48 MHz unreachable and none introduces a non-integer divider** — the worst case is a
half-step, and a half-step on a digital divider is a 2:3 or 2:5 ratio, not a fraction. This also
reads as the reason the tier list is what it is: it is the set of SYSCLK values from which 48 MHz
falls out cleanly on a 12 MHz crystal. **INFERENCE** on the divider set, **FACT** on the arithmetic.

One tier is therefore *not* a free choice in a redesign: whichever tier is picked, the USB divider
selection must be rewritten to match, or the host will not enumerate.

## 5. The baud arithmetic — and two operating states, not one

USART2 and USART3 are both APB1 peripherals (`APB1ENR |= 1<<17`, `1<<18`; w4 §2), so both take
`PCLK1 = SYSCLK/2`. `sub_8004FAC` derives `BRR` from `PCLK1` at runtime, so a tier change
**self-heals the divisor** — the link comes back up at the requested baud without a code edit. That is
good news for risk and irrelevant to throughput.

`baud = PCLK1 / (16 × (M + F/16))`. Two bauds matter and they are different operating states
(CL-79/80): **115 200 is the boot default and the state every capture was taken in**; **19 200 exists
only after the host sends `B2 02` or `0xCC`**, which `sub_8006B28` writes into the config. The
`BRR = 117.1875` figure belongs to the 19 200 state. Both are tabulated.

**115 200 8N1:**

| Tier | PCLK1 | Exact divisor | BRR (truncated) | Effective baud | Error |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 48 | 24 MHz | 13.020833 | `0x0D0` | 115 384.6 | **+1 603 ppm** |
| 72 | 36 MHz | 19.531250 | `0x138` | 115 384.6 | **+1 603 ppm** |
| 96 | 48 MHz | 26.041667 | `0x1A0` | 115 384.6 | **+1 603 ppm** |
| 120 | 60 MHz | 32.552083 | `0x208` | 115 384.6 | **+1 603 ppm** |
| 144 | 72 MHz | 39.062500 | `0x271` | 115 200.0 | **0 ppm** |

`0x138` is exactly the value w2 read out of `USART3+0x08` at 36 MHz — the model reproduces a measured
register, which is what calibrates the rest of the column. **Only 144 MHz divides 115 200 exactly.**
The others are +0.16 %, or −1 597 / −799 / −320 ppm if the fraction is rounded rather than truncated.
0.16 % against roughly ±2–3 % of margin in 8N1 is *usable* (general UART practice, not measured
here), so nothing breaks — but note that **48 MHz's error is identical to today's shipped 72 MHz
error.** Dropping to the lowest tier changes nothing about the link.

**19 200 8N1:**

| Tier | PCLK1 | Exact divisor | BRR | Effective baud | Error |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 48 | 24 MHz | 78.125 | `0x4E2` | 19 200.0 | 0 ppm |
| 72 | 36 MHz | 117.1875 | `0x753` | 19 200.0 | 0 ppm |
| 96 | 48 MHz | 156.25 | `0x9C4` | 19 200.0 | 0 ppm |
| 120 | 60 MHz | 195.3125 | `0xC35` | 19 200.0 | 0 ppm |
| 144 | 72 MHz | 234.375 | `0xEA6` | 19 200.0 | 0 ppm |

**Every tier divides 19 200 exactly**, and the proof generalises: `USARTDIV = 39.0625k` for any
`PCLK1 = 12 MHz × k`, and `39.0625 = 39 + 1/16`, so every `k` lands on a multiple of the 1/16
fraction step. The opened state is exact everywhere; the default state is exact only at 144 MHz.

## 6. What headroom buys, item by item

Baseline decomposition of the 642: **frame-side** 286 cycles per received frame (ISR entry 26,
per-byte handler 10×14, parser 10×12) and **report-side** 382 cycles per emitted report (build 47,
scale 17, enqueue 136, dequeue 72, emit 110).

| Redesign item | Cost | At 72 MHz | At 48 MHz | Needs > 72 MHz? |
| --- | ---: | ---: | ---: | --- |
| Higher emission cadence | 382 cy/report | binds at **188 324/s** | 125 496/s | **no** — USB binds first at 1 000/s |
| Cubic resampler | 87 cy | 0.121 % of core | **0.181 %** | no |
| Linear, constant `dt` | 38 cy | 0.053 % | 0.079 % | no |
| Smoothed extrapolation | 58 cy | 0.081 % | 0.121 % | no |
| Parser rewrite, 25–40 cy/byte | 288–461 k cy/s | 0.40–0.64 % | 0.60–0.96 % | no |
| DMA RX (removes 10×14) | 29 540 cy/s | 0.041 % freed | 0.062 % | no |
| Timestamp per frame (DWT read + store) | ~6 cy | 0.002 % | 0.003 % | no |
| Bare-metal SOF scheduler | ~130–200 cy/event + 208 cy ring/report | 0.46–0.57 % freed | 0.69–0.86 % | no |

Notes that matter more than the percentages:

- **Emission cadence is not compute-bound anywhere.** At the pessimistic fetch model the ceiling is
  37 383 rep/s — 37× the only target that exists (1 000/s) and 177× the panel. The bound that does
  exist is protocol: **USB FS services one interrupt IN endpoint at most once per 1 ms frame**, so
  1 000/s is a bus property, not a compute limit, and it is unaffected by core clock. The busy gate
  at `0x20000588` and the single transfer descriptor per endpoint add a second in-flight limit on top
  of it (CL-78), also protocol-side.
- **A heavier kernel than cubic still fits at the lowest tier.** At 48 MHz a 1 000/s emitter has
  ~48 000 cycles per report to spend; a 512-tap FIR across three axes (1 536 MACs, ≈ 2 150 cycles) is
  4.5 % of 48 MHz. Resampler richness has no frequency argument behind it at all.
- **The parser rewrite is the one item with real value and none of it is speed.** A resync-capable
  parser buys recovering a frame after a corrupted header — an accuracy and continuity gain, priced
  in *cycles per byte*, which is available at 48 MHz. The frequency question never comes up.
- **DMA buys jitter, not throughput.** It removes the per-byte ISR (140 cycles/frame, 0.041 % of the
  core) and, more usefully, removes ten interrupt entries from the arrival path. That is a latency-
  shape change; at 211 frames/s it cannot show up as a rate change.
- **Timestamps interact with scaling in the one way that actually bites.** Any timebase stored in core
  cycles is in *cycles*, not seconds, so a constant tuned at 72 MHz reports wrong by the ratio at any
  other tier. `SysTick` self-heals (`SystemCoreClock/1000`), `BRR` self-heals (`sub_8004FAC` reads
  `CRM_CFG`), the USB divider self-heals (`sub_800A084`). New code with a hard-coded 72 000 per ms
  would not. That is a cost of scaling, not a benefit of it.
- **The SOF-driven model is the interesting one, and it is free.** Emitting from the USB completion
  callback already makes the emit clock *identical* to the poll clock, which eliminates the 60–550 ppm
  drift between two independent 1 kHz oscillators (P22 §3.4) that otherwise costs one lost or doubled
  frame every 2–15 s. That benefit is architectural and requires **zero** additional clock.

## 7. What headroom does not buy — four subsystems set outside the CPU

**7.1 The panel's pacing.** The panel emits at 211/s (210.81–210.91 Hz measured, 4.7393 ms mean
interval). The MCU's entire frame-side work is 286 cycles = **3.97 µs at 72 MHz**, or 0.084 % of the
interval. At 144 MHz that becomes **1.99 µs**, or 0.042 %. The interval before: 4.739 ms. After:
4.739 ms. The gain is 1.99 µs out of 4 739 µs — **1 part in 2 380** — and it is a gain in *when we
finish reading a frame*, not in *how many frames arrive*.

Structurally, the panel is not addressable from this firmware at all: no CTS/RTS (`CR3 = 0x0000`,
never written), no XON/XOFF anywhere in the image, no poll (w4 §5). Even a 10× faster core would have
no register to write and no byte to send that asks for a faster sample. `HW0868` is documented at
220 dots/s and measured at 211; the part is a **candidate, not a finding** (H-R), but either number
sets the rate in silicon and neither one is a clock domain we own.

**7.2 The USB frame period.** 1.000 ms, host-driven, 1 ms grid in Full Speed. The MCU chooses *which*
frame to answer in — a 0–1 ms scheduling decision, mean 0.5 ms — and cannot change the grid. At
12 MHz core or 144 MHz core, the bus still offers 1 000 opportunities per second.

**7.3 The wire's serialisation.** 10 bytes at 115 200 8N1 = **868 µs**, i.e. 18.32 % of a 4.739 ms
interval; the line could carry 1 152 frames/s and is moving 211. Here scaling has an *effect* and it
is the wrong one: a tier change moves `PCLK1`, `BRR` re-derives, and **our** divisor changes — while
the panel's transmitter keeps its own crystal. Getting the divisor wrong turns a working link into a
framing-error generator. The risk is one-way and the reward is zero: the wire has 5.5× spare capacity
that no clock change can spend.

**7.4 The host's poll behaviour.** URB re-arm 0.013 ms p50, and the host's 1 kHz is its own. Not ours.

**7.5 What it also does not buy, for completeness:** memory (14 656 B free, unchanged by frequency),
flash (70 904 B free, unchanged), USB bandwidth (unchanged), the acquisition floor (a second physical
sample does not appear), and positional accuracy (a faster integer multiply is still the same integer).

## 8. The binding constraint

| Rate | Value | Set by |
| --- | ---: | --- |
| Physical acquisition | ≤ 211/s | panel silicon |
| UART frames crossing USART2 | ≤ 1 152/s, 211 observed | panel + 115 200 wire |
| USB emission | 1 000/s max, 211 observed | host frame grid |
| MCU ceiling, worst fetch model | **37 383/s** | core |
| MCU ceiling, nominal | **188 324/s** | core |

The MCU becomes the constraint at **37 000–188 000 reports/s**, against a target of 1 000 and a supply
of 211. It is never the constraint at 1 000 Hz: the margin is **37× at the pessimistic end and 188× at
the nominal end**, at 72 MHz, before any redesign. **On the arithmetic, "never at 1 000 Hz" is the
correct answer and it is not close.**

The binding constraint is **panel pacing**, and it is the only term in the freshness budget that no
firmware change reaches. Panel pacing is 63 % of the 3.761 ms mean freshness age; serialisation is
23 %; everything the MCU and the USB endpoint add together is under 1 % of a frame.

## 9. Power and thermal

**Documented:** the device declares `bMaxPower = 35` → **70 mA** at 5 V (configuration descriptor,
`bmAttributes = 0x80`, bus-powered, no remote wakeup). The `HW0868` candidate draws **10 mA**.

**ESTIMATE, method stated:** no AT32F415 current-consumption table is on this disk, so `I(f)` is not
quoted as documented. Dynamic current scales approximately linearly with frequency (`I ≈ C_eff·V·f`)
plus a static term; an M4F-class part at 3.3 V with peripherals running sits in the 8–14 mA band at
24 MHz and roughly 40–55 mA at 144 MHz across vendors in this class. Going 72 → 144 MHz therefore
adds roughly **15–25 mA** and **50–83 mW**.

**Thermal — ESTIMATE:** 83 mW against `θJA ≈ 45–60 °C/W` for a small LQFP is a **2–5 °C** rise. There
is no thermal problem, and it would be dishonest to claim one.

**Power — the real ceiling is the descriptor, not the die.** MCU 40–55 mA + panel 10 mA + support
circuitry puts a 144 MHz build at **55–70 mA or above against a declared 70 mA**. The declared figure
is a host-visible contract: exceeding it without editing `bMaxPower` is an enumeration and
port-compatibility problem, not a heat problem. So the honest statement is: **thermally fine,
budget-tight, and the tightness is spent on 0.19 % → 0.09 % of a frame.**

## 10. Verdict

**No.** Not on this device, and the arithmetic is not close.

| Question | Answer |
| --- | --- |
| Is every tier reachable, exact and USB-clean? | **Yes** — §2 and §4 |
| Does any tier raise the sample rate? | **No** — 4.739 ms before and after |
| Does any tier reduce freshness? | Only by ≤ 4.46 µs of 4 716 µs, against a 3 761 µs budget |
| Is 72 MHz insufficient for a redesigned 1 000 Hz firmware? | **No** — 0.735 % of the core |
| Would 48 MHz be enough? | **Yes** — 0.92 % of the core at 1 000 Hz (1.10 % with the cubic), and its 115 200 baud error is identical to today's |
| What would 144 MHz change? | 0.735 % of core utilisation → 0.368 %, and 15–25 mA |
| What does the risk buy? | A rewritten PLL field, a rewritten USB divider, a re-verified `FLASH_ACR`, and a new class of cycle-domain constant to get wrong |

Two observations close it. First, **the cheapest tier satisfies every item in §6**, which means the
entire headroom question is already answered by a build that runs *slower* than stock. Second, the one
tier that improves the baud arithmetic is 144 MHz — the most expensive tier buys the least useful
fix, for a link that was already 5.5× under-loaded at 0.16 % error.

The clock is not the lever. It is the thing the lever is bolted to.

## What this does not grant

No device interaction, no clock change, no firmware write, no flashing, no protection change, no
electrical probing. Every number here is arithmetic over already-recorded facts or a labelled
estimate; the tier the unit actually runs at is settled by `XQ-06` from the image, and the panel's real
maximum remains a `device-run` question that no arithmetic can close. Results are evidence:
implementation runs from an accepted plan, never from a dossier.
