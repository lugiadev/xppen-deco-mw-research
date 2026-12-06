---
id: XPD-RES-2026-12-06-ic904-bootloader
kind: research
title: "IC-904 bootloader reached: 28BD:FFF1, reports IC 902, framed"
scope: [firmware-acquisition, recovery, usb, hid]
lifecycle: active
reviewed: 2026-12-06
date: 2026-12-06
baseline: "none"
evidence:
  - "device: live XHW-01 state transitions on 2026-12-06"
  - "static: artifacts/manifests/XA-db6ccaeaae05-xppen-tools-windows.md"
  - "static: specs/questions/XQ-02-firmware-read-path.md"
---

# IC-904 bootloader reached

The runtime firmware `UG904_BPH0813B-A(AT32F415)1K` **does** have a reachable DFU path. It is not on
the interface the vendor tool uses. This dossier records the discovery, the exact trigger, and the
bootloader's self-reported identity.

## What happened

A bounded six-request probe (`HidD_GetIndexedString`, one control + one `0xC8` per interface, no
writes, no loops) produced this sequence:

| # | Interface | Index | Result |
| --- | --- | --- | --- |
| 1 | `UP=0x0001/U=0x0002` (`MI_00`, entry 0) | `0x04` | `OK` → `"UG904_BPH0813B-A(AT32F415)1K"` |
| 2 | `UP=0x0001/U=0x0002` (`MI_00`, entry 0) | `0xC8` | `FAIL`, `GetLastError=31` |
| 3 | `UP=0x000d` (`MI_01`) | `0x04` | `FAIL`, err `433` |
| 4 | `UP=0x000d` (`MI_01`) | `0xC8` | `FAIL`, err `433` |
| 5 | `UP=0xff0a` (`MI_02`) | `0x04` | `FAIL`, err `433` |
| 6 | `UP=0xff0a` (`MI_02`) | `0xC8` | `FAIL`, err `433` |

Requests 3–6 failed with `433` = `ERROR_NO_SUCH_DEVICE`, including their **controls**. A control
request that worked seconds earlier now reports the device absent. The device left the bus between
request 2 and request 3.

An immediate `info --runtime-pid 0936` then found no runtime device and reported:

```
[INFO] Bootloader: Boot Loader [28BD:FFF1], IC 902, framed
[INFO] Boot state: ready (status 0x01, state 0x00)
[INFO] HID: interface 1, usage FF00:0001, reports in=64 B / out=64 B
[INFO] Runtime VID:PID: BF28:3112
[INFO] Persistent boot state: 488249689 (unknown)
```

Minutes later, with no `exit-dfu` and no physical action, the tablet was back at `28BD:0936` with the
identical firmware string and all five interfaces.

## The trigger

**`GET_DESCRIPTOR(STRING, 0xC8)` on `MI_00`** — the first HID interface exposing usage page `0x0001`
(usage `0x0002`, the absolute-mouse collection, 8-byte input, no output report).

That is the same request the vendor tool sends, and the same request `XA-5a427546edab` recorded as
inert. The difference is the interface:

- On `MI_02` (`UP=0xff0a`, the vendor collection, `In=12 / Out=33`) `0xC8` is a **no-op**. The
  device stays enumerated; `runtimeDisappeared: false`.
- On `MI_00` (`UP=0x0001`) `0xC8` **reboots the device into its bootloader**.

`HidD_GetIndexedString` returns `false` / err `31` in both cases, because the device tears the
endpoint down mid-request. **Error 31 is therefore the signature of a successful transition, not of
a refusal** — which is exactly why the vendor tool whitelists it as success at `0x1400330e1`.

## Why the vendor tool failed

The tool's transition walked to a device entry and opened it. On this unit that entry is not
`MI_00`. Its `bootloader-detect` step then waited for a known PID and saw nothing, because the
transition had never fired — not because the bootloader was absent. No IC-904 support is required
for the transition; only the right interface.

## The bootloader identity

- **PID `28BD:FFF1`** — one of the four PIDs `xppen-tools` already knows
  (`0x1227`, `0xFFF1`, `0xFFF2`, `0xFFF3`), and it maps to the **`902 framed DFU`** transport profile.
- **Self-reported IC: `902`**, not `904`. The `904` in the version string is a *runtime firmware*
  revision; the resident bootloader is the generic IC-902 one.
- **Boot state `ready`** (`status 0x01`, `state 0x00`) — an idle, healthy bootloader waiting for
  framed commands, not a half-programmed or error state.
- **HID `FF00:0001`, `In=64 B / Out=64 B`** — a different usage page and larger reports than the
  runtime vendor collection, as expected for a separate bootloader personality.

## Why this matters

`xppen-tools` supports `dump`, `crc`, `read` and `map` for **901 / 902 / 903**. The bootloader on
this unit is **902**. The single obstacle that made a backup impossible — "no shipped tool can read
an IC-904 bootloader" — was based on the runtime firmware's version string, not on the bootloader's
identity. **The tool can very likely dump this unit once it is in DFU.**

That is a live hypothesis, not a result: nothing was dumped, and `dump` is explicitly outside
`XD-05`.

## Recovery observed

- The device returned to runtime **without** `exit-dfu` and **without** a physical replug.
- The cause is unmeasured: bootloader idle timeout, a watchdog, or handle-close on the last open
  interface are all consistent. This is *better* recovery evidence than `XD-05` assumed, and it
  should not be treated as a guaranteed property until it is reproduced deliberately.
- The earlier unresponsiveness incident (`XHW-01`) recovered on one physical replug and remains a
  separate, unrelated observation.

## Not established

- That `dump` succeeds against this bootloader, or what memory map it exposes.
- Whether the bootloader's flash image equals the runtime firmware (it must contain the runtime
  image if it is resident and boots it, but the read range is unmeasured).
- `AT32F415` flash size and read-out-protection state.
- Whether the transition survives a second attempt, and whether a dump must complete before the
  bootloader idle-exits.

## What this does not grant

Nothing. The `0xC8` transition is a `device-write` state change and `dump` is a read outside every
current grant. This dossier is evidence; `XD-06` is the request.
