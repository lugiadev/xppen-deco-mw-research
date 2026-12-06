---
id: XD-08
kind: decision
title: "One forward deployment of the Performance RC onto XHW-01, with stock restoration available"
scope: [firmware, device-write, recovery, deployment]
lifecycle: active
reviewed: 2026-12-09
decided: 2026-12-09
acceptance:
  by: owner
  date: 2026-12-09
  quote: "I acknowledge restoration is image-only (settings are lost, the store cannot be read back), and that no independent recovery path exists — if the app dies, recovery needs BOOT0 behind the case, untested on this unit. Proceed."
  instrument: specs/decisions/instruments/accept-xd08-rc-deployment.md
grants: [device-write]
evidence:
  - "static: specs/results/2026-12-09-live-recovery-validation/README.md"
  - "static: specs/results/2026-12-09-rc-mode-selectable/README.md"
  - "device: artifacts/manifests/XA-f6e8eb565043-deco-mw-main-flash-second.md"
---

# XD-08 — Deploy the Performance RC to XHW-01

**Active 2026-12-09** (`accept-xd08-rc-deployment.md`). Grants `device-write` for **exactly one**
forward transaction, against **exactly one** artifact.

## Scope

| | |
|---|---|
| Target | `artifacts/builds/rc-e8443d821d31.bin`, sha256 `e8443d821d314bda1a86e462dff63ec877f4db5c0c98e7a7baabdd39e72ee33c` |
| Device | XHW-01, `28BD:0936` → `28BD:FFF1` for the transaction |
| Operations | one bootloader entry, `cmd 2` erase, `cmd 3` program, `cmd 4` span verify, `cmd 5` finalize |
| Restoration | the archived stock image via `scripts/recovery` or `scripts/bootloader/rollback.ts` |

## Cycle state: CLEARED, unspent

All three prerequisites were discharged by the owner on 2026-12-09.

1. **Off-machine stock backup — satisfied.** The owner archived the whole `artifacts/` folder,
   including `artifacts/blobs/deco-mw/ic902-main-f6e8eb565043.bin`, as `artifacts.rar` on Google
   Drive and reported the upload complete. The archive is outside this machine.
2. **Owner acknowledgement — given, verbatim.** See the updated acceptance instrument. The owner
   accepted image-only restoration, the loss of the settings store, and the absence of any
   independent recovery path short of `BOOT0` behind the case.
3. **First live protocol exchange — sequenced.** A read-only bootloader round trip (`cmd 1` info and
   `cmd 4` range CRC) lands before any erase, so the first frames the transport ever sends are read
   commands, not destructive ones.

The grant is **unspent**: no device write had been performed when these were recorded.

## What grants expire

This decision grants `device-write` for the transaction above and nothing else. It is spent when
that transaction completes, when it is abandoned, or when the owner withdraws it. It authorises no
second attempt without a fresh acceptance.

It does **not** authorise: erasing without a verified stock image, programming any artifact other
than the hash above, entering the bootloader for research, hardware modification, BOOT0 access, or
any operation after an ambiguous `cmd 5`.

## Still not granted

- No second transaction, and no different artifact than the hash above.
- No erase without a verified stock image present and hashed.
- No bootloader entry for research, and no BOOT0 or hardware access.
- No continuation after an ambiguous `cmd 5`.
- No waiver of the three outstanding prerequisites, which are the owner's to discharge.

## What this does not grant

The grant is scoped to one transaction of one artifact. Detection of a fault is not authority to
retry: an ambiguous outcome ends the cycle and requires a fresh acceptance.
