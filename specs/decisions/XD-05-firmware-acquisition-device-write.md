---
id: XD-05
kind: decision
title: "Scoped device-write: one DFU round-trip on XHW-01 to identify the IC-904 bootloader"
scope: [firmware-acquisition, device-write, recovery]
lifecycle: active
reviewed: 2026-12-06
decided: 2026-12-06
acceptance:
  by: owner
  date: 2026-12-06
  quote: "I explicitly authorize XD-05 for one controlled DFU round-trip on my XP-Pen Deco MW IT850B (`28BD:0936`, UG904, AT32F415). I acknowledge that successful recovery to runtime is not guaranteed and that the tablet may remain in DFU mode."
  instrument: specs/decisions/instruments/accept-xd05-dfu-roundtrip.md
grants: []
evidence:
  - "device: artifacts/manifests/XA-b9089ba167c4-deco-mw-identity.md"
  - "device: artifacts/manifests/XA-5a427546edab-deco-mw-dfu-roundtrip.md"
  - "static: artifacts/manifests/XA-db6ccaeaae05-xppen-tools-windows.md"
  - "static: specs/questions/XQ-02-firmware-read-path.md"
  - "static: specs/devices/XHW-01-deco-mw.md"
---

# XD-05 — One DFU round-trip to identify the IC-904 bootloader

Active (`accept-xd05-dfu-roundtrip.md`, 2026-12-06). Binding only once `lifecycle: active` with an acceptance block
`{by: owner, date, quote, instrument: <owner-authored path under specs/decisions/instruments/>}`.

**Grant consumed 2026-12-06.** The round-trip was executed and the `device-write` class is
**withdrawn** from this decision (`grants: []`) — a decision with nothing left to authorize must not
keep a gate open. The finding that makes `XD-06` possible — the transition works on `MI_00`, and the
resulting bootloader is IC 902 — is recorded in `XPD-RES-2026-12-06-ic904-bootloader`. `XD-06` is the
successor and takes over the gate once it is accepted; at that point this record moves to
`superseded`.

## Decision

Grant `device-write` for **exactly one operation on XHW-01**, performed once, in this order:

1. `xppen-tools.exe dfu --runtime-pid 0936` — send the single framed transition command that asks
   the runtime firmware to reboot into its resident DFU bootloader. Statically this is the
   `SET_CONFIGURATION(0)` / HID indexed-string `0xC8` request; no flash, no erase, no program.
2. Enumerate the resulting device. Record VID, PID, string descriptors, HID report descriptor and
   the tool's `info --pid <bootloader pid>` output.
3. `xppen-tools.exe exit-dfu --runtime-pid <pid>` — command `0x05`, which clears the update request
   and asks the resident bootloader to execute the application.

Nothing else. No `crc`, no `read`, no `map`, no `dump`, no `erase`, no `program`, no `update`, no
firmware file, no `--unsafe-memory`.

## Why

`XQ-02` is now decided on evidence: `xppen-tools` **cannot** dump this unit. Its IC dispatch is
`901 / 902 / 903` only (`sub ecx, 0x385` / `0x386` / `cmp ecx, 1`), its transport table names four
profiles (`901 framed DFU`, `902 framed DFU`, `903 framed DFU`, `999 528xx DFU`) keyed by
bootloader PID `0x1227` / `0xFFF1` / `0xFFF2` / `0xFFF3`, and its `dump` guard refuses with
"dump supports updater IC 901, 902, and 903". This tablet reports `UG904_…` — **IC 904** — and the
byte sequence `904` does not occur anywhere in the executable.

So the project is not one grant away from a backup. It is missing three facts that no amount of
offline reading can supply:

- whether the IC-904 bootloader speaks the same framed HID protocol as 901/902/903;
- which bootloader PID it enumerates as;
- whether it exposes a read command at all.

All three are settled by one DFU round-trip that touches no flash. Withholding the round-trip
leaves `XQ-02` open indefinitely and the project cannot leave the offline layer, because every
write gate (`XD-02`) depends on a recovery path, and a recovery path depends on a backup, and a
backup depends on this round-trip.

## Compatibility evidence assembled so far

| Evidence | Class | Establishes |
| --- | --- | --- |
| `28BD:0936` passes the tool's runtime filter | `static:` | The tool enumerates this tablet and reports `Deco MW [28BD:0936]` |
| `info --runtime-pid 0936` returns clean, exit 0 | `device:` | The runtime HID path is live and the tool's parser accepts this device |
| Firmware string `UG904_BPH0813B-A(AT32F415)1K` | `device:` | Updater IC family `904`; MCU is Artery AT32F415 |
| IC dispatch `901/902/903` only | `static:` | No shipped dump path exists for this unit |
| Vendor HID collection `UP=0xFF0A, In=12, Out=33` | `device:` | The framed command channel the DFU transition uses is present and matches the P0 descriptor capture |

What is **not** evidence: that IC 904 shares a protocol with 903. That is the hypothesis the
round-trip tests, and it is stated as a hypothesis, not a plan.

## Destruction risk

- **What can break.** The tablet reboots into a bootloader and stays there if `exit-dfu` is refused.
  The vendor README warns that PID `FFF3` bootloaders "do not have a DFU exit command" and "you might
  be stuck here". A unit stuck in DFU is enumerable but not usable as a tablet.
- **What recovers it.** In order: `exit-dfu` (command `0x05`); a physical unplug/replug (the
  bootloader is resident in flash, so a power cycle re-enters it — this is the actual recovery, not
  the CLI); and, worst case, the AT32F415 SWD pads, which are a `hardware-mod` operation and are
  **not** authorized by this decision.
- **What is irreversible.** Nothing in this operation. No flash sector is erased or written. The
  only persistent change would be a boot-request flag, which `exit-dfu` and a power cycle both clear.
- **Blast radius of a bad outcome.** One tablet. No host state, no credential, no network.

## Result — grant consumed 2026-12-06

Executed once as written. `device:` `XA-5a427546edab`.

| Step | Outcome |
| --- | --- |
| 1. `dfu --runtime-pid 0936` | exit `1`; tool reported the transition request sent, then "Runtime device did not reset" |
| 2. enumerate | `runtimeDisappeared: false`, `devices: []`, `recognised: false` — the `28BD:0936` node never left the bus, and no bootloader PID appeared |
| 3. `exit-dfu` | not sent; there was no PID to address |

**The round-trip answered the question in the negative.** The IC-904 runtime firmware does not act on
the `0xC8` indexed-string transition. What it did **not** establish is why, or that no other entry
mechanism exists — the tool's own fallback for exactly this case is `SET_CONFIGURATION(0)`, and the
tool refuses to issue it on Windows. That branch was never exercised by this decision and was never
in its scope.

**The single granted operation has been spent.** Re-running `dfu` under this decision is not
permitted; a second attempt, or any different entry mechanism, needs its own decision with its own
mechanism and recovery evidence.

## Consequences

- If the bootloader enumerates as one of `1227` / `FFF1` / `FFF2` / `FFF3` and answers
  `READ_BOOT_INFO`, an IC-904 read path is worth building and a follow-up decision for `dump`-class
  work becomes meaningful.
- If it refuses, or enumerates as an unknown PID, then the acquisition route on this unit is
  **SWD-only**, which is a `hardware-mod` decision and a different conversation entirely.
- Either outcome is a one-session answer. Not running it is an unbounded open question.

## Open points for the owner

- Whether the round-trip may also run `info --pid` while in the bootloader (read-only, and the only
  way to learn the bootloader's reported IC). The narrowest grant excludes it; the useful one
  includes it.
- Whether a second run is permitted if the first returns an unrecognized PID.

Both are moot for `XD-05`: the round-trip is spent and no bootloader was reachable to query.

## Still not granted

Flash erase, program, update or finalize; any `crc` / `read` / `map` / `dump` command; any
`--unsafe-memory` access; read-out-protection bypass of any kind; hardware modification, including
opening the case or attaching SWD; release or upload of any image; and any device-write on a second
unit. This decision covers one DFU round-trip on XHW-01 and nothing else.
