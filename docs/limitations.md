# Limitations, Unresolved Questions, and Preserved Corrections

This document records what the project **could not establish**, what was **believed and later
disproven**, and what **must never be claimed** from this archive. Corrections are preserved rather
than smoothed over because the false paths and their refutations are central research outputs.

Primary sources:
- [`specs/results/2026-12-06-hwcampaign-control/contradiction-ledger.md`](../specs/results/2026-12-06-hwcampaign-control/contradiction-ledger.md)
- [`specs/results/2026-12-09-incident-report/README.md`](../specs/results/2026-12-09-incident-report/README.md)
- [`specs/results/2026-12-06-p1-stock-baseline/README.md`](../specs/results/2026-12-06-p1-stock-baseline/README.md)
- [`specs/results/2026-12-08-rc-integrated/README.md`](../specs/results/2026-12-08-rc-integrated/README.md)
- [`specs/devices/XHW-01-deco-mw.md`](../specs/devices/XHW-01-deco-mw.md)

---

## Part A — Unresolved Questions (A1–A10)

| ID | Open Question | Why It Is Unresolved | Safe Statement |
|---|---|---|---|
| **A1** | What caused the reset at `23:45:38` (local, UTC+7) that produced DFU (`28BD:FFF1`)? | Not instrumented. No electrical trace or power-rail log was captured; the device simply enumerated in DFU. | "The device entered DFU (`28BD:FFF1`) at `23:45:38` local time after an uninstrumented reset." |
| **A2** | Was an express key held during that reset? | Unknown. With the settings store blank (`cmd 4` = `0xC084` at `0x0801C000`), `sub_800290C(1)` falls through `0x080029DC` to the PA15 branch at `0x08002A32`, which may have been satisfied without a key or by transient electrical state. | Do not assert either way whether a key was held. |
| **A3** | Are the eight express keys physically wired to `PA15` on this IT850B PCB revision? | Firmware mapping is solid (GPIO table row 10 at `0x0800A64C` maps `GPIOA` pin 15 active-low to logical button `0x80`), but board-level routing is unverified (`XHW-01` PCB revision is unknown). | "The firmware maps logical button `0x80` to `GPIOA` pin 15; physical PCB wiring is unverified." |
| **A4** | What is the digitizer controller's true native physical scan rate? | Never measured directly on the EMR coil/ADC side; only inferred from USB completion cadence and duplicate ratios. | Report the measured USB wire completion rates; do not claim the physical scan rate. |
| **A5** | Is ~211 Hz the true per-axis sample rate or an artifact of hover gating / adaptive scanning? | Window C measured `182.01 Hz` (`parseUsbpcap.ts`, 2185 total packets / 2184 pen + 1 OOR) / `182.09 Hz` (W16) with 72 timing gaps and intra-window rate drift (`402 → 326` reports per 2 s bucket). | Present all four capture window rates together (`210.91`, `210.81`, `182.01`, `202.25 Hz` via `parseUsbpcap.ts`). |
| **A6** | Is the `"925 Hz class capability"` figure real? | **Retired (`CL-102`).** It was derived from single-axis, position-only slot timing (`7 × 154.4 µs = 1080.8 µs`), omitting the second axis and telemetry, overstating observed ~211 Hz by `4.38×`. | Do not cite `925 Hz` as a hardware capability. |
| **A7** | What is the exact part number of the `HW08`-family digitizer controller? | Inferred from the 31-byte `HW08` initialisation literal at `0x0800A728` and sibling literature; not confirmed by physical teardown or chip markings. | "Inferred `HW08`-family controller, not confirmed." |
| **A8** | Can the separate RF SoC (`USART3` → `0x08009BC4`) control the AT32F415's reset, power rail, or `BOOT0`? | No public regulatory exhibit or firmware routine establishes that electrical link, and no `USART3` dispatcher case reaches `0x0800654C` (`SCB->AIRCR` reset) or DFU. | "Not established." |
| **A9** | Is a hardware watchdog configured in AT32F415 option bytes (`0x1FFFF800` user system data)? | Option bytes lie outside the 128 KiB main-flash dump (`0x08000000..0x0801FFFF`). | "None observed; the wedged device never self-reset during the fault window." |
| **A10** | Would the observed K8 / PA15 / blank-store DFU recovery work on another unit? | Observed once on one unit (`XHW-01`) under uninstrumented conditions. Never tested on another unit or PCB revision. | **Never claim repeatability or recommend as a procedure.** |

Additional hardware/bootloader unknowns documented in `CL-116` and `XHW-01`: exact `IT850B` PCB
revision, flash readout-protection status, bootloader `OUT` ring depth (inferred as 4), why
`xppen-tools exit-dfu --pid FFF1` failed with `[ERROR] Bootloader runtime identity is invalid`, and
the wireless/Bluetooth reporting characteristics (out of scope).

---

## Part B — Preserved Corrections & Disproven Hypotheses (B1–B14)

Every item below was believed during the research campaign and subsequently refuted by primary
disassembly, arithmetic, or hardware observation.

### B1 — "`UDIV` does not exist in stock firmware" → **Wrong (`CL-117`)**
- **Earlier claim:** A linear Thumb disassembly sweep reported zero `UDIV` instructions, leading the RC dossier to label `UDIV` its "largest unverified risk."
- **Correction:** Two genuine `UDIV` instructions exist in the stock image: `0x08000C9C` (`b3 fb f2 f2`, `udiv r2, r3, r2`) and `0x0800478E` (`b1 fb f0 f0`, `udiv r0, r1, r0`). Linear disassembly desynchronises across interleaved literal pools. **A zero from a linear sweep is evidence about the sweep, not about the image.**

### B2 — "`SOFM` (Start-of-Frame interrupt) is not enabled in stock" → **Wrong (`CL-113`)**
- **Earlier claim:** Reading only the first literal at `0x08006380` (`0x80000800`) showed bit 3 clear.
- **Correction:** The stock routine at `0x08006370–0x0800637A` immediately ORs a second literal at `0x08006384` (`0x003C3818`): `0x80000800 | 0x003C3818 = 0x803C3818`. Bit 3 (`SOFM`) is set in stock `GINTMSK`, so a drift-free 1 ms host-frame interrupt was active all along.

### B3 — "Uninitialised selector RAM caused the RC failure" → **Wrong (`CL-120`)**
- **Earlier claim:** `0x200046E0` holds power-on garbage, suspected of causing the crash.
- **Correction:** `sof_tick` executes a magic guard at `0x0800F60C–0x0800F62A` comparing `0x200046FC` against `0x31504458`, zeroing the first seven words and writing the magic before the first emit. The actual fatal defect was the extra pointer dereference `ldr r0, [r0]` at `0x0800F634` (plus stack-pop mismatches `{r4, lr}` → `{pc}` in `refresh`/`loadStale`).

### B4 — "Host-side transport failure caused `WriteFile` error 121" → **Wrong twice (`CL-120`)**
- **Earlier claim:** Timeout error 121 (`ERROR_SEM_TIMEOUT`) on `MI_02` was blamed on host USB transport handling.
- **Correction:** `WriteFile` timed out because the tablet MCU was wedged in `HardFault_handler` (`B .` at `0x08000A2C`) and never returned from the USB interrupt.

### B5 — "A USB replug is required to re-arm the DFU latch" → **Wrong (`CL-119`)**
- **Earlier claim:** Commit `4a9c482` concluded a physical VBUS cycle was required to re-arm DFU re-entry.
- **Correction:** The latch re-arms without a replug; the observed failure was a wedged host USB stack, confirmed by ten successful `0936 ↔ FFF1` transitions recorded in Windows PnP logs over 22 minutes.

### B6 — "`cmd 2` erase failed" → **Wrong (`CL-119`)**
- **Earlier claim:** Silence after sending bootloader `cmd 2` (erase) was treated as erase failure.
- **Correction:** `cmd 2` never replies (its status byte at `0x08002D32` sits outside the length set at `0x08002D1C`). Subsequent `cmd 4` span CRC read-back proved both the application region and settings store were erased (`0xFF`).

### B7 — "USB replug resets the MCU" → **Wrong (`Incident Addendum 2`)**
- **Earlier claim:** Unplugging/replugging USB and observing Windows Kernel-PnP `1010`/`1011` events was treated as resetting the AT32F415.
- **Correction:** The Deco MW is battery-powered (`1000 mAh`). Unplugging USB does not necessarily drop power to the MCU, and PnP `1010`/`1011` events track USB hub enumeration state, not MCU resets. This mistake rendered eight express-key recovery tests and three replugs meaningless.

### B8 — "The pen serial wire runs at 19200 baud, 96 % utilised, with 9-byte frames" → **Wrong (`CL-19`, `CL-61`, `CL-79`, `CL-80`)**
- **Earlier claim:** Derived from static reading of `19200` and a 9-byte hypothesis (`98.9 %` / `96 %` utilised).
- **Correction:** `USART2` runs at `115200 8N1` from boot (`19200` is written only by the host open command), wire frames are 10 bytes, and steady-state wire utilisation is `~18.4 %` (`868 µs` per 10-byte frame in a `4.716 ms` period — `5.5×` headroom).

### B9 — "The vendor OUT report is 65 bytes" → **Wrong (`CL-118`)**
- **Earlier claim:** `apps/louise` was initially written and tested against a 65-byte OUT report (inherited from the 64-byte bootloader interface).
- **Correction:** Live `MI_02` descriptor (`XA-376a67bc9faf`) declares `out=33` (1-byte report ID `0x02` + 32-byte payload). Windows `WriteFile` rejects mismatched lengths, so the 65-byte build would have failed every mode switch on hardware despite passing 165 mock tests.

### B10 — "`0xF2` idle report does not exist" → **Wrong (`CL-118`)**
- **Earlier claim:** `0xF2` was recorded absent across all 9,677 reports in the P1 capture corpus.
- **Correction:** All P1 captures were taken with the pen active. A 10-second idle capture produced two `0xF2` heartbeat packets (`02 f2 01 64 01 00 00 08 01 40 00 00`) roughly every 5 s. (The RC decision not to synthesise `0xF2` on an uninstrumented clock still stands.)

### B11 — "The bootloader window stays open for 8–10 minutes" → **Wrong (`CL-119`, `XHW-01`)**
- **Earlier claim:** Early DFU tests (`XHW-01`) saw the device return to runtime after 8–10 minutes.
- **Correction:** Windows PnP transition pairs measured the actual bootloader idle timeout at `~10.75 s`.

### B12 — "Whole-image device CRC returning `0x0000` indicates firmware fault" → **Wrong (`CL-116` row 8)**
- **Earlier claim:** `cmd 4` over the full `0x20000` (128 KiB) flash returned `0x0000` during early acquisition (`XA-e9f12ebab458`).
- **Correction:** `cmd 4` parses length with a 16-bit `LDRH.W` at `0x08002E1E`. Passing `0x20000` truncates to `0x0000`, and the CRC-16 of zero bytes is `0x0000`. Arithmetic truncation, not flash corruption.

### B13 — "An independent verifier existed that checked literal pools and branches" → **Vacuous (`CL-109`)**
- **Earlier claim:** Early runs of `scripts/verify/capstone_verify.py` printed `VERIFICATION PASSED` while skipping literal checks.
- **Correction:** The literal parser threw on `0x38]` so zero literal checks ran, and a branch check contained `... or True`. Rebuilt with `--self-test`, which now verifies 10/10 deliberate image corruptions fail their named checks.

### B14 — "Mode 0 is guaranteed native passthrough on hardware" → **Partly unverified (`rc-integrated` §3, `CL-120`)**
- **Claim status:** Static control flow (`ands r0, #3 ; beq native`) and offline replay over all 9,677 captured payloads are verified byte-identical to stock. However, Mode 0 **never executed cleanly on hardware** because `sof_tick` ran on every USB interrupt regardless of selector mode and triggered the `0x0800F634` HardFault before Mode 0 could be benchmarked.

---

## Part C — Explicit Non-Claims & Safety Boundaries

This archive **never asserts** any of the following:

1. That the observed DFU recovery is safe, repeatable, or recommended for any user or unit.
2. That `"K8"` is an official XP-Pen, Hanvon Ugee, or Artery firmware/hardware term (it was an internal shorthand label used during the express-key recovery attempt).
3. That any AI persona (Ollie, Olivia, or Nyx) is conscious, autonomous, or an independent author.
4. That any modelled performance result (`0.884 mm`, `0.376 mm`, `2.51 ms`, or synthetic report counts) was measured on physical hardware.
5. That the retired Performance RC (`rc-e8443d821d31` or any prior `rc-*` build) should ever be flashed to a tablet.
6. That unit test counts or static check counts demonstrate runtime or hardware correctness.
7. That the incident caused permanent hardware damage — it did not; `XHW-01` returned to full stock functionality.
8. That a specific electrical reset mechanism caused the `23:45:38` DFU entry — the reset was uninstrumented.
