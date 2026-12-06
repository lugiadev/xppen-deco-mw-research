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
