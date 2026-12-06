---
id: XD-02
kind: decision
title: "Read-only by default: device writes, artifact intake, hardware mods and releases are gated classes"
scope: [safety, hardware, firmware]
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
  - specs/CONSTITUTION.md
  - specs/benches/README.md
  - specs/decisions/instruments/accept-bootstrap-p0-and-p1.md
---

# XD-02 — Read-only by default

Active (`accept-bootstrap-p0-and-p1.md`, 2026-12-06). All four sensitive gate classes remain ungranted.

## Decision

1. Four gate classes exist and nothing else may be invented without a new decision:
   `device-write`, `artifact-intake`, `hardware-mod`, `release`.
2. A task row whose work falls in one of those classes carries `owner:<class>` as its gate. The row
   cannot start until an `active` decision grants that class.
3. This project is currently granted none of them. Reading, hashing, parsing, disassembling and
   replaying an artifact are **not** device writes and need no grant.
4. Device-write work states its recovery path in the plan's `## Destruction risk` section before a
   row may be proposed. "Unknown" is a valid answer and it blocks the work.
5. A patch that has never been flashed is a patch hypothesis, not a patch.

## Why

- The vendor update path on these devices is not documented for this model. An unverified write can
  leave the tablet unenumerable, and the recovery procedure is not known.
- The cost of being wrong is a dead tablet; the cost of waiting is a session.

## Consequences

- P0 fingerprinting and P1 baseline capture (`XB-01`) run entirely read-only: enumeration,
  descriptor capture, USBPcap/HID passive timing. No `device-write` exception needed.
- Any row needing `device-write`, `artifact-intake`, `hardware-mod`, or `release` stays visibly
  blocked by its gate in `NOW.md`.
