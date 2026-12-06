# specs/INDEX.md — XP-Pen Deco MW Patcher specifications

Hand-written map. It holds no status: status lives in front matter and task rows, and the queue is
generated in `NOW.md` by `bun run specs`.

## Folders

| Path | Holds |
| --- | --- |
| `NOW.md` | GENERATED: active plans, next ready tasks, owner gates, open questions and hypotheses |
| `CONSTITUTION.md`, `WORKFLOW.md`, `IDEAS.md` | principles (semver), Coordinator protocol, idea inbox |
| `decisions/XD-NN-<slug>.md` | owner decisions: `proposed`, `active`, `superseded`; `decisions/INDEX.md` GENERATED |
| `decisions/instruments/` | owner-authored acceptance files; no agent writes them |
| `plans/<slug>/` | Heavy: `PLAN.md` + `TASKS.md` + `LOG.md`. Task lane: `TASK.md` alone. `plans/INDEX.md` GENERATED |
| `questions/XQ-NN-<slug>.md` | known unknowns, each with what it blocks and what would settle it |
| `hypotheses/XH-NN-<slug>.md` | falsifiable claims under test, each with `predicts` and `refutesWith` |
| `benches/XB-NN-<slug>.md` | measurement protocols; the anti-fraud rules live here |
| `devices/XHW-NN-<slug>.md` | one record per physical machine and hardware revision |
| `results/<date>-<slug>/` | research dossiers: evidence only, never authority |
| `references/` | `provenance.md` (borrowed code), `externalLessons.md` (borrowed design) |
| `templates/` | `BRIEF`, `PLAN`, `TASKS`, `LOG`, `TASK`, `DECISION`, `RESULT`, `HYPOTHESIS`, `QUESTION`, `BENCH`, `DEVICE`, `ARTIFACT` |
| `../artifacts/manifests/` | one manifest per binary, named `XA-<sha12>.md`; `artifacts/INDEX.md` GENERATED |
| `archive/` | retired material; excluded from checks and from instruction loading |

## Reading paths

- Owner: this file, `NOW.md`, `decisions/INDEX.md`, then a dossier's README.
- Coordinator: `/AGENTS.md`, this file, `NOW.md`, the target plan's newest `### Resume`.
- Worker: its brief, then only the files the brief names.

## Lanes

| Lane | When | Files |
| --- | --- | --- |
| Light | one session | none; the commit message states goal and verification |
| Task | several sessions, one area | `plans/<slug>/TASK.md` |
| Heavy | a device write path, a binary patch, a benchmark protocol, anything leaving the machine | `PLAN.md`, `TASKS.md`, `LOG.md` |

Research is not a lane. It lands as a `questions/` record, a `hypotheses/` record, a `benches/`
protocol, or a dossier in `results/` — each of which is evidence and grants nothing.

## Gates and IDs

- Gate values: `—`, `decision:XD-NN`, or `owner:<class>`. Closed class list:
  `device-write` (flash, DFU, bootloader entry, vendor updater, config write, clock change),
  `artifact-intake` (fetch a third-party binary or firmware),
  `hardware-mod` (open the case, reflow, add a component),
  `release` (publish, upload, share a patch or firmware outside this machine).
  A new class takes a decision.
- IDs: `XD-NN` decision, `XPD-PLN-<slug>` plan, `XPD-TSK-<slug>` task,
  `XPD-RES-<date>-<slug>[-part]` research, `XH-NN` hypothesis, `XQ-NN` question, `XB-NN` bench,
  `XHW-NN` device, `XA-<sha12>` artifact, `XPD-CON-<Name>` contract.

## Evidence ladder

`unverified < static < offline < device-run < owner-seen`.

- `static`: the file was read, hashed, parsed or diffed. No device, no replay.
- `offline`: replayed or parsed against a captured artifact or log, with the result checked
  against an expectation. No device in the loop.
- `device-run`: the tablet was in the loop and an instrument recorded it. The only rung that can
  support a rate, latency or jitter number.
- `owner-seen`: the owner observed the behaviour.

Evidence entries are classed `auto:`, `static:`, `offline:`, `device:`, `owner:` or `provisional:`,
and separated by `;`. A `device-run` requirement needs a `device:` or `owner:` entry.

## Research leads (unverified, read-only)

- `NiceAesth/xppen-tools-builds` — XP-Pen/UGEE firmware acquisition, backup, patching, flashing.
- `NiceAesth/xppen-dumps` — archived dumps. A dump is a lead, not a firmware revision.
- `arin2115/gaomon-s620-cfw` — a high-report-rate custom firmware precedent on *different* silicon.
- `OpenTabletDriver` — device configurations, HID parsing, initialization, input processing.

None of these is assumed to support the Deco MW. Each claim about them needs its own row in
`references/externalLessons.md` before anything is built on it.
