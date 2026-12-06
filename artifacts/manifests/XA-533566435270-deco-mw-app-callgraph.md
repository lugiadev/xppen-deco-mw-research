---
id: XA-533566435270
kind: artifact
title: "IT850B application — static call graph (450 functions, 731 edges) from the IDA listing"
scope: [firmware, report-rate, transport]
lifecycle: verified
reviewed: 2026-12-06
sha256: "5335664352700103d7c33bf20fbd4214b8548f9a03fa843705b27962092b211f"
size: 374
blob: artifacts/captures/deco-mw-app-callgraph.json
absent: false
acquired: 2026-12-06
source: "scripts/fw/callGraph.ts over the IDA listing of artifacts/stock/mirrors/dec-mw-it850b-dump2-f6e8eb565043.bin"
provenance: "Bun 1.4.0. Parses `.scratch/fw/work/listing.txt` produced by `scripts/fw/idaAnalyze.py`. No disassembler invoked at capture time, no device contact. Deterministic given the listing."
device: XHW-01
fwVersion: "UG904_BPH0813B-A(AT32F415)1K (20250725(230227))"
evidence:
  - "static: reproduced by `bun scripts/fw/callGraph.ts build && bun scripts/fw/callGraph.ts stats`"
  - "static: input listing derived from sha256 f6e8eb5650433c5fb9589d985b1989c0181dbd65c37b0250d865e3aaaaf4c850"
  - "static: XPD-RES-2026-12-06-app-static-architecture-2"
---

# XA-533566435270 — application static call graph

The measurement that replaced eyeballing function boundaries. It exists because two conclusions in
pass 1 were built on wrong function extents: an address read by eye was attributed to the enclosing
function of a neighbour.

## Contents

| Key | Value |
| --- | --- |
| `functions` | 450 |
| `edges` | 731 |
| `directCalls` | 589 |
| `tailCalls` | 130 |
| `indirectResolved` | 12 (heuristic: `LDR Rn,=sym` then `BX/BLX Rn`) |
| `indirectUnresolved` | 26 (`BLX R1/R2/R3/R6/R12` through struct fields) |

## 450, not 660 — and why that is correct

`funcs.tsv` has 660 rows. The missing 210 are vector-table stubs (`Reset_handler`, `SysTick_handler`,
`IRQ_n_handler`) that `idaAnalyze.py` seeds from the vector table but that have no disassembled body
in the listing, because 43 of those slots all point at one infinite-loop stub. This is expected.

## The unresolved 26 are the interesting part

They are `BLX` through a register loaded from a struct field, not from a literal. That is a callback
table, and it is why the application's thread inventory could not be established from the graph: the
thread bodies are reached through RTX's own object structures, not through literal addresses.

## Trust

`verified` for the extraction: the listing is fixed, the parser is deterministic, and the counts
reproduce. **`indirectResolved` edges are heuristic** and are tagged so in `.scratch/fw/graph.json`;
they must not be cited as confirmed call edges.

## Regeneration

```
bun scripts/fw/callGraph.ts build
bun scripts/fw/callGraph.ts stats
bun scripts/fw/callGraph.ts callers <name>
bun scripts/fw/callGraph.ts path <from> <to>
```

Requires `.scratch/fw/work/listing.txt`, which `scripts/fw/idaAnalyze.py` produces from a working
copy of the archived dump. The archive is never read by the IDA pass.
