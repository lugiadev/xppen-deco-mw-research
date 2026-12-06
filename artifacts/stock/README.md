# Stock firmware archive — XP-Pen Deco MW (XHW-01, AT32F415, 128 KiB)

**Status: write-once. Nothing in this directory is ever edited, patched, truncated, normalized or
re-saved.** A new image gets a new name and a new manifest; the bytes here never change.

This archive exists because the image was **not obtainable from any public source** (see
`specs/results/2026-12-06-firmware-availability/README.md`). The only copy that exists is the one
read off this desk. Treat it as irreplaceable.

Verify it at any time:

```
bun run scripts/acq/verifyStock.ts
```

## What is held

Two separate read cycles over the whole 128 KiB flash, both preserved exactly as acquired, including
where they differ.

| # | Registered artifact | sha256 | Bytes | Cycle |
| --- | --- | --- | --- | --- |
| 1 | `XA-e9f12ebab458` | `e9f12ebab458f6a219203f3378b8b728d1976fda791cdbfc73e78b99672711cd` | 131072 | `XD-06` |
| 2 | `XA-f6e8eb565043` | `f6e8eb5650433c5fb9589d985b1989c0181dbd65c37b0250d865e3aaaaf4c850` | 131072 | `XD-07` |

Both cover `0x08000000..0x0801FFFF`. Neither is derived from the other.

## Locations

| Copy | Path | In git |
| --- | --- | --- |
| Primary, dump 1 | `artifacts/blobs/deco-mw/ic902-main-e9f12ebab458.bin` | no — `artifacts/blobs/**` is gitignored |
| Primary, dump 2 | `artifacts/blobs/deco-mw/ic902-main-f6e8eb565043.bin` | no — `artifacts/blobs/**` is gitignored |
| Mirror, dump 1 | `artifacts/stock/mirrors/dec-mw-it850b-dump1-e9f12ebab458.bin` | no — `artifacts/stock/mirrors/**` is gitignored |
| Mirror, dump 2 | `artifacts/stock/mirrors/dec-mw-it850b-dump2-f6e8eb565043.bin` | no — `artifacts/stock/mirrors/**` is gitignored |

Mirrors are byte-identical copies verified by `cmp` and by `verifyStock.ts`. They are **the same
artifact**, not new ones — artifact identity is the SHA-256, so a mirror carries the primary's ID.

**The bytes are deliberately not in git**, per `AGENTS.md` §6. That means every copy above dies with
this disk. A third copy off this machine is `owner:` territory and is **the single highest-value thing
outstanding for this archive.**

## Device identity this image belongs to

| Field | Value | Source |
| --- | --- | --- |
| Owner model | IT850B | owner |
| USB VID:PID | `0x28BD:0x0936` | device |
| Manufacturer string | `Hanvon Ugee` | device |
| Runtime firmware | `UG904_BPH0813B-A(AT32F415)1K (20250725(230227))` | device, USB string 4/5 |
| MCU | Artery `AT32F415`, Cortex-M4F | device firmware string + bootloader |
| Flash | **128 KiB** at `0x08000000..0x0801FFFF` | bootloader `info`; `map`/`read` refuse past `0x0801FFFF` |
| Bootloader PID | `28BD:FFF1`, self-reported IC 902, framed | device |
| Persistent boot state | `488249689` (`0x1d1a1959`) | device, uninterpreted |
| Read-out protection | **NOT MEASURED** | — |

An image only means something against a hardware revision. This one belongs to `XHW-01`. It is not
established that it is safe for any other unit — see the recovery section.

## Layout as acquired (dump 2, the more complete read)

| Region | Range in file | Bytes | What it is |
| --- | --- | --- | --- |
| Bootloader | `0x000000..0x00341F` | 13344 | Artery USB-HID derived; build record `1.15.20251111181243` |
| pad | `0x003420..0x0037FF` | 992 | `0xFF` |
| Application | `0x003800..0x00AB07` | 29448 | entry `SP 0x200046C0` / `Reset 0x08003985`; Keil RTX5 `V5.5.3`; `Deco MW`; VID/PID `28BD:0936` |
| unread | `0x00AB08..0x01BFFF` | 70648 | `0xFF` in both reads |
| Settings | `0x01C000..0x01C27F` | 640 | version record `1.15.20251111181243`, shortcut-key patterns |
| unread | `0x01C280..0x01FFFF` | 15744 | `0xFF` in both reads |

File offset = flash address − `0x08000000`.

## The two dumps differ, and why that matters

They do **not** disagree about any value. **Dump 1 failed to read a block and returned `0xFF` there.**

| Region | dump 1 | dump 2 | Delta |
| --- | --- | --- | --- |
| Bootloader `0x000000..0x00341F` | identical | identical | **0** |
| Application `0x003800..0x00AB07` | identical | identical | **0** |
| Settings | `0x01C000..0x01C1FF` (512 B) | `0x01C000..0x01C27F` (640 B) | **128 bytes: dump1 `0xFF`, dump2 real data** |
The 128 differing bytes are `0x01C1DE`, `0x01C1FE`, and `0x01C200..0x01C27F`. Dump 1 reports all of them
as `0xFF`; dump 2 carries values. A full listing is in `settings-delta-01c200.txt` beside this file.
The shape matters: 126 of the 128 form one contiguous block, and two are isolated single-byte holes
inside a 512-byte span dump 1 otherwise read successfully. That is a partial-block read failure, not a
range that was skipped wholesale.

**This is a read-gap finding, not a device-state finding.** It means the acquisition instrument can
silently return `0xFF` for an entire block. Consequences, stated plainly:

- **Do not trust `0xFF` anywhere on the strength of one read.** The 70648 bytes at
  `0x00AB08..0x01BFFF` and the 15744 at `0x01C280..0x01FFFF` are `0xFF` in *both* reads, which is
  better evidence than one — but the instrument that missed 128 bytes once could miss them twice if
  it uses a deterministic block walk over the same boundaries.
- Where they differ, **dump 2 is the authority**, because dump 1's bytes there are the absence of a
  read, not a measurement.
- Everything the two reads agree on is **verified**. 42800 bytes of bootloader and application,
  zero disagreements, two independent cycles.

## Verified repeatability vs verified recovery suitability

These are different claims and only one is supported.

**Verified: acquisition repeatability.** Two independent DFU cycles produced byte-identical
bootloader and application regions. `bun run scripts/acq/verifyStock.ts` re-checks the hashes. That is
a statement about the read path.

**NOT verified: recovery suitability.** Nothing has ever been written to `XHW-01`, so nothing proves
this image can restore it. Specifically:

- `exit-dfu` has **never succeeded** on this unit (`[ERROR] Bootloader runtime identity is invalid`).
  The device self-exits to runtime unaided after ~8–10 minutes, three times out of three. **A restore
  procedure that depends on `exit-dfu` is unproven and should be assumed to fail.**
- The bootloader's own range CRC returns `0x0000` against any locally computed CRC. **The tool cannot
  verify a write it makes.** Any restore therefore has no end-to-end check available today.
- The settings block is partially of unknown meaning. Overwriting `0x01C000..0x01FF..` blindly may
  destroy unit-specific calibration.
- Read-out protection state is unmeasured. An RDP-locked part cannot be written back without a mass
  erase, which destroys exactly what this archive exists to keep.
- Hardware revision is unverified. `AGENTS.md` §6: "the Deco MW is not one machine until the
  fingerprint says so."

So: **this is a verified read, not a verified restore.** Do not describe it as a recovery image.

## Preservation rules

1. Never edit, patch, truncate, normalize, re-base or re-save the bytes in this directory.
2. All analysis runs on copies under `.scratch/`. Analysis output is a separate, derived artifact.
3. A modification is a **new image with a new sha256 and a new manifest**, never a change to these.
4. A new acquisition is a **new file**; an existing one is never re-written by a later cycle.
5. The bootloader, application and settings regions are preserved exactly as read — including dump 1's
   128-byte read gap. **The discrepancy is evidence and must not be cleaned up.**
