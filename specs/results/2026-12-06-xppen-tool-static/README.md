---
id: XPD-RES-2026-12-06-xppen-tool-static
kind: research
title: "Static inspection of xppen-tools Windows release"
scope: [firmware-acquisition, static-analysis]
lifecycle: active
reviewed: 2026-12-06
date: 2026-12-06
baseline: "none"
evidence:
  - "static: artifacts/manifests/XA-db6ccaeaae05-xppen-tools-windows.md"
---

# Static inspection of xppen-tools Windows release

## Summary

**FACT:** The GitHub release archive XA-db6ccaeaae05 matched the publisher's release API
SHA-256 and contains one executable. The extracted executable has SHA-256
`dd00dca61538ec6e0742210bd04a202906d37b77613a85c05e066dcc7b35fac7` and is unsigned.
It was not executed. The archive's source code, build provenance and IT850B compatibility
are unverified. Strings below are static observations, not proof of control flow or behavior.

## Executable string observations

GNU `strings -a -t x` on the extracted executable produced these byte file offsets:

| Offset | String observation |
| --- | --- |
| 0x44f30 | `info` is described as showing read-only device information. |
| 0x46180 | A `serial=` output label is present. |
| 0x44d90 | `read` is described as recovering bytes through READ_CRC. |
| 0x45528 | `--double-read` is described as querying every dumped byte twice. |
| 0x46eb8 | `dump` claims support for updater IC 901, 902 and 903. |
| 0x46ad0 | DFU entry has a stated `SET_CONFIGURATION(0)` fallback. |
| 0x48768 | A device range CRC message is present, followed by a dump verification failure message. |
| 0x47d50 | FFF3 is described as supporting info, erase, program and update commands. |

**INFERENCE:** These strings justify deeper offline control-flow analysis; they do not establish
that `info` avoids all state transitions or serial reads, that READ_CRC is permitted for this
device, that the dump covers all recoverable regions, or that any action is safe on XHW-01.
The owner prohibits bypassing read protection; no CRC inversion was attempted against hardware.

**FACT:** GNU `objdump -p` lists imports `HidD_GetSerialNumberString` and
`HidD_GetIndexedString`. In `objdump -d -M intel`, virtual address `0x140032538` calls the
serial API import thunk, while `0x1400330b7` loads index `0xc8` and `0x1400330bf` calls the
indexed-string API import thunk. Reachability of these calls from `info` was not established.
The independently documented related-device code identifies index `0xc8` as a DFU transition;
that does not prove the same effect on IT850B. A CRC-based data reconstruction could defeat a
read restriction in some circumstances, but the restriction and authorization semantics here
are not established. Do not execute it under the owner's prohibition on protection bypass.

**FACT:** PE unwind entries bound the serial-reading function at `0x140031cd0–0x140032911`.
Function `0x140032b50` calls it at `0x140032b91` and subsequently calls the indexed-string
wrapper with indices 4, 5 and 100 (`0x64`) at `0x140032c9b`, `0x140032cae` and `0x140032cc1`.
The separate function at `0x140032e80` calls the same serial-reading function at
`0x140032ec7`, then sends indexed-string index `0xc8` at `0x1400330bf`. The `info` command's
dispatch to these functions is not proven. No IT850B-specific runtime support was proven by
these static call sites. Addresses are virtual addresses for the executable digest above.

**FACT:** Further offline Rizin cross-references connect the runtime information-display path:
`0x140014440` calls `0x1400335f0` at `0x140014451`; that function calls the enumerator
`0x140031cd0` at `0x140033608`, which contains the serial API call. If selection succeeds,
`0x14001446e` calls `0x1400121e0` with `dl = 1`. That function calls `0x140012270`, which
references the runtime-device and identity labels, and conditionally calls `0x140032b50` at
`0x140012216` before calling `0x140011cb0`, which references the firmware label. The latter
device-query function calls the serial-reading enumerator and indexed-string wrapper with indices
4, 5 and 100 as described above. These static calls establish a possible path, not execution on
this tablet. The CLI mapping is traced below.
The serial-reading enumerator is called before the firmware-query path, so suppressing console
output alone would not ensure compliance with the restriction on reading an identifying serial.

**FACT:** Offline tracing resolved the `info` command's dispatch. The table entry at
`0x140044998` points to the `info` string at `0x140044d1c`, records length 4 and assigns
command value 4. The parser at `0x140003f4d–0x140003fa1` compares the argument with table
entries and stores the matched value. Main calls that parser at `0x140001685` and passes its
result to the dispatcher at `0x14000168e`. The dispatcher jump table at `0x14001da70` maps
value 4 to `0x14001d967`, which calls `0x140014440` at `0x14001d96a`. As traced above, that
path invokes the serial-reading enumerator before its conditional runtime identification query.
This is static reachability; it does not establish successful execution or device compatibility.

**NOT MEASURED:** Runtime PID 28BD:0936 compatibility, actual device behavior, complete backup
coverage and restoration. REA was not connected; no REA Evidence IDs exist. IDA execution was not
verified following a prior antivirus rejection. The local inspection used ZIP inventory, SHA-256,
Authenticode status, GNU tools and Rizin.

**FACT:** The runtime enumerator compares VID `28BD` at `0x140031fd2–0x140031fdb` and
calls a helper at `0x140031fe1–0x140031fec` that checks the PID against four table entries:
`1227`, `FFF1`, `FFF2` and `FFF3`. Matches are excluded as bootloaders; an optional selected-PID
comparison follows at `0x140031ff6–0x140032002`. PID `0936` is not an explicit supported-device
entry: it passes that exclusion condition if other conditions hold. The serial-reading API call
at `0x140032538` remains reachable after the filter. This establishes no IT850B support.

**FACT:** The routine at `0x140024d00` reports a local CRC16/XMODEM, and on a conditional path
reports a device-range CRC. At `0x1400251a8` it compares 16-bit values and has a verification
failure message on mismatch. This is a static checksum-comparison path; it does not demonstrate
full flash coverage, an independent read, protection status or recovery for XHW-01. The tool's
strings describe byte recovery using READ_CRC, but the relationship to any device protection is
unknown. No such operation was attempted.

**FACT:** Static strings in the same hashed executable describe backup bundles for three IC
families. IC-901 labels include full program flash, bootloader vectors, boot flash and application;
IC-902 labels include full code flash, resident bootloader and application; IC-903 labels include
full APROM, bootloader, application and boot state page. File-name strings at offsets
`0x48118–0x48228` enumerate those families' named outputs. The `--bootloader-only` help text at
`0x454e0` names IC-901/903. These are tool-authored labels, not independently verified boundaries,
evidence that calibration is captured, or proof of complete or restorable device coverage. None
establishes that XHW-01 uses one of these ICs. The `read` help text describes CRC-based recovery;
this string inspection does not rule out other paths. No device interaction occurred.

**FACT:** In offline Rizin disassembly, function `0x140024b20` calls `0x140038a50`, compares
two returned bytes with prior bytes at `0x140024b3f–0x140024b54`, and throws an exception with
the message `Boot status/state changed during read-only dump` at `0x140024cd6` if either differs.
Functions `0x14001e860` and `0x14001f910` call this guard at four static call sites. This is a
limited comparison of two values, not proof that every device state is unchanged, that the image
is complete, or that recovery is possible. Its applicability to XHW-01 is unverified.

## What this does not grant

This result grants no device access, bootloader entry, write, protection bypass or release.
