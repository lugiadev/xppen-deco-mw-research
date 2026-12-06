# specs/references/externalLessons.md — borrowed design

What other projects learned, and whether it transfers to an XP-Pen Deco MW (`XHW-01`). Each row is
a claim about *their* hardware until a `device-run` measurement here says otherwise. Read-only
sources; nothing in this table grants work, and no binary firmware blobs were ingested.

| ID | Source | Claim | Transfer risk |
| --- | --- | --- | --- |
| XL-01 | `arin2115/gaomon-s620-cfw` (GPL-3.0) | Raises Gaomon S620 (`256C:006F`, bootloader `28E9:0189`) report rate from ~266 Hz to ~1000 Hz by modifying firmware scheduling, while dropping pressure sensitivity (`on/off` only), tilt, and pen buttons. | High. Different vendor, different MCU/bootloader (`28E9`), and drops features required here. Proves category concept only; code/patches do not transfer. |
| XL-02 | `arin2115/gaomon-s620-cfw` | Higher USB HID report rate is achievable without faster digitizer scanning by repeating the previous sample. | Very high, and this is the trap: duplicated reports inflate report rate without improving independent sample rate. Tested by `XB-01` (R10). |
| XL-03 | `NiceAesth/xppen-tools-builds` | Supports `info`, `dfu`, `dump backup`, and `update` (`.ihex`) for Ugee `901`/`902`/`903` or `GD32xxxx` bootloaders (`28BD:{1227, FFF1, FFF2, FFF3}`). Entering `dfu` sends a state-changing command unless already in bootloader, and `FFF3` has no `exit-dfu`. | High/Unverified for `XHW-01`. Target PIDs do not include `0x0936`, and `dfu` is a `device-write` action blocked by `XD-02` until recovery is established. **Tested 2026-12-06** (`device:` `XA-b9089ba167c4`): the runtime filter *does* accept `28BD:0936` and `info --runtime-pid 0936` succeeds with exit 0, but the unit reports IC `904` and the executable contains no `904` byte sequence, so `dump` refuses. The tool can reach this tablet; it cannot back it up. |
| XL-04 | `NiceAesth/xppen-dumps` (`stock/`) | Hosts 12 stock dumps (`Deco 01 V2/V3`, `Deco 640`, `Deco Fun S/XS`, `Deco Mini4`, `G430S`, `G640/G640S`). Verified 2026-12-06: **no `Deco MW` or `Deco M` dump exists** in the repository. | Does not apply directly (no Deco MW image present). Confirms no public stock dump exists there to avoid a live read. |
| XL-05 | `OpenTabletDriver` (`0.6.x`: `Deco MW.json`, `Deco M.json`, `XP_PenOffsetPressureReportParser.cs`, `#4357`, `#4704`) | `Deco MW.json` (`28BD:0936`) lists `InputReportLength=14, OutputReportLength=33`, `OutputInitReport=["ArAE"]` (`02 B0 04`), `203.2x127 mm`, `40640x25400`, `MaxPressure=8191`. `Deco M.json` (`28BD:0936`) lists `InputReportLength=12, OutputReportLength=33`. `#4357` tracks a `Deco MW` (`IT850B`) variant matching `Deco M` (12-byte) over USB and failing v0.6.7. Parser branches on `report.Length >= 12` vs `10`. | Low for passive descriptor comparison; high for init/writes (`ArAE` switches tablet mode and is a `device-write`). Live `XHW-01` matches `In=12, Out=33` on `MI_02` (`XA-376a67bc9faf`), contradicting `Deco MW.json`'s `In=14`. |
| XL-06 | General (Wacom/tablet CFW community) | Report rate ceilings are often a firmware constant, not a hardware limit. | Medium. Hypothesis generator only (`XH-01`), not evidence. |
| XL-07 | `xCuri0/ic901_firmware_tool` | Documents the IC discriminator: `xppen-tools info` prints `Firmware: UG9xx_<board> (<build>)`, and `UG901`/`IC901` in that string is how a `901`-class unit is recognised. Dumps take 10–15 minutes, and per-unit calibration is factory-programmed, so a foreign dump carries position error. | Low as a claim, and now **tested here** (`device:` `XA-b9089ba167c4`): `XHW-01` prints `UG904_…`, so it is IC **904**, outside the tool's `901`/`902`/`903` dump support. The discriminator transfers; the patch corpus does not. |

## Rule

An `XL-NN` row may be cited by a hypothesis, a question or a plan. It may never be cited as proof
that this device behaves a certain way. A row that has been tested here gets a `device:` evidence
entry in the record that tested it, and the row gains a `tested by` note.
