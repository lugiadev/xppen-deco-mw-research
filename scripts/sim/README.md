# scripts/sim — behavioural model of the pen data path

A model, not an instrument. It encodes what `XA-f6e8eb565043` says and what the P1 captures say,
runs the chain forward, and reports where the two disagree. Every output is a prediction.

```
bun scripts/sim/observe.ts artifacts/captures/p1-*.pcap   # fit target: EP 0x83 completion intervals
bun scripts/sim/sweep.ts                                  # baseline, saturation, native-rate table, latency, fit, sensitivity
bun scripts/sim/sweep.ts saturation                       # one section
bun scripts/sim/tune.ts                                   # grid fit over 1280 parameter sets, fitted on A, checked on B
bun test scripts/sim                                      # invariants
```

| File | Holds |
| --- | --- |
| `params.ts` | the parameter set, each field graded `measured` / `assumed` / `derived`, and its provenance |
| `model.ts` | the discrete-event pipeline: source → line → ring → parser → latch → thread → sender → endpoint |
| `parser.ts` | `sub_800990C` transcribed: gate A at 9, the `0xA0` path, the dispatch gate at 10, the 58-case table |
| `ring.ts` | the 256-byte ring and `sub_8007108`'s wholesale clear |
| `eventQueue.ts`, `rng.ts` | the event queue and a seeded PRNG — a run is a function of `(params, seed)` |
| `stats.ts` | quantiles, gap histograms on the 1 ms grid, total-variation distance |
| `observe.ts` | reads a USBPcap file and returns EP 0x83 completions |
| `sweep.ts`, `tune.ts` | the tables and the fit |

Read `specs/results/2026-12-06-hwcampaign-w15-emulation/README.md` before quoting a number from this
directory. None of them is a measurement.
