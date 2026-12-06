# scripts/emit — USB report-emission architectures

The report path is not one program. It is five, and they differ in what they are willing to claim.
This directory holds the implementations, the reference C for the tablet, the harness that runs them
against captured input and synthetic ground truth, and the tests that stop the numbers drifting from
the code.

Everything here is a **model**. The captures are real, the payloads are real, the timestamps are
host-side URB completions; no latency or positional number in the output is a device measurement.

```
bun scripts/emit/bench.ts                 # every table
bun scripts/emit/bench.ts real            # the four captured windows
bun scripts/emit/bench.ts syn             # the eight analytic trajectories
bun scripts/emit/bench.ts agg             # one ranked table across all trajectories
bun scripts/emit/bench.ts sweep           # the prediction bound, 0.5 → 8 mm
bun scripts/emit/bench.ts stamp           # what the two free bytes do
bun scripts/emit/bench.ts verdict         # beats-stock-on-both, per trajectory
bun scripts/emit/cost.ts                  # cycles, microseconds and RAM per report
bun scripts/emit/capture.ts <pcap>        # dump decoded 12-byte reports
bun test scripts/emit                     # invariants + C/TS byte parity
```

| File | Holds |
| --- | --- |
| `capture.ts` | USBPcap reader for EP 0x83 payloads, field decode/encode, mm conversion |
| `types.ts` | `Sample`, `Emit`, `Emitter`, the two clocks and the shared integer helpers |
| `arch/stock.ts` | A: one report per frame, latched from the parse path |
| `arch/hold.ts` | B: newest-sample hold, re-armed from the completion interrupt |
| `arch/interp.ts` | C: bracketed interpolation, one measured frame behind |
| `arch/predict.ts` | D: bounded causal prediction, `±B` correction clamp, late turn gate |
| `arch/hybrid.ts` | E: predict inside the bound, hold outside it, retro-fill a closed hole |
| `arch/stamped.ts` | F: a 16-bit millisecond claim stamp in bytes 10–11 |
| `usb.ts` | the 1 ms poll grid, one transfer descriptor, the shared +1 ms wire delay |
| `truth.ts` | analytic trajectories and the digitiser that samples them |
| `streams.ts` | the four captures and the eight synthetic inputs, with cadence taken from capture B |
| `metrics.ts` | the six quantities that get merged into "rate", kept apart |
| `cost.ts` | cycles, RAM and instruction counts, with the method stated |
| `bench.ts` | the harness and the tables |
| `reference/` | the AT32F415 implementation: integer only, no FPU, no libc, no device contact |

`reference/emit.c` is the firmware-shaped code. `make` in that directory builds a host binary that
replays frames on the same schedule the TypeScript model uses; `parity.test.ts` requires the two to
agree on every claim instant, source instant and one of twelve payload bytes across five
architectures, two stamping modes and six inputs. If they diverge, the model is wrong.

Read `specs/results/2026-12-08-a1-emission-architectures/README.md` before quoting a number.
