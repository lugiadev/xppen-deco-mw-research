# specs/benches/README.md — measurement protocols

A bench is the definition of a measurement, written before the measurement is run. `XB-NN` records
are protocols, not results; a result is a `runs:` line plus a dossier part.

## Why this folder exists

The failure this project is built to avoid: a script counts HID reports for one second, prints
`1000 Hz`, and everyone downstream treats the digitizer as having produced a thousand distinct
positions. Every bench here has to answer two questions separately:

1. **Report rate** — how many HID reports reached the host per second.
2. **Independent sample rate** — how many of those described a position the digitizer had not
   already reported.

The gap between those two numbers is the whole research programme.

## Required in every bench

- `procedure` names the instrument, its version, and the duplicate test. The checker rejects a
  procedure that does not mention independent, distinct, duplicate or dedup (R10).
- `measures` lists what the bench produces.
- `disqualifies` lists what invalidates a run — host resampling, interpolation, smoothing and
  duplicated reports are disqualifying by default, not by preference.
- Full area at 16:9. A run with a reduced active area is not comparable and is not a result.

## Standing rules

- A bench run names its device record (`XHW-NN`) and its artifact (`XA-<sha12>`).
- Timing numbers name their window and their clock source. A number without a window is a rumour.
- A run that changes more than one variable is a pilot, not evidence.
