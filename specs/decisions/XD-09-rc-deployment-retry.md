---
id: XD-09
kind: decision
title: "Second and final forward deployment of the Performance RC onto XHW-01, after the erase-reply correction"
scope: [firmware, device-write, recovery, deployment]
lifecycle: active
supersedes: [XD-08]
reviewed: 2026-12-09
decided: 2026-12-09
acceptance:
  by: owner
  date: 2026-12-09
  quote: "The owner confirms that the tablet is fully functional again after stock restoration."
  instrument: specs/decisions/instruments/accept-xd09-rc-deployment-retry.md
grants: []
evidence:
  - "device: artifacts/captures/restore-stock-journal.log"
  - "device: specs/results/2026-12-06-hwcampaign-control/contradiction-ledger.md (CL-119)"
  - "static: specs/results/2026-12-09-rc-mode-selectable/README.md"
---

# XD-09 — Deploy the Performance RC, once more, with the erase reply fixed

Supersedes `XD-08`, whose cycle was consumed: its erase ran, its program never landed, and the
device was restored to stock under it. A single-transaction grant that was spent is not revived.

## Scope

| | |
|---|---|
| Target | `artifacts/builds/rc-e8443d821d31.bin`, sha256 `e8443d821d314bda1a86e462dff63ec877f4db5c0c98e7a7baabdd39e72ee33c` |
| Device | XHW-01, `28BD:0936` → `28BD:FFF1` → `28BD:0936` |
| Operations | one bootloader entry, one erase with independent blank verification, program, span verification, finalize |
| Escape | stock restoration from the archived image at any point |

## The correction this decision depends on

**`cmd 2` does not reply.** CL-119 established that the erase completes and stays silent, so the
absence of a response is *ambiguous* — neither proof of success nor proof of failure. The
transaction therefore:

1. sends the erase once, records whatever comes back (possibly nothing);
2. reads the erase window back with `cmd 4` and requires every span to be blank;
3. proceeds only if blank is confirmed, and otherwise stops without re-sending the erase.

**The erase is never repeated.** A second send is not a retry, it is a second destructive operation
against a device whose state is unknown.

## Cycle state: SPENT — grant withdrawn (`grants: []`)

The single authorized transaction ran (`643b543`), the RC faulted on USB `IRQ67` and was retired
(`7dcaae3`), and stock firmware was restored after a DFU window (`a03d448`). Following the
`XD-05`/`XD-06`/`XD-07` precedent, `grants` is withdrawn to `[]` so no live `device-write` gate
remains open in the closed archive.

## Still not granted

- No third attempt. One forward transaction, this hash, this device.
- No erase without blank confirmation afterwards.
- No programming outside the stock image's own content extent, and never into the bootloader.
- No continuation after an ambiguous finalize.
- No hardware access, no BOOT0, no protection changes.

## What this does not grant

Nothing beyond one transaction. Detecting a fault is not authority to retry.
