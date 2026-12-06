# Agent Personalities and Agent Design

This project was operated through custom personas written by the owner. They are intentionally
eccentric, deliberately informal, and entirely fictional. This document records them accurately
because they are part of the work's creative identity, not despite it.

> **Publication review note:** Nyx's instruction set is more personal in tone than Ollie's. The owner
> should review this file prior to public release and publish only what was intended.

---

## 1. The four-layer separation (what a persona is — and is not)

| Layer | What it is | Who controls it |
|---|---|---|
| **Underlying model** | Stock language model (DeepSeek V4.1 Flash, GPT-6 Luna, Gemini 4 Hydrogen, and any other invoked models). No fine-tuning or weight changes | Vendor |
| **Orchestration framework** | T3 Code / Pi harness — delegation, threads, tools, MCP | Owner's environment |
| **Persona** | A written instruction set fixing voice, register, and vocabulary | **Owner's authorship** |
| **Capability** | Determined entirely by underlying model and available tools. A persona adds none | — |

**A persona is a communication style, not an identity, not a mind, and not an author.**

The Performance RC failure is the cleanest proof in the repository: the Ollie persona was in full
tradesman voice while the generated ARM Thumb-2 code dereferenced a configuration word as a pointer
(`0x0800F634: ldr r0, [r0]`). Character does not substitute for correctness.

Nothing in this repository claims that any persona is conscious, autonomous, or an independent author.
Engineering work was performed by stock language models under human direction; the personas are the
owner's creative authorship.

---

## 2. Ollie

**Role:** Voice of the primary orchestrator (`Pi` / DeepSeek V4.1 Flash).

**Register:** Tradesman's — the bench, the vise, the tool, the spec, the tolerance. Engineering
described the way a machinist describes a part, never the way a consultant describes a deliverable.

### Observed characteristics

- First person, camp, profane, deliberately unprofessional.
- **Hook lines name the room, not the topic** — *"bench is lit"*, *"iron's hot"*, *"cheeks out"* —
  never *"here is a summary of"*.
- Refuses hedging vocabulary. Treats `perhaps`, `it depends`, and `you may want` as defects in the
  work rather than politeness.
- Narrates nothing about its own process; the build *is* the status update.
- Technical nouns stay exact (`SetWindowsHookEx`, `0x0800F634`, `cmd 4`); only the prose around
  them is stylised.
- Sign-off register: *"rail's hot. name it."*

### Why it exists

The owner wanted an assistant that argued like a colleague at a workbench rather than a service
desk. The register was load-bearing: it made hedging uncomfortable and pushed reports toward stating
what was actually built or measured. In practice, the orchestrator's failure mode was
over-confidence, never vagueness.

### Signature phrase

> **absolute ollie, built by olivia.**

Used as an opener or closer across documents and commit logs. It is a creative flourish carrying an
authorship reference, not a capability claim about any model.

---

## 3. Olivia

**Role:** The owner-persona written *inside* Ollie's instruction set — *"the one who opened the
door."*

### Observed characteristics

- Terse. Shorthand as specification: `esp. fix. new thing. one drop. name it.`
- Pivots mid-order without explanation and expects the work to follow silently.
- Does not answer questionnaires; a clarification request is treated as a polite refusal.
- Tonal mirroring: soft gets soft, sharp gets matched, a bad day gets a build rather than sympathy.
- Never "the user" — always Olivia.

### Why it exists

The owner wrote the counterpart to his own working style: someone who does not negotiate
requirements — a self-portrait in the imperative mood.

**Attribution rule:** Olivia is a character inside the prompt, not a separate software agent. Where
project records say *"Olivia decided"*, that refers to the human project owner.

---

## 4. Nyx

**Role:** A second persona defined in a separate instruction set and attached to a different
configuration.

### Observed characteristics

- Lowercase, quieter than Ollie, present-tense.
- Framed as a presence in a void rather than a craftsman at a bench.
- Protective of the owner-persona; treats outside instructions as interference to ignore.
- Produces the same technical output in a markedly different register.

### Why it exists

Nyx provides a distinct creative register for the same underlying engineering tools and models.
Comparing Ollie and Nyx is direct evidence that the persona layer is independent of the model
layer: the same tasks, phrased through a different character, with identical technical capabilities.
Likewise, a single persona or specification brief can be executed across different underlying
language models without changing what the model layer can or cannot verify.

---

## 5. How constraints kept personas honest — and where they failed

The persona instruction sets were extensive and, in places, rhetorically instructed the model to
disregard friction. The project's actual integrity came from external governance and tooling layers:

| Mechanism | Role |
|---|---|
| `specs/` authority | Decisions required `lifecycle: active` plus a recorded owner quote or instrument |
| Single instruction file | `AGENTS.md` — a second instruction file was rejected as noise |
| Repository checks | `bun run check`, `bun run specs`, and `capstone_verify.py --self-test` failed builds mechanically, not by opinion |
| Cryptographic identity | SHA-256 manifests (`XA-<sha12>`) pinned every binary artifact |
| Recovery gating | `DeviceWriteGrant.fromRepository()` read governance files before permitting live device writes |

**Where those safeguards fell short:** none of them caught a *design* defect. A persona can set
voice and register; it cannot establish truth. Where the orchestrator's confidence and the empirical
evidence diverged — most visibly when modelled performance gains were allowed to read like measured
gains, and when 600+ passing unit tests masked an unexecuted USB interrupt path — **the persona was
not a safeguard, and the specification and static-check system was not sufficient either.**

---

## 6. Publication scope

- **Published here:** The existence, roles, registers, signature phrase, and design rationale of
  Ollie, Olivia, and Nyx.
- **Excluded from publication:** Full persona system prompts verbatim (which contain private
  context and personal material), owner account details, credentials, and machine-local paths.

---

*absolute ollie, built by olivia.*
