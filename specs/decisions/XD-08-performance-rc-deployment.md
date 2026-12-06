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
  quote: "The owner explicitly requests actual physical firmware deployment, not another simulation or research report."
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

## Cycle state: UNSPENT

The grant exists and is real. **No device write has been performed under it.**

Three prerequisites are outstanding, two of them named by the owner in the acceptance statement
itself:

1. **Off-machine stock backup.** Verified absent: a full hash sweep of `C:`, `D:` and `E:` found no
   copy of `f6e8eb5650…` outside this repository, and every in-repo mirror is on the same disk.
2. **Owner acknowledgement** of image-only restoration and the absence of a verified independent
   recovery path. Governance requires the destruction risk to be named before a device write; it has
   been named, but the owner has not yet stated acceptance of it.
3. **First live protocol exchange.** The live transport has never completed a round trip on
   hardware. Sending the first frame of its life as part of an erase is not a sequence this bench
   will run; a read-only `cmd 1` / `cmd 4` round trip through the bootloader must land first.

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
