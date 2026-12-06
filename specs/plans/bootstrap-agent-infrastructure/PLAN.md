---
id: XPD-PLN-bootstrap-agent-infrastructure
kind: plan
title: "Bootstrap: agent infrastructure, record kinds and mechanical enforcement"
lane: heavy
scope: [governance, specs, harness, artifacts]
lifecycle: active
reviewed: 2026-12-06
constitution: 1.0.0
priority: P0
decisions: [XD-01, XD-02, XD-03]
evidence:
  - specs/INDEX.md
  - specs/benches/README.md
  - specs/results/2026-12-06-post-bootstrap-audit/README.md
acceptance:
  by: owner
  date: 2026-12-06
  instrument: specs/decisions/instruments/accept-bootstrap-p0-and-p1.md
  quote: "I accept plan XPD-PLN-bootstrap-agent-infrastructure (with T10 remaining gated until Claude Code folder-trust smoke-test verification if Claude Code is used)."
---

# Bootstrap — agent infrastructure

Status lives in the front matter `lifecycle` and the `TASKS.md` rows, never in this prose.

## Goal

A repository that a session can cold-start into without the previous session's context: one
instruction file, a record system with a checker that fails on drift, a Coordinator guard that keeps
the main loop out of source, a research layer (questions, hypotheses, benches, devices) that says
what is not known, and a binary layer that treats a firmware image as a hash with a provenance
chain rather than a file with a name.

## Requirements

- REQ-GOV-001 `AGENTS.md` fits the instruction budget (≤150 lines, ≤8000 chars) and every rule
  carries an enforcer tag.
- REQ-GOV-002 `specs/` holds INDEX, CONSTITUTION, WORKFLOW, IDEAS, twelve templates and the record
  kinds: decision, plan, task, research, hypothesis, question, bench, device, artifact.
- REQ-GOV-003 `scripts/specs/build.ts` checks and generates; `bun run check` is green, and every
  module stays under ~300 lines.
- REQ-GOV-004 `.claude/` carries the Coordinator guard, the two role cards, the PreCompact card,
  the brief lint and `settings.json`, with `XPD_GUARD=off` as the owner-only break-glass.
- REQ-GOV-005 Seed decisions XD-01, XD-02 and XD-03 are drafted `proposed` and stay `proposed`
  until the owner's own words are recorded.
- REQ-GOV-006 `.claude/workflows/templates/` carries a research template and a device-bench
  template whose `agent()` briefs satisfy the lint.
- REQ-ART-001 `artifacts/` separates committed manifests from uncommitted blobs; the checker
  re-hashes every blob it can see and refuses an unregistered blob.
- REQ-FP-001 A device record exists for the Deco MW with every unknown marked unknown, and four
  questions plus two hypotheses are open against it.
- REQ-GOV-007 Owner smoke test: a main-loop Edit of a source file is denied, a Workflow runs, the
  Worker card is seen, and `bun run check` passes in a trusted Claude Code session (or equivalent
  owner acceptance in non-Claude harnesses).

## Destruction risk

None. No row in this plan can write to a device; the whole plan is text. `XD-02` keeps it that way
until an `owner:device-write` grant exists.

## Ownership map

| Package | Owns (write only these) |
| --- | --- |
| law | `AGENTS.md`, `specs/{INDEX.md,CONSTITUTION.md,WORKFLOW.md,IDEAS.md}`, `README.md` |
| records | `specs/{templates,decisions,questions,hypotheses,benches,devices}/**` |
| checker | `scripts/specs/**`, `package.json` |
| harness | `.claude/**` |
| binaries | `artifacts/**`, `.gitignore` |

## Out of scope

- Any device write, any firmware flash, any artifact intake, any hardware modification.
- Any claim about the Deco MW's report rate. The bootstrap measures nothing.

## Gates

- Plan acceptance by the owner: an acceptance block in the front matter naming the owner's words,
  or an instrument under `specs/decisions/instruments/`. T10 remains gated until Claude Code
  folder-trust smoke-test verification if Claude Code is used.
