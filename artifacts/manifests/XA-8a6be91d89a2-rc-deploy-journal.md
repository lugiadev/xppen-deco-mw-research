---
id: XA-8a6be91d89a2
kind: artifact
title: "rc-deploy-journal — append-only transaction journal from XHW-01"
scope: [recovery, device-write, deployment]
lifecycle: verified
reviewed: 2026-12-09
sha256: "8a6be91d89a20b3143e612d77e277a461742718a7d488ab3665cea1cbbb60852"
size: 378
blob: artifacts/captures/rc-deploy-journal.log
absent: false
acquired: 2026-12-09
source: "written by the recovery scripts during a live bootloader transaction on XHW-01 under XD-08"
provenance: "Append-only log, one line per event: timestamp, event, detail. Written by liveDeploy.ts / restoreStock.ts."
device: XHW-01
evidence:
  - "device: 28BD:FFF1 bootloader transaction, sha256 8a6be91d89a20b3143e612d77e277a461742718a7d488ab3665cea1cbbb60852"
---
