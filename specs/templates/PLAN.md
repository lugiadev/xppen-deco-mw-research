---
id: XPD-PLN-<slug>
kind: plan
title: "<title>"
lane: heavy
scope: [<area>]
lifecycle: proposed
reviewed: YYYY-MM-DD
constitution: 1.0.0
priority: P1
decisions: []
evidence: []
acceptance: pending
---

# <title>

Status lives in the front matter `lifecycle` and the `TASKS.md` rows, never in this prose.

## Goal

<One paragraph: what exists when this plan is done.>

## Requirements

<One line each. Mark a requirement `[device]` when only the tablet plus an instrument can prove it.>

- REQ-<AREA>-001 <requirement>
- REQ-<AREA>-002 [device] <requirement>

## Destruction risk

<Required when any row can write to the device. What breaks on a bad write, and what recovers it.
"Unknown" is a valid answer, and it blocks the write.>

## Ownership map

| Package | Owns (write only these) |
| --- | --- |
| <key> | <globs> |

## Out of scope

- <item>

## Gates

- <gate value and what satisfies it>
