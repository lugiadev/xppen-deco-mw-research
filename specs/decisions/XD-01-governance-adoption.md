---
id: XD-01
kind: decision
title: "Adopt the Louise-style agent governance: Coordinator rule, record kinds, mechanical enforcement"
scope: [governance, harness, specs]
lifecycle: active
reviewed: 2026-12-06
decided: 2026-12-06
acceptance:
  by: owner
  date: 2026-12-06
  instrument: specs/decisions/instruments/accept-bootstrap-p0-and-p1.md
  quote: "I accept XD-01, XD-02, and XD-03 as active repository decisions with all four gate classes (device-write, artifact-intake, hardware-mod, release) remaining ungranted."
grants: []
evidence:
  - specs/plans/bootstrap-agent-infrastructure/PLAN.md
  - specs/decisions/instruments/accept-bootstrap-p0-and-p1.md
---

# XD-01 — Agent governance adoption

Active (`accept-bootstrap-p0-and-p1.md`, 2026-12-06). All four sensitive gate classes remain ungranted.

## Decision

1. The main-loop agent is the Coordinator. Every subagent is a Worker inside a named Workflow
   phase. The rule binds the Coordinator only (`AGENTS.md` R0.1).
2. Records are files with front matter and a fixed `kind`. The kinds are `plan`, `task`,
   `decision`, `research`, `hypothesis`, `question`, `bench`, `device`, `artifact`. A record with an
   unknown field fails the checker (`scripts/specs/schemas.ts`).
3. Status lives in front matter and task rows, never in prose. Generated views (`NOW.md`, the three
   INDEX files) are rewritten by the checker and never hand-edited.
4. Enforcement is layered by harness:
   - In a trusted Claude Code session: `.claude/hooks/` (`PreToolUse` guard, role cards, PreCompact
     card, brief lint) and `.claude/settings.json` act as runtime guardrails (not a security sandbox).
   - Across any harness (Claude Code, Antigravity/T3 Code, Codex, or CLI): `scripts/specs/build.ts`
     (`bun run check`) enforces schemas, provenance, artifact hashes, and owner-instrument
     acceptance (`specs/decisions/instruments/`).
5. A rule that matters carries `[hook]`, `[deny]` or `[check]` in `AGENTS.md`. An untagged rule is
   prose or `[prose]`.

## Why

- Prose-only coordinator rules decay within one session. Durable records plus automated verification
  keep state honest across sessions and harnesses.
- Supporting owner acceptance instruments under `specs/decisions/instruments/` ensures non-Claude
  harnesses can verify owner authorization without relying on `~/.claude/projects` transcripts.

## Consequences

- `AGENTS.md`, `specs/CONSTITUTION.md` and `.claude/settings.json` are owner-edited.
- In Claude Code sessions, a deny means the Coordinator dispatches, never routes around.
- In non-Claude harnesses, hooks do not intercept tool calls; governance relies on `AGENTS.md`,
  explicit owner instructions, and `bun run check` as the document/artifact merge gate.

## Open points for the owner

- Whether to accept Claude Code's folder trust dialog when using Claude Code (which makes `[hook]`
  and `[deny]` live in that harness; tracked under `T10`).
