# Louise Tablet Control (`apps/louise/`)

> **Status:** Complete offline/mock Windows mode-selection UI (**165 tests passing**), **never
> validated against a working Performance RC on physical hardware**.

## Why It Was Never Validated on Silicon

Louise targets vendor command `0xB9` (`02 B9 <mode>`, 33 bytes on `MI_02` per `CL-118`) implemented
in `rc-e8443d821d31.bin`. When `rc-e8443d821d31.bin` was flashed to `XHW-01` (`643b543`), the
firmware faulted on USB `IRQ67` (`0x0800F634`, `CL-120`), causing `MI_02` writes to time out with
Win32 error 121. The RC was permanently retired (`7dcaae3`) and the tablet was restored to stock
firmware (`a03d448`).

## What Is Worth Studying Here

- **Measurement-gated confirmation (`CONTRACT.md`):** `confirmed` in `AppState` can only be set by
  observed packet cadence in `measure.verdict()`, never by a successful HID write.
- **No silent success fallback:** an idle or unresponsive tablet stays `no-traffic` / `insufficient`
  rather than reporting green confirmation.
