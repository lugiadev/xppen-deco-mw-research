---
id: XPD-RES-2026-12-09-recovery-fortress-review
kind: research
title: "Independent review of the IT850B recovery transaction"
scope: [recovery, verification]
lifecycle: active
reviewed: 2026-12-09
date: 2026-12-09
baseline: XA-f6e8eb565043
evidence:
  - "auto: recovery.test.ts review regressions"
---

# Independent Luna review

## Round 1

Request `it850b-recovery-fortress-review-1`. Luna ran the 27-test offline suite and identified two counterexamples.

| Finding | Disposition |
| --- | --- |
| P2. A crash after recording erase intent but before dispatch strands intact stock. Forward cannot prove the erase, and rollback rejected the nonblank stock SP. | An explicit rollback recognizes exact intact stock after an open forward erase intent. It fingerprints the store, re-verifies the stock application and finalizes without erase or program. It preserves the prohibition on resending the ambiguous erase. Regression `interruption-before-erase-dispatch`. |
| P3. A completed journal reported current success from application enumeration even after image corruption. | Re-entry returns the historical status `recorded`. Fresh `complete` is returned only at the verified transition. Regression `completed-journal-is-historical`. |


## Round 2

Request `it850b-recovery-fortress-review-2`. Luna ran 34 recovery tests successfully. The round examined the rollback erase interruption and checked the new dispatch marker while it was being added. The regressions distinguish an intent that can safely resume from a dispatch marker that forbids replay.

Luna found that a retained-stock rollback interrupted after recording finalize dispatch and before calling the device stops on re-entry even though stock remains intact. This is a deliberate availability limit. The engine cannot prove that cmd 5 was never delivered once the dispatch marker exists. The regression `retain-stock-finalize-dispatch-ambiguity-stops` asserts that the stock image is preserved and that neither finalize nor erase is repeated.

## Round 3

Request `it850b-recovery-fortress-review-3`. Luna ran 12 focused regression cases and reproduced a false completion by corrupting the model application during cmd 5 while preserving application enumeration.

Before journaling completion, the offline engine now compares all simulator flash bytes outside the two store pages with the pinned artifact. Regression `application-corruption-during-finalize` verifies detection, the open journal state and the prohibition on replay. This post-finalize observation uses the simulator's flash model. Physical readiness remains gated.

## Round 4

Request `it850b-recovery-fortress-review-4`. Luna inspected post-finalize completion and historical re-entry and ran 13 regression tests, all passing. It found no further concrete counterexample in those paths. The late-corruption injection and the comparison outside the store support the offline result. The review does not establish physical recovery.

## What this does not grant

These reviews cover offline code and test evidence. They grant no hardware or deployment operation.
