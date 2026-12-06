---
id: XPD-RES-2026-12-06-hwcampaign-feasibility
kind: research
title: "Feasibility assessment — what is actually achievable on IT850B, and the four facts that bound it"
scope: [firmware, hardware, transport, report-rate]
lifecycle: active
reviewed: 2026-12-06
date: 2026-12-06
baseline: XA-f6e8eb565043
evidence:
  - "static: specs/results/2026-12-06-hwcampaign-controller-convergence/README.md"
  - "static: specs/results/2026-12-06-hwcampaign-w11-emr/README.md"
  - "static: specs/results/2026-12-06-hwcampaign-w12-components/README.md"
  - "static: specs/results/2026-12-06-hwcampaign-w14-historical/README.md"
  - "device: artifacts/captures/p1-20261206T020502Z-usbpcap-winA.pcap"
---

Grades: **V** verified, **I** inference, **E** estimate, **U** unknown.

The owner asked for an evidence-backed feasibility assessment. This is it, and its conclusion is
uncomfortable: **the device is close to its class-typical ceiling and there is no identified lever inside
the firmware that moves it.**

---

## 1. The four facts that bound everything

| # | Fact | Grade | Source |
|---|---|---|---|
| 1 | Controller is Hanvon Pentech **HW0868** family, documented **220 dots/s** | **I** (strong) | `HW08` literal; 220 envelope; HW0808 excluded; 19200 is the family rate |
| 2 | **19200 8N1 is the Hanvon `HW08xx` family interface rate** | **I** | W14 and W12 independently; `HW0808` datasheet |
| 3 | **AT32F415 has no auto-baud hardware** — `USART_CTRL1/2/3`, `USART_BAUDR` have no `ABREN`, fixed 16× oversampling divider | **V** | W12, AT32F415 Reference Manual Ch. 14 + `at32f415_usart.h` |
| 4 | Measured emission **182–211 Hz**, duplicates 79.3 % in one window, rate varies within and between windows | **V** | four captures, two independent parsers |

Fact 3 is the one that closes the door, and it was the last gap in the shared-clock inference. That
inference had rested on an *assumption* — "the peer does not auto-baud". Now the MCU side is verified:
**the MCU cannot adapt its baud either.**

## 2. What that means for a baud change

The obvious experiment — raise `MOV.W R1,#0x4B00` to a faster divisor — is not a speed-up. It is a
**link breaker**, unless the panel follows. Nothing establishes that it follows:

- no rate or mode command exists in the protocol (W3, exhaustive 58-case decode);
- no rate or mode command is documented for **any** Hanvon `HW08xx` part (W12);
- neither end has auto-baud (W12 for the MCU; the panel is undocumented).

**Expected outcome of a baud change: a dead link, not a faster one.** That is now an evidence-backed
prediction rather than a coin flip.

## 3. Is 211 Hz good or bad for this class?

W11's survey is the most useful calibration the campaign has:

| Device | Reported rate | Native? |
|---|---|---|
| Wacom Intuos Pro `PTH-x60` | 200 Hz | **native** |
| Hanvon Pentech `HW0868` | **220 dots/s** | **native, documented** |
| XP-Pen `G640` Rev A | ~250 Hz | native-ish |
| XP-Pen `G640` Rev B | ~200 Hz | **caps lower than Rev A** |
| Wacom One `CTC-4110WL` | 240 Hz | native |
| Wacom `PTK-x70` | 300 Hz | native |
| Huion `L310` | 467 Hz | **233 native, interpolated** |
| Huion `H420X` | ~400 PPS | **heavy EMA smoothing** |
| Veikk `S640 V2` | claims high | **throttles to 40 Hz on slow motion** |
| Samsung mobile EMR | 480 Hz | native (different architecture) |

**The IT850B at ~211 Hz sits at 96 % of its controller's documented 220 dots/s, and at roughly the level
of a Wacom Intuos Pro.** Marketing figures above ~250 Hz in the non-Wacom segment are, per W11's sources,
frequently interpolation or smoothing rather than native acquisition.

So the honest framing of "maximise genuine native report throughput" is: **the genuine rate is already
essentially the device's maximum, and the numbers it might be compared against are not all genuine.**

## 4. Options, graded

| # | Option | Expected gain | Prerequisite | Verdict |
|---|---|---|---|---|
| F1 | Raise USART2 baud | **none — predicted link failure** | patch + `device-write` | **reject** (fact 3) |
| F2 | Find an undocumented panel mode | unknown, ≥0 | PA2/PA3 capture | **the only device-side hope**, and undocumented for the whole family |
| F3 | Reduce host/game-side latency | real but latency-only | none — offline + config | **the only affordable win** |
| F4 | Report/desync counters | **0 Hz**, high diagnostic value | patch | worth doing for measurement, not speed |
| F5 | Deepen EP queue, byte-granular FIFO, scheduling | **0.00 Hz** (W15 sensitivity) | patch | reject |
| F6 | Different hardware | large | money | the only route to materially more than 220 Hz |

**F3 is the one live opportunity.** For an aim device the goal is felt latency, and host-side queueing,
smoothing and polling can plausibly cost more milliseconds than the device's own 4.7 ms report interval.
Zero hardware risk, fully offline, and it is the only item in this table with positive expected value and
no gate.

## 5. Ranked confidence in the conclusion

| Claim | Confidence | What would change it |
|---|---|---|
| No firmware lever raises the rate | **high** | a panel mode command existing (F2) |
| The wire is ~99 % utilised at 19200 | **high** | — |
| The controller is HW0868 at 220 dots/s | **medium** | a photograph of the FPC-area chip marking |
| 19200 is the family interface rate | **medium-high** | two independent external sources agree |
| The genuine native rate ≈ 211–220 Hz | **medium** | PA2/PA3 capture showing a different panel cadence |
| Host-side latency is a real win | **medium, untested** | measurement |

## 5a. THE DECIDING FACT (added after W13) — the limit is an architectural tier

The campaign's closing question was "is the ceiling the wire or the digitiser". W13 answered it structurally
and neither answer was right on its own.

**XP-Pen's fast models have no UART hop.**

| Tier | Architecture | Stock | Community firmware |
|---|---|---|---|
| **Deco MW (`IT850B`) — ours** | **dual-chip**: AT32F415 + separate `HW08xx` over **19200 8N1** | 200–220 | none known |
| Deco Mini 4 / 7 | **single-chip `IC901`**, direct EMR coil scan | 220+ | **340 Hz** |
| Deco Fun XS | single-chip | 220 | **330 Hz** |
| Deco 01 V3 | `IC902`/`IC903` single-chip | 220–266 | **500 Hz** |

Every model reaching 266–500 Hz is a **single-chip direct-EMR scanner with no serial hop**. The 19200 link
is the architectural delta, and it costs roughly half the achievable rate.

**Three bounds converge on the same number:**

| Bound | Value | Basis |
|---|---|---|
| `HW0868` controller, documented | **220 dots/s** | vendor documentation |
| 19200 8N1 wire, 9-byte frames | **213.33 records/s** | arithmetic |
| Measured emission | **182–211 Hz** | four captures, two parsers |

Vendor's own claim for this model is **200 RPS**. We measure **211**. The device meets or slightly exceeds
its advertised maximum.

**This is not a firmware problem, a tuning problem, or a missing-command problem. It is a hardware tier.**
The route to 340–500 Hz is a different tablet.

### What that does to the feasibility verdict

The verdict hardens rather than changes:

- **F1 (baud change)** — rejected twice over now: the transport rate is fixed at both ends (AT32F415 has no
  auto-baud), and the controller caps at 220 regardless.
- **F2 (undocumented panel mode)** — near-zero. The family documents no rate command, and the part's
  documented maximum is already being delivered.
- **F3 (host-side latency)** — unchanged and still **the only affordable win**.
- **F6 (different hardware)** — now the *only* route to materially more than 220 Hz, and specifically: **a
  single-chip Deco model**, not a faster dual-chip one.

### The residual open thread

**CL-24** — the emission rate varies **182–211 Hz within one session**, and window C falls to 182 with a
stall rate climbing 3/s → 30/s. Three confluent ceilings explain the *maximum*; nothing yet explains the
*degradation*. If that turns out to be a releasable throttle rather than a load response, it would be worth
more than any other finding in this campaign — and it is workable entirely offline, from captures already on
disk.

## 6. What is genuinely unresolved

1. **CL-24 still open** — the emission rate varies 182–211 Hz within the same session and nobody has
   explained what state-dependent factor binds window C. A fixed ceiling story does not cover it, and if
   the cause is a *throttle* rather than a *limit*, there may be something recoverable after all. **This is
   the one open thread that could change the verdict.**
2. **H-V open** — scan rate versus transmission rate. A family rate of 220 dots/s says nothing about
   whether the panel samples faster and discards.
3. **Controller identity unconfirmed** — inference, three lines of support, no photograph.

## 7. Recommendation

The evidence does not support a firmware throughput project. It supports:

1. **F3 — investigate host and game-side latency.** Cheapest, ungated, and plausibly worth more than any
   device change.
2. **F2 — one PA2/PA3 logic-analyser capture**, if a probe is ever available. It settles frame size, baud,
   overrun behaviour and whether the panel has a faster mode, in one passive session with no device writes.
3. **CL-24 — explain the 182–211 Hz variation** offline, from the existing captures, before anything else.
   A throttle that can be released is worth more than a ceiling that cannot.

---

## What this does not grant

No device interaction, no firmware write, no flashing, no protection change, no hardware modification. Every
finding derives from preserved artifacts and public documentation. The stock archive is unmodified.
