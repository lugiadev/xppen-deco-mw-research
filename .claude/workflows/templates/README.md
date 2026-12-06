# Workflow script templates

Copy `research.js` to `.claude/workflows/<area>-<verb>.js`, fill the constants at the top, and launch
it with the Workflow tool. Every `agent()` prompt must come from `brief()`. The guard refuses a
launch whose briefs lack `ROLE:`, `OWNED PATHS:` and `FORBIDDEN:` (`specs/templates/BRIEF.md`).

| Template | Phases | Use for |
| --- | --- | --- |
| `research.js` | Understand, Report | reading firmware, tools, descriptors or external repos. Evidence only, no source edits, no artifact writes. |
| `deviceBench.js` | Prepare, Run, Verify, Report | a measurement on the tablet. Refuses to Run without a `device-write`/`device-run` grant and a filled `XB-NN` protocol. |

## Routing

Set the model and effort on every `agent()` from the routing class, never inline at the call site.
Never use `xhigh` or `max`: research and review run high on the strongest reasoning model, code runs
high on a strong coding model, case generation runs cheap and fast. One heavy process at a time — a
disassembly sweep, a USB capture, a device session. Parallelism is for agents reading disjoint files.

## Rules baked into both templates

- Small `StructuredOutput` schemas; long content goes to files.
- Every `must-succeed` agent is wrapped in try/catch; a failure is reported, never hidden.
- One writer in Report; a row never goes `done` on work that was not verified.
- A claim is FACT, INFERENCE or NOT MEASURED. A rate claim names its instrument, window and artifact.
- Byte stores are write-once: an agent may read `XA-<sha12>` and any existing capture, never edit it. A new capture is a new file under `artifacts/captures/`.

## Device work

`deviceBench.js` is the only template that may touch the tablet, and only under a grant. The phase
checks first:

1. The plan's `## Destruction risk` section is filled, and it is not "unknown".
2. An `active` decision grants `device-write` (or the row is read-only enumeration, which needs no
   grant).
3. The `XB-NN` protocol's `instrument` is filled, its duplicate test and stationary-noise calibration are present, and its per-window speed controls are named.

If any check fails, the workflow stops and reports, rather than running a measurement whose result
nobody can trust.
