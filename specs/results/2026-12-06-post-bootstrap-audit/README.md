---
id: XPD-RES-2026-12-06-post-bootstrap-audit
kind: research
title: "Post-bootstrap audit — finding dispositions and remediation evidence"
lifecycle: active
reviewed: 2026-12-06
status: complete
date: 2026-12-06
scope: [governance, checker, hooks, bench]
author: Acting Technical Lead (Antigravity / gemini-4-hydrogen-high; prior pass DeepSeek V4.1 Flash)
sources:
  - "Independent Architecture & Adversarial Audit"
  - "DeepSeek V4.1 Flash remediation working tree"
  - "Acting Technical Lead targeted regression review and fixes"
method: "Reproduce and verify C1–C4, H1–H4, M1–M3, and L1 against implementation and tests; close residual edge cases; re-run checker and full test suites."
evidence:
  - "static: bun run check — 0 errors, 0 warnings"
  - "auto: bun test — specs and hooks test suites pass"
---

# Post-bootstrap audit — dispositions

The independent audit concluded **accept with conditions / hold ratification**. This dossier records
the final disposition across C1–C4, H1–H4, M1–M3, and L1 after both DeepSeek V4.1 Flash's
remediation pass and the Acting Technical Lead's targeted verification and closure pass.

Nothing here ratifies `XD-01`, `XD-02`, `XD-03`, the bootstrap plan, or the P0 task.

## Finding dispositions

| ID | Severity | Original finding | Final disposition | Evidence |
| --- | --- | --- | --- | --- |
| C1 | Critical | `scripts/specs/plans.ts` passed `{ slug } as Plan` to `checkItem`; Heavy plan rows failed with `undefined` | **Resolved** — complete `Plan` reaches `checkItem`; Task lane runs through `checkItem` too | `regression.test.ts` C1 & H2 cases |
| C2 | Critical | `hookIo.ts` read `XPD_PROJECT_DIR` instead of `CLAUDE_PROJECT_DIR`; subdirectory `cwd` escaped governance | **Resolved** — `CLAUDE_PROJECT_DIR` honored first, else ascends up to 16 levels to `.claude/settings.json`; stray `specs/.claude/` removed | `coordinatorGuard.test.ts` C2 cases; `settings.test.ts` |
| C3 | Critical | `artifacts/blobs/` and `artifacts/captures/` were deadlocked (`settings.json` vs `coordinatorGuard.ts` vs READMEs) | **Resolved** — one write-once policy over both roots (`Write`/shell creation only when target does not exist; overwrites/deletes denied); directory `blob:` guard added | `coordinatorGuard.test.ts`, `shellGuard.test.ts`, `regression.test.ts` |
| C4 | Critical | Worker could edit `XD-*.md`; `grantsFor()` only checked `lifecycle: active`; wrappers/interpreters bypassed gates | **Resolved** — Worker decision edits denied; grants require `verifyAcceptance(...) !== "unverified"`; wrappers, quote-aware `splitShell`, and interpreter checks enforced | `shellGuard.test.ts`, `acceptance.ts`, `coordinatorGuard.test.ts` |
| H1 | High | Zero tests for `.claude/hooks/*` or `.claude/settings.json` | **Resolved** — subprocess harness and test suites for `coordinatorGuard.ts`, `shellGuard.ts`, `settings.json`, and `coordinatorCard.ts` | `.claude/hooks/tests/*.test.ts` |
| H2 | High | Task lane skipped `checkItem`; acceptance quotes unverified; `REQ-`, `[device]`, and `LOG.md` checks missing | **Resolved** — Task lane uses `checkItem`; `acceptance.ts` checks local transcript or `instruments/`; two-way `REQ-` traceability, `[device]` ladder check, duplicate row ID check, and `LOG.md` HEAD/chronology/Resume enforcement | `regression.test.ts`; `plans.ts`; `acceptance.ts`; `reqs.ts`; `log.ts` |
| H3 | High | Dossier front matter silently skipped; question `blocks` re-parsed rather than cross-checked | **Resolved** — invalid/missing dossier front matter is an error; `blocks` validates against loaded records | `regression.test.ts` H3 cases; `research.ts`; `build.ts` |
| H4 | High | `XB-01` conflated reports with samples and lacked controls; `deviceBench.js` defaulted to `device-write` | **Resolved at spec/template level** — `XB-01` separates report rate, distinct-position rate, stationary noise floor (window A p99), and host jitter across 4 windows; `deviceBench.js` defaults `GRANT` to `none` | `specs/benches/XB-01-report-rate.md`; `.claude/workflows/templates/deviceBench.js` |
| M1 | Medium | Harness portability and actual enforcement boundaries understated (Claude hooks vs non-Claude harnesses) | **Resolved** — `AGENTS.md`, `XD-01`, and `TASKS.md` document that hooks are Claude Code guardrails (not a sandbox; inactive in non-Claude harnesses like Antigravity/T3 Code), while `bun run check` and `specs/decisions/instruments/` bind everywhere | `AGENTS.md`; `specs/decisions/XD-01-governance-adoption.md` |
| M2 | Medium | Doc/code drift (`AGENTS.md` size/R12 formatting, `"Roblox"` placeholder, `"ten modules"`, `REQ-GOV-007 [device]`, `shellPolicy` unused arg, `LOG.md` `git init` statement) | **Resolved** — `AGENTS.md` stays within 150 lines / 8000 chars with R12 cleanly separated; `"Roblox"` removed; `TASKS.md` lists all 14 checker modules; `REQ-GOV-007` untagged `[device]`; `shellPolicy.ts` cleaned up; `LOG.md` entry 3 records actual `git init` / `HEAD` state | `AGENTS.md`; `TASKS.md`; `PLAN.md`; `LOG.md`; `.claude/hooks/shellPolicy.ts` |
| M3 | Medium | Missing `coordinatorCard.ts` tests; missing test coverage for `XQ` `blocks`, duplicate task IDs, and directory `blob:` crash edge | **Resolved** — added `coordinatorCard.test.ts` and regression cases in `regression.test.ts` and `shellGuard.test.ts` | `.claude/hooks/tests/coordinatorCard.test.ts`; `scripts/specs/regression.test.ts` |
| L1 | Low | Cosmetic `bun test` root ergonomics and minor wording polish | **Resolved** — `package.json` `"test"` runs both `scripts/specs` and `./.claude/hooks/tests` | `package.json` |

## Harness enforcement reality

- **Claude Code sessions (trusted folder):** `.claude/settings.json` and `.claude/hooks/` run as
  `PreToolUse` / prompt / compaction guardrails. They are heuristic command/path guardrails, not a
  universal OS security sandbox.
- **Non-Claude harnesses (e.g., Antigravity / T3 Code):** Claude Code hooks do **not** intercept
  tool calls here. Governance relies on `AGENTS.md`, owner acceptance instruments under
  `specs/decisions/instruments/`, and `bun run check` as the repo integrity gate.
- **This verification run:** Executed in T3 Code (Antigravity harness), where Claude hooks were
  verified by subprocess tests (`.claude/hooks/tests/`), not by a live Claude Code interactive
  trust session.

## What this does not grant

Nothing. This dossier cannot activate a decision, authorize a device write, accept a plan or widen
a gate. Owner acceptance remains a separate, quoted act or signed instrument.
