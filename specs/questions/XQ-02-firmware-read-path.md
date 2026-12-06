---
id: XQ-02
kind: question
title: "Is there a complete, non-vendor firmware read path for this device, and does it require a device write?"
scope: [firmware-acquisition, recovery]
lifecycle: answered
reviewed: 2026-12-06
blocks: [XH-01]
answeredBy: XPD-RES-2026-12-06-ic904-bootloader
devices: [XHW-01]
evidence:
  - "static: specs/references/externalLessons.md"
  - "static: specs/results/2026-12-06-p0-hardware-fingerprint/README.md"
  - "static: artifacts/manifests/XA-db6ccaeaae05-xppen-tools-windows.md"
  - "device: artifacts/manifests/XA-b9089ba167c4-deco-mw-identity.md"
  - "device: artifacts/manifests/XA-5a427546edab-deco-mw-dfu-roundtrip.md"
  - "device: specs/results/2026-12-06-ic904-bootloader-identification/README.md"
  - "device: specs/results/2026-12-06-first-flash-read/README.md"
  - "device: specs/results/2026-12-06-application-located-and-verified/README.md"
  - "device: artifacts/manifests/XA-f6e8eb565043-deco-mw-main-flash-second.md"
---

# XQ-02 — Is there a firmware read path

## Question

Can the full firmware image be read back from this device without vendor software, and does that
read require entering a bootloader (which is itself a device write action on the device state)?

## Why it blocks

Without a read path there is no backup, and without a backup there is no recovery path, and without
a recovery path `XD-02` refuses every write. This question decides whether the project can ever
leave the offline layer.

## Narrowing from P0 (2026-12-06)

- **`NiceAesth/xppen-dumps` (`XL-04`):** Verified no `Deco MW` or `Deco M` stock dump is published in `stock/` (12 other XP-Pen models only).
- **`NiceAesth/xppen-tools-builds` (`XL-03`):** Supports `info`, `dfu`, `dump backup`, and `update` for Ugee `901/902/903` and GD32 bootloaders (`28BD:{1227, FFF1, FFF2, FFF3}`). Running `dfu` writes a state-changing command to enter bootloader (`FFF3` documents no `exit-dfu`). Applicability to `0x28BD:0x0936` (`IT850B`) is **unverified** and blocked by `XD-02` (`device-write`).

## How the remainder gets answered

- Determine MCU/bootloader family (`XQ-01`) or capture vendor updater traffic/strings offline (`artifact-intake` grant required before downloading vendor binaries).
- Owner-granted `device-write` probe only after recovery risk is documented.

## Answer

**Yes — a read path exists, it is the device's own bootloader, and it does require a device write.**
It has been exercised once. What came back is **not** the application. Settled by
`XPD-RES-2026-12-06-ic904-bootloader` and `XPD-RES-2026-12-06-first-flash-read`.

- **The path.** `GET_DESCRIPTOR(STRING, 0xC8)` on `MI_00` (`UP=0x0001/U=0x0002`) reboots the device
  into a bootloader that presents as **`28BD:FFF1`** and self-reports **IC 902, framed**. The same
  request on `MI_02` (`UP=0xff0a`) is inert — which is why `XD-05` failed: the vendor tool aims at
  the wrong interface, not at an absent mechanism.
- **The write.** The transition is a device state change, so `XD-02` gates it. It is the only write
  in the sequence; the read itself is blind flash recovery.
- **Exercised (`XD-06`, `XA-e9f12ebab458`):** 131072 bytes read from `0x08000000` at ~250 B/s, ~43 KiB
  of code plus a settings record, rest `0xFF`. **Verification failed** (`Device range CRC: 0x0000`),
  so the artifact is `unverified`.
- **It is the bootloader, not the application.** No `UG904`, `BPH0813B`, `AT32F415`, `Hanvon Ugee` or
  `Deco MW` string occurs anywhere in the image. Embedded strings are `ArteryTek`, `Custom HID`,
  `HID Config`, `HID Interface`; the version record reads `1.15.20251111181243`.
- **The application is still missing.** A 128 KiB flash cannot hold a 44 KiB bootloader, a settings
  block and the running application inside a window measured as all `0xFF`. Either the part is a
  256 KB `AT32F415`, or the IC-902 profile's map does not match this IC-904-derived bootloader.
  `XD-07` proposes the read-only test that settles it.

### Evidence grading, corrected

| Claim | Grade |
| --- | --- |
| `UG904` runtime firmware cannot be dumped by `xppen-tools` **as a runtime device** | `static:` + `device:` evidence |
| `0xC8` on `MI_02` does not transition the device | `device:` — `runtimeDisappeared: false` |
| `0xC8` on `MI_00` transitions the device | `device:` — reproduced twice |
| The bootloader is IC 902 and known to the tool | `device:` — tool self-report, plus `FFF1` in its own PID set |
| A full 128 KiB region is readable | `device:` — 131072/131072 bytes in `XA-e9f12ebab458` |
| Those bytes are byte-correct | **`unverified`** — range CRC returned zero |
| That region contains the running application | **refuted** — `UG904` absent |
| `exit-dfu` works on this unit | **refuted so far** — refuses with "runtime identity is invalid" on every attempt |
| No public firmware exists | `owner:` — search exhausted, not proof of universal absence |
| Whole-range CRC verifies a read | **refuted** — `0x0000` on two consecutive cycles |
| A 256 KiB part is hiding the application | **refuted** — `map`/`read` refuse past `0x0801FFFF` |

### Withdrawn

- ~~"`ERROR_GEN_FAILURE (31)` is a wire-level STALL."~~ It is the return the HID driver gives while
  the device tears the endpoint down. The vendor tool whitelists it as **success** (`bt 0x80000045`
  at `0x1400330e1`, bit 31 set). It is the signature of a working transition.
- ~~"No complete, non-vendor read path exists."~~ A path exists and has been used.
- ~~"The IC-904 runtime firmware does not implement a DFU transition."~~ It does; the tool aimed at
  `MI_02` instead of `MI_00`.

### Still NOT MEASURED

Read-out protection state; the composition of the settings block at `0x01C000..`; whether the 128
settings bytes are user config, counters or calibration.

### Answered since

- **Where `UG904_BPH0813B-A(AT32F415)1K` lives** — at `0x08003800`. The bootloader reports
  `Application region: 0x08003800..0x0801FFFF` with entry `SP 0x200046C0 / Reset 0x08003985`, and the
  image carries exactly that vector table at offset `0x3800`, plus `Deco MW`, VID/PID `28BD:0936` and
  `RTX V5.5.3`. The earlier "the image is only the bootloader" reading was **wrong** and came from
  inferring absence from a string search.
- **`AT32F415` flash capacity as built** — 128 KiB. `map 0x08000000 0x40000 0x1000` returns
  "Memory range is outside the known mapped regions", and `read 0x08020000 0x20000` returns nothing.
- **Byte-level correctness of the code** — verified. Two independent DFU cycles produced images that
  differ by **0 bytes** across the boot region (`0x000000..0x003800`) and the application region
  (`0x003800..0x00B000`). All 128 differing bytes sit in the settings block `0x01C1DE..0x01C27F`.

**Consequence:** the read path is complete and the image is verified. The blocker this question was
opened against is closed. Nothing here authorizes a write.

- `FACT (device:, XA-b9089ba167c4):` the device reports firmware `UG904_BPH0813B-A(AT32F415)1K`.
  The vendor tool documents its IC discriminator as the `UG9xx` prefix of exactly this string
  (`xCuri0/ic901_firmware_tool` README: "It should contain `UG901` or `IC901`"). This unit is
  **IC 904**.
- `FACT (static:, XA-db6ccaeaae05):` the executable contains no `904` byte sequence anywhere, and
  its IC dispatch chain is `sub ecx, 0x385` / `0x386` / `cmp ecx, 1` — i.e. IC `901`, `902`, `903`
  only. The transport table at VA `0x14004bc90..0x14004bcc0` names exactly four profiles
  (`901 framed DFU`, `902 framed DFU`, `903 framed DFU`, `999 528xx DFU`) keyed by bootloader PID
  `0x1227`, `0xFFF1`, `0xFFF2`, `0xFFF3`. The `dump` guard string is explicit:
  "dump supports updater IC 901, 902, and 903. Connected IC is ".
- `FACT (static:):` the runtime device is nevertheless **accepted** by the tool's filter — the
  enumerator compares VID `28BD` and excludes only the four bootloader PIDs, so `0936` passes. The
  tool talks to this tablet; it simply refuses to dump an unknown IC.

**Consequence:** the blocker that opened this question is **closed**. The blocker was scope, not
mechanism and not authority: `XD-06` read a region the application was not in, and its verification
failed. `XD-07` mapped the space (`map` refused past 128 KiB), established the application base from
the bootloader's own report, and obtained a second independent read whose boot and application bytes
agree with the first exactly. See `XPD-RES-2026-12-06-application-located-and-verified`.
