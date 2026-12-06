---
id: XD-03
kind: decision
title: "Report rate and independent sample rate are separate metrics; only device-run evidence supports either"
scope: [measurement, report-rate]
lifecycle: active
reviewed: 2026-12-06
decided: 2026-12-06
acceptance:
  by: owner
  date: 2026-12-06
  instrument: specs/decisions/instruments/accept-bootstrap-p0-and-p1.md
  quote: "I accept XD-01, XD-02, and XD-03 as active repository decisions with all four gate classes (device-write, artifact-intake, hardware-mod, release) remaining ungranted."
grants: []
evidence:
  - specs/benches/XB-01-report-rate.md
  - specs/references/externalLessons.md
  - specs/decisions/instruments/accept-bootstrap-p0-and-p1.md
---

# XD-03 — Measurement honesty

Active (`accept-bootstrap-p0-and-p1.md`, 2026-12-06). All four sensitive gate classes remain ungranted.

## Decision

1. Two numbers are always reported together: **report rate** (HID reports per second at the host)
   and **independent sample rate** (distinct positions per second after a duplicate test and an
   adjacent-distance test). Neither is reported alone.
2. A rate, latency or jitter claim is only `device-run` evidence. `static` and `offline` evidence
   can support "the firmware constant is X", never "the device reports at X".
3. Duplicated reports, host-side resampling, interpolation and smoothing are disqualifying. A run
   that relies on any of them is not a result.
4. Every run names its device record, its artifact hash, its instrument version and its window.
5. The 500–1000 Hz range is the objective of an experiment, not a target to reach by definition. A
   negative result is a result and closes the question it was built to answer.

## Why

- The community precedent (`XL-01`, `XL-02`) shows both a real rate increase and a fake one, and
  the fake one is easier to produce. A project without this rule would ship the fake one.
- Under R11, the physical digitizer scanning area (`203.2 x 127.0 mm`) stays fixed while `16:9`
  applies only to host-side osu!/OTD mapping, so area reduction cannot be mistaken for a rate gain.

## Consequences

- `XB-01` is the reference protocol and the checker refuses a bench procedure that does not mention
  how it separates duplicates.
- A `device-run` requirement needs `device:` or `owner:` evidence in the row, or the row cannot go
  `done`.
