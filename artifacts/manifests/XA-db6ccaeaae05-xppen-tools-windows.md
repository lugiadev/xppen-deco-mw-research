---
id: XA-db6ccaeaae05
kind: artifact
title: "NiceAesth xppen-tools Windows development build archive"
scope: [firmware]
lifecycle: unverified
reviewed: 2026-12-06
sha256: "db6ccaeaae0527aeb9c1e14e9066e3f3bb7e8135f940ba0f0924ad3f3ccba672"
size: 178091
blob: artifacts/blobs/niceAesth/xppen-tools-windows-db6ccaeaae05.zip
absent: false
acquired: 2026-12-06
source: "https://github.com/NiceAesth/xppen-tools-builds/releases/download/tip/xppen-tools-windows-x64.zip"
provenance: "GitHub release asset downloaded via Invoke-WebRequest under XD-04; GitHub release API asset digest compared"
device: XHW-01
fwVersion: "unknown"
evidence: []
---

# XA-db6ccaeaae05 — xppen-tools Windows archive

## What it is

A third-party Windows tool archive, not firmware. The archive contains one executable,
`xppen-tools.exe` (386560 bytes). It has not been executed or used to contact hardware.

## Provenance

- Source: the NiceAesth `tip` GitHub release asset URL in front matter.
- Method: HTTPS download with PowerShell Invoke-WebRequest under XD-04.
- Chain: downloaded once directly to the named immutable blob; the release API digest
  and local SHA-256 agree. The `tip` release is mutable; the hash identifies these bytes.

## Verification

| Check | Result |
| --- | --- |
| SHA-256 | db6ccaeaae0527aeb9c1e14e9066e3f3bb7e8135f940ba0f0924ad3f3ccba672 |
| Size | 178091 bytes |
| Format | ZIP archive; central directory lists one executable |
| Release digest | Matches GitHub release API asset digest at intake |

## Not established

Build source correspondence, publisher identity independent of the GitHub account,
behavioral safety, IT850B compatibility, and device recovery are not established.
