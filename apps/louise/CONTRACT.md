# Louise Tablet Control — build contract

> **Archive Status:** Complete offline/mock implementation (**165 unit tests passing** against
> `MockTransport`), with wire report length corrected to **33 bytes** (`CL-118`). **Never
> validated against working Performance RC hardware**: the target RC (`rc-e8443d821d31.bin`) was
> retired after faulting on USB `IRQ67` (`7dcaae3`, `CL-120`, `MI_02` `WriteFile` timed out with
> error 121). Preserved for architectural reference (specifically the measurement-gated `confirmed`
> invariant).

Two workers build against this. Neither may change it without saying so in their report.

## Protocol, verified against `rc-e8443d821d31.bin`

**Set a mode:** send one HID OUT report, **33 bytes on the wire**, to the `MI_02` collection
(`usage ff0a:1`, `OutputReportByteLength = 33`):

```
[0]  = 0x02       report ID — the firmware dispatcher requires exactly 2
[1]  = 0xB9       vendor command, claimed by the RC
[2]  = mode       0..3 or 5..7; bit 2 = extrapolation OFF
[3..32] = 0x00
```

**Measured, not assumed.** The descriptor reports `out=33`; `WriteFile` rejects a report whose
length differs from the declared output length, so a 65-byte write — as an earlier revision of
this document specified — fails on hardware while passing every mock test. The bootloader's filed
collection is a different interface at 64 bytes with no report ID; do not confuse the two.

Dispatched by `sub_800A29C` at `0x0800A29C`, which requires `payload[0] == 2`, takes the command
byte from `payload[1]`, and reaches `0x0800A2E0` (`SUB.W R0,R1,#0xB0`). The RC replaces that with a
branch to a cave at `0x0800FD00`:

```
cmp  r1, #0xb9        ; only this command is claimed
ldr  r3, =0x200046E0  ; the selector
ldrb r2, [r4, #2]     ; payload byte 2
and  r2, r2, #7       ; bits 0..2 only
strb r2, [r3]
movs r0, #1
b    0x0800A36E       ; plain POP {r4-r6,pc} — the same exit the stock no-op arm uses
```

| Mode | Bits 0..1 | Bit 2 | Cadence | Extrapolation |
|---:|---|---|---|---|
| 0 | `00` | 0 | native (stock gate) | off |
| 1 | `01` | 0 | 250 Hz | on |
| 2 | `10` | 0 | 500 Hz | on |
| 3 | `11` | 0 | **1000 Hz** | **on** |
| 5 | `01` | 1 | 250 Hz | off |
| 6 | `10` | 1 | 500 Hz | off |
| 7 | `11` | 1 | 1000 Hz | off |

**There is no read-back command. There is no acknowledgement frame.** The cave returns through the
plain-pop exit, which is the same exit the stock default arm uses when it takes no action. Nothing
is transmitted. Do not invent a reply, do not wait on one, and do not treat its absence as failure.

**So what counts as evidence of a change? The wire.** The firmware emits 12-byte reports at its
cadence; the host can timestamp arrivals and measure the rate.

| Mode | Expected interval | Expected rate |
|---|---:|---:|
| 0 | ~4.7 ms | ~211 Hz |
| 1 | 4.0 ms | 250 Hz |
| 2 | 2.0 ms | 500 Hz |
| 3 | 1.0 ms | 1000 Hz |
| 5/6/7 | same cadence as 1/2/3 | 250/500/1000 Hz |

Confirmation is `observed rate ≈ requested rate` within a stated tolerance, over a stated window.
**If reports are not flowing there is no evidence, and the UI must say so** — not fall back to
"success". A tablet sitting idle produces no reports, and that is `unconfirmed`, never `confirmed`.

Extrapolation cannot be observed from the wire at all: it changes which values are reported, not
how often. It is therefore always `requested`, never `confirmed`, and the UI must label it that way.

## State contract

`AppState` is the single source of truth. The renderer receives it and sends intents; it never
touches the device.

```ts
type Link = "absent" | "runtime" | "bootloader" | "unknown";
type Compat = "compatible" | "stock-firmware" | "unsupported" | "unknown";

interface DeviceInfo {
  path: string;
  vendorId: number;      // 0x28BD
  productId: number;     // 0x0936 runtime, 0xFFF1 bootloader
  product: string;
  manufacturer: string;
}

interface RateSample {
  atMs: number;
  count: number;
  hz: number | null;     // null until enough samples for a stable estimate
}

interface AppState {
  link: Link;
  compat: Compat;
  device: DeviceInfo | null;
  bootloaderPid: number;             // 0xFFF1 when seen
  firmware: string | null;           // from the identity string, if readable
  requested: { mode: number } | null;
  /** What the device is ACTUALLY doing, as measured. Not "the request succeeded". */
  confirmed: { mode: number; hz: number; windowMs: number } | null;
  /** Derived: confirmed.mode === requested.mode, or null when either is absent. */
  verdict: "confirmed" | "conflict" | "no-traffic" | "insufficient" | null;
  observed: RateSample | null;
  lastError: { code: string; message: string } | null;
  busy: boolean;
  prefs: Preferences;
}

interface Preferences {
  lastMode: number;      // what the user last asked for
  showAdvanced: boolean;
  windowBounds: { x: number; y: number; w: number; h: number } | null;
}
```

**The invariant that matters:** `confirmed` holds the *measurement*, never the intent. It may only
be set by `measure.verdict()`, from observed report arrivals. There must be no code path that sets
`confirmed` from a send returning without error.

Agreement is a **derived** property, not an input. `verdict` compares `confirmed.mode` against
`requested.mode`:

| verdict | when | UI |
|---|---|---|
| `confirmed` | `confirmed.mode === requested.mode` | green |
| `conflict` | measured, but a different mode | red, both values shown |
| `no-traffic` | requested, zero reports observed | amber ring, not success |
| `insufficient` | requests seen, window/sample count too small | amber, not success |
| `null` | nothing requested, or nothing measured yet | neutral |

This is why `confirmed` and `requested` can disagree: `confirmed` is evidence, `requested` is intent,
and the interesting case is when they differ. A reducer that overwrites `confirmed` to match
`requested` destroys the only signal that a mode change failed.

## Module boundaries

```
apps/louise/
  CONTRACT.md
  src/
    device/      HID discovery + raw I/O (bun:ffi -> hid.dll on Windows; mock in tests)
    protocol/    the 0xB9 frame, mode table, report decoding
    measure/     arrival timestamps -> rate -> confirmation verdict
    state/       AppState reducer + persistence (prefs JSON), no device access
    app/         wiring: device events -> reducer -> renderer messages
  renderer/      index.html, app.css, app.js — presentation only, no device access
  test/          bun tests; mock transport drives every branch
  build/         build.ts producing the Windows executable
```

The renderer and the device layer must not import each other.

## Design

Dark-minimal. Surfaces near-black (`#0A0B0D`, `#111317`, `#16181D`). Accent `#8EC5FF`, used for the
selected cadence and the primary action only. Text `#E8EAED` primary, `#9AA0A8` secondary. Corner
radii nested and consistent (12 outer, 8 inner, 6 controls). No animation beyond a 120 ms opacity
transition on status change. No icon fonts, no web fonts — system font stack. No dashboards, no
accounts, no networking, no telemetry, no background services, no auto-update.

Layout: one window, ~420×560, fixed. Header (Louise Tablet Control + status dot). Device panel
(identity, firmware, link state). Cadence selector — four radio rows, prominent, the largest target
on screen. Extrapolation toggle, visibly subordinate and labelled as unverifiable. Footer: confirm
state and last error.

## Hard prohibitions

No firmware flashing. No erase. No arbitrary vendor-command console. No protection modification.
No write to any command other than `0xB9` with payload byte 2 masked to 0..7. No live device
commands during development — mock only. Do not modify the Performance Firmware, the recovery
implementation, the bootloader, or the rollback architecture. Own only your own paths.
