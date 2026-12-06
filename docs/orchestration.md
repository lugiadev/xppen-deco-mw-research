# Multi-Agent Orchestration Architecture

How this repository structured, enforced, and audited multi-agent engineering work on the XP-Pen Deco MW (`XHW-01`) — including where the governance model succeeded, where it failed, and what the committed records actually show about model participation.

---

## 1. Architecture Overview

The repository separates **human authority** (owner decisions and acceptance instruments), **orchestration** (the main-loop Coordinator), **bounded execution** (disjoint Worker subagents), and **mechanical verification** (`scripts/specs/build.ts` and `.claude/hooks/`).

```text
                +-----------------------------------------------+
                |  Owner (Human — Larpbase)                     |
                |  decisions (XD-01..XD-09) · instruments       |
                |  policy overrides · hardware & release gates  |
                +-----------------------+-----------------------+
                                        |
                                        v
                +-----------------------------------------------+
                |  Primary Orchestrator — `ollie` persona       |
                |  Pi harness · DeepSeek V4.1 Flash (T3 Code)   |
                |  plan · brief · dispatch · reconcile · commit |
                +-----------------------+-----------------------+
                                        |
          +-----------------------------+-----------------------------+
          |                             |                             |
          v                             v                             v
+-------------------+         +-------------------+         +-------------------+
| Pi / DeepSeek     |         | Codex / GPT-6     |         | Antigravity /     |
| V4.1 Flash        |         | Luna              |         | Gemini 4 Hydrogen |
| RE, tooling, sim, |         | Adversarial       |         | Sourced surveys   |
| Phase 3 & RC code |         | review & Fortress |         | (W11-14, W17) &   |
| (W6-8, W15-16, P*)|         | (W9-10, 4 rounds) |         | audits / closure  |
+-------------------+         +-------------------+         +-------------------+
```

### Roles (`AGENTS.md` R0 and `specs/WORKFLOW.md`)

- **Owner:** Sole source of authority for sensitive gates (`device-write`, `artifact-intake`, `hardware-mod`, `release`), plan acceptance, and orchestration policy overrides.
- **Coordinator (main loop):** Reads repository state, plans work, authors Worker briefs, launches workflows, updates `LOG.md` `### Resume` blocks, and reconciles outputs. Under R0, the Coordinator never edits source files or contacts the device directly in Claude Code sessions.
- **Worker (subagent):** Executes a bounded brief directly within an explicit `OWNED PATHS:` set. Cannot treat a brief as owner consent or edit outside its owned paths.
- **Device agent:** Single Worker per run permitted to touch physical hardware, and only when an `active` decision grants `device-write` with a verified acceptance block.

### Persona vs. Model vs. Harness

`ollie` (and `nyx` in a separate instruction set) are **communication styles** written by the owner, not autonomous agents or separate capabilities (see [`personalities.md`](personalities.md)). Technical capability and failure modes belong to the underlying models, prompts, tools, and verification gates.

---

## 2. Subagent Delegation & Enforcement

Every subagent brief is built from [`specs/templates/BRIEF.md`](../specs/templates/BRIEF.md) and must contain three structural markers:

- `ROLE:` — workflow name, phase, and explicit boundary stating that the brief is not owner consent.
- `OWNED PATHS:` — disjoint file globs the Worker may write; out-of-scope changes go into `requests[]`.
- `FORBIDDEN:` — hard prohibitions (no git discards, no `npm`/`npx`/`pnpm`/`yarn`, no ungranted device writes or network fetches, no secrets or person-identifying serials).

### Multi-Harness Enforcement Reality

As documented in [`XD-01`](../specs/decisions/XD-01-governance-adoption.md) and [`XPD-RES-2026-12-06-post-bootstrap-audit`](../specs/results/2026-12-06-post-bootstrap-audit/README.md):

| Layer | Where active | What it enforces |
|---|---|---|
| `.claude/hooks/coordinatorGuard.ts` & `shellGuard.ts` | Trusted Claude Code sessions only | Blocks main-loop source edits, bare agent calls without `ROLE:`/`OWNED PATHS:`/`FORBIDDEN:`, git discards, blob/capture overwrites, and ungranted device/network commands (`grantsFor` checks `lifecycle: active` + verified acceptance). |
| `.claude/settings.json` | Trusted Claude Code sessions only | Static deny rules for governance files, secrets, non-Bun package managers, and git discards. |
| `scripts/specs/build.ts` (`bun run check`) | Every harness & CLI (Claude Code, T3 Code / Antigravity, Codex) | Enforces front-matter schemas, lifecycle transitions, two-way `REQ-` traceability, `LOG.md` append-only chronology, artifact SHA-256 identity, and acceptance provenance (`specs/decisions/instruments/` or local transcript). |

Claude Code hooks do **not** intercept tool calls in non-Claude harnesses such as T3 Code / Antigravity; across those harnesses, `AGENTS.md`, owner-authored instruments, and `bun run check` act as the binding gate.

---

## 3. Specification-Driven Workflow

1. **Lanes (`specs/INDEX.md`):**
   - **Light:** Single session; the commit message records goal and verification.
   - **Task:** Multi-session scoped work tracked in `specs/plans/<slug>/TASK.md`.
   - **Heavy:** High-consequence work tracked across `PLAN.md`, `TASKS.md`, and append-only `LOG.md`.
2. **Record kinds:** `decision`, `plan`, `task`, `research`, `hypothesis`, `question`, `bench`, `device`, and `artifact`, each schema-checked by `scripts/specs/schemas.ts`.
3. **Evidence ladder (`XD-03`):** `unverified < static < offline < device-run < owner-seen`. A `device-run` requirement cannot close on `static:` or `offline:` evidence.
4. **Closed gate classes (`XD-02`):** `device-write`, `artifact-intake`, `hardware-mod`, `release`. Live bootloader writes in [`scripts/bootloader/liveTransport.ts`](../scripts/bootloader/liveTransport.ts) require a private-constructor `DeviceWriteGrant.fromRepository()` token tied to an `active` decision.

---

## 4. Context Management & Handoffs

Long-running reverse engineering and firmware campaigns exceeded single-context limits and were kept resumable through file-backed state:

- **Immediate persistence:** Findings land in dated dossiers under `specs/results/YYYY-MM-DD-<slug>/` with explicit `FACT`, `INFERENCE`, and `NOT MEASURED` labels.
- **Generated queue & ledgers:** `bun run specs` regenerates `specs/NOW.md`, `specs/plans/INDEX.md`, `specs/decisions/INDEX.md`, and `artifacts/INDEX.md` with SHA-256 digests.
- **Campaign control registries:** [`2026-12-06-hwcampaign-control`](../specs/results/2026-12-06-hwcampaign-control/README.md) tracks the 12-worker dependency graph alongside [`worker-ledger.md`](../specs/results/2026-12-06-hwcampaign-control/worker-ledger.md), [`hypothesis-registry.md`](../specs/results/2026-12-06-hwcampaign-control/hypothesis-registry.md), [`evidence-matrix.md`](../specs/results/2026-12-06-hwcampaign-control/evidence-matrix.md), and the 120-entry [`contradiction-ledger.md`](../specs/results/2026-12-06-hwcampaign-control/contradiction-ledger.md).
- **Session resume:** Heavy-plan `LOG.md` files end each entry with a structured `### Resume` block checked by `scripts/specs/log.ts` (`Verified facts`, `Next step`, `Running workflows`, `Local modifications`, `Owner gates open`).

---

## 5. Disagreement Resolution & the Single-Provider Policy Shift

### Evidence Outranks Model Authority (`AGENTS.md` R0.11, `specs/ORCHESTRATION.md`)

- No provider, model tier, or reasoning effort confers extra credibility.
- **No model consensus is evidence:** Three times during the hardware campaign, multiple workers agreed on an assumption (such as the 10-byte vs. 9-byte frame size or the 19200 baud ceiling) and were all refuted by arithmetic or primary binary reads (`CL-29`, `CL-52`, `CL-61`, `CL-79`).
- Disagreements are settled by reproducible experiment, byte-level disassembly, or arithmetic, and corrections are preserved rather than deleted (`contradiction-ledger.md`).

### Policy Shift (`specs/ORCHESTRATION.md`, commit `78005ce`)

- **Initial heterogeneous phase (`W6`–`W17`):** ~70/30 split across 12 workers — 5 Pi/DeepSeek, 2 Codex/`gpt-6-luna` (`xhigh`/`max`), and 5 Antigravity/`gemini-4-hydrogen` (`low`/`medium`).
- **Single-provider override (`2026-12-06`):** On owner instruction triggered by Codex and Antigravity quota limits, `specs/ORCHESTRATION.md` switched all lead orchestration, workers (`P3`–`P11`, `P18`–`P23`, `A1`–`A5`, `C1`–`C3`), and verification to **Pi/DeepSeek exclusively**, with CloakBrowser designated for public-source research.
- **Structural compensation for single-provider risk (`specs/ORCHESTRATION.md` §3):**
  1. **Blind derivations** from primary artifacts with no prior numbers supplied (e.g., `W16`, `P11`).
  2. **Adversarial briefs** explicitly tasked with refuting major conclusions (e.g., `W9`, `W10`).
  3. **Instrument distrust** — treating negative literal searches as suspect until confirmed by a second method (motivated by LZ-compressed `.data` at `0x0800A830` and linear Thumb disassembly missing `UDIV` at `0x08000C9C` and `0x0800478E`, `CL-117`).
- **Targeted later exceptions:** Four independent `Luna` review rounds audited the offline Recovery Fortress (`specs/results/2026-12-09-recovery-fortress/review.md`, commit `e37d0d7`). Earlier, `Antigravity / gemini-4-hydrogen-high` served as Acting Technical Lead for the post-bootstrap audit (`XPD-RES-2026-12-06-post-bootstrap-audit`), and the owner's closure brief designated parallel `Gemini 4 Hydrogen High` workstreams for post-incident documentation and auditing.

---

## 6. Verified Model Participation Table

Every entry below was verified against committed `specs/` records and all 47 commits in `git log` (separating *Requested*, *Available*, *Invoked*, and *Materially Contributed*). Harness transcripts live outside the repository, so claims not recorded in `specs/` or `git log` are marked unverifiable from committed records.

| Model | Requested | Available | Invoked | Materially Contributed | Primary Repository Evidence |
|---|---|---|---|---|---|
| **DeepSeek V4.1 Flash** (`pi` / `auto/deepseek`) | Yes | Yes | **Yes** | **Yes** — primary orchestrator (`ollie`), bootstrap remediation pass, campaign workers (`W6`–`W8`, `W15`–`W16`, `P3`–`P11`, `P18`–`P23`), RC & recovery commits | `specs/ORCHESTRATION.md`, `worker-ledger.md`, `XPD-RES-2026-12-06-post-bootstrap-audit`, commits `54d26fe`..`a03d448` |
| **GPT-6 Luna** (`codex` / `gpt-6-luna`, `xhigh`/`max`) | Yes | Yes | **Yes** | **Yes** — adversarial review workers `W9` & `W10`; 4 independent review rounds on Recovery Fortress | `2026-12-06-hwcampaign-control/README.md:39-40,51`, `worker-ledger.md:34-35`, `contradiction-ledger.md:243`, `2026-12-09-recovery-fortress/review.md`, commit `e37d0d7` |
| **Gemini 4 Hydrogen** (`antigravity` / `gemini-4-hydrogen-{low,medium,high}`) | Yes | Yes | **Yes** | **Yes** — `low`/`medium` workers `W11`–`W14` & `W17`; `high` Acting Technical Lead on post-bootstrap audit (`M1`–`M3`/`L1`) and closure workstreams | `2026-12-06-hwcampaign-control/README.md:41-44,47,51`, `worker-ledger.md:36-42`, `XPD-RES-2026-12-06-post-bootstrap-audit/README.md:10`, `bootstrap-agent-infrastructure/LOG.md:85` |
| **GPT-6.2 Sol** | Unverified in repo | Unverified in repo | Unverified in repo | **Not verified in committed `specs/` or `git log`** (0 hits in `specs/`, 0 hits in `git log`; post-incident RCA commits `7dcaae3`, `d09a64e`, `1039e70` and `incident-report/README.md` do not name a model) | Claimed only in secondary handoff notes and unreviewed `README.md` draft; session transcripts are outside git |
| **GPT-6.2 Astra** | Unverified in repo | Unverified in repo | **No evidence** | **No committed contribution found** (0 hits in `specs/`, 0 hits in `git log`) | Mentioned only in unreviewed `README.md` draft |
| **Gemini 4 Carbon** | Unverified in repo | Unverified in repo | **No evidence** | **No committed contribution found** (0 hits in `specs/`, 0 hits in `git log`) | Mentioned only in unreviewed `README.md` draft |
| **Gemini 4 Neon** | Unverified in repo | Unverified in repo | **No evidence** | **No committed contribution found** (0 hits in `specs/`, 0 hits in `git log`) | Mentioned only in unreviewed `README.md` draft |

---

## 7. Retrospective: What Worked vs. What Failed

| Outcome | Mechanism | Observed Evidence |
|---|---|---|
| **Worked** | Disjoint `OWNED PATHS:` & spec schemas | Eliminated multi-writer edit collisions; `bun run check` caught schema, hash, and provenance drift across 150+ spec records. |
| **Worked** | Blind derivations & adversarial reviews | `W9`/`W10` broke the 19200 shared-clock conflation; `W16` and `P11` caught rate non-stationarity (`CL-24`) and 98.9% vs. 96.3% math errors (`CL-53`); `Luna` caught 2 counterexamples and a false-completion path in Recovery Fortress (`review.md`). |
| **Worked** | Structural write gating (`DeviceWriteGrant`) | Kept hardware writes gated behind owner-authored instruments (`XD-05`..`XD-09`) and enforced SP-last programming order in `liveDeploy.ts`. |
| **Worked** | Contradiction ledger preservation | Kept 120 refuted/corrected claims visible (`CL-01`..`CL-120`), preventing dead-end re-exploration. |
| **Failed** | Consensus & model results treated as sufficient | Repeated agreement on wrong frame/baud premises (`CL-29`, `CL-52`); modelled RC gains (`rc-e8443d821d31`) carried into deployment without execution-level simulation of IRQ67. |
| **Failed** | Vacuous verification & test count as proxy | `capstone_verify.py` originally swallowed literal-parser exceptions with `or True` (`CL-108`); 660 green unit tests and 270 Capstone checks passed on `rc-e8443d821d31` because none executed the patched USB interrupt path (`CL-120`). |
| **Failed** | Post-hoc instead of pre-flash adversarial review | Instruction-level RCA (`7dcaae3`, `CL-120`) ran *after* flashing the fatal `ldr r0, [r0]` pointer dereference (`0x0800F634`) and stack imbalance, bricking `XHW-01` until an uninstrumented power-on reset reached `28BD:FFF1` (`a03d448`). |
| **Failed** | Artifact persistence & delegation drift | `W17` extracted TELEC internal-photo JPEGs in context without saving them to disk (`CL-32`, route later 403); `P23` run 1 hung in tooling (`b2d067d`); closure handoff occurred after requested parallel workstreams were skipped. |
