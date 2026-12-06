---
id: XD-06
kind: decision
title: "Scoped dump of XHW-01: enter DFU on MI_00, READ through the IC-902 bootloader, exit"
scope: [firmware-acquisition, device-write, recovery]
lifecycle: active
reviewed: 2026-12-06
decided: 2026-12-06
acceptance:
  by: owner
  date: 2026-12-06
  quote: "I accept XD-06. Proceed autonomously within its approved scope, preserving the existing firmware. Do not erase, program, or flash the device."
  instrument: specs/decisions/instruments/accept-xd06-firmware-dump.md
grants: []
evidence:
  - "device: specs/results/2026-12-06-ic904-bootloader-identification/README.md"
  - "device: artifacts/manifests/XA-5a427546edab-deco-mw-dfu-roundtrip.md"
  - "device: artifacts/manifests/XA-b9089ba167c4-deco-mw-identity.md"
  - "static: artifacts/manifests/XA-db6ccaeaae05-xppen-tools-windows.md"
---

# XD-06 — Dump XHW-01 through its own bootloader

Proposed. Grants nothing until the owner accepts it with a quote or an owned instrument under
`specs/decisions/instruments/`.

**Active 2026-12-06** (`accept-xd06-firmware-dump.md`). Supersedes the `device-write` grant that
`XD-05` withdrew after its round-trip was spent. **Cycle spent 2026-12-06; grants now empty.**

## Result (2026-12-06)

The cycle ran and produced `XA-e9f12ebab458`: 131072 bytes of `0x08000000..0x0801FFFF`, ~8m40s at
~250 B/s, exit 3. `Local CRC16/XMODEM 0x86FF` against `Device range CRC 0x0000` — the tool's own
verification **failed**, so the image was manifested `unverified`. `exit-dfu` refused
(`[ERROR] Bootloader runtime identity is invalid`, exit 1); the device self-exited unaided and the
runtime firmware string was unchanged afterwards.

Two conclusions recorded at the time were later **overturned** by `XD-07`:

- ~~"The image is the bootloader, not the application."~~ It contains both. The bootloader occupies
  `0x08000000..0x080037FF`; the application starts at **`0x08003800`** with entry
  `SP 0x200046C0 / Reset 0x08003985`, and carries `Deco MW`, VID/PID `28BD:0936` and `RTX V5.5.3`.
  The version string is absent as text only because the application assembles USB string descriptors
  from inline immediates.
- ~~"A 128 KiB region cannot hold bootloader + settings + application."~~ It can, and it does. The
  part is 128 KiB; `map` and `read` refuse anything past `0x0801FFFF`.

The range-CRC failure was real but is a **non-functional verifier on this bootloader**, not a
corruption signal — it returned `0x0000` again on a second read. Verification came instead from
comparing two independent reads: 0 differing bytes across boot and application regions.

## What changed since `XD-05`

`XD-05` granted one DFU round-trip and forbade `dump`. It failed for a reason that turned out to be a
bug in how we held the tool, not a property of the device:

- The transition is `GET_DESCRIPTOR(STRING, 0xC8)`. It **works**, on `MI_00`
  (`UP=0x0001/U=0x0002`) — not on `MI_02` (`UP=0xff0a`), where the vendor tool aims it.
- The resulting bootloader is **`28BD:FFF1`**, and it self-reports **IC 902, framed**. `IC 902` is
  inside `xppen-tools`' supported set; the `904` that made a backup look impossible is a *runtime
  firmware revision*, not the bootloader's IC.
- The device also returned to runtime on its own, with no `exit-dfu` and no replug.

So the blocker is no longer "no tool can read this unit". It is "no grant covers reading it".

## Decision requested

Grant `device-write` for **one acquisition cycle on XHW-01**:

1. `HidD_GetIndexedString(<MI_00 handle>, 0xC8, buf, 128)` — the single transition request. One
   interface, one call, no retry loop.
2. Wait for `28BD:FFF1` (bounded, e.g. 30 s), then record its identity:
   PID/VID, HID caps, `info --pid 0xFFF1` output.
3. `xppen-tools.exe dump <output-dir> --pid 0xFFF1` — **read-only flash recovery** into
   `artifacts/`, followed by `sha256` and a manifest. `dump` is the tool's verified-backup command;
   it issues `READ_CRC` / `READ_BOOT_INFO` traffic only. If the tool offers a `read`/`crc` fallback
   because `dump` refuses, that fallback is also in scope **as a read**, not as a write.
4. `xppen-tools.exe exit-dfu --pid 0xFFF1` — command `0x05`, ask the bootloader to run the
   application. If it refuses, leave the device alone for its idle timeout.
5. Confirm return to runtime with `info --runtime-pid 0936`.

Explicitly **out of scope**: `erase`, `program`, `write`, `finalize`, `update`, `flash`, `patch`,
`--unsafe-memory`, any firmware file of any kind, any change to the device beyond the transition flag
and the dump, and any second unit.

## Why this is the right next step

- It is the project's stated primary objective: a verified stock firmware image for exactly
  `UG904_BPH0813B-A(AT32F415)1K (20250725(230227))`.
- It is **read-dominant**: the only state change is the same transition already granted and already
  executed under `XD-05`. The dump itself reads flash.
- The instrument problem is solved: the bootloader is IC 902, which the tool implements.
- No public source carries this image (owner statement), so a device read is the only remaining
  route that does not require opening the case.

## Risk

| Risk | Assessment |
| --- | --- |
| Device stuck in DFU | Low. The bootloader already returned to runtime **unassisted** once, and `exit-dfu` is also available. A replug is the documented fallback because the bootloader is resident in flash. |
| Wrong memory map / bad read | Read-only. A bad read produces a bad artifact, which `sha256` and the tool's own verification will flag. It cannot corrupt the device. |
| Transition flag persists | The bootloader reported `state 0x00` = idle/ready. `exit-dfu` and a power cycle both clear a boot request. |
| Bootloader idle-exits mid-dump | Real. Mitigation: the dump is a single tool invocation; if it aborts, the artifact is marked incomplete and not committed as a backup. |
| Irreversible damage | **None identified.** No sector is erased or written. |

## Recovery

1. `exit-dfu --pid 0xFFF1`.
2. Physical unplug/replug (proven for the runtime wedge, and the bootloader is in flash).
3. Worst case: `AT32F415` SWD, which is `hardware-mod` and **not** covered by this decision.

## What the artifact gives us

A stock image is the prerequisite for everything the project actually wants: a byte-level baseline,
a diff surface for any patched firmware, evidence about the scan and report path, and a recovery
image before any write is ever attempted. Without it, every write stays blocked by `XD-02`.

## If this is refused

The remaining route is `hardware-mod` (case open, SWD on the `AT32F415`), which is strictly more
invasive than a read through the vendor's own bootloader. There is no third option that has not
already been exhausted.

## Still not granted

Flash erase, program, write, finalize, update, flash or patch of any kind; any firmware file being
supplied to the tool; `patch` and `ihex` commands; `--unsafe-memory`; read-out-protection bypass of
any kind; hardware modification, including opening the case or attaching SWD; release or upload of
any image; and any device-write on a second unit. This decision covers one transition, one dump and
one exit on XHW-01 and nothing else.
