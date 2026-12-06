# scripts/telemetry — the two free report bytes, specified and simulated

A model and a codec for the telemetry scheme in
`specs/results/2026-12-08-a5-instrumentation-modes/`. Nothing here has run against a device.

```
bun run scripts/telemetry/freeBytes.ts   # 9677 reports: bytes 10 and 11 are constant 0x00
bun run scripts/telemetry/run.ts         # horizons, per-fault counters, detection table
bun test scripts/telemetry               # 9 invariants
```

| File | Holds |
| --- | --- |
| `codec.ts` | the six candidate layouts: pack, unpack, wrap modulus, horizon at a given rate |
| `sim.ts` | panel → wire → ring → parser → builder → endpoint, with fault injection and ground truth |
| `classify.ts` | the host-side decoder, and episode scoring against the simulator's truth |
| `run.ts` | the scenario sweep and the printed tables |
| `freeBytes.ts` | the one empirical instrument in the directory: reads the four P1 captures |

## The model's four load-bearing assumptions

1. The parser runs from the per-byte RX callback, so it acts as soon as ten bytes are buffered.
2. `sub_8007108` clears all 256 ring bytes on every parse attempt, so a byte arriving inside the
   10.4 µs parse window is destroyed.
3. The parser never searches for a header: `ring[0]` is the header, always.
4. The steady-state frame is ten bytes at 115200 8N1, paced by the panel at ~211 Hz.

If any of those is wrong the numbers move. Assumption 3 is the one that produces the surprising
result — a single lost byte is a framing collapse, not a one-slot hole — and it is the first thing a
real capture should be checked against.

## What the directory is not

Not an instrument, not a firmware, not evidence about the panel. Every number it prints is a
prediction about a patch that does not exist. Read
`specs/results/2026-12-06-hwcampaign-w15-emulation/README.md` before quoting one.
