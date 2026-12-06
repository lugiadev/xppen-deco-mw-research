---
id: XA-94372bac2ccb
kind: artifact
title: "restore-stock-journal — append-only transaction journal from XHW-01"
scope: [recovery, device-write, deployment]
lifecycle: verified
reviewed: 2026-12-09
sha256: "94372bac2ccb42213970b8193ab86461cb91d246c7769af13f19f7e75cefb08b"
size: 263
blob: artifacts/captures/restore-stock-journal.log
absent: false
acquired: 2026-12-09
source: "written by the recovery scripts during a live bootloader transaction on XHW-01 under XD-08"
provenance: "Append-only log, one line per event: timestamp, event, detail. Written by liveDeploy.ts / restoreStock.ts."
device: XHW-01
evidence:
  - "device: 28BD:FFF1 bootloader transaction, sha256 94372bac2ccb42213970b8193ab86461cb91d246c7769af13f19f7e75cefb08b"
---
