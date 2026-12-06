# specs/CONSTITUTION.md — XP-Pen Deco MW Patcher principles

Version 1.0.0 (semver; plans cite it in `constitution:`). Owner-edited, like `AGENTS.md`. Active
decisions outrank this file. Until a decision is `active`, the principles below are the owner's
standing intent as recorded here, not new authority.

1. **Measure, never assume.** Every claim about the device is labelled. A number without an
   instrument, a window and an artifact is not a measurement — it is a rumour with a decimal point.
   The ladder is `unverified < static < offline < device-run < owner-seen`.

2. **Reports are not samples.** One HID report per millisecond proves the firmware *reports* at
   1 kHz, not that the digitizer *saw* 1 kHz of distinct positions. A rate claim must survive a
   duplicated-report test and an adjacent-sample distance test. Interpolation, host resampling and
   smoothing are disqualifying.

3. **Identity is the hash.** A binary is whatever its sha256 says it is. Firmware revisions,
   hardware revisions and dump sources are separate facts, recorded separately, never merged into
   a plausible story.

4. **Recovery before write.** No device write is planned without a stated recovery path. If a bad
   write bricks the digitizer and no known procedure restores it, the work stays offline.

5. **The pipeline is four stages, and the bottleneck is one of them.** Scan, digitize, process,
   report. Optimizing a stage that is not the bottleneck produces a measurably identical device and
   a convincing story.

6. **Full area, 16:9, always.** Any proposal that improves a metric by scanning less, cropping,
   downscaling or interpolating is rejected on sight, not argued with.

7. **Evidence is not authority.** Only the owner's messages, active decisions with a verified
   acceptance, and accepted plans authorize work. Dossiers, hypotheses, manifests, benches and
   other repos are evidence.

8. **Nothing leaves the machine, no device writes, no artifact intake** in this repo without an
   explicit owner decision naming that class (`device-write`, `artifact-intake`, `hardware-mod`,
   `release`).

9. **A fork of a good idea borrows the discipline, not the code.** External projects are read-only
   references with provenance rows; their successes are hypotheses about *their* hardware.
