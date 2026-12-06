# Bootstrap — tasks

| ID | Task | Status | Depends | Gate | Owner paths | Required | Verification | Evidence |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| T1 | Instruction file, INDEX, CONSTITUTION, WORKFLOW, IDEAS | done | — | — | law | static | static | static: AGENTS.md; static: specs/INDEX.md; static: specs/CONSTITUTION.md |
| T2 | Twelve record templates with front matter and the brief markers | done | — | — | records | static | static | static: specs/templates/BRIEF.md |
| T3 | Checker: fourteen modules (`config`, `discover`, `records`, `schemas`, `acceptance`, `reqs`, `log`, `plans`, `decisions`, `research`, `artifacts`, `instructions`, `render`, `build`) | done | — | — | checker | static | static | static: scripts/specs/build.ts; auto: scripts/specs/build.test.ts |
| T4 | Generated views wired: NOW, plans INDEX, decisions INDEX, artifacts INDEX | done | T3 | — | checker | static | static | static: specs/NOW.md; static: specs/plans/INDEX.md; static: artifacts/INDEX.md |
| T5 | Seed decisions XD-01, XD-02, XD-03 as `proposed` | done | T2 | — | records | static | static | static: specs/decisions/XD-01-governance-adoption.md; static: specs/decisions/XD-02-read-only-by-default.md; static: specs/decisions/XD-03-measurement-honesty.md |
| T6 | Research layer: device record, four questions, two hypotheses, bench XB-01 | done | T2 | — | records | static | static | static: specs/devices/XHW-01-deco-mw.md; static: specs/benches/XB-01-report-rate.md |
| T7 | Artifact layer: manifest template, blobs ignored, orphan-blob and re-hash rules | done | T3 | — | binaries | static | static | static: artifacts/manifests/README.md; auto: scripts/specs/build.test.ts |
| T8 | Harness: coordinator guard, cards, brief lint, settings, workflow templates | done | T3 | — | harness | static | static | static: .claude/settings.json; auto: .claude/hooks/tests/coordinatorGuard.test.ts |
| T9 | `bun run check` green and `bun run specs` idempotent | done | T4, T5, T6, T7 | — | checker | static | static | static: specs/results/2026-12-06-post-bootstrap-audit/README.md; auto: scripts/specs/regression.test.ts |
| T10 | Owner: accept the plan and XD-01 to XD-03; if using Claude Code, accept folder trust and smoke-test hooks | pending | T8, T9 | — | none (owner act) | owner-seen | unverified | — |

Status: `pending`, `in_progress`, `blocked`, `done`, `cancelled`. Ladder:
`unverified < static < offline < device-run < owner-seen`. Evidence entries are classed (`auto:`,
`static:`, `offline:`, `device:`, `owner:`, `provisional:`) and separated by `;`. A `device-run`
requirement needs a `device:` or `owner:` entry.

Rows `T1..T9` are `done` following owner plan acceptance (`specs/decisions/instruments/accept-bootstrap-p0-and-p1.md`). `T10` stays `pending` until Claude Code folder-trust smoke-test verification if Claude Code is used.

## Task details

### T1

- Req: REQ-GOV-001
- Exit: the five files exist; `AGENTS.md` is inside budget; every rule carries `[hook]`, `[deny]`,
  `[check]` or `[prose]`.
- Verify: `bun run check` (instruction budget and route rules).

### T2

- Req: REQ-GOV-002
- Exit: `specs/templates/` holds all twelve templates; `BRIEF.md` keeps `ROLE:`, `OWNED PATHS:`,
  `FORBIDDEN:`.
- Verify: `bun run check` (template rule).

### T3

- Req: REQ-GOV-003
- Exit: every checker module exists, no module over ~300 lines, unknown front-matter fields are errors.
- Verify: `bun run check`; `bun run check --json` lists each finding with a file.

### T4

- Req: REQ-GOV-003
- Exit: four generated views carry the digest footer and a byte-identical rerun.
- Verify: `bun run specs` twice; `git status` shows no change on the second run.

### T5

- Req: REQ-GOV-005
- Exit: three decision files, `lifecycle: proposed`, `grants: []`, schema-clean.
- Verify: `bun run check` (decisions ledger).

### T6

- Req: REQ-FP-001
- Exit: `devices/XHW-01` marks every unknown unknown; four `XQ-NN` records resolve their `blocks`
  refs; two `XH-NN` records carry `predicts` and `refutesWith`; `XB-01` states its duplicate test.
- Verify: `bun run check` (research, question, bench rules).

### T7

- Req: REQ-ART-001
- Exit: `artifacts/blobs/` ignored by git; a manifest without a blob or `absent: true` is an error;
  a blob without a manifest is an error; a manifest id must equal `XA-` plus the sha256 prefix.
- Verify: `bun run check`; then drop a byte in a test blob and confirm the hash error.

### T8

- Req: REQ-GOV-004, REQ-GOV-006
- Exit: `PreToolUse` guard wired on `.*`; cards on SessionStart, UserPromptSubmit, SubagentStart and
  PreCompact; both workflow templates carry the three brief markers.
- Verify: `bun run check` (template rule), `bun test ./.claude/hooks/tests`, plus the owner smoke test in T10.

### T9

- Req: REQ-GOV-003
- Exit: zero errors, zero warnings, `bun test` passes all specs and hook tests deterministically.
- Verify: `bun run check` and `bun test`.

### T10

- Req: REQ-GOV-007
- Exit: the plan front matter carries an acceptance block; XD-01 to XD-03 carry theirs (via
  transcript quote or `specs/decisions/instruments/` file); if using Claude Code, folder trust is
  accepted and the hook smoke test observed.
- Verify: `owner:` evidence with the quote and the session or instrument path.
