---
id: XPD-RES-2026-12-06-hwcampaign-workers
kind: research
title: "Worker ledger — reliability, recurring mistakes, productivity and evidence quality per worker"
scope: [firmware, hardware, transport, report-rate]
lifecycle: active
reviewed: 2026-12-06
date: 2026-12-06
baseline: XA-f6e8eb565043
evidence:
  - "static: specs/ORCHESTRATION.md"
  - "static: specs/results/2026-12-06-hwcampaign-control/README.md"
---

# Worker ledger

Owner policy R0.11 requires tracking worker reliability, recurring analytical mistakes, productivity and
evidence quality. The purpose is allocation, not scoring: which worker type suits which task, and where
each one has been wrong.

**Standing rule, from `specs/ORCHESTRATION.md`:** no provider, tier or effort confers credibility. Every
row below is judged on whether its output survived verification against primary evidence, and Pi rows are
judged exactly as hard as external ones.

---

## 1. Per-worker record

| Worker | Provider / model | Domain | Outcome | Verified against primary evidence | Errors caught later |
|---|---|---|---|---|---|
| W6 | Pi / DeepSeek | Bootloader RE | **excellent** | CRC-16/CCITT routine, 16-bit `LDRH` length parse, scatter-load, boot gate all confirmed by re-reading the disassembly | flagged a CRC divergence (`0x50E5` vs `0x86FF`) that was a cross-image comparison, not an error — resolved by me |
| W7 | Pi / DeepSeek | Protocol lineage | **excellent** | ISDV4 payload match and Art Master geometry are structural, reproducible claims | derived a 192.0 frames/s wire bound from a **10-byte** frame — excluded by measurement (CL-29) |
| W8 | Pi / DeepSeek | Hardware ID | **excellent** | `HW08` literal is in the image; HW0808's own datasheet excludes it; FCC series-model list confirmed | graded its own HW0868 conclusion **speculative**, which is correct and rare |
| W9 | Codex / `gpt-6-luna` xhigh | Adversarial review | **strong** | objection upheld: captures measure host completions, not device emissions | none found |
| W10 | Codex / `gpt-6-luna` max | Alt architectures | **strong** | objection upheld: baud constrains transmission, not acquisition | none found |
| W11 | Antigravity / Gemini 4 Hydrogen med | EMR physics | **excellent** | the calibration survey is the most valuable external output of the campaign; the interpolation finding changes the project's success criterion | none found |
| W12 | Antigravity / Gemini 4 Hydrogen low | Components | **excellent** | the AT32F415 auto-baud negative is documentation-verified and closed the last real gap; candidate table is broad and sourced | none found |
| W13 | Antigravity / Gemini 4 Hydrogen med | Siblings | **outstanding** | the single-chip-vs-dual-chip finding is the campaign's decisive result; it corrected `Deco Mini 8` as non-existent and flagged a false-positive `57600 baud` match | none found |
| W14 | Antigravity / Gemini 4 Hydrogen low | Historical protocols | **strong** | the 19200-as-family-interface-rate finding is the most useful external result of the campaign; the Wacom divergence table is precise and checkable | repeated the **10-byte** frame already excluded by measurement (CL-29) — third instance of the same assumed-size error |
| W15 | Pi / DeepSeek | Simulator | **strong, with one bad premise** | sensitivity sweep is reproducible and agrees with all static findings | fitted a **10-byte** frame and concluded ">= 21091 baud" — refuted by a lag-2/lag-3 alternation test (CL-29) |
| W16 | Pi / DeepSeek | Independent capture | **excellent** | reproduced every rate and duplicate fraction from its own parser with no prior numbers | none; found what the re-audit missed (CL-24, the rate is not constant) |
| W17 | Antigravity / Gemini 4 Hydrogen low | FCC / certification | **excellent on sourcing, failed on persistence** | retrieved TELEC internal-photo PDFs and corrected two FCC IDs | **did not persist the extracted images to disk**; they are gone and the route is now 403 from this host |

| P5 | Pi / DeepSeek | Pressure resolution | **strong, two errors** | 13-bit panel width confirmed by direct read; the not-scaled result is well evidenced (P&3 odd 25.2 %); HW0868 survival argument is genuinely good | (1) claimed a bit-13 flag where the code is `LSL#5` repack — refuted on read. (2) assumed a 10-byte frame and explained 210.81 Hz as republishing, which duplicates cannot support |
| P7 | Pi / DeepSeek | EMR sensing physics | **outstanding** | retrieved and quoted the patents; closed the arithmetic to 0.9 % against a declared rate using unfitted constants; corrected the pressure-vs-tilt premise | none found |
| P8 | Pi / DeepSeek | Alternative transports | **excellent** | ranked every architecture against the same hinge instead of arguing each in isolation; named the A2 clean negative and the A4 trap unprompted | none found |

| P4 | Pi / DeepSeek | Latency decomposition | **excellent** | decisive on CL-24 (224/224 stalls followed by changed payload); found the queues never exceed 2 records | none found |

| P6 | Pi / DeepSeek | HW08xx family | **excellent** | corrected W12's non-existent parts; documented 7 B family frame; fixed my 15-bit field error | none found |

| P10 | Pi / DeepSeek | Community firmware | **excellent** | found the actual lever (`bInterval` flash byte) and showed it is already spent here; zero UART hits across five trees | none found |

| P11 | Pi / DeepSeek | Independent challenge | **outstanding** | broke the 98.9 % figure, the 9-byte assumption, the 220-vs-213 convergence story and the dual-chip inference; found bridge lossiness | none found |

| P9 | Pi / DeepSeek | Protocol completion | **outstanding** | three independent proofs for 10 B, each individually strong; found the `M` mode pass-through nobody else saw; corrected IDA's own annotation; declined to explain away its own contradiction | none found — it reported the contradiction rather than resolving it wrongly |

| P3 | Pi / DeepSeek | Motion degradation | **outstanding** | reframed the whole phenomenon (no rate change, 14.1 % slot loss); refuted all five hypotheses with numbers; flagged its own anomalous measurement instead of smoothing it | none found |

| P18 | Pi / DeepSeek | Mode channel | **outstanding** | fully traced `M`; reframed a hoped-for lever into a usable oracle; found the two-call-site correction and the no-report hazard | none found |

| P22 | Pi / DeepSeek | Resample feasibility | **outstanding** | derived a checkable budget then reproduced the known figure from it; found the FPU is never enabled; identified the placement trap | none found |

| P19 | Pi / DeepSeek | CL-61 reconciliation | **outstanding** | resolved a four-way contradiction by finding the failing claim; re-derived the residue test properly; showed the 4.716 ms period says nothing about frame length | none found |

| P21 | Pi / DeepSeek | Resampling algorithms | **outstanding** | quantified the whole branch in mm; found the bracketed ceiling, the blind gate, and that OTD already runs it; corrected its own draft twice | none found |

| P20 | Pi / DeepSeek | Stall gating | **outstanding** | best statistics of the campaign: 4 periodicity tests, a paired-control design, and it found the hover gate; corrected its own slot accounting | none found |

| P23 | Pi / DeepSeek | OTD comparison | **excellent** (run 2) | full per-filter latency table; found the lazer bypass; proposed the frame counter | run 1 was manually stopped by the owner after hanging in tooling — a tooling-friction datapoint, not an analytical one |

---

## 2. Recurring analytical mistakes

Patterns matter more than individual errors. These have all occurred more than once and across
providers, so they are process hazards, not personal ones.

| Mistake | Instances | Fix applied |
|---|---|---|
| **Assuming a frame/record size instead of deriving it from measurement** | W7 (10 B), W15 (10 B) | Test any size assumption against a count that cannot exceed capacity — distinct-report counts did it |
| **Negative search reported as absence of capability** | 6 passes on flash literals; W3 on rate commands | Compressed-data discovery; standing rule that "the firmware does not do X" is never "the silicon cannot" |
| **Concluding from a symbol grep rather than a store trace** | `off_20001588`, baud literal | Built `scripts/fw/memAccess.ts` |
| **Not persisting binary artifacts** | W17 | Workers must save retrieved files under a named path, not describe them |
| **Over-strong inference from a correct measurement** | my shared-clock claim; my change-gating claim | Adversarial review (W9/W10) and blind recomputation (W16) both caught these |

---

## 3. What the record says about allocation

The owner's 70–80 % Pi / 20–30 % external split is borne out, with one refinement:

- **Pi is right for construction** — reading disassembly, building tools, running measurements, writing
  the record. Every high-value *artifact* in this campaign is Pi's: the decompressor, the store tracer,
  the simulator, the independent capture parser.
- **External models are right for demolition.** Both GPT-6 Luna passes found real defects in
  Pi-authored reasoning. Neither produced a lasting artifact. Their value was in objection, not output.
- **Both Pi workers who went wrong did so the same way** — assuming a record size. That is a Pi-side
  hazard worth briefing against explicitly in future task briefs.
- **Gemini's value so far is breadth** — TELEC, SRRC, KC, sibling models. Its one failure was procedural
  (not saving files), not analytical.

---

## What this does not grant

No device interaction, no firmware write, no flashing, no protection change, no hardware modification.
