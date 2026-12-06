---
id: XD-08
kind: decision
title: "One forward deployment of the Performance RC onto XHW-01, with stock restoration available"
scope: [firmware, device-write, recovery, deployment]
lifecycle: superseded
supersededBy: XD-09
reviewed: 2026-12-09
decided: 2026-12-09
acceptance:
  by: owner
  date: 2026-12-09
  quote: "I acknowledge restoration is image-only (settings are lost, the store cannot be read back), and that no independent recovery path exists — if the app dies, recovery needs BOOT0 behind the case, untested on this unit. Proceed."
  instrument: specs/decisions/instruments/accept-xd08-rc-deployment.md
grants: []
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

## Cycle state: SPENT and superseded by `XD-09`

The initial `cmd 2` erase ran (`3398897`), the tablet was restored to stock (`e4bb459`), and `grants`
was withdrawn (`grants: []`) as `XD-09` took over (`lifecycle: superseded`).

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
