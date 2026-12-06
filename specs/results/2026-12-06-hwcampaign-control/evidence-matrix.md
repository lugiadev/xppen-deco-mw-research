---
id: XPD-RES-2026-12-06-hwcampaign-evidence
kind: research
title: "Consolidated evidence matrix — claim, grade, source, limitations"
scope: [firmware, transport, hardware, report-rate]
lifecycle: active
reviewed: 2026-12-06
date: 2026-12-06
baseline: XA-f6e8eb565043
evidence:
  - "static: specs/results/2026-12-06-hwcampaign-control/README.md"
---

# Consolidated evidence matrix

Claim × grade × source. Grades: **V** verified (measured or read from disassembly, arithmetic closed),
**I** inference, **E** estimate from a model, **U** unknown.

Sort order is by how much of the campaign's conclusion rests on the row.

| # | Claim | Value | Grade | Source | Limitations |
|---|---|---|---|---|---|
| 1 | Report emission rate | ~211 Hz (182–211 across windows) | V | P1 captures, `parseUsbpcap.ts` | host-side capture; see CL-13 |
| 2 | Emission period | 4.77 ms mean, gaps quantised 4/5/6 ms | V | P1 captures | quantised by the host frame clock |
| 3 | Bit-time budget at 19200 | 91.6 bits vs 90 for a 9-byte frame | V | arithmetic on (2) | assumes 9-byte frames |
| 4 | Duplicate reports | 79.3 / 2.5 / 0.2 / 31.9 % | V | P1 captures | motion-dependent |
| 5 | Distinct-data rate | 43.55–205.48 Hz | V | P1 captures | not a sample count |
| 6 | Reports arrive on | EP `0x83` = `MI_02` | V | P1 captures | — |
| 7 | `bInterval` | 1/1/1/20 ms | V | decompressed `.data`; 2 independent decompressors | — |
| 8 | USART2 rate at pen-open | 19200 8N1 | V | `MOV.W R1,#0x4B00` @ `0x08007614` | — |
| 9 | USART default rate | 115200 both channels | V | decompressed `.data` | — |
| 10 | Flow control | none, HW or SW, either channel | V | CR3 mask `~0x300` vs `cfg+0xC = 0`; pins spent elsewhere | — |
| 11 | Rate/mode command to digitiser | none exists | V | full protocol decode (W3) | **does not prove the digitiser lacks modes** |
| 12 | Digitiser receives per session | 31-byte `HW08` blob + one `0x5F` byte | V | W4 | — |
| 13 | Core clock | 72 MHz / APB1 36 | V | `SystemInit` write decoded against `SystemCoreClockUpdate` | — |
| 14 | Kernel / threads | RTX5 V5.5.3, 1 kHz, one thread + 3 timers | V | disassembly | — |
| 15 | Initialised data | LZ-compressed, 721→1160 B | V | `scatterLoad.ts` | — |
| 16 | EXINT handler table | never written, `.bss` | V | 3 instruments agree (W5) | — |
| 17 | Per-frame compute | ~750 cycles of 337,500 (0.22 %) | E | instruction-count estimate | count-based, not measured |
| 18 | 19200 is a shared clock owned by the digitiser | — | **I** | H-K reasoning | **assumption about auto-baud** |
| 19 | Digitiser native rate | unknown | U | — | the whole question |
| 20 | Whether 200+ Hz is native (class-wide) | unknown | U | W11/W13 pending | — |
| 21 | Controller identity | unknown | U | W7/W12/W13/W14/W17 pending | — |

## What the matrix says

Three of the four claims that most constrain the conclusion are **V**. The one that decides it — the
digitiser's own capability — is **U**, and no amount of further reading of the firmware image will move
it. That is the shape of the campaign: solid on the MCU side, empty on the panel side, and the empty side
is where the ceiling lives.

| 22 | Range CRC is a working oracle | valid for `len <= 0xFFFF`; 128 KiB needs 32 queries | V | W6 disassembly of `sub_80025AC` + `LDRH.W` length parse | — |
| 23 | CRC algorithm | CRC-16/CCITT, poly 0x1021, init 0, no reflect, no final XOR | V | firmware table at `0x0800324A`; reproduced here over both dumps | — |
| 24 | Read-out protection | **unobservable** by this bootloader — no `FLASH_OBR`, no option-byte read | V | complete FPEC literal set is `0x40022000, 04, 0c, 10` | "RDP unmeasured" cannot be closed this way |
| 25 | Bootloader digitiser interface | **none** — no USART, SPI, I2C, ADC, or timer but SysTick | V | peripheral scan of the 12.4 KiB image | — |
| 26 | Silicon / vendor strings | present, UTF-16, in decompressed bootloader data | V | `0x20000068` | — |
| 27 | "IC 902" | absent from the device entirely; tool-side label | V | literal + decompressed scan, min length 4 | — |
| 28 | Boot gate | stack-pointer plausibility test only; no signature or version check | V | `sub_8002710` | — |
| 29 | Boot-state store at risk | `0x0801C000` lies inside the 111-page erase window | V | W6 | — |

| 30 | Digitiser controller | **Hanvon Pentech HW0868** | **I** | W8: `HW08` init literal + documented envelope + sibling exclusion | **not physically confirmed** |
| 31 | Controller documented max rate | **220 dots/s** | I | vendor documentation for HW0868 | vendor claim; part unconfirmed |
| 32 | Measured / controller max | **95.9 %** | V | 210.91 / 220 | depends on row 30 being right |
| 33 | Measured / 9-byte wire max | **98.9 %** | V | 210.91 / 213.33 | — |
| 34 | Frame size | **9 bytes or fewer** | V | window B: 2466 distinct in 12 s > 2304 (10-byte cap) | — |
| 35 | Payload encoding | Wacom ISDV4 / W8001, bit-identical | I | W7 driver cross-match | family match, not identity |
| 36 | Coordinate space | Hanwang Art Master (`0x5750`/`0x3692`) | I | W7 vs `hanwang.c` | X within 0.03 % |
| 37 | Report byte 1 | type code (`0xC0` OOR, `0xF2` idle) | V | firmware + OTD agree | — |
| 38 | Bytes 6..7 | **pressure**, 15-bit | V | OTD masks `& 0x1FFF` at that offset | — |
| 39 | Internal resolution | **110.0 counts/mm** (2794 LPI) | V | `22352/203.2`, `13970/127` | — |
| 40 | FCC coverage | `2AKDT-IT1060B` lists `IT850B` as a series model | V | W8 via `r.jina.ai` fronting `fccid.io` | schematics confidential |

| 41 | Wire is 99 % utilised | 210.91 / 213.33 | V | captures + arithmetic | — |
| 42 | Transmission rate ≠ acquisition rate | — | V | structural argument (CL-22) | destroys H-K's strong form |
| 43 | Controller **scan** rate | **unknown** | U | no source distinguishes scan from transmit | the central open question |
| 44 | "220 dots/s" means scan or transmit? | unknown | U | vendor doc ambiguous | — |
| 45 | Host-side latency lever | potentially large, unexplored | U | W10 ranking E1 first | — |

| 46 | Independent recomputation | **confirms** all rates and duplicate fractions | V | W16 with its own parser, no prior numbers | — |
| 47 | Endpoints carrying traffic | **only `0x83`**; `0x81`/`0x82`/`0x03` received no URBs | V | W16, 9 677 completions | — |
| 48 | Delivery quantisation | 1 ms frame; residual p99 80 µs; nothing < 892 µs | V | W16 modulo-1 ms analysis | rules out 125 µs microframe |
| 49 | Host as bottleneck | **no** — 2 URBs alternating, 12 µs re-arm | V | W16 | — |
| 50 | Sequence counter in frames | **none exists** | V | `+1 mod 256` census, 448 fwd / 519 back | missing-sample claims are delivery-only |
| 51 | Emission rate is constant | **false** — 182–211 Hz, drifts within windows | V | W16 bucket analysis | breaks the fixed-ceiling story |
| 52 | Convergence (95.9 %/98.9 %) | **holds for A and B only** | V | window C is 83 %/85 % | does not generalise |

| 53 | Shared-clock claim | **withdrawn** — two independent adversarial reviews | V | W9 (xhigh) and W10 (max), separate framings, same verdict | was H-K |
| 54 | What the captures measure | **host USB completions**, not device emissions | V | W9 | bounds every inference from them |
| 55 | Duplicates support | host-visible repetition only — not distinct emissions | V | W9 | report count ≠ sample count |
| 56 | Project commits | **zero.** `master` unborn; 82 commits are T3 checkpoint refs | V | `git rev-parse`, `git for-each-ref` | research record is working-tree only |

| 57 | Buffer alternation as an explanation for distinct counts | **no** — lag-2 repeats fall below lag-1 in every window; C has zero | V | direct measurement, all four captures | closes the loophole in CL-18 |
| 58 | Actual USART2 baud | **exactly 19200** (BRR 117.1875 against 2.25 MHz) | V | `sub_8004FAC` arithmetic | no slack for a hidden higher rate |
| 59 | Frame size | **9 bytes or fewer** | V | CL-29 | refutes W15's 10-byte model |
| 60 | Firmware-side optimisation value | **0.00–0.02 Hz** | E | W15 sensitivity sweep | model-based, but agrees with all static findings |
| 61 | Saturation point | the wire, 192.00 frames/s at 10 B / 213.33 at 9 B | E | W15 | — |
| 62 | Loss mode | depends on overrun policy: none / backlog / framing desync | E | W15 | — |

| 63 | FCC grantee `2AKDT` | XPPEN Technology CO. (FRN 0026040436); manufacturer Hanvon Ugee | V | W17 | — |
| 64 | `2AKDT-IT1060C` | **does not exist** | V | W17 | earlier premise wrong |
| 65 | `IT850B` FCC coverage | family model under `2AKDT-IT1060B` and `-IT1060B-C` | V | W17 | — |
| 66 | US schematics / block diagrams | **long-term confidential** — not public, not obtainable | V | W17 | controller will not be named by FCC |
| 67 | Japan MIC/TELEC records | exist for both, list `IT850B`, include internal photos | V | W17 retrieval | **images lost, route now 403** |
| 68 | Internal photo chip marking | **unread** | U | OCR failed; images not persisted | the last public hope for H-R |
| 69 | Non-US certification index | SRRC `26J99VP16744`; KC `R-R-UG5-IT850B`; EU RED DoC | V | W17 | metadata only |

| 70 | Hanvon HW08xx UART interface rate | **19200 8N1**, documented for the family | I | W14, external datasheets | external claim, not verified on this disk |
| 71 | Origin of the 19200 setting | family interface standard, not an authoring choice | I | CL-34 | third line of support for H-R |
| 72 | Is it a Wacom clone? | **no** — layout, dispatch, tilt and command set all differ | V | W14 vs W7 driver match | shares packing style only |
| 73 | Documented rate/mode command for HW08xx | none in public specs | I | W14 | absence in docs is not absence in silicon |
| 74 | Public HWTP-070-H1-S1 frame format | 7-byte, non-tilt | I | W14 | does not cover the 58-case form |

| 75 | AT32F415 auto-baud | **not supported** — no ABREN, fixed 16x oversampling divider | V | W12, RM Ch.14 + at32f415_usart.h | the last gap in the shared-clock inference |
| 76 | Baud change outcome | **desynchronises the link**, does not accelerate it | I | CL-37 | assumes the panel also cannot adapt |
| 77 | 19200 as family rate | confirmed by two independent external sources | I | W14 and W12, no contact | external, not read on disk |
| 78 | Selectable sample rate in HW08xx | none documented | I | W12 full candidate table | absence in docs is not absence in silicon |
| 79 | Native rate for this class | 200-220 Hz typical; Wacom 240-300 | I | W11 | sourced survey |
| 80 | IT850B position in class | 96 % of 220 dots/s; Intuos Pro level | V | arithmetic on rows 30, 31, 51 | depends on H-R |
| 81 | Marketing rates above 250 Hz | frequently interpolated or smoothed | I | W11: Huion L310, H420X, Veikk | changes the success criterion |

| 82 | Architecture of fast XP-Pen models | **single-chip IC901/IC902/IC903, no UART hop** | V | W13 sibling survey | the decisive structural fact |
| 83 | IT850B architecture | **dual-chip**: AT32F415 + HW08xx over 19200 | V | W8 + firmware | the slower tier |
| 84 | Community-firmware ceilings | 340 Hz (Mini 7), 330 Hz (Fun XS), 500 Hz (01 V3) — all single-chip | I | W13 | stock is 200-266 even there |
| 85 | Vendor sold-rate for Deco MW | 200 RPS claimed; measured 182-211 Hz | V | W13 + captures | device meets or slightly exceeds its claim |
| 86 | Vendor distinction report vs sample rate | **not distinguished** on either language site | V | W13 | violates our own R10 if relied on |
| 87 | Community project caveat | `Sayrix/xppen-firmware`: its rates are scan cadence, not USB delivery | V | W13 | a real resource for future work |

| 88 | Faster transport raises frame rate | **no** — A2 moves 990-10870/s of wire but zero extra frames | E | P8 | the controller is not transport-limited |
| 89 | Delta codec on this link | buys corruption risk, no rate | V | P8 + C16: no CRC, no seq, no ACK | — |
| 90 | Shorter upstream frames (5 B at 19200) | 384/s possible **if** 220 is a transmit limit | E | P8, arithmetic | conditional on CL-46 |
| 91 | Baud-negotiation probe | one cycle prices A1, A3, A4 | U | P8 proposal, untested | needs device-write |
| 92 | Whether 220 dots/s is scan or transmit | **unknown** | U | CL-46 | now the campaign's single hinge |

| 93 | Sensing vs output cadence | **not inherently coupled** | V | P7: Wacom patents, 203/164/137/104 pps from frame content alone | patents are Wacom's design, not this vendor's |
| 94 | Per-coil slot budget | **154.4 us** | V | EP0967566A2 quoted: >=50 us sat, ~100 us decay, 4.4 us clear | — |
| 95 | Per-sample scan (7 coils x 2 axes) | 1.081 ms | V | arithmetic | — |
| 96 | 1999 frame budget -> rate | 5.0 ms -> 203 pps; model 204.9 (0.9 % error) | V | patent declared rate vs unfitted model | strong validation |
| 97 | Pressure share of frame | **76 %** | V | P7 | tilt is free; pressure is the expensive field |
| 98 | Crossover baud for 925 Hz scan / 90-bit frame | **83,250 baud** | E | P7 arithmetic | 19200 sits 4.3x below |
| 99 | Which side binds | **wire looks binding**; panel capacity >> 213 | I | CL-46 reconciliation | inference from another vendor's patents |

| 100 | Panel pressure width | **13-bit semantic (0..8191)**, 15-bit transport slot | V | direct read 0x08009AD2-0x08009AE6; 0x1FFF in descriptor data | — |
| 101 | Host pressure scaling | **none** — 1183 distinct values, steps of 1, P&3 odd 25.2 % | V | 9677 captured reports (P5) | — |
| 102 | Contact flag in pressure bit 13 | **refuted** — that site is `ORR R1,R1,R2,LSL#5`, a two-byte repack | V | direct read 0x080069C0-0x080069DA | P5's argument withdrawn; conclusion survives on 0x1FFF |
| 103 | HW0868 vs the 2048/8192 gap | **survives** — 2048 is the analogue path; digital pen digitises pen-side | I | P5 | — |
| 104 | HW0808 | **excluded** three ways: 1024 levels, analogue-only, 133-200 dots/s under a measured 210.81 Hz | V | P5 | — |
| 105 | Frame size, fourth attempt | **9 bytes**; the 10-byte claim is refuted by 2466 distinct > 2304 capacity | V | CL-29 + CL-52 | standing premise check now required |

| 106 | Wire utilisation | **96.3 %** (distinct/wire), not 98.9 % | V | P11 correction; CL-53 | 98.9 % used emission rate |
| 107 | Frame size | **<=9 established, =9 assumed.** 7 B -> 274.3/s, 8 B -> 240/s | U | CL-54 | the campaign's central unknown |
| 108 | 220 dots/s on 19200 | **needs <=8 B frames**; 9 B is over by 3.1 % | V | P11 arithmetic | kills the convergence story |
| 109 | Bridge lossiness | parser drains ring each parse; rings 100x13 B, <=2 used | V | P11 + P4 | **USB cannot measure panel rate** |
| 110 | Stalls >8 ms | 224/224 followed by changed payload | V | P4 | CL-24 is source-side |
| 111 | Host queue depth | 1 URB, at most 2 pending | V | P4, P11 | host is not the bottleneck |
| 112 | Latency floor | 4.71 ms theoretical, 5.25 ms realistic | I | P4 | wire is 90 % of it |
| 113 | Community lever | `bInterval` in flash + smoothing; **already spent here** | V | P10 | — |
| 114 | Community UART work | **zero** in all five trees | V | P10 | nobody has touched a digitiser link |
| 115 | HW0888 / HW0888M | **do not exist** in any reachable source | V | P6 | W12's claim withdrawn |
| 116 | Family size | exactly two public parts: HW0808, HW0868 | V | P6, vendor listing + 2023 Wayback | — |
| 117 | X/Y field width | **16 bits (7+7+2)**, not 15 | V | P6 | my count was one short |
| 118 | Coordinate space | 203.2 x 127.0 mm at 110 counts/mm exactly | V | P6 arithmetic | — |
| 119 | Dual-chip -> slow | **withdrawn**; stock single-chip is also 200-266 | V | P11 | CFW, not die count, correlates |

| 120 | Frame size | **10 bytes**, three independent proofs | V | P9: gate `CMP R4,#0xA`; `buf[9]` carries X&3/Y&3 all four residues; no resync mechanism | **conflicts with rows 107/126** |
| 121 | Why the 9-byte reading persisted | the `0xA0` path memcpy's 10 off a 9-byte gate - a firmware off-by-one | V | P9 | explains 5 workers making the same error |
| 122 | Jump-table stride | **2**; 32 live headers, 26 flush, 17 kinds | V | P9 | IDA's own annotation was wrong at 0x08009A56 |
| 123 | `sub_8008C3C` | writes the 6-char serial suffix of the version string | V | P9 | not a checksum, not just widening |
| 124 | Field widths | X 15 b (0..22352), Y 14 b (0..13970), pressure 13 b (+8192 bias) | V | P9, 9677 samples | transport vs semantic width distinction |
| 125 | X/Y transform | `floor(raw x 20/11)`, 9677/9677 pairs fit, zero exceptions | V | P9 | pins transform and maxima without descriptors |
| 126 | The four-way contradiction | 10 B + 19200 + frame-locked + 205.5/s cannot all hold | U | CL-61 | **campaign centre** |
| 127 | Host->panel raw channel | exists: mode byte `M` at 0x200004F6, 32 raw bytes to USART2 while `M != 0` | V | P9 `sub_800A29C` | never exercised in any capture |
| 128 | Init blob parameterisation | re-sent with `M` replacing constant `0x55` at index 5 | V | P9 | the panel is told the mode at open |

| 129 | Report period across windows | **identical: 4.716 / 4.717 / 4.716 ms** | V | P3 | no rate change exists |
| 130 | Window C `182 Hz` | `212.06 x 0.8588` = **14.1 % whole slots never arrived**, 181 stall events | V | P3 | empty histogram bins prove whole slots, not drift |
| 131 | Stall location | **upstream of EP 0x83** | V | P3 six checks; P4 independently | host and bus cleared |
| 132 | H1-H5 | **all five refuted** | V | P3 | H1 partial on stall rate only, fails across windows |
| 133 | Coordinate vs stall duration | in C advances 1 period regardless; B/D track elapsed | V | P3 | coordinates cannot date a report |
| 134 | Report period in bit-times | **90.55** at 19200 | V | P3, 0.5 % | 9 B predicts 90; 10 B predicts 100 |
| 135 | 10-byte at 19200 | would need a **4.716 ms** period but delivers **5.208 ms** | V | arithmetic | the measurement side of CL-61 |

| 136 | Command that sets `M` | vendor OUT `bRequest=0xB2`, `wValue=0x02MM` | V | P18 | runs the full panel open, not a flag poke |
| 137 | `M` value validation | **none** - 0..255, no table, no range check, no branch on value | V | P18 | four readers, none branches |
| 138 | Handshake frame | 13 B min; panel **byte 8** only; **second** frame decides | V | P18 | first frame wipes ring, buf[8]=0 by construction |
| 139 | Handshake recovery | **no timeout, no retry, no watchdog** | V | P18 | mismatch = ring wipe, state unchanged |
| 140 | State while `F0 != 0` | **no HID reports at all** | V | P18 | recovery `B2 02 00` or replug |
| 141 | `M` as wire-rate control | **impossible** - `sub_8006B28(1,0x4B00)` is the only baud write, never revisited | V | P18 | CL-71 |
| 142 | `M` as a panel-mode oracle | 256 binary answers from panel byte 8 | I | P18 reframing | the useful result |
| 143 | Pass-through payload | **25 usable bytes**, not 32; single-slot, deferred, lossy | V | P18 | CL-73 corrects CL-62 |
| 144 | `sub_8008B68` call sites | **two** (B2 02 and 0xCC), not one | V | P18 | corrects P9 |

| 145 | Today's per-report compute | **642 cycles = 0.189 %** of a 4.716 ms frame | V | P22, derived from instruction counts | replaces my ~750-cycle estimate |
| 146 | Resampler cost | lerp 38-53 cy, cubic 87 cy, extrap 44-58 cy | E | P22 | ~0.01-0.03 % of a frame |
| 147 | Resampling capacity | RAM 72 B of 14,656 free; flash <=900 B of 70,904 free | V | P22 | two orders of magnitude spare |
| 148 | **FPU enabled** | **NO** - zero VFP mnemonics in 16,912 lines; no 0xE000ED88 write | V | P22 | **corrects my 'hardware FPU' assumption** |
| 149 | Flash wait states | **2**, prefetch on (FLASH_ACR = 0x12 at 0x08004D66) | V | P22 | the unbounded factor, carried as 1-3x |
| 150 | Bootloader app-CRC check | **none** - SP plausibility test only at sub_8002710 | V | W6, CL-77 | P22's open risk closed |
| 151 | 1 kHz osTimer placement | builds a 2nd 1 kHz, 60-550 ppm drift, 1 frame lost/doubled per 2-15 s | E | P22 | silent failure; wrong placement |

| 152 | USART2 baud at boot | **115200** (`00 c2 01 00` in .data; `MOVS R0,#1` -> `sub_8007000` at 0x08006806) | V | P19 + verified here | **overturns 12 turns of 19200 reasoning** |
| 153 | When 19200 is written | only by `sub_8007604`, reached only via host `B2 02` / `0xCC` | V | P19 | never at boot, never by the panel |
| 154 | Baud during the captures | **cannot be 19200** - 210.91 Hz > the 192.0/s ceiling at 19200 | V | arithmetic | so it was ~115200 |
| 155 | Line utilisation | **~18.4 %**, not 96 % | V | 868 us frame in a 4.716 ms period | 5.5x headroom |
| 156 | Capacity at 115200, 10 B frames | **1152 frames/s** | V | arithmetic | measured 211/s = 18 % |
| 157 | '91 bit-times matches a 9-byte frame' | **withdrawn - numerology at the wrong baud** | V | CL-79 | at 115200 the period is 543 bit-times |
| 158 | Second operating state | opened state (19200 + HW08 blob) never observed | V | CL-81 | 115200 is the live streaming state |

| 159 | Best resampler | bounded causal extrapolation, -2.3 to -2.5 mm | E | P21, 51-row sweep | feasible |
| 160 | Bracketed cadence ceiling | **250 Hz**; saturates at the delivered info rate | V | P21: 182.0/s emitted at a 1000 Hz target in window C | a 1000 Hz interpolated stream is impossible |
| 161 | Stall deficit in mm | **8.54 mm median, 28.48 mm p95** | V | P21 | 3.00 periods elapsed, coordinate advanced 1.01 |
| 162 | Direction-change gate | **structurally blind** - turn cosine 1.000 then -1.000 | V | P21 | overshoot 2.750 mm vs 2.921 mm lag removed |
| 163 | OTD resampler already in use | `HoverBridgeResampler` @ 1000 Hz, captures taken below it | V | P21, XB-01 | firmware has no informational advantage |
| 164 | Wire coordinate scale | **200 counts/mm**, not 110 | V | P21 | 110 is the physical scale after transform |

| 165 | Stall periodicity | **refuted** on 4 independent tests; no 10/100 ms collision | V | P20 Rayleigh, spectrum, residuals | the 250 ms envelope is the hand (rho 0.569) |
| 166 | **Stall gate** | **HOVER STATE** - 2 of 9677 holes had the nib down | V | P20 | 0.15/s vs 7.2/s = ~48x |
| 167 | Speed as a predictor | **fails cross-window** - D at 83 mm/s loses 18.30/s, C at 616 loses 17.64/s | V | P20 | supersedes the motion framing |
| 168 | Recovery transient | ~14 ms; P(hole) 0.494 falling to 0.032 over 4-6 good slots | V | P20 | 9x/6x/3x each band's baseline |
| 169 | Coordinate during a stall | **stale-held** - advances 1 period in 76 % of holes at every k | V | P20 | confirms P3 and P21 |
| 170 | MCU buffer overflow | **excluded** - 82 % of the wire idle | V | P20 | — |
| 171 | Slot accounting | accumulate `round(dt/b)`, invariant to fitted period | V | P20 | my dt>6ms threshold was an impossible account |

| 172 | OTD unconditional filters | `PressureRewriteFilter` only, 0 ms | V | P23 source read | upstream default is zero filters |
| 173 | Host resampler latency | `(1-r)xP` = **2.36 ms** at 212 Hz, r=0.5 | V | P23 | the resampler the owner runs |
| 174 | Firmware resampling latency | **+4.72 ms before the wire**, paid by all consumers | V | P23 | ~9.5x the host tick's 0.5 ms |
| 175 | lazer path filters | **bypassed** - empty `Elements`, passthrough true | V | P23 | resampling is on the daemon path only |
| 176 | lazer report consumption | `PendingInputs` drained once per frame; ~3 of 4 at 1000 Hz are superseded at 240 fps | V | P23 | no resampling reaches the aim |
| 177 | **Report bytes 10-11** | **0x00 in all 9,677 reports, all windows** | V | verified directly here | **two free bytes the firmware builds** |
| 178 | CL-91 fork resolvability | a frame counter + resync counter would separate the two mechanisms from the host | I | CL-97 | gate: device-write |

## What this does not grant

No device interaction, no firmware write, no flashing, no protection change, no hardware modification,
no unauthorized artifact intake. Public-source research and offline analysis only.
