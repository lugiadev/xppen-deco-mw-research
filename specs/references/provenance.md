# specs/references/provenance.md — borrowed code ledger

Every source file under `scripts/` or `src/` must either appear in this table or carry an
`origin: new` header in its first 12 lines. The checker enforces this, per file, by path.

Borrowed means rewritten, never copied wholesale. The origin is the owner's own Louise Hub
(`scripts/specs/`, `.claude/hooks/`), which is why the licence column says private. Every row names
what changed, because the change is the only thing that makes this repository its own system.

## scripts/specs/

| Path | Origin | Licence | What changed |
| --- | --- | --- | --- |
| `scripts/specs/config.ts` | Louise Hub `scripts/specs/config.ts` | private, same owner | Id prefixes retargeted; record kinds for hypothesis, question, bench, device and artifact added; gate classes replaced with the four hardware classes; evidence ladder replaced with the firmware ladder; cold-start set and expected-file list rewritten. |
| `scripts/specs/discover.ts` | Louise Hub `scripts/specs/discover.ts` | private, same owner | Added whole-file sha256 and size helpers for blob verification; exclusions now cover `artifacts/blobs` and `artifacts/captures`. |
| `scripts/specs/records.ts` | Louise Hub `scripts/specs/records.ts` | private, same owner | Dropped Louise record fields; added `hex64`, `positiveInt` and `refsOf` for hash identity and cross-record references. |
| `scripts/specs/schemas.ts` | Louise Hub `scripts/specs/records.ts` SCHEMAS table | private, same owner | Extracted into its own module; five new kinds (`hypothesis`, `question`, `bench`, `device`, `artifact`); USB descriptor block validated as a nested shape with `unknown` permitted. |
| `scripts/specs/decisions.ts` | Louise Hub `scripts/specs/decisions.ts` | private, same owner | Same transcript and instrument quote check; grant classes now validated against the hardware class list; added "active needs a decided date"; quote matching moved to `acceptance.ts` so the shell guard verifies the same rule. |
| `scripts/specs/acceptance.ts` | this repo `decisions.ts` (factored) | private, same owner | One verifier for an acceptance block: owner message in a local transcript, or an owner-authored instrument. Used by the checker and the shell guard so a lifecycle field alone never grants. |
| `scripts/specs/reqs.ts` | Louise Hub `scripts/specs/plans.ts` REQ checks | private, same owner | Extracted two-way requirement traceability: declared REQ lines, `- Req:` claims, invalid tokens and the `[device]` evidence rung. |
| `scripts/specs/plans.ts` | Louise Hub `scripts/specs/plans.ts` | private, same owner | Removed the budget-preset debt machinery; `device-run` requirements now demand `device:` or `owner:` evidence; added a "proposed plan may not claim started rows" rule; Task-lane rows now run the same gate/evidence checks as Heavy rows; plan acceptance is quote-verified. |
| `scripts/specs/log.ts` | Louise Hub `scripts/specs/log.ts` | private, same owner | Split out of `plans.ts`; same append-only Resume contract, `dispatch` added to the Next-step vocabulary. Added the HEAD prefix check, chronology, empty-label and final-Resume-block checks. |
| `scripts/specs/research.ts` | Louise Hub `scripts/specs/instructions.ts` research check | private, same owner | New module: dossier, hypothesis, question, bench, device loaders. Bench procedures must state their duplicate test (R10); a supported hypothesis needs evidence. |
| `scripts/specs/artifacts.ts` | new | — | No precedent. Manifest/blob split, sha256-prefix identity, orphan-blob and re-hash rules; `blob:` may name `artifacts/blobs/` or `artifacts/captures/`. |
| `scripts/specs/instructions.ts` | Louise Hub `scripts/specs/instructions.ts` | private, same owner | Single-instruction-file allowlist, no domain file; launch-marker check added for workflow templates; provenance check now covers `scripts/` as well as `src/`. |
| `scripts/specs/render.ts` | Louise Hub `scripts/specs/render.ts` | private, same owner | Artifact registry view added; NOW.md grew the question, hypothesis and hardware sections. |
| `scripts/specs/build.ts` | Louise Hub `scripts/specs/build.ts` | private, same owner | Orchestrator rewired for the new loaders and four generated views; argument handling unchanged. |
| `scripts/specs/build.test.ts` | new | — | No precedent. End-to-end tests: a temp copy of the tree is mutated one file at a time, and the exact error is asserted. Covers artifact identity, plan evidence, research records and gate enforcement. |
| `scripts/specs/regression.test.ts` | new | — | Audit regressions: C1 plan object, Task-lane lifecycle, acceptance provenance, REQ traceability, dossier front matter, LOG append-only/order and deterministic regeneration. |
| `scripts/specs/fixtures/harness.ts` | this repo `build.test.ts` (factored) | private, same owner | Shared temp-tree fixture; under the excluded fixtures tree so the specs walker does not treat it as a checker module. |

## .claude/hooks/

| Path | Origin | Licence | What changed |
| --- | --- | --- | --- |
| `.claude/hooks/hookIo.ts` | Louise Hub `.claude/hooks/hookIo.ts` | private, same owner | Env prefix `XPD_`; behaviour unchanged. |
| `.claude/hooks/pathPolicy.ts` | Louise Hub `.claude/hooks/pathPolicy.ts` | private, same owner | `apps/ui/design` replaced by the blob and capture stores; `specs/INDEX.md` added to governance; decision-edit allowlist retargeted to `XD-*`. |
| `.claude/hooks/toolPolicy.ts` | Louise Hub `.claude/hooks/toolPolicy.ts` | private, same owner | Roblox/Studio/Cloudflare/seo tool denials replaced by web-fetch denials; added a device-command set for the shell guard's message. |
| `.claude/hooks/shellPolicy.ts` | Louise Hub `.claude/hooks/shellPolicy.ts` | private, same owner | Added read-only byte inspectors (`sha256sum`, `shasum`, `xxd`, `od`, `hexdump`, `strings`, `cmp`, `comm`) with output-writing forms banned. |
| `.claude/hooks/shellGuard.ts` | Louise Hub `.claude/hooks/shellGuard.ts` | private, same owner | New: gate enforcement read from `specs/decisions/*.md`. A device-write command or a network fetch is refused unless an active decision grants that class. Design-place protection replaced by blob-store protection. |
| `.claude/hooks/coordinatorGuard.ts` | Louise Hub `.claude/hooks/coordinatorGuard.ts` | private, same owner | Studio tool branch removed; blob-store deny added; brief lint unchanged. |
| `.claude/hooks/coordinatorCard.ts` | Louise Hub `.claude/hooks/coordinatorCard.ts` | private, same owner | Card text rewritten for this project; the measurement-honesty line and the device-write line added. |

## scripts/host/

| Path | Origin | Licence | What changed |
| --- | --- | --- | --- |
| `scripts/host/otdFilters.ts` | Official OpenTabletDriver plugin sources (`AbstractOTDPlugins`, `Kuuube-s-CHATTER-EXTERMINATOR`, `TabletDriverFilters`) | GPL-3.0 | Ported synchronous/spatial OTD filters (`RadialFollow`, `ChatterExterminator`, `HawkuNoiseReduction`) into TypeScript for Deco MW offline eval. |
| `scripts/host/otdAsyncFilters.ts` | Official OpenTabletDriver plugin sources (`TabletDriverFilters`, `VoiDPlugins`, `Slimy_Scylla`, `AbstractOTDPlugins`) | GPL-3.0 | Ported `HawkuSmoothing`, `DevocubAntichatter`, `SlimyScyllaEma`, `Reconstructor`, and `BezierInterpolator` into deterministic TypeScript modules with `AsyncRangeTracker`. |
| `scripts/host/kalman2d.ts` | `shmkle/TemporalResampler` v1.5.1 (`KalmanFilter`, `Matrix`) | GPL-3.0 | Ported the 6-state constant-jerk 1D Kalman predictor into standalone TypeScript matrix routines. |
| `scripts/host/temporalResampler.ts` | `shmkle/TemporalResampler` v1.5.1 (and local HoverBridge fork) | GPL-3.0 | Ported into deterministic TypeScript with explicit `hoverBridge` toggle, `AsyncRangeTracker`, and injected `TabletSpec` resolution scale for offline replay and synthetic evaluation. |
