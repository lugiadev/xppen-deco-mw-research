---
id: XA-fc4ddc5f0f8d
kind: artifact
title: "rc-deploy-journal-2 — append-only transaction journal from XHW-01"
scope: [recovery, device-write, deployment]
lifecycle: verified
reviewed: 2026-12-09
sha256: "fc4ddc5f0f8da948c54065cd870f5cd98f1a2f4ea88b451eb1ff1b8a237439eb"
size: 378
blob: artifacts/captures/rc-deploy-journal-2.log
absent: false
acquired: 2026-12-09
source: "written by the recovery scripts during a live bootloader transaction on XHW-01 under XD-08"
provenance: "Append-only log, one line per event: timestamp, event, detail. Written by liveDeploy.ts / restoreStock.ts."
device: XHW-01
evidence:
  - "device: 28BD:FFF1 bootloader transaction, sha256 fc4ddc5f0f8da948c54065cd870f5cd98f1a2f4ea88b451eb1ff1b8a237439eb"
---
