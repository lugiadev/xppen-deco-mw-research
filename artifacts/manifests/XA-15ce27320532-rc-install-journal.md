---
id: XA-15ce27320532
kind: artifact
title: "rc-install-journal — transaction journal from XHW-01"
scope: [recovery, device-write, deployment, incident]
lifecycle: verified
reviewed: 2026-12-09
sha256: "15ce27320532d0e49cc94ea7ffaaf4a1e53d163aef33f64f5e57db0e7d9f988c"
size: 263
blob: artifacts/captures/rc-install-journal.log
absent: false
acquired: 2026-12-09
source: "written by the recovery scripts during a live bootloader transaction on XHW-01"
provenance: "Append-only log: timestamp, event, detail. Preserved as incident evidence."
device: XHW-01
evidence:
  - "device: 28BD:FFF1 bootloader transaction, sha256 15ce27320532d0e49cc94ea7ffaaf4a1e53d163aef33f64f5e57db0e7d9f988c"
---
