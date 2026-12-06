---
id: XD-04
kind: decision
title: "Scoped intake of firmware research tools and official firmware packages"
scope: [artifact-intake, firmware-research]
lifecycle: active
reviewed: 2026-12-06
decided: 2026-12-06
acceptance:
  by: owner
  date: 2026-12-06
  instrument: specs/decisions/instruments/accept-research-artifact-intake.md
  quote: "I authorize the acquisition and offline inspection of provenance-verified, relevant firmware research tools and official firmware packages."
grants: [artifact-intake]
evidence: []
---

# XD-04 — Scoped research artifact intake

## Decision

Permit acquisition and offline inspection of provenance-verified, relevant firmware research
tools and official firmware packages for XHW-01 research. Record each acquired binary with its
hash, source, size, acquisition method and compatibility limits, and preserve original bytes.
This proposed decision grants nothing until activated with verified owner acceptance.

## Why

The owner stated: "I authorize the acquisition and offline inspection of provenance-verified,
relevant firmware research tools and official firmware packages." The quote is evidence of intent;
it must be verified through the existing acceptance mechanism before activation.

## Consequences

Intake supports offline inspection only. A tool digest confirms byte identity, not safety,
authorship, source correspondence, or device compatibility.

## Still not granted

Device writes or state transitions, hardware modification, release, protection bypass, serial
collection, and all other ungranted activities remain outside this decision.
