---
id: XPD-RES-2026-12-09-live-recovery-validation
kind: research
title: "Live recovery validation — the Fortress meets the hardware, and loses twice"
scope: [recovery, deployment, firmware]
lifecycle: active
reviewed: 2026-12-09
date: 2026-12-09
baseline: XA-f6e8eb565043
evidence:
  - "device: read-only enumeration and 10 s pen capture on XHW-01, 28BD:0936"
  - "auto: bun test --timeout 15000 -> 640 pass, 0 fail"
  - "static: contradiction-ledger CL-118"
---

# Live recovery validation

## Live transport

`scripts/bootloader/liveHid.ts` is the only module in the bootloader stack that can put a byte on
the wire. `scripts/acq/hid.ts` stays descriptor-only: every handle it opens uses
`dwDesiredAccess = 0`, and that property is preserved rather than widened.

Reads are overlapped with a manual-reset event and a bounded wait, because the bootloader's normal
state is silence. A timeout is `null`, never an exception.

`scripts/bootloader/liveTransport.ts` provides three things:

| Export | Purpose |
|---|---|
| `DeviceWriteGrant` | capability token; the only write path's constructor prerequisite |
| `LiveBootloaderTransport` | `Transport` over real HID, gated |
| `openPenReader` | read-only handle on the 12-byte pen collection |

### The mock-only guard is retained

`Recovery.run()` still begins `requireState(device instanceof RecoveryDevice, "offline mock
required")`. It was not removed, relaxed, or parameterised. The live world is a separate type behind
a token, and the two are not interchangeable.

`DeviceWriteGrant` has a private constructor, no `unsafe()` or `force()` escape, and reads
`specs/decisions/*.md` looking for `lifecycle: active` **and** `device-write` in `grants`. Against
this repository it throws:

```
MissingGrantError: device-write is not granted: no active decision lists device-write in its
grants; R4 forbids flashing, DFU, bootloader entry, vendor updater, config and clock writes
without one
```

## What the hardware actually said

| Check | Result |
|---|---|
| Artifact identity | `rc-e8443d821d31.bin` sha256 matches |
| Stock archive | `ic902-main-f6e8eb565043.bin` sha256 matches |
| Device identity | enumerating `28BD:0936`, five collections |
| Bootloader | `28BD:FFF1` absent — normal while the application runs |
| Pen collection | `usage ff0a:1`, `in=12 out=33` |
| Vendor wire length | **33**, not 64 (CL-118) |
| Framed protocol | 64 bytes, no report ID — different interface, as reconstructed |
| Pen capture, 10 s idle | **2 reports, both `0xF2`**, ~5000 ms apart |

## Simulator-versus-hardware discrepancies

**1. Report length.** The application was built to write 65 bytes. The collection declares 33.
`WriteFile` rejects a mismatched length, so every mode change would have failed on hardware while
165 mock tests passed. Fixed, with the measurement recorded at the constant.

**2. `0xF2` exists.** The RC recorded it as absent across 9,677 captured reports and concluded no
idle frame could be synthesised. True of the corpus, false of the device: it is a heartbeat emitted
only when the pen is idle. The RC decision is unchanged — inventing that heartbeat on our own clock
would fabricate a behaviour we cannot reproduce — but the premise it rested on was wrong.

## Demonstrated recovery capabilities

| Capability | Status |
|---|---|
| Read descriptors, identity, report shape | **demonstrated live** |
| Read 12-byte pen reports off the wire | **demonstrated live** |
| Detect presence or absence of the bootloader | **demonstrated live** |
| Enter the bootloader | **not performed** — needs `device-write` |
| Read flash through the bootloader | **not performed** — needs the transition |
| Program, erase, verify spans on hardware | **not performed** |
| Restore stock | **not demonstrated** — tooling exists, untested on silicon |

## The independent-recovery question, answered

**No software-only independent recovery path exists on this unit.**

The vendor bootloader is entered by the *running application* issuing
`HidD_GetIndexedString(0xC8)`. If the application is dead, that trigger is gone. The boot decision
at `0x080029C4` reads the settings store via `sub_80024C0(state, 0xF)` and reaches the SP gate
`sub_8002710` only on the DFU branch — so the latch can force DFU *if it is already set*, and
setting it needs a live application or a programming write.

The only mechanism that survives a dead application is the AT32F415 **system-memory bootloader**,
entered by asserting `BOOT0` across a reset. That is a physical pin behind the case, and it has never
been exercised on `XHW-01`.

## Stock restoration test readiness

A stock-to-stock restoration is the correct first destructive test: it writes the bytes the device
already contains, so a successful transaction changes nothing and a failed one is bounded by the same
image.

**Prerequisites, all outstanding:**

1. An active decision granting `device-write`, quoting the owner.
2. An off-machine copy of the stock image. Every mirror is on this disk.
3. Acceptance that fidelity is `image-only`: the store page is restored from the archive, not read
   back from the device, because no read path exists for it.
4. A confirmed independent recovery path, or an accepted written statement that there is none.

**Expected result:** the device returns to `28BD:0936` after `cmd 5`, every span matches, and the
firmware version reads `UG904_BPH0813B-A(AT32F415)1K (20250725(230227))` as before.

**Failure boundaries:** any span mismatch stops the transaction and leaves the device in the
bootloader; an ambiguous `cmd 5` stops rather than retrying; a device that stops enumerating ends
the session and requires physical intervention.

## What this does not grant

Nothing here authorizes a device write. No flash, no erase, no bootloader entry, no programming.
The only device contact in this work was read-only enumeration and a read-only pen capture. The
`device-write` gate remains ungranted, and the live transport cannot be constructed without it.
