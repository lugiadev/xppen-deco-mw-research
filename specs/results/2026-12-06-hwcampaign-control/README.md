---
id: XPD-RES-2026-12-06-hwcampaign-control
kind: research
title: "Heterogeneous campaign control — twelve workers across three providers, dependency graph, and stopping conditions"
scope: [firmware, transport, hardware, report-rate]
lifecycle: active
reviewed: 2026-12-06
date: 2026-12-06
baseline: XA-f6e8eb565043
evidence:
  - "static: specs/results/2026-12-06-campaign-backlog/README.md"
  - "static: specs/results/2026-12-06-hwcampaign-baseline-reaudit/README.md"
  - "device: artifacts/captures/p1-20261206T020502Z-usbpcap-winA.pcap"
---

# Campaign control

This dossier holds the campaign machinery: the worker roster with **verified** model assignments, the
dependency graph, and the stopping conditions. Three registries live beside it as separate files so a
later session can update one without rewriting the others:

- `hypothesis-registry.md` — every hypothesis with its status and the evidence that decides it
- `contradiction-ledger.md` — every place two sources or two workers disagree, and how it was resolved
- `evidence-matrix.md` — claim × grade × source, the consolidated index

---

## 1. Worker roster — model assignments verified, not labelled

Models were selected from `orchestrator_capabilities`, which reads the same live catalog as the composer.
The provider and model IDs below are the ones actually passed to `delegate_task`; each worker's tasks
return `providerInstanceId` and `model`, which is the proof of assignment rather than the label.

| ID | Domain | Provider | Model | Reasoning | Status |
|---|---|---|---|---|---|
| W6 | 1. Bootloader + unexplored regions | `pi` | `auto/deepseek` | default | running |
| W7 | 2. Hanvon/Ugee protocol lineage | `pi` | `auto/deepseek` | default | running |
| W8 | 3/4. Controller ID, FCC, teardowns | `pi` | `auto/deepseek` | default | running |
| **W9** | **9. Adversarial review of the bottleneck model** | `codex` | **`gpt-6-luna`** | **xhigh** | running |
| **W10** | **10. Alternative throughput/latency architectures** | `codex` | **`gpt-6-luna`** | **max** | running |
| **W11** | 8. EMR sampling physics, achievable rates | `antigravity` | **`gemini-4-hydrogen-medium`** | — | running |
| **W12** | 5. Semiconductor datasheets, component ID | `antigravity` | **`gemini-4-hydrogen-low`** | — | running |
| **W13** | 6. Sibling-model hardware comparison | `antigravity` | **`gemini-4-hydrogen-medium`** | — | running |
| **W14** | 7. Historical serial protocols | `antigravity` | **`gemini-4-hydrogen-low`** | — | running |
| W15 | 11. Offline emulation / pipeline simulator | `pi` | `auto/deepseek` | default | running |
| W16 | 12. Independent capture measurement | `pi` | `auto/deepseek` | default | running |
| **W17** | 4. FCC / certification records | `antigravity` | **`gemini-4-hydrogen-low`** | — | running |

Count: 5 DeepSeek, 2 GPT-6 Luna, 5 Gemini 4 Hydrogen. Both cross-provider targets were confirmed
present in the live catalog before dispatch, including the `reasoningEffort: xhigh` and `max` options on
`gpt-6-luna` and all four `gemini-4-hydrogen-*` variants.

**Independence measures.** Two workers are deliberately not anchored to prior conclusions:

- **W9** received the claim set *as claims under test* and was told to attack it, with an explicit list of
  ways the shared-clock inference could be wrong.
- **W16** received the four captures and **no numbers at all**, and was asked to derive rate, gap
  distribution and duplicate fraction from scratch. Its output is the independent check on the
  measurement that overturned change-gating. If W16's numbers disagree with the re-audit, the re-audit is
  what gets investigated.

---

## 2. Dependency graph

```
W6  bootloader ─────────────────────────────┐
W7  lineage ───┐                            │
W12 components ┼─► controller identity ──► C19 ──┐
W13 siblings ──┤                                  │
W14 historical ┘                                  │
                                                  ├─► feasibility assessment
W11 EMR physics ──► achievable rate envelope ─────┤
                                                  │
W9  adversarial ──► model validity ───────────────┤
W10 alt architectures ──► option space ───────────┤
W15 simulator ──► saturation/loss model ──────────┤
W16 independent capture ──► measurement truth ────┘
W17 FCC ──► controller identity (alternate route)
```

The critical path is **controller identity — C19**. Four workers attack it (W7, W12, W13, W14) plus a
fifth through certification records (W17), because it is the one fact that converts every remaining
question from open to answerable.

---

## 3. What is settled and should not be re-derived

| Fact | Value | Grade |
|---|---|---|
| Core clock | 72 MHz, APB1 36, APB2 72 | V |
| Kernel / threads | RTX5 V5.5.3, 1 kHz, one thread + three timers | V |
| USART2 | 19200 8N1, set at pen-open; default in `.data` is 115200 | V |
| Flow control | none, either channel, hardware or software | V |
| Rate/mode command to digitiser | none in the protocol | V |
| Digitiser receives per session | a 31-byte `HW08` blob at open, plus one `0x5F` byte | V |
| Report emission | ~211 Hz, gaps 4/5/6 ms, mean 4.77 ms = 91.6 bit-times | V |
| Duplicate reports | **emitted freely** — 79.3 % in window A, longest run 283 | V |
| Pen reports arrive on | endpoint `0x83` = `MI_02`, 12-byte vendor interface | V |
| `bInterval` | 1 ms on `0x81`/`0x82`/`0x83`, 20 on `0x03` | V |
| Initialised data | LZ-compressed at `0x0800A830`, 721→1160 B at `0x20000000` | V |
| EXINT handler table | `.bss`, never written; no handler for any event id | V |

---

## 4. Open questions this campaign exists to answer

| ID | Question | Workers |
|---|---|---|
| C19 | Which digitiser controller is it? | W7, W12, W13, W14, W17 |
| C21 | What is its documented maximum sample rate? | W11, W12, W13 |
| C22 | Does it have selectable modes/rates not used by this firmware? | W7, W12, W14 |
| C23 | Is 200+ Hz genuinely native for this device class, or interpolated? | W11, W13 |
| C24 | Is the shared-clock inference sound? | W9 |
| C25 | What architectures could raise the ceiling? | W10 |
| C26 | Where exactly does the pipeline saturate, and how does it fail? | W15 |
| C27 | Do independent measurements reproduce the recorded ones? | W16 |
| C28 | Does the bootloader reveal controller identity or CRC behaviour? | W6 |

---

## 5. Standing rule for this campaign

**Absence of a rate command in the MCU firmware does not establish absence of configurable capability in
the digitiser.** The firmware may simply not use a capability the hardware has. Every conclusion that
rests on "the MCU does not do X" must be phrased as a statement about the firmware, never about the
silicon.

Corollary: literal searches of the firmware for a capability are weak evidence at best — this image
stores its initialised data compressed, and six earlier passes produced wrong conclusions from exactly
that mistake.

---

## 6. Stopping conditions

Owner control returns when the objective is met to the limit of reproducible evidence, when every offline
and public-source path is exhausted and the next step needs the physical device, or when a
governance/quota/provider limit intervenes. A finished worker, a written dossier, or a green test suite is
a checkpoint.

If quota or provider limits bite: this file plus the three registries are the resumable checkpoint. Every
worker's output lands under `specs/results/2026-12-06-hwcampaign-w*/`.

---

## What this does not grant

No device interaction, no firmware write, no flashing, no protection change, no hardware modification, no
unauthorized artifact intake. Public-source research and offline analysis only.
