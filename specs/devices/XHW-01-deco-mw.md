---
id: XHW-01
kind: device
title: "XP-Pen Deco MW — Model IT850B (0x28bd:0x0936, AT32F415 / updater IC 904, stock USBPcap characterized; PCB revision unverified)"
scope: [hardware]
lifecycle: characterized
reviewed: 2026-12-06
usb:
  vid: "0x28bd"
  pid: "0x0936"
  bcdDevice: "0x0000"
  manufacturer: "Hanvon Ugee"
  interfaces:
    - class: HID
      if: 0
      endpoint: "0x81 IN (8B, repDesc 177B, mouse/keyboard)"
      intervalMs: 1
    - class: HID
      if: 1
      endpoint: "0x82 IN (10B, repDesc 113B, UP=0x000D digitizer pen)"
      intervalMs: 1
    - class: HID
      if: 2
      endpoint: "0x83 IN (12B, repDesc 36B, UP=0xFF0A vendor)"
      intervalMs: 1
    - class: HID
      if: 2
      endpoint: "0x03 OUT (64B, UP=0xFF0A vendor)"
      intervalMs: 20
hwRevision: "unverified (owner product model: IT850B)"
mcu: "Artery AT32F415 (ARM Cortex-M4F, USB FS device) — from the device-reported firmware string; package, pinout and flash size unverified"
digitizer: "unknown"
fwKnown:
  - "UG904_BPH0813B-A(AT32F415)1K (20250725(230227)) — device-reported; updater IC 904 is outside xppen-tools' 901/902/903 support"
artifacts:
  - XA-376a67bc9faf
  - XA-0f845c07784c
  - XA-3e8862e5299b
  - XA-283746d694ee
  - XA-d7dc6a04dd01
  - XA-b9089ba167c4
  - XA-5a427546edab
  - XA-e9f12ebab458
  - XA-6b675b80e361
  - XA-f6e8eb565043
  - XA-599b6d487c13
constraint: "R11: preserve full physical digitizer scanning area (8.000 x 5.000 in / 203.2 x 127.0 mm, 16:10) with zero hardware/firmware scan reduction, crop, or downscale; 16:9 applies only to host-side osu!/OpenTabletDriver mapping"
evidence:
  - "static: artifacts/manifests/XA-376a67bc9faf-deco-mw-usb-hid-descriptors.md"
  - "owner: Product Model IT850B stated by owner on 2026-12-06"
  - "device: artifacts/manifests/XA-0f845c07784c-p1-a.md"
  - "device: artifacts/manifests/XA-3e8862e5299b-p1-b.md"
  - "device: artifacts/manifests/XA-283746d694ee-p1-c.md"
  - "device: artifacts/manifests/XA-d7dc6a04dd01-p1-d.md"
  - "device: artifacts/manifests/XA-b9089ba167c4-deco-mw-identity.md"
  - "device: artifacts/manifests/XA-5a427546edab-deco-mw-dfu-roundtrip.md"
  - "device: specs/results/2026-12-06-p1-stock-baseline/README.md"
---

# XHW-01 — XP-Pen Deco MW (`IT850B`, `0x28BD:0x0936`)

One record per physical machine. Provenance is kept strictly separate between owner-provided
identification, direct wire descriptor capture (`XA-376a67bc9faf`), live `XB-01` USBPcap baseline
captures (`XA-0f845c07784c`, `XA-3e8862e5299b`, `XA-283746d694ee`, `XA-d7dc6a04dd01`), official
XP-Pen product documentation, and OpenTabletDriver configuration/runtime inspection.

## Identity & Provenance Separation

- **Owner-provided identification (`owner:`):**
  - Product Model: **`IT850B`** (XP-Pen Deco MW).
- **Direct USB/HID wire observation (`FACT`, `XA-376a67bc9faf`):**
  - Strings: `iManufacturer="Hanvon Ugee"`, `iProduct="Deco MW"`, `iSerialNumber=3` (string redacted per R2).
  - IDs: `idVendor=0x28BD`, `idProduct=0x0936`, `bcdDevice=0x0000`.
  - **USB spec version vs negotiated bus speed:** Device descriptor declares `bcdUSB=0x0200` (USB 2.0 specification compliance), while host hub query (`USB_NODE_CONNECTION_INFORMATION_EX.Speed = 1`) shows the actual **negotiated USB bus speed is USB Full Speed (12 Mbps, 1 ms frames)** — not High Speed (`125 µs` microframes).
  - Configuration: `bMaxPacketSize0=64`, `bNumConfigurations=1`, bus-powered `70 mA`, `wTotalLength=91`, 3 HID interfaces.
- **Direct P1 Stock Wire Timing (`device:`, `XPD-RES-2026-12-06-p1-stock-baseline`):**
  - Steady USB Interrupt IN completion cadence on `MI_02` (`EP 0x83`, 12 B): **`210.81–210.91 Hz`** over P1 windows A and B (`~4.74 ms` mean period; `4 ms` ~43%, `5 ms` ~35%, `6 ms` ~20%). This is not a measured scan rate; mode-specific statistics and limitations are in the P1 dossier.
  - Whole-payload changes, not independent samples or necessarily position changes: `43.55 Hz` stationary, `205.48 Hz` steady sweep, `181.59 Hz` fast sweep and `137.64 Hz` step-and-hold. Window C had 72 timing gaps; their causes are unknown. Step entries showed no obvious convergence tail, which does not exclude smoothing or interpolation.
  - Observed coordinates `X=6016..33078, Y=1861..19950` in window C do not establish the full physical scan area or prove it uncropped.
- **Official XP-Pen specifications (`xp-pen.com`, external documentation — NOT `device-run` measured):**
  - Model `IT850B` (Deco MW; wired-only sibling `Deco M` is `IT850`): Work Area `8" x 5"` (`203.2 x 127.0 mm`), Resolution `5080 LPI`, Claimed Report Rate **`200 RPS (max)`** (5 ms nominal interval), Pressure `8192` levels, Tilt `±60°`, Stylus `X3 Elite`, Reading Height `10 mm`, 8 shortcut keys, Bluetooth 5.0 + included wireless receiver (`1000 mAh / 3.7 V`).
- **Unknown / NOT inferred from `IT850B`:**
  - Exact PCB revision (`hwRevision: unverified`; FCC records `2AKDT-IT1060B` and `2AKDT-IT1060B-C` show two certified hardware configurations in this family).
  - MCU part number (`unknown`), digitizer controller (`unknown`), bootloader type/PID, firmware version string, and firmware image bytes (`unknown`). Product model `IT850B` does **not** prove compatibility with any third-party tool (`NiceAesth/xppen-tools-builds`) or firmware dump.

## Interfaces (`XA-376a67bc9faf`, 91-byte config descriptor)

| Interface | Class (`Sub/Proto`) | Endpoint | `wMaxPacketSize` | `bInterval` (FS 1 ms grid) | HID Caps (`RepDescLen`) |
| --- | --- | --- | --- | --- | --- |
| `MI_00` (`if=0`) | `0x03` HID (`0x00/0x02`) | `0x81` IN (Interrupt) | 8 B | `1` → 1 ms (1000 Hz) | 177 B; 3 cols: Mouse abs (`32767x32767`, RID 9, In=8), Mouse rel (RID 1, In=8), Keyboard (RID 6, In=8) |
| `MI_01` (`if=1`) | `0x03` HID (`0x00/0x02`) | `0x82` IN (Interrupt) | 10 B | `1` → 1 ms (1000 Hz) | 113 B; `UP=0x000D/U=0x0002` Pen (RID 7, In=10): `X 0..22352` (`8.000 in`), `Y 0..13970` (`5.000 in`) = 2794 LPI, `P 0..8191`, `Tilt ±127` |
| `MI_02` (`if=2`) | `0x03` HID (`0x00/0x00`) | `0x83` IN (Interrupt) | 12 B | `1` → 1 ms (1000 Hz) | 36 B; `UP=0xFF0A/U=0x0001` Vendor (RID 2, In=12 [1+11 B], Out=33 [1+32 B]) |
| `MI_02` (`if=2`) | `0x03` HID (`0x00/0x00`) | `0x03` OUT (Interrupt) | 64 B | `20` → 20 ms | Same interface (`OUT` report length 33 B) |

## Reconciliation: `IT850B` vs Deco M / Deco MW Report Format & Host OTD Config

- **External OTD discrepancy:**
  - `OpenTabletDriver` (`0.6.x`) `Deco M.json` (`0x28BD:0x0936`) defines `InputReportLength: 12, OutputReportLength: 33, OutputInitReport: ["ArAE"]`.
  - `OpenTabletDriver` (`0.6.x`) `Deco MW.json` (PR `#4704`) defines `InputReportLength: 14, OutputReportLength: 33, OutputInitReport: ["ArAE"]`.
  - `OpenTabletDriver#4357` explicitly reports a Deco MW **`IT850B`** unit picked up as `Deco M` over USB cable (`12`-byte input reports) and failing `0.6.7`.
- **Direct reconciliation on this `IT850B` unit (`XA-376a67bc9faf` + P1 `USBPcap` + OTD inspection):**
  - Live wire descriptor (`XA-376a67bc9faf`) exposes `MI_02 In=12, Out=33`, live P1 `USBPcap` packets on `EP 0x83` are 12-byte `ReportID=2` reports at `5080 LPI`, and owner's `%LocalAppData%\OpenTabletDriver\settings.json` (`0.6.8.1`) binds `"Tablet": "XP-Pen Deco M"`.
- **Active OTD Host Mapping & Filter Observation (`settings.json`, read-only):**
  - `AbsoluteModeSettings.Display`: `1920.0 x 1080.0` (`16:9`), centered `(960.0, 540.0)`.
  - `AbsoluteModeSettings.Tablet`: `107.685 x 60.57281 mm` (`16:9` aspect, `LockAspectRatio: true`, `EnableClipping: true`), centered `(103.03615, 60.26008)`.
  - `Filters`: `HoverBridge.HoverBridgeResampler` enabled at `Frequency: 1000.0`, `hoverBridge: true`, `reverseSmoothing: 1.0`, `extraFrames: true`.
  - `OutputMode`: `VoiDPlugins.OutputMode.WinInkAbsoluteMode` (`Enable: true`).

## Constraints (R11)

- **Physical scan vs host mapping:** The manufacturer specifies an `8.000 x 5.000 in` physical working area. R11 prohibits reducing it; window C did not establish its full scan extent. Owner confirmed R11's `16:9` constraint applies to host-side osu!/OTD mapping (`107.685 x 60.57281 mm` mapped onto `1920x1080`).
- **Wireless path:** Dongle and Bluetooth paths were not enumerated and remain out of scope for timing work until fingerprinted separately.

## Known firmware

- **Version string (`device:` `XA-b9089ba167c4`):** `UG904_BPH0813B-A(AT32F415)1K (20250725(230227))`.
  Read through `xppen-tools info --runtime-pid 0936`, which issues no HID report, feature or output
  transfer. `bcdDevice` remains `0x0000`, so the version is only available from the vendor tool's
  runtime query, not from the standard USB device descriptor.
- **Updater IC:** `904`. `xppen-tools` maps the `UG9xx` prefix to its IC discriminator and ships
  support for `901`, `902` and `903` only; the string `904` does not occur anywhere in the
  executable. A dump from this unit is therefore outside that tool's supported set (`XQ-02`).
- **MCU:** Artery `AT32F415` (Cortex-M4F, USB full-speed device). Flash is **128 KiB at
  `0x08000000..0x0801FFFF`**, reported by the bootloader and confirmed by `map`/`read` refusing
  anything past `0x0801FFFF` without `--unsafe-memory`. Read-out protection state is **NOT MEASURED**.
- **Image acquired (`device:` `XA-e9f12ebab458` + `XA-f6e8eb565043`, `XD-06`/`XD-07`):** the full
  128 KiB flash, read twice through bootloader `28BD:FFF1` by independent DFU cycles.
  - `XA-e9f12ebab458` — sha256 `e9f12ebab458…2711cd`, lifecycle `verified`.
  - `XA-f6e8eb565043` — sha256 `f6e8eb565043…a4c850`, the confirming second read.
  - Boot region `0x000000..0x003800` and application region `0x003800..0x00B000`: **0 bytes differ**
    between the two reads. The only 128 differing bytes are in a settings block at
    `0x01C1DE..0x01C27F`, which the firmware rewrites at runtime.
  - The device's own range CRC returned `0x0000` on both cycles — **a non-functional verifier on this
    bootloader**, not a corruption signal. Region-wise comparison of two independent reads is the
    verifier that works here.
- **Image layout (`device:`):**
  - **Bootloader** `0x08000000..0x080037FF` (14 KiB), Artery USB-HID derived (`ArteryTek`,
    `Custom HID`). Build record `1.15.20251111181243`.
  - **Application** from `0x08003800`, entry `SP 0x200046C0` / `Reset 0x08003985`, carrying
    `Deco MW` (`0x9D30`), VID/PID `28BD:0936` (`0x9D40`) and `RTX V5.5.3` (`0xA804`, Keil RTX5).
  - **Settings** record near `0x01C000`, ~162 bytes, mutates at runtime.
  - Version string `UG904_BPH0813B-A(AT32F415)1K` is **not stored contiguously**: the application
    builds USB string descriptors from inline immediates (at `0x8AF0` the serial `0000000000`
    interleaves with the GET_DESCRIPTOR setup packets `80 06 03 01` / `80 06 02`).
- **Exit path:** `exit-dfu --pid FFF1` returned `[ERROR] Bootloader runtime identity is invalid`
  (exit 1) on both cycles it was attempted. **`exit-dfu` has never succeeded on this unit.** The
  bootloader self-exited unaided three times out of three, 8–10 minutes after entry, with the runtime
  firmware string unchanged each time. Physical replug is the only *proven* recovery. **Never plan a
  flash write that depends on `exit-dfu`.**
- **Firmware preserved:** no erase, program, write, finalize, update, flash or patch command has ever
  been issued to XHW-01.
- **DFU transition (`device:` `XA-5a427546edab`, `XD-05`):** one authorized round-trip with
  `xppen-tools dfu --runtime-pid 0936`. `runtimeDisappeared: false`, `devices: []`, `recognised:
  false`. The vendor tool's target interface does not carry the transition. **This is a tool
  targeting error, not a device limitation** — see the next row.
- **Bootloader reached (`device:`, `XPD-RES-2026-12-06-ic904-bootloader`):**
  `GET_DESCRIPTOR(STRING, 0xC8)` on **`MI_00`** (`UP=0x0001/U=0x0002`, entry 0 of the enumeration)
  reboots the device into its bootloader. On `MI_02` (`UP=0xff0a`) the same request is inert. The
  bootloader presents as:
  - **`28BD:FFF1`** — one of the four PIDs `xppen-tools` already knows; maps to its `902 framed DFU`
    transport profile.
  - **Self-reported IC `902`**, framed, boot state `ready` (`status 0x01`, `state 0x00`).
  - HID `usage FF00:0001`, `In=64 B / Out=64 B`.
  - `Runtime VID:PID: BF28:3112`, `Persistent boot state: 488249689` (recorded verbatim, not
    interpreted).
  - The `904` in the version string is a **runtime firmware revision**, not the bootloader's IC.
    `xppen-tools` implements `dump` for `901/902/903`, so an IC-902 bootloader is inside its
    supported set.
- **Self-recovery (`device:`):** the device returned to runtime **without** `exit-dfu` and **without**
  a physical replug, 8–10 minutes after entry, in three out of three cycles. Cause unmeasured
  (bootloader idle timeout, watchdog, or last-handle close are all consistent). Do not treat as a
  guaranteed property — it has never been reproduced deliberately.

## Observed incidents

### 2026-12-06 — runtime unresponsiveness during descriptor enumeration; recovered

- **Trigger:** a host-side loop issuing `HidD_GetIndexedString` on the vendor interface `MI_02` for
  consecutive indices. The owner stopped it by hand after roughly seven minutes.
- **Observed:** the tablet stopped responding to pen movement. It was **not** confirmed to be in any
  particular mode — no enumeration snapshot was taken during the window, so `DFU`, `suspended` and
  `hung firmware` are all consistent with the observation.
- **Recovery:** one physical USB disconnect/reconnect. Pen tracking resumed and
  `info --runtime-pid 0936` returned the unchanged firmware string.
- **Recorded as:** a temporary runtime unavailability with an observed manual recovery. This is
  *not* evidence of a working bootloader, and it is *not* evidence that every bootloader state is
  recoverable by replug — a bootloader that is resident in flash returns to runtime on power cycle,
  but a wedged or half-programmed device would not.
- **Consequence:** `HidD_GetIndexedString` against `MI_02` is treated as **unsafe to loop**. Any
  future control-transfer work on this interface is bounded to a handful of requests with an
  explicit stop rule.

### Post-incident & closure update (`2026-12-06` / `2026-12-09`)

The pre-incident notes above (`"Firmware preserved"`, `"8–10 minutes"`, `"range CRC returned 0x0000"`) record the P0 state prior to `XD-08` and `XD-09`. Subsequent events superseded those specifics:

- **Bootloader idle window & CRC (`CL-116`, `CL-119`):** Windows PnP transition pairs measured the idle bootloader window at **`~10.75 s`** (`~8m40s` occurred only while continuous `cmd 4` dump traffic held the loop busy). Whole-image `cmd 4` CRC `0x0000` was caused by 16-bit length truncation (`0x20000 -> 0`) in `LDRH.W` at `0x08002E1E`; 1–4 KiB spans verify accurately (`0x3268` stock head, `0xC084` blank).
- **RC incident and restoration (`643b543` -> `7dcaae3` -> `a03d448`):** An experimental Performance RC (`rc-e8443d821d31`) was flashed (`rc-install-journal.log`), faulted into `HardFault_handler` on USB `IRQ67` (`0x0800F634`), was permanently retired, and stock firmware (`XA-f6e8eb565043`) was restored cleanly from a `28BD:FFF1` DFU window (`XA-2ebae73ecb04`). The tablet remains on stock firmware with no hardware damage.
