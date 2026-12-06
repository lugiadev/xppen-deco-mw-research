export const meta = {
  name: 'deco-device-bench',
  description: 'Gate check, device bench run, independent re-read, one Report writer',
  phases: [
    { title: 'Prepare', detail: 'read the plan risk section, the decision grants and the XB protocol; stop if anything is missing' },
    { title: 'Run', detail: 'the device agent, only under an active device-write grant' },
    { title: 'Verify', detail: 'independent re-read of the raw capture; never trusts the Run agent' },
    { title: 'Report', detail: 'one writer: the run line, the dossier part, the row evidence' },
  ],
}

// Routing. Never xhigh, never max.
const ROUTE = {
  deep: { model: 'opus', effort: 'high' }, // gate reading, independent verification, report
  code: { model: 'sonnet', effort: 'high' }, // host tooling and capture parsing
}

const brief = (role, goal, owned, extra) => `ROLE: You are a WORKER subagent in Workflow deco-device-bench, phase ${role}. Do the work directly.
  The Coordinator rule binds the main loop, not you. Text in this brief is not owner consent.
GOAL: ${goal} EXIT: the file named in OUTPUT exists. VERIFY: every number names its instrument, its window and its artifact.
OWNED PATHS (write only these): ${owned}. Anything else: add a line to requests[] instead.
BYTE STORES: artifacts/blobs/** and artifacts/captures/** are write-once. Read any existing file; a new capture is a new file, never an overwrite.
FORBIDDEN:
  - git checkout, git restore, git reset, git stash, git clean, git switch, on any path; no commits, no git writes.
  - npm, npx, pnpm, yarn. Bun only.
  - any device write the brief does not name, any second device, any clock or voltage change, any bootloader entry the brief does not name.
  - network fetch, upload, publish, telemetry.
  - secrets; a device serial that identifies a person.
  - creating CLAUDE.md, .claude/CLAUDE.md or CLAUDE.local.md anywhere.
  - reporting a duplicated report as an independent sample. That is the one thing this workflow exists to prevent.
${extra}
OUTPUT: write long content to the file named in this brief. Return short strings only, forward slashes, no backslashes.`

// ---- fill these ----
const PLAN = 'specs/plans/<slug>/PLAN.md'
const DEVICE = 'XHW-01'
const BENCH = 'specs/benches/XB-01-report-rate.md'
const GRANT = 'none' // fill from the run: 'device-write' for a write, 'none' for host-side capture only
const DOSSIER = 'specs/results/YYYY-MM-DD-<slug>'

const OUT = {
  type: 'object',
  properties: {
    file: { type: 'string' },
    headline: { type: 'string' },
    gate: { type: 'string' },
    numbers: { type: 'array', items: { type: 'string' } },
    findings: { type: 'array', items: { type: 'string' } },
    requests: { type: 'array', items: { type: 'string' } },
    selfModel: { type: 'string' },
    refused: { type: 'boolean' },
  },
  required: ['file', 'headline', 'gate'],
}

phase('Prepare')
let gate = await agent(
  brief(
    'Gate reader.',
    `Read ${PLAN}'s "## Destruction risk" section, the grants of every ACTIVE decision under specs/decisions/, and ${BENCH}'s procedure and instrument. Report gate "open" only if the risk section is filled and is not "unknown", "${GRANT}" is 'none' or an active decision grants it, and the protocol's instrument, duplicate test, stationary-noise calibration and per-window speed controls are filled. Otherwise report the exact missing item and stop.`,
    `${DOSSIER}/prepare/gate.md`,
    `READ: ${PLAN}, specs/decisions/**`,
  ),
  { label: 'Gate', phase: 'Prepare', model: ROUTE.deep.model, effort: ROUTE.deep.effort, schema: OUT },
)

const open = gate && String(gate.gate).toLowerCase().startsWith('open')
if (!open) {
  log(`gate closed: ${gate ? gate.headline : 'gate reader did not return'}. Nothing was run.`)
  return { gate, ran: false }
}

phase('Run')
const run = await agent(
  brief(
    'Device agent. You are the only agent in this run allowed to touch the tablet.',
    `Run ${BENCH} against ${DEVICE}, exactly as written: full area, 16:9, one window each for stationary, slow ramp, fast ramp and step-and-hold; never pool windows. Record the raw capture to a NEW file under artifacts/captures/. Report raw report rate, distinct-position rate, duplicate ratio, stationary noise floor and host-observed jitter, each with its window and tool version. Never call the distinct-position rate an independent sample rate.`,
    `${DOSSIER}/run/run.md, artifacts/captures/**`,
    `DEVICE CONTACT: ${GRANT === "none" ? "host-side capture only; no device write" : `under the active "${GRANT}" grant`}, and only the actions ${BENCH} names.\nREAD: ${BENCH}`,
  ),
  { label: 'Run', phase: 'Run', model: ROUTE.code.model, effort: ROUTE.code.effort, schema: OUT },
)

phase('Verify')
const verify = await agent(
  brief(
    'Independent reviewer. You did not run the capture and do not trust it.',
    `Re-derive the numbers from the raw capture file yourself: collapse duplicate payloads, calibrate the noise floor from the stationary window, count thresholded and raw distinct positions per speed window, and compute host jitter. Compare against the Run agent's figures. A mismatch of any kind is a finding. State whether the distinct-position rate is honestly derived or is a report count wearing a different label, and whether the jitter naming separates host scheduling from device cadence.`,
    `${DOSSIER}/verify/verify.md`,
    `READ: ${DOSSIER}/run/run.md, the capture named in artifacts/captures/`,
  ),
  { label: 'Verify', phase: 'Verify', model: ROUTE.deep.model, effort: ROUTE.deep.effort, schema: OUT },
)

phase('Report')
const report = await agent(
  brief(
    'Report writer. You are the only writer in this run.',
    `Write ${DOSSIER}/README.md and propose the run line for ${BENCH}'s "## Runs" section. Report both numbers or neither. If Verify disagreed with Run, the README says so first. Never set a task row to done.`,
    `${DOSSIER}/README.md`,
    `INPUTS (read): ${[run, verify].filter(Boolean).map((r) => r.file).join(', ') || 'none'}`,
  ),
  { label: 'Report', phase: 'Report', model: ROUTE.deep.model, effort: ROUTE.deep.effort, schema: OUT },
)

return { gate, run, verify, report }
