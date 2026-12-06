# XP-Pen Deco MW Patcher

Reverse engineering and embedded firmware R&D on the XP-Pen Deco MW digitizer tablet, aimed at
osu!standard. The question is whether the tablet's report scheduling, digitizer scan and position
pipeline can be improved — and a patch ships only where evidence says the hardware allows it.

**Status: bootstrap. Nothing has been measured.** No firmware image, no dump, no capture, no device
contact. The USB product ID, the MCU, the digitizer controller, the active area and the native
resolution are all recorded as `unknown`, because nothing was read from a tablet.

## The one number that matters

**1000 HID reports per second is not 1000 independent position samples per second.** A firmware that
repeats the last position faster raises the first number and lowers effective resolution. Every
measurement reports raw report cadence and distinct-position cadence, or neither; the duplicate test
and the stationary-noise calibration are part of the protocol, not an afterthought (`specs/benches/XB-01-report-rate.md`, `XD-03`).

## Read this in order

1. `AGENTS.md` — the rules, and the enforcer for each one.
2. `specs/INDEX.md` — where everything lives, the lanes, the gates, the evidence ladder.
3. `specs/NOW.md` — generated queue: active plans, ready tasks, owner gates, open questions.
4. `specs/CONSTITUTION.md` — the nine principles, including "recovery before write".
5. `specs/decisions/INDEX.md` — three decisions, all `proposed`, granting nothing yet.

## Layout

```text
AGENTS.md                  the only instruction file
specs/
  INDEX.md NOW.md CONSTITUTION.md WORKFLOW.md IDEAS.md
  decisions/XD-NN-*.md     owner decisions; instruments/ is owner-only
  plans/<slug>/            heavy: PLAN + TASKS + LOG; task lane: TASK
  questions/XQ-NN          known unknowns, with what they block
  hypotheses/XH-NN         falsifiable claims, each with predicts and refutesWith
  benches/XB-NN            measurement protocols
  devices/XHW-NN           one record per physical machine
  results/<date>-<slug>/   research dossiers (evidence, never authority)
  references/              provenance ledger, borrowed-design lessons
  templates/               twelve record templates + the worker brief
artifacts/
  manifests/XA-<sha12>.md  committed: hash, size, source, method, device
  blobs/                   never committed: the bytes
  captures/                never committed: raw capture logs, write-once
scripts/specs/             the checker, its schemas, and its tests
.claude/                   Coordinator guard, role cards, workflow templates
```

## Run it

```bash
bun run check    # validate; generated views must be current
bun run specs    # validate and regenerate the four generated views
bun test scripts/specs
bun test ./.claude/hooks/tests
```

Green means the document layer is internally consistent: no stale view, no unknown front-matter
field, no manifest whose hash disagrees with its blob, no `done` row that cannot show its evidence,
no bench that forgot to separate duplicates.

## What is gated

Nothing in this repository may write to the tablet, fetch a third-party binary, modify hardware or
release a patch until an `active` decision grants that exact class — `device-write`,
`artifact-intake`, `hardware-mod`, `release`. The shell guard reads the decision files and refuses
the command when the grant is absent, so the record is the permission. All four are ungranted.

Reading, hashing, parsing, disassembling and replaying an artifact need no grant: that is the whole
of P0.
