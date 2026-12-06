---
id: XA-<sha256 first 12 hex>
kind: artifact
title: "<title>"
scope: [firmware]
lifecycle: unverified
reviewed: YYYY-MM-DD
sha256: "<64 lowercase hex>"
size: <bytes>
blob: artifacts/blobs/<vendor>/<name>
absent: false
acquired: YYYY-MM-DD
source: "<url | owner:provided | read from device under <grant>>"
provenance: "<how it was produced: vendor updater download, flash read, tool X at version Y>"
device: XHW-NN
fwVersion: "<version, or unknown>"
evidence: []
---

# XA-<sha12> — <title>

Identity is the hash. `id` must equal `XA-` plus the first 12 hex of `sha256`. Either `blob:` (a path under `artifacts/blobs/` or
`artifacts/captures/`, neither committed) or `absent: true` (manifest here, bytes
elsewhere) — never both. A derived file is a new manifest with `derivedFrom: [XA-…]`; a blob is
never edited.

## What it is

<one paragraph: which chip's firmware, which revision, which acquisition route>

## Provenance

- Source: <where the bytes came from>
- Method: <the exact tool and command, or the physical procedure>
- Chain: <every step between the vendor's bytes and this hash, including re-dumps and renames>

## Verification

| Check | Result |
| --- | --- |
| sha256 | <hash> |
| size | <bytes> |
| magic / header | <observed, e.g. `0x…` at offset 0x0> |
| repetition | <was it dumped twice and compared?> |

## Not established

<what this artifact does not prove — e.g. that it is the newest revision, or that it runs on this hw rev>
