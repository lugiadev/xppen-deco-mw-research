---
id: XH-02
kind: hypothesis
title: "The stock report rate already exceeds the digitizer's independent sample rate"
scope: [report-rate, digitizer]
lifecycle: testing
reviewed: 2026-12-06
confidence: low
predicts: "An independently instrumented sensor sampling rate is below the stock report rate under specified operating conditions."
refutesWith: "An independently instrumented study demonstrates that each report corresponds to a new physical sample under the specified operating conditions."
questions: [XQ-03]
devices: [XHW-01]
evidence:
  - "device: artifacts/manifests/XA-0f845c07784c-p1-a.md"
  - "device: artifacts/manifests/XA-3e8862e5299b-p1-b.md"
  - "device: artifacts/manifests/XA-283746d694ee-p1-c.md"
  - "device: artifacts/manifests/XA-d7dc6a04dd01-p1-d.md"
  - "device: specs/results/2026-12-06-p1-stock-baseline/README.md"
---

# XH-02 — Stock report rate likely exceeds the independent sample rate

This hypothesis concerns physical sampling, which report payloads alone cannot establish.

## Statement

At stock settings, reports may outnumber independent sensor samples. Repeated values can also occur
with independent samples; changing values can arise from processing rather than new samples.

## What it predicts

- An independent instrument resolves the sensor sampling cadence and finds it below USB report cadence.
- Any report-period-only patch raising `report rate` while leaving `independent rate` flat.

## What would refute it

- Independent measurement shows one new sensor sample per report under a specified condition.

## Status note

`testing` (2026-12-06, confidence lowered `medium -> low` for the stock rate). P1 `XB-01`
(`XPD-RES-2026-12-06-p1-stock-baseline`) shows differing adjacent whole payloads in motion; its parser
does not measure distinct positions or independent physical samples. Neither a lower scan rate nor
one sample per report is established. The scan rate remains unknown.
