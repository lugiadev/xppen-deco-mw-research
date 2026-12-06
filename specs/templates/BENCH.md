---
id: XB-NN
kind: bench
title: "<title>"
scope: [<area>]
lifecycle: draft
reviewed: YYYY-MM-DD
measures: [report-rate]
procedure: "names the instrument and how it separates independent samples from repeated reports"
instrument: "<tool, version, and where it runs>"
disqualifies: [host resampling, interpolation, duplicated reports]
devices: []
runs: []
evidence: []
---

# XB-NN — <title>

A bench is the measurement protocol. The checker refuses a `procedure` that does not state how it
separates independent samples from repeated reports (R10): a bench that counts packets measures the
link, not the digitizer.

## Protocol

1. <step, with the exact command or setting>
2. <step>

## Metrics

| Metric | Definition | Instrument |
| --- | --- | --- |
| report rate | reports per second at the host | <tool> |
| independent rate | distinct positions per second after the duplicate and adjacent-distance test | <tool> |
| jitter | <definition> | <tool> |
| latency | <definition, and what is included> | <tool> |

## Disqualifiers

- Host-side resampling, interpolation or smoothing counted as a rate increase.
- Reports counted as samples.
- A run whose active area is not full area at 16:9.

## Runs

<empty until run; then one line per run with date, artifact, device and result>
