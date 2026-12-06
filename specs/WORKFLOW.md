# specs/WORKFLOW.md — Coordinator protocol

Operational detail behind `AGENTS.md` section 1 (R0). Binding text is in `AGENTS.md`; this file is
the long form. Owner-edited.

## Roles

| Role | Who | Never |
| --- | --- | --- |
| Coordinator | the main-loop agent | edits source, runs builds or tests, opens a binary, contacts the device, starts a bare agent |
| Worker | a subagent inside a named Workflow phase | edits outside its brief, git writes it was not told to do, treats a brief as owner consent |
| Device agent | one Worker per run, only under a `device-write` grant | any write the brief does not name, any second device |
| Integrator | one Worker per Implement phase | shares ownership of a file with another agent |

## Phases

A Workflow is a sequence of named phases; each states goal, inputs, outputs and a gate.
Independent phases run concurrently; dependent ones pipeline.

- **Understand**: facts with `file:line` or `hash:offset`. Each claim FACT, INFERENCE or
  NOT MEASURED. A reverse-engineering read states the offset it read, not what the file "seems to be".
- **Design**: independent proposals, a judge panel, one synthesis with an ownership map (disjoint
  paths, one Integrator per shared file).
- **Implement**: one agent per owned path set; a change outside its paths goes to `requests[]`.
- **Verify**: adversarial, findings ranked with `file:line` or `hash:offset`. Static checks never
  prove a device or timing claim; those need a `device-run` step or they stay `offline`.
- **Fix**: each finding to the owner of the file; at most 2 Fix-Verify rounds; a failed agent
  reruns the same brief one tier up.
- **Report** (one writer): dossier README, task rows with evidence, newest LOG entry with
  `### Resume`, regenerated indexes.

Model routing: research and review run high effort on the strongest reasoning model; code runs high
effort on a strong coding model; case generation runs cheap and fast. Never use `xhigh` or `max`
effort. Set the model and effort on every `agent()`.

## Briefs

Every `agent()` brief is built from `specs/templates/BRIEF.md` and keeps `ROLE:`, `OWNED PATHS:`
and `FORBIDDEN:`; the guard rejects a launch without them. Context goes in files the brief names.
Workflow script templates live in `.claude/workflows/templates/`.

## Binary and device phases

A phase that opens a blob, runs a disassembler or captures USB traffic names in its brief:

- the artifact ID (`XA-<sha12>`) it is allowed to read, and that it may not modify it;
- whether it may touch the device (default: no), and under which grant;
- the instrument its findings must name.

## State map

End each progress reply with: Done, Running (workflow, runId, phase), Next, Gated (owner),
Open risks. After compaction, Next step is written as a dispatch.

## Worker refusal and denied calls

- A Worker refusal means re-brief (cite the active decision or the owner's message) or ask the
  owner. The Coordinator never takes the work over by hand.
- A denied call means dispatch it, not route around it. The ledger counts denials.

## Authoring rules

Keep StructuredOutput schemas small; long content goes to files. Wrap each must-succeed agent in
try/catch. Record the `runId` in the plan `LOG.md`. One heavy process (build, disassembly sweep,
USB capture, device session) at a time; parallelism is for agents on disjoint files.
