---
id: XPD-RES-2026-12-09-incident-report
kind: research
title: "XP-Pen Deco MW incident report — RC fault, enumeration lost, BOOT0 recovery required"
scope: [firmware, recovery, incident]
lifecycle: active
reviewed: 2026-12-09
date: 2026-12-09
baseline: XA-f6e8eb565043
evidence:
  - "device: Windows Kernel-PnP Device Management events 1010/1011, 22:02-22:27 local"
  - "static: contradiction-ledger CL-120"
  - "static: scripts/verify/capstone_verify.py against rc-e8443d821d31.bin"
---

# XP-Pen Deco MW (IT850B) — Incident Report

**Device:** XP-Pen Deco MW, model IT850B
**USB identity (normal):** VID `0x28BD` / PID `0x0936`, manufacturer string "Hanvon Ugee"
**MCU:** Artery AT32F415 (Cortex-M4F), 128 KiB flash, 18 KiB system-memory ROM bootloader
**Firmware as shipped:** `UG904_BPH0813B-A(AT32F415)1K (20250725(230227))`
**Date of incident:** 2026-12-09
**Current state:** connected to USB, **fails enumeration**, does not appear as a HID device

---

## Summary

A third-party firmware patch was written to the device. The patch contains a fault that
dereferences a configuration word as a memory pointer inside the USB interrupt handler. The device
enumerated briefly, then stopped servicing USB and is now wedged. The stock firmware image is
preserved and verified, but **no software path remains to write it back**, because the device no
longer completes USB enumeration and therefore cannot accept a DFU transition request.

The device is recoverable **only through the AT32F415 system-memory (ROM) bootloader**, entered by
asserting the `BOOT0` pin during reset. That requires access to the PCB.

---

## Evidence

### Windows PnP event timeline (`Microsoft-Windows-Kernel-PnP/Device Management`)

| Time | Event | Meaning |
|---|---|---|
| 22:02–22:22 | `1010`, `USB\VID_28BD&PID_0936` / `PID_FFF1` | normal operation; device enumerates and is removed cleanly as it enters/leaves DFU |
| **22:22:49** | `1010`, `VID_28BD&PID_0936` | **last successful enumeration.** The device was running the patched firmware |
| **22:23:13** | `1011`, `USB\VID_0000&PID_0002` | **enumeration failure** after replug |
| **22:27:21** | `1011`, `USB\VID_0000&PID_0002` | enumeration failure on second replug |
| **22:27:54** | `1011`, `USB\VID_0000&PID_0002` | enumeration failure on third replug |

`VID_0000&PID_0002` is what Windows reports for a USB device that is electrically present but does
not answer `GET_DESCRIPTOR(DEVICE)`. The device is powered and the cable and port are functional —
the microcontroller is not completing enumeration.

### Current device tree

`Get-PnpDevice` shows every `VID_28BD` node as `Present = False`, `Problem = CM_PROB_PHANTOM`.
Nothing matching `28BD` is on the bus.

### LEDs

Both LEDs flash continuously. This is the firmware's fault indicator, not a USB state.

---

## Root cause

The patch replaced a 4-byte branch at `0x080050EA` with a jump to a replacement handler at
`0x0800F600`. That handler begins:

```
0800f62c  40f22860    movw r0, #0x628
0800f630  c2f20000    movt r0, #0x2000      ; r0 = 0x20000628  (USB state object)
0800f634  0068        ldr r0, [r0]          ; r0 = *(0x20000628)   <-- FAULT
0800f63a  c068        ldr r0, [r0, #0xc]
0800f63c  4069        ldr r0, [r0, #0x14]
```

The original firmware at `0x08006414` expects the object pointer to be **already in r0** and reads
`[r0 + 0x0C]` to obtain the USB OTG register base (`0x50000000`). The patch inserted an extra load
at `0x0800F634`, so `r0` becomes the *contents* of the first word of that object — a configuration
field, not a pointer — and is then dereferenced as an address.

At reset that word is zero, so the guard at `0x0800F636` (`cmp r0,#0 ; beq`) takes the safe path and
the device boots and enumerates. The firmware's own USB initialisation then writes a nonzero value
into that word. **On the next USB interrupt the handler dereferences it**, the bus faults, and
control lands in `HardFault_handler`, which is an unconditional branch to itself (`B .` at
`0x08000A2C`). There is no watchdog and no fault recovery.

The device has been in that loop since 22:22:49.

---

## Why software recovery is not possible

The supported DFU transition is triggered by `HidD_GetIndexedString(handle, 0xC8, …)` against the
`MI_00` HID collection. That is a USB control transfer issued by the host and serviced by the
firmware's USB interrupt path — the same interrupt path that now faults.

More fundamentally, **USB enumeration itself requires the interrupt handler to service `SETUP`
packets.** A device that cannot complete enumeration cannot receive any control transfer, including
the one that would request DFU mode. The three `VID_0000&PID_0002` events show enumeration failing
before any vendor request could be delivered.

There is therefore no window in which the transition could complete, and no software path to the
bootloader.

---

## Recovery options

### Option A — AT32F415 system-memory bootloader via `BOOT0` (recommended)

The AT32F415 has a factory ROM bootloader in 18 KiB of system memory that supports USART and USB DFU.
It runs from a fixed ROM address before any user flash is executed, so a corrupted application cannot
prevent it from starting. Entered by holding `BOOT0` high while `NRST` is released.

**Requires:** opening the case and accessing the `BOOT0`/`NRST` pins (or the programming header, if
one is exposed). This is a standard procedure for a competent electronics technician and does not
require replacing any component.

**Firmware to restore:** the verified stock image, available from the device owner. Its identity is:

```
SHA-256  f6e8eb5650433c5fb9589d985b1989c0181dbd65c37b0250d865e3aaaaf4c850
Size     131072 bytes (128 KiB)
Base     0x08000000
```

The image is a complete flash image: bootloader at `0x08000000`, application at `0x08003800`,
settings store at `0x0801C000`. It should be written to `0x08000000` in full.

### Option B — vendor RMA

XP-Pen support can restore the firmware or replace the unit. Mention that the device enumerates as
`VID_0000&PID_0002` (enumeration failure) with both LEDs flashing, and that the AT32F415 ROM
bootloader via `BOOT0` is the documented recovery route.

### Option C — SWD

The AT32F415 exposes SWD (`SWDIO`/`SWCLK`). If a header or test points are accessible, an ST-Link or
equivalent can write the image directly at `0x08000000`, with or without `BOOT0`. This does not
require the ROM bootloader and works even with a wedged MCU.

---

## What not to do

- Do not repeatedly replug the device. It will not recover; it will only produce more failed
  enumeration events.
- Do not attempt to flash it through the normal USB interface. It cannot accept a transfer.
- Do not power it from a source that might brown out during a future write.

---

## Asset preservation

The stock firmware image is intact and verified in two locations:

1. The owner's Google Drive archive (`artifacts.rar`)
2. The working machine, verified by hash on every session:
   `artifacts/blobs/deco-mw/ic902-main-f6e8eb565043.bin`

Independent verification of the archive returns zero findings. Both copies hash to
`f6e8eb5650433c5fb9589d985b1989c0181dbd65c37b0250d865e3aaaaf4c850`.

---

## Honest note for the technician

The fault was introduced by a patch written by this project, not by a hardware defect, not by the
vendor, and not by the owner. The device was fully functional immediately before the write and every
byte of the write was verified against the intended image before the finalize command was issued.
The image was written correctly; **the image itself was wrong**, and the verification could not
detect that because it compared the device against the same faulty design.

The device has no hardware damage. Restoring a correct image — the stock image, or any working
firmware — will return it to full function.

## What this does not grant

Nothing. This report authorises no device operation. No further write of any kind is authorised
against this device by software; recovery requires physical access under the guidance of a qualified
technician or the vendor.

---

# ADDENDUM — a non-invasive recovery path does exist

The earlier conclusion ("open the case or RMA") was wrong. An independent read-only audit of the
binary found a reset-time path into the intact resident bootloader that needs no screwdriver.

## The decisive code

```
08002a2a  mov  r0, sb            ; sb = GPIOA
08002a2c  movs r1, #0xf          ; pin 15
08002a2e  bl   sub_80024C0       ; returns 1 if the pin reads high, 0 if low
08002a32  cbz  r0, 0x08002a44    ; <-- low  => take the branch
08002a34  ...                    ; high => fall through
08002a3c  bl   sub_8002710       ;     the boot gate, then jump to the application
08002a44  movs r5, #1            ; low  => R5 = 1, bypass the application
```

`sub_80024C0` masks `1 << 15` and reads the GPIO input register.

| PA15 at reset | Result |
|---|---|
| **high** | application boots (the current, broken state) |
| **low** | **resident bootloader stays up and serves commands** |

## Why the settings store being erased helps

`sub_800290C(1)` looks for a boot-state record. The store was erased by our transaction — verified
blank, `cmd 4` = `0xC084` at `0x0801C000` — so no record is found, `0x080029DC` branches to the path
that zeroes the RAM state, and **the PA15 test is what decides**. With a valid record present the
store would have decided instead.

## Why PA15 is reachable from outside

Row 10 of the firmware's GPIO table at `0x0800A64C` is `GPIOA` pin `15`. The application's key
scanner at `0x080095B0` treats **low as active** for that row, and its callbacks at `0x0800A48C` and
`0x0800A49C` set and clear button bit `0x80` — the eighth logical shortcut button.

**A hardware shortcut key is wired to PA15.** Holding it while the tablet powers on drives that pin
low through the reset, which is exactly the condition the table requires.

## Proposed action (for the owner's approval, not executed)

1. **Unplug the tablet.**
2. **Press and hold an express key** — start with the eighth; if that fails, try each of the eight.
3. **Plug the USB cable back in while the key is still held**, keep holding for about three seconds.
4. Release.

Expected result: the device enumerates as **`28BD:FFF1`** and answers a bootloader command. Nothing
else changes — if the pin is not the one the key drives, the tablet boots the application and the
state is no worse than now.

**Risk: none identified.** These are ordinary input keys. Holding one at power-on either enters the
button matrix or lands in the bootloader branch. No write occurs until a bootloader command is sent,
and none will be sent without a separate decision.

## What would confirm it before committing

- Enumerating as `28BD:FFF1` rather than `28BD:0936`.
- A reply to `cmd 1` (`info`). This separates the DFU branch from the other branch that can expose
  `FFF1` with its command processor disabled.
- Only then: erase (verified blank by read-back) and write the stock image.

## Verdicts from the audit

| Candidate | Verdict |
|---|---|
| **PA15 + reset → resident DFU** | **unverified on this unit — the viable path** |
| SRAM retention / first-SOF race | **impossible** — the scatter table zero-fills `0x20000488..0x200046BF`, including `0x20000628`, on every application start |
| Cached phantom HID handle | impossible — needs a live collection |
| Option bytes corrupted by our erase | impossible — `0x1FFFF800` is separate from main flash |
| `xppen-tools.exe` recovery mode | impossible — no such command; needs a live interface anyway |
| Published XP-Pen recovery | unverified — none found for this model |
| Disabling `wespelam` | impossible — it is Microsoft's ELAM driver, not a tablet filter |

## ADDENDUM 2 — the eight-key test tells us about prerequisites, not the path

Owner held all eight express keys during reconnect. No `28BD:FFF1`.

### What the binary says about the pin

`sub_80024C0(GPIOA, 0xF)` → `sub_8000A08` is:

```
08000a08  ldr r0, [r0, #8]   ; GPIOx_IDR, read directly
08000a0a  ands r0, r1        ; r1 = 1 << 15
08000a0c  it ne
08000a0e  movne r0, #1
08000a10  bx lr
```

**The bootloader reads the input data register directly. There is no matrix scan and no column
drive.** For PA15 to read low, something must pull it low electrically at that instant. A key on a
scanned matrix cannot do that, because the scan lives in the application. The bootloader does
reference GPIOA and the CRM/APB2 clock enable within its own region, so it does configure the port —
but "configured" is not "actively driven low by a key".

### The prerequisite that was almost certainly not met

**Deco MW is battery-powered. Unplugging USB may never have reset the AT32F415.** If the MCU kept
running from battery, then:

- every replug we asked for exercised the USB hub, not the MCU;
- the key-hold happened while the MCU was in its fault loop, long past the boot decision;
- the PnP `1010`/`1011` events record hub state, not MCU state, and were the wrong evidence.

The boot decision at `0x08002A32` runs **once per MCU reset**. If no reset occurred, PA15 was never
sampled, and the eight-key test tested nothing.

### The materially different test

Not "reconnect USB". **A genuine power-cycle of the MCU:**

1. Power the tablet **off** completely with its physical power button (hold until the LEDs stop).
2. Wait several seconds with it still unplugged.
3. Press and hold an express key.
4. **Power on / plug in while holding**, keep holding ~3 s.

Only this re-runs `0x08002A32` with a key held. If the pin is wired direct-to-ground through an
express key, this is the one sequence that can work.

If it still does not, the PA15 route is **electrically dead on this board revision** — the key is
not on that pin — and the remaining routes are the Artery ROM bootloader via `BOOT0`, SWD, or the
vendor.

## ADDENDUM 3 — no alternate entry, and the reset routine is unreachable

Verified against both binaries:

```
stock 080050ea  00f0dbb8   b.w  0x080052a4     ; IRQ67 body -> stock dispatcher
RC    080050ea  0af089ba   b.w  0x0800f600     ; IRQ67 body -> sof_tick
```

The RC changed the **branch target of the IRQ67 vector body**, nothing else. There is no earlier entry
point: every OTG global interrupt — reset, enumeration done, endpoint zero, SOF, RX, suspend — reaches
`sof_tick` first and the stock dispatcher second. That is why the fault can fire before
`SET_CONFIGURATION`, and it also means there is no interrupt path that bypasses the bad load.

The CPU reset routine at `0x0800654C` writes `SCB->AIRCR` (`0xE000ED0C`) with the VECTKEY pattern —
an ordinary software system reset:

```
0800654c  ldr  r0, [pc, #0x18]     ; &SCB->AIRCR
0800654e  dsb  sy
08006552  ldr  r2, [pc, #0x18]
08006554  ldr  r1, [r0]
08006556  and  r1, r1, #0x700
0800655a  orrs r1, r2
0800655c  str  r1, [r0]            ; request system reset
```

It is reachable only by code that is running. With the core wedged in the fault loop, nothing can call
it, and **no host action can assert `NRST`** — the USB peripheral reset arm at `0x08005594` reinitialises
endpoints and returns; it never reaches this routine.

**Conclusion for host-side reset: impossible.** A genuine MCU reset is required, and it must come from
power removal (`BOOT0`/`NRST` access) or from the battery rail actually dropping.

## ADDENDUM 4 — exhaustive search: no software path survives

Every candidate was tested against one filter: **does it survive USB enumeration failure?** All fail.

| # | Candidate | Survives enum failure? | Verdict |
|---|---|---|---|
| 1 | Bluetooth radio (separate RF SoC, `USART3` → `0x08009BC4`) | as a **transport**, yes | **unverified** — no route from the dispatcher to DFU or CPU reset; the UART ISR cannot preempt HardFault |
| 2 | USB dongle / `PairingTool-1.1.2` | receiver enumerates independently | **unverified** — no evidence of a second step reaching AT32 flash |
| 3 | XPPen service updater (`UgeeBootLoader.exe`, Artist 22 Pro) | **no** | **impossible** — requires `PID_091D` present; no branch handles `VID_0000&PID_0002` as a flash target |
| 4 | External button combo | — | **impossible** — no documented hard reset in EN/CN/JP manuals; power path runs through the application |
| 5 | USB wakeup vector `IRQ42 → 0x080050F4` | exists, bypasses the patched IRQ67 | **impossible** — acks EXINT line 18 and returns; no reset, no loader |
| 6 | Hidden command / second loader entry / watchdog | — | **none found** — one call site at `0x08002A80`; no firmware-armed watchdog; hardware WDT ruled out because the device never resets |

### The one genuinely new hardware fact

**`IRQ42` → `0x080050F4` is a separate OTG wakeup vector that the RC never patched.** It is a real
entry point that bypasses the bad load — and it does nothing useful: it writes the EXINT line-18
pending bit to acknowledge the wakeup and returns. No CPU reset, no loader entry.

The application's NMI handler at `0x080046EE` also returns immediately. **Neither can preempt an
active HardFault.**

### Why the radio cannot save it

The regulatory exhibits confirm a separate RF SoC in the Deco LW/MW family with IT850B in the
shared-circuit declaration. The AT32 routes USART3 receive traffic through `0x080098A6` to a
dispatcher at `0x08009BC4`. That dispatcher has identification, radio-state and message cases —
**no route to resident DFU or to `0x0800654C`.**

For the radio to recover the device it would have to control the AT32's **reset, power or boot
hardware**. Nothing in the public exhibits establishes that wiring, and no radio command is known
that would use it.

### Why no watchdog saved it

Artery supports a hardware-started watchdog configured in user system data, which a 128 KiB main-flash
dump cannot show. **The observed behaviour rules it out anyway:** the device has not reset once since
the crash. If a watchdog were armed, it would have.

## Final position

**No non-invasive software recovery path exists.**

Remaining routes, all requiring board access or the vendor:

1. **Technician reset + PA15 DFU** — a confirmed hardware reset (`NRST`) with an express key held
   exercises the resident branch at `0x08002A32`, which is application-independent and needs no
   screwdriver *if* the key is wired direct to the pin. This is the cheapest technician action.
2. **Artery system-memory ISP via `BOOT0`** — independent of the resident loader entirely.
3. **SWD** — independent of USB enumeration; subject to debug protection.
4. **Vendor service or replacement.**

The stock image is preserved, hash-verified, and in the owner's hands. Whoever opens the device needs
exactly one thing from this project: `ic902-main-f6e8eb565043.bin`, 131072 bytes, written at
`0x08000000`.

## RESOLVED — stock restored from a DFU window

The owner caught `28BD:FFF1` at 23:45:38 and the device held long enough to complete a restore.

```
cmd 1 info          OK
erase               sent once (silent, by design)
blank verified      true  — every 1 KiB span of 0x08003800..0x0800AB07
program             39 frames over 0x08003808..0x0800AB07
body verified       every 4 KiB span matched the archived stock image
arm                 reset vector at +4, SP at 0x08003800 last
head verified       true
finalize            sent
-> 28BD:0936 re-enumerated with all five collections
```

Current bus state: `1:2 in=8 | 1:2 in=8 | d:2 in=10 | ff0a:1 in=12 | 1:6 in=8` — the full stock
interface set including the 12-byte pen collection. `28BD:FFF1` is gone.

**How the window opened:** the device finally took a genuine power-on reset — the DFU branch at
`0x08002A32` was reached with the store blank, so it did not depend on an express key being held.
Once in the resident loader it stayed responsive because every command kept it busy.

**What this confirms:** the resident bootloader was intact throughout, exactly as the last verified
flash read said. The defect was confined to the application region. No hardware damage occurred at
any point.

**Lesson for the record:** the recovery worked on the first attempt once the device was actually in
the loader. Every earlier failure was a reset problem, not a recovery-tooling problem.
