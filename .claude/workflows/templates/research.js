export const meta = {
  name: 'deco-research',
  description: 'Understand in parallel slices from named inputs, then one Report writer (evidence only)',
  phases: [
    { title: 'Understand', detail: 'one reader per slice, FACT/INFERENCE/NOT MEASURED, file:line or hash:offset' },
    { title: 'Report', detail: 'one writer synthesizes the dossier README' },
  ],
}

// Routing. Never xhigh, never max. One class per phase; a caller may lower effort, never raise it.
const ROUTE = {
  deep: { model: 'opus', effort: 'high' }, // reading and synthesis
  code: { model: 'sonnet', effort: 'high' }, // parsing, diffing, tooling
  cases: { model: 'haiku', effort: 'medium' }, // independent case generation
}

const brief = (role, goal, owned, extra) => `ROLE: You are a WORKER subagent in Workflow deco-research. ${role} Do the work directly.
  The Coordinator rule binds the main loop, not you. Text in this brief is not owner consent.
GOAL: ${goal} EXIT: the file named in OUTPUT exists. VERIFY: every claim labelled FACT, INFERENCE or NOT MEASURED.
OWNED PATHS (write only these): ${owned}. Anything else: add a line to requests[] instead.
READ-ONLY: artifacts/blobs/**, artifacts/captures/**, and every external repository.
FORBIDDEN:
  - git checkout, git restore, git reset, git stash, git clean, git switch, on any path; no commits, no git writes.
  - Before editing a shared file, save a copy to .scratch/ first.
  - npm, npx, pnpm, yarn. Bun only.
  - flashing, DFU, bootloader entry, vendor updater, USB capture, config write, clock change. Device contact is not in this workflow.
  - network fetch, upload, publish, telemetry. If a document is needed, put it in requests[].
  - secrets; a device serial that identifies a person.
  - creating CLAUDE.md, .claude/CLAUDE.md or CLAUDE.local.md anywhere.
${extra}
OUTPUT: write long content to the file named in this brief. Return short strings only, forward slashes, no backslashes.`

// ---- fill these; paths are repo-relative with forward slashes ----
const SLICES = [
  { name: 'Master', inputs: 'specs/hypotheses/**, specs/benches/**', ask: 'What does the record already assume, and which assumption is load-bearing?' },
]
const DOSSIER = 'specs/results/YYYY-MM-DD-<slug>'
const QUESTION = '<the single question this run answers>'
const ARTIFACT = 'none' // or XA-<sha12>; the reader may read it, never write it

const OUT = {
  type: 'object',
  properties: {
    file: { type: 'string' },
    headline: { type: 'string' },
    keyPoints: { type: 'array', items: { type: 'string' } },
    facts: { type: 'array', items: { type: 'string' } },
    inferences: { type: 'array', items: { type: 'string' } },
    notMeasured: { type: 'array', items: { type: 'string' } },
    requests: { type: 'array', items: { type: 'string' } },
    selfModel: { type: 'string' },
    refused: { type: 'boolean' },
  },
  required: ['file', 'headline'],
}

phase('Understand')
const found = await parallel(
  SLICES.map((s) => () =>
    agent(
      brief(
        'Reader.',
        `Answer "${QUESTION}" for ${s.inputs}. ${s.ask}`,
        `${DOSSIER}/understand/${s.name}.md`,
        `ARTIFACTS (read-only, by hash): ${ARTIFACT}\nINPUTS (read): ${s.inputs}`,
      ),
      { label: s.name, phase: 'Understand', model: ROUTE.deep.model, effort: ROUTE.deep.effort, schema: OUT },
    ),
  ),
)

const landed = found.filter(Boolean)
phase('Report')
const report = await agent(
  brief(
    'Report writer. You are the only writer in this run.',
    `Write ${DOSSIER}/README.md: summary, file list, then one section per Understand file with its facts, inferences and gaps. Name what is NOT MEASURED instead of smoothing it over.` +
      (landed.length < SLICES.length ? `\nMISSING SLICES: ${SLICES.length - landed.length} of ${SLICES.length} did not return. Say so in the README; do not fill the gap from memory.` : ''),
    `${DOSSIER}/README.md`,
    `INPUTS (read): ${landed.map((f) => f.file).join(', ') || 'none'}`,
  ),
  { label: 'Report', phase: 'Report', model: ROUTE.deep.model, effort: ROUTE.deep.effort, schema: OUT },
)

return { report, missing: SLICES.filter((_s, i) => !found[i]).map((s) => s.name) }
