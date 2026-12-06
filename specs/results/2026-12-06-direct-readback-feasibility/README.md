---
id: XPD-RES-2026-12-06-direct-readback-feasibility
kind: research
title: "IT850B direct firmware readback feasibility"
scope: [firmware-acquisition, documentation]
lifecycle: active
reviewed: 2026-12-06
date: 2026-12-06
baseline: "none"
evidence:
  - "static: specs/devices/XHW-01-deco-mw.md"
---

# IT850B direct firmware readback feasibility

## Verdict

**INFERENCE:** Direct readback is a credible avenue, but a verified, recoverable backup for
XHW-01 is not yet established. The documented generic tool path cannot establish this device's
bootloader compatibility, memory coverage, or safe return from DFU. Missing vendor downloads do
not establish that direct acquisition is impossible. The observed runtime identity is IT850B,
USB `28BD:0936`; it does not identify its MCU or bootloader.

## Evidence and operation boundaries

- **FACT:** [NiceAesth xppen-tools README](https://github.com/NiceAesth/xppen-tools-builds#common-commands)
  documents `info`, `dfu`, `dump backup`, and `exit-dfu`. It describes the dump as verified,
  but does not define verification coverage, whether bootloader/calibration is included, or restore
  success. It recommends inspecting silicon for Ugee 901/902/903 or GD32 as an additional safety
  check; this is not evidence that IT850B contains one.
- **FACT:** The independently published [IC901 tool instructions](https://github.com/xCuri0/ic901_firmware_tool#checking-if-tablet-is-supported)
  show `xppen-tools info` reporting a **runtime** device and firmware string containing UG901 on
  a G430S_B example, before the documented DFU step. This provides a possible identification
  mechanism, not evidence it works on IT850B. The example also outputs a serial field: the agent
  must not read or retain an identifying serial. Without source or binary inspection, command
  effects, selection behavior and serial handling are not verified.
- **FACT:** The IC901 author describes a DFU backup taking 10–15 minutes and warns calibration is
  device-specific. The [tool README](https://github.com/NiceAesth/xppen-tools-builds#common-commands)
  lists bootloader PIDs `1227`, `FFF1`, `FFF2`, `FFF3` and warns `FFF3` has no DFU exit command
  and a device might remain stuck. These are tool-supported PIDs, not observed XHW-01 bootloader IDs.
- **FACT:** The builds repository publishes Windows/Linux/macOS builds and SHA256SUMS; its `Tip`
  release is mutable. The reviewed repository page exposes a README and no implementation source;
  the author-supplied hash alone is not independent proof of provenance or behavior.

## Prerequisites and limits

Ordinary host enumeration is read-only. A runtime firmware information query is *intended* as an
information operation but must be reviewed for command behavior, compatibility and serial disclosure
before execution. DFU entry changes device state and requires the existing `device-write` grant;
dump reads in DFU still require a verified supported transport, a safe return path and a defined
capture protocol. Flash/update and erase are persistent writes; opening the case is hardware-mod.
No protection bypass is authorized. No commands were sent in this research.

MCU identity need not necessarily be known before a supported runtime identification query; a
firmware string could narrow the candidate architecture. It does not by itself prove silicon,
bootloader compatibility or safe readback. Before proposing DFU, establish exact-device or
revision-specific compatibility, bootloader entry and return behavior, what regions and calibration
the tool reads, and how its verification works. A byte-identical repeated dump with lengths and hashes
would establish repeatability of the readable range, not completeness or restorability. Recovery
requires an independently evidenced device-specific restoration method and risk assessment; a backup
alone is not proof it can be restored.

## What this does not grant

This dossier is evidence only. It grants no artifact intake, device write, hardware modification,
release, protection bypass, or permission to collect a device serial.
