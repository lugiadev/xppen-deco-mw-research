---
id: XPD-RES-2026-12-06-hwcampaign-hypotheses
kind: research
title: "Campaign hypothesis registry — status and deciding evidence for every hypothesis carried"
scope: [firmware, transport, hardware, report-rate]
lifecycle: active
reviewed: 2026-12-06
date: 2026-12-06
baseline: XA-f6e8eb565043
evidence:
  - "static: specs/results/2026-12-06-hwcampaign-control/README.md"
---

# Hypothesis registry

Every hypothesis carried by this campaign, with its status and the specific evidence that would move it.
A hypothesis is never deleted — disproven ones stay, marked, so the space is not re-explored.

Status: `live` / `testing` / `supported` / `refuted` / `retired`.

| ID | Hypothesis | Status | Deciding evidence | Workers |
|---|---|---|---|---|
| **H-A** | The report cadence is set by a fixed firmware timer near 4.7 ms | **refuted** (5×) | no timer near that period; shortest `osDelay` 50 ms; three `osTimer`s at 10/100/10 ms | — |
| **H-B** | The RTOS tick quantises the cadence | **refuted** | 1 kHz tick, and no delay-based path feeds the sender | — |
| **H-C** | USB transport pacing limits the caller | **refuted** | report emitted from the USB ISR; `bInterval=1`; 21 % utilisation | — |
| **H-D** | The consumer coalesces events, limiting rate | **refuted as a limiter** | sticky flags merge, but the loop is ~450× faster than the frame period; and duplicates are emitted, so there is no suppression at all | — |
| **H-E** | The endpoint busy flag drops reports during normal operation | **refuted as active** | host polls 4.7× faster than frames arrive; 78 % endpoint idle | — |
| **H-F** | A checksum or duplicate filter discards frames | **refuted** | no integrity field exists on the digitiser link; `sub_8008C3C` widens bytes, does not verify | W3 |
| **H-G** | The firmware configures a digitiser mode or rate | **refuted** | no rate/mode/period register; the `02 B2 02 0x` words are host-bound | W3, W4 |
| **H-H** | EXINT delivers pen events to a handler table | **refuted** | table at `0x200015E4` is `.bss` and never written; pins are polled | W5 |
| **H-I** | The device suppresses unchanged reports | **refuted** | 79.3 % duplicates measured; longest identical run 283 | re-audit |
| **H-J** | 211 Hz is the genuine distinct-sample rate | **refuted** | distinct rate is 43.55–205.48 Hz and motion-dependent | re-audit |
| **H-K** | ~~19200 is a shared clock ... one constraint~~ | **withdrawn** (see the demoted row below) | conflated transmission with acquisition | W9, W10 |
| **H-L** | The digitiser has selectable rates/modes the firmware does not use | **testing** | needs: a documented mode command in the controller family, or a documented sibling at a different rate | W7, W12, W14 |
| **H-M** | 200+ Hz is native for this device class rather than interpolated | **testing** | needs: documented native rates, and evidence about smoothing/upsampling | W11, W13 |
| **H-N** | The 211 Hz figure is a host-stack artefact, not a device property | **testing** | needs: W16's independent treatment of capture timestamps | W16 |
| **H-O** | The pipeline has a saturation point reachable by raising the digitiser rate, with a specific failure mode | **testing** | needs: W15's simulator sweep, validated against the observed capture | W15 |
| **H-P** | Some architecture (not a firmware constant) materially raises genuine native rate or cuts latency | **testing** | needs: W10's option space graded against arithmetic | W10 |
| **H-Q** | The bootloader reveals controller identity or explains the dead range-CRC | **testing** | needs: W6 characterisation | W6 |

## Notes on two

**H-K is load-bearing and only an inference.** It survives on: no flow control (verified), no rate command
in the protocol (verified), and the assumption that a peer on a plain UART does not auto-baud (unverified).
It is in tension with `CL-11` — the firmware's own default is 115200 for that channel.

**H-M matters more than it looks.** If high-end tablets reach 200+ Hz partly by interpolation, then
"matching a competitor's rate" may be neither possible nor desirable for this hardware, and the project's
success criterion changes.

| **H-R** | The digitiser controller is a Hanvon Pentech **HW0868** (220 dots/s documented max) | **testing — strong fit, physically unconfirmed** | `HW08` init literal; documented 220 dots/s envelope; HW0808 excluded on its own datasheet (133 < measured); third-party claim for XP-Pen X3. Needs a photo of the FPC connector area | W8 |
| **H-S** | The pen payload is Wacom ISDV4 / W8001 encoding, sized to Hanwang Art Master geometry | **supported** | bit-identical X/Y/tilt assembly vs `parse_pen_data()`; `0x5750/0x3692` vs Art Master `0x5757/0x3692`, X within 0.03 % | W7 |
| **H-T** | The architecture is already at its practical ceiling — ~220 Hz, currently delivering ~211 | **testing** | 95.9 % of documented controller max; 98.9 % of 9-byte wire max | derived |
| **H-U** | Any firmware change can recover more than 5 % of rate | **refuted** | best case is the 4.3 % gap to 220 dots/s, and that presumes the controller follows a baud change it has no documented command for | derived |

| **H-K** | ~~19200 is a shared clock the MCU matches to the digitiser, so "wire" and "digitiser" are one constraint~~ | **demoted — unproven and too strong** | baud constrains transmission, not acquisition. See CL-22. What survives: the wire is 99 % utilised at 213.33 records/s | W9, W10 |
| **H-V** | The controller's **scan** rate is decoupled from its transmission rate and is unknown | **live — the central open question** | needs a datasheet timing diagram, or a sibling showing a different scan:transmit ratio | W11, W13 |
| **H-W** | Host- or game-side delay is a larger lever on felt latency than device throughput | **live — unexplored** | W10 ranked it highest expected value per effort; no work done on it yet | — |

| **H-X** | The emission rate is **state-dependent**, not a fixed ceiling — it varies 182–211 Hz between windows and drifts within a window | **supported by measurement, mechanism unknown** | W16: C falls 402→326 per bucket with stalls climbing 3→30/s; D climbs 372→414. Independent recomputation of the same numbers | — |
| **H-Y** | A fixed ceiling (wire or controller) explains all observed rates | **refuted** | window C at 182 Hz is 85 % of the wire and 83 % of the controller max — neither is saturated | W16 |

| **H-Z** | Frame size is 10 bytes | **refuted** | lag-2/lag-3 repeat analysis: no buffer alternation; 2466 distinct in window B exceeds the 2304 a 10-byte frame can supply | — |
| **H-AA** | Frame size is 9 bytes or fewer | **supported** | 2560-frame capacity at 9 bytes accommodates 2466; baud is exactly 19200 so there is no rounding slack | CL-18, CL-29 |
| **H-AB** | Any firmware change can raise the rate | **refuted arithmetically** | W15 sensitivity: every firmware parameter worth 0.00–0.02 Hz | W15 |

| **H-R** | Controller is Hanvon Pentech **HW0868** (220 dots/s) | **testing — strengthened** | three independent lines: `HW08` literal, documented 220 dots/s with HW0808 excluded, and **19200 8N1 as the family's documented interface rate** | W8, W14 |
| **H-AC** | 19200 is the Hanvon family interface rate, not a firmware design choice | **supported (external)** | W14 datasheet claim; explains the 115200 default to 19200 override | W14 |

| **H-K** | transport rate fixed at **both** ends | **supported** | AT32F415 has no auto-baud; no rate command in protocol or family docs | W12, CL-37 |
| **H-L** | the panel has selectable rates the firmware does not use | **weakened, not dead** | no rate command documented for any HW08xx; other lineages (Wacom I2C, Protocol IV/V) do have one | W11, W12 |
| **H-M** | 200+ Hz is native for this class | **refuted above ~250 Hz** | W11: rates above 250 in this segment are usually interpolation; native class figure is 200-220 | W11 |
| **H-W** | host-side latency is a larger lever than device throughput | **live, ranked first** | feasibility F3; untested | feasibility |

| **H-V** | scan rate decoupled from transmission; controller samples faster than it sends | **refuted for this part** | HW0868 documents 220 dots/s; measured 211; both confluent with the 213.33 wire | W8, W11, W13 |
| **H-T** | the architecture is at its practical ceiling (~220 Hz, delivering ~211) | **supported** | three confluent bounds; vendor claim 200; measured 211 | derived, W13 |
| **H-AD** | the rate limit is a hardware tier, not a firmware tunable | **supported** | fast siblings are single-chip with no UART hop; no sibling documents a faster link | W13 |

| **H-AE** | 220 dots/s is a **transmission** limit, so the panel scans faster than it can send | **live, decisive** | would make A1/A3/A4 viable; would make the phase-3 objective reachable | CL-46 |
| **H-AF** | the panel auto-detects baud from the 31-byte HW08 init frame | **live, untested** | falsifiable by one gated probe | CL-47 |

| **H-AE** | 220 dots/s is a **transmit** limit; the panel scans far faster | **supported by inference (was live)** | P7: crossover 83,250 baud, 19200 is 4.3x below; frame content moves rate 1.95x in vendor data | patents are Wacom's, not this vendor's |
| **H-AG** | the panel paces its sustained output to the 19200 link | **live, reconciles all evidence** | no ring flushes + scan capacity >> 213 | would be confirmed by occupancy falling on a baud rise |
| **H-V** | scan rate decoupled from transmission; controller samples faster than it sends | **supported** | P7: Huion L310 233 Hz sensor -> 467 Hz out; Wacom frame-content scaling | the earlier 'refuted for this part' was wrong |

| **H-AH** | the 2048-vs-8192 gap disproves HW0868 | **refuted** | the 2048 figure is the analogue path; digital pens relay pen-side digitised pressure | P5, CL-50 |
| **H-AI** | pressure resolution constrains report rate | **refuted** | 11 vs 13 bits changes no frame length; only on single-chip family does pressure eat budget | P5, P7 |

| **H-AE** | 220 dots/s is a transmit limit; panel scans faster | **withdrawn** | requires <=8 B frames to fit on 19200; unresolved | CL-55 |
| **H-AJ** | the frame is 7-8 bytes, so the wire has 15-25 % headroom and the **panel** is the limit | **live, leading** | P6 documented 7 B family frame; P11 arity; P4 stalls are source-side | needs P9 to settle the byte count |
| **H-AK** | the panel's scan rate is unmeasurable from USB because the bridge drops records | **supported** | P11 CL-56 + P4 ring depth | only a PA2/PA3 capture can settle it |
| **H-AD** | the limit is a hardware tier (dual-chip vs single-chip) | **withdrawn** | stock single-chip ships the same band | P11 CL-60 |

| **H-AL** | the panel has operating modes, selectable via the `M` negotiation | **structurally supported** | P9: host-settable `M`, panel must echo it, blob carries it, raw pass-through opens | mode values unknown |
| **H-AM** | one of the four CL-61 claims is wrong and a line capture settles which | **live** | the only instrument that closes it | hardware-mod gated |
| **H-AN** | the baud is effectively ~21,000, not 19,200 | **live** | would resolve CL-61 without touching the frame size | contradicts BRR arithmetic |

| **H-AO** | window C is a slower clock | **refuted** | identical period to 3 decimals across A/B/C | P3 |
| **H-AP** | window C is 14.1 % whole-slot loss at a fixed cadence | **supported** | 359 missing slots, 181 stall events, empty bins | P3 |
| **H-AQ** | the panel produces nothing during C's stalls (source-side) | **best-supported inference** | coordinate advances 1 period, no catch-up; rings hold <=2 | P3 + P4, inference |
| **H-AR** | the line runs at ~21,200 baud, not 19,200 | **live, reconciles CL-61** | required if frames are truly 10 B | needs USART2+8 read on device |

| **H-AL** | the panel has operating modes selectable via `M` | **supported but panel-side only** | firmware branches on `M` zero times; handshake proves the panel reads it | semantics unknowable offline |
| **H-AS** | `M` can be used as a 256-value oracle on panel byte 8 | **live** | each value gets one echo/silent answer | expensive per bit; dead pen on reject |
| **H-AT** | `M` is a wire-rate lever | **refuted** | only baud write is `0x4B00` and never revisited | CL-71 |

| **H-AU** | firmware resampling fits the AT32F415 | **supported** | every capacity closes by 2 orders of magnitude | P22 |
| **H-AV** | a resampler placed in IRQ 67 is correct and one on a 1 kHz timer is silently wrong | **supported** | emit clock must be the poll clock | P22 |
| **H-AW** | the busy gate could halve a 1 kHz resampled rate to 500 Hz | **live, device-only** | whether the class callback fires per service or per poll | CL-78 |

| **H-AX** | the wire is the bottleneck | **REFUTED** | 18.4 % utilisation; 5.5x headroom | CL-79/CL-80 |
| **H-AY** | the panel paces itself at ~211/s at 115200, idling ~3.85 ms per frame | **supported** | two independent routes | CL-80 |
| **H-AZ** | the open sequence (B2 02 MM) is a mode transition that could change panel pacing | **live, leading** | it is the only thing that changes the link; M must be echoed | CL-82 |

| **H-BA** | firmware resampling improves delivered accuracy | **supported on measurement, moot in practice** | -2.3 to -2.5 mm better than stock | OTD already does it host-side |
| **H-BB** | firmware resampling is worth building | **refuted** | bracketed ceiling 250 Hz; OTD already at 1000 Hz; stalls unaffected | CL-83/84 |

| **H-BC** | stalls are periodic (timer collision, frequency hop) | **refuted** | 4 tests, all non-significant | CL-87 |
| **H-BD** | hover/nib state is the gate | **supported** | 2/9677 pen-down holes vs 7.2/s hover | CL-88 |
| **H-BE** | a lost character + parser resync costs exactly one report and explains 60 % of holes | **live** | matches the 1-slot signature | needs a UART trace |
| **H-BF** | the panel stops sending during a hole | **live** | the alternative to H-BE | needs a UART trace |

| **H-BG** | firmware resampling is worth building | **refuted, final** | 4.72 ms latency paid by everyone vs 0.5 ms host; same information | CL-95 |
| **H-BH** | a device-side frame counter in report bytes 10-11 is the highest-value firmware change available | **live, leading** | bytes verified empty; firmware builds them; resolves CL-91's fork from the host | CL-97 |
| **H-BI** | resampled 1000 Hz output improves aim in osu! lazer | **refuted** | lazer bypasses filters and drains once per frame at 240 Hz | CL-96 |

## What this does not grant

No device interaction, no firmware write, no flashing, no protection change, no hardware modification,
no unauthorized artifact intake. Public-source research and offline analysis only.
