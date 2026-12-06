# XP-Pen Deco MW — Firmware Reverse Engineering, Multi-Agent Research & Recovery

A closed engineering research archive documenting what happened when a heterogeneous multi-agent system reverse-engineered an XP-Pen Deco MW (`IT850B`) drawing tablet, built an experimental performance firmware patch, flashed it, bricked the tablet on its first post-init USB interrupt, and later recovered it to stock firmware from an unexpected bootloader window.

**The experiment failed. The tablet recovered. There is no firmware release, and no native digitizer sampling-rate improvement was demonstrated.**

> **Safety.** The Performance RC in this repository (`rc-e8443d821d31` and prior `rc-*` builds) is
> **retired and unsafe**. It contains a fatal USB interrupt pointer-dereference defect that renders
> the tablet non-functional in every mode, including native passthrough. **Do not flash it.** The
> recovery described here was observed once, on one unit, under conditions that were not
> instrumented. It is a research finding, not a supported procedure.

---

## Project status

| | |
|---|---|
| **Archive state** | Closed experimental research archive — not a product or maintained patch |
| **Performance RC** | **Permanently retired** (`7dcaae3`). `rc-e8443d821d31` fails in every mode; never flash it |
| **Test tablet (`XHW-01`)** | **Restored to stock firmware** (`a03d448`, `28BD:0936`) and fully functional; zero hardware damage |
| **Production firmware release** | **None.** The owner retained stock firmware + host-side OpenTabletDriver filtering |
| **Native sampling-rate gain** | **Not demonstrated.** Physical digitizer scan rate was neither raised nor bypassed |

---

## Why this project exists

The project began with a straightforward empirical question: *why does the XP-Pen Deco MW report pen coordinates at ~211 Hz when Full-Speed USB allows up to 1000 Hz?*

Answering that required separating three independent subsystems: USB frame scheduling, the serial link between the digitizer controller and the MCU, and the digitizer's own physical scan cadence. Mapping those boundaries meant reverse-engineering the Artery AT32F415 application, its resident IC-902 bootloader, its flash layout, and its recovery gates.

A second motivation was methodological: **how far can a heterogeneous multi-agent engineering system go on a real embedded hardware problem** when DeepSeek V4.1 Flash acts as primary orchestrator alongside other models under strict specification discipline? There was no commercial objective and no requirement to succeed—only a requirement to distinguish hardware measurements from models, and to preserve failures honestly.

---

## Hardware and research scope

**Target unit:** XP-Pen Deco MW, model **`IT850B`** ([`specs/devices/XHW-01-deco-mw.md`](specs/devices/XHW-01-deco-mw.md)).

| Subsystem | Observed / Derived Specification | Evidence Class |
|---|---|---|
| **USB identity** | `28BD:0936` (runtime, 5 HID collections), `28BD:FFF1` (resident bootloader) | `Measured` |
| **MCU & flash** | Artery `AT32F415` (ARM Cortex-M4F), `128 KiB` main flash at `0x08000000` | `Measured` + `Binary-derived` |
| **Clock & FPU** | `12 MHz` HSE -> PLL ×6 -> `72 MHz` SYSCLK (`APB1 = 36 MHz`); FPU never enabled | `Binary-derived` |
| **Digitizer controller** | Inferred Hanvon Pentech `HW08`-family (`HW08` literal at `0x0800A728`) | `Hypothesis` |
| **Digitizer serial link** | `USART2` `115200 8N1` at boot, `10-byte` pen frames (`18.4%` wire utilisation) | `Measured` + `Binary-derived` |
| **Wireless bridge** | Separate RF SoC over `USART3` (`0x08009BC4`); out of scope for timing patches | `Binary-derived` |
| **Physical active area** | `8.000 × 5.000 in` (`203.2 × 127.0 mm`); Rule R11 forbids cropping or downscaling | `Measured` (spec) |

### Evidence classes

Every quantitative or architectural claim in this archive carries an explicit class:

| Class | Meaning |
|---|---|
| **`Measured`** | Observed on physical hardware (`XHW-01`) with a named instrument, capture, and window |
| **`Binary-derived`** | Read directly from stock/built firmware bytes or Capstone disassembly at a cited address |
| **`Offline`** | Verified by replaying captured logs/artifacts against host tooling with no device in the loop |
| **`Modelled`** | Produced by offline simulation (`scripts/patches/rc/fwModel.ts` / `bench.ts`); never validated on silicon |
| **`Hypothesis`** | Reasoned inference not yet settled by experiment or board inspection |
| **`Superseded/Retired`** | Disproven, replaced, or permanently withdrawn (preserved in `contradiction-ledger.md`) |
| **`Unresolved`** | Open question lacking the required hardware/electrical instrumentation |

---

## Technical findings

Full architecture details and the consolidated `F-01..F-58` / `N-01..N-16` tables live in [`docs/architecture.md`](docs/architecture.md) and [`docs/findings.md`](docs/findings.md).

### Firmware & memory architecture (`Binary-derived`)

- **Memory map:** Bootloader occupies `0x08000000..0x0800341F` (`13,344 B` / `13.03 KiB`, padded to `0x080037FF`); application occupies `0x08003800..0x0800AB07` (`29,448 B`, Keil `RTX V5.5.3` at `0x0800A804`); proven-unowned free flash begins at `0x0800ED40` (`53,952 B`); settings/boot-state store occupies `0x0801C000..0x0801C7FF` (`2 KiB`, wiped by `cmd 2`).
- **LZ-compressed `.data`:** Application scatter entry 0 (`0x0800A810`) decompresses `721 -> 1,160 B` into `0x20000000`; entry 1 (`0x0800A4C0`) zero-fills `.bss` (`0x20000488..0x200046BF`). Raw flash text searches miss initialized tables (`CL-03`).
- **Boot gate (`sub_8002710`):** Validates only `(SP & 0x2FFE0000) == 0x20000000`—no CRC, length, or signature check.
- **Fault handling:** `HardFault_handler` is `B .` at `0x08000A2C` (bootloader) and `0x08004608` (application); **no watchdog is armed**.

### USB, reporting & serial transport (`Measured` + `Binary-derived`)

- **Measured stock cadence (`USBPcapCMD.exe` on `\\.\USBPcap1`, `EP 0x83` `MI_02`, parsed by `scripts/bench/parseUsbpcap.ts` across four 12 s windows):**
  - **Window A** (`XA-0f845c07784c`, stationary): **`210.91 Hz`**, **`79.3%`** (`79.35%`) byte-identical consecutive duplicates, longest identical run **`283`** (`1.33 s`).
  - **Window B** (`XA-3e8862e5299b`, slow sweep): **`210.81 Hz`** (`2.5%` duplicates).
  - **Window C** (`XA-283746d694ee`, fast sweep): **`182.01 Hz`** (`182.09 Hz` including one `0xC0` out-of-range packet; `14.1%` hover-gated slot stalls).
  - **Window D** (`XA-d7dc6a04dd01`, step-and-hold): **`202.25 Hz`** (`31.9%` duplicates).
- **Wire is not the bottleneck:** `USART2` runs at **`115200 8N1`** from boot (`0x0001C200` at `0x20000000`) with `10-byte` frames (`18.4%` wire utilisation); `19200` is written only on host `B2 02`/`0xCC` open (`0x08007614`).
- **Idle heartbeat & OUT shape (`CL-118`):** `MI_02` carries `12-byte` IN pen reports (`0x02` + `0xA0`/`0xA1`/`0xC0`, plus a `0xF2` idle heartbeat roughly every `5 s`) and **`33-byte`** OUT reports (`reportId = 2`, `02 B9 <mode>`).
- **Bootloader `cmd 2` (erase) never replies:** It erases 111 pages (`0x08003800..0x0801F3FF`, wiping the settings store) silently. `cmd 4` (16-bit range CRC) is the only on-device verification oracle.

### Preserved negative & corrected findings (`Superseded/Retired`)

The 120-entry [`contradiction-ledger.md`](specs/results/2026-12-06-hwcampaign-control/contradiction-ledger.md) preserves false leads rather than deleting them:

- **`CL-117` (`UDIV`):** A linear disassembly sweep reported zero `UDIV` instructions in stock and flagged `UDIV` as an untested silicon risk. Two genuine `UDIV` instructions exist (`0x08000C9C` and `0x0800478E`)—linear sweeps desynchronise across interleaved literal pools.
- **`CL-113` (`SOFM`):** Reading only the first literal at `0x08006380` missed the immediate OR at `0x0800637A`: `GINTMSK = 0x803C3818` sets bit 3 (`SOFM`) in stock.
- **`CL-108` / `CL-109` (Vacuous verifier):** Early `capstone_verify.py` swallowed literal-parser exceptions (`continue`) and carried `... or True` on branch checks; hardened with `--self-test` (`10/10` corruptions caught).
- **`CL-116` row 8 (`0x0000` CRC):** Whole-image `cmd 4` returned `0x0000` because `LDRH.W` at `0x08002E1E` truncates `0x20000` to `0`, not because flash was corrupt.
- **`CL-102` (Retired `925 Hz` claim):** Single-axis, position-only arithmetic overstated the two-axis bound by `2.00×` and observed ~211 Hz by `4.38×`. Permanently retired.
- **`CL-61` / `CL-79` / `CL-80` (`19200` / `96%` / `9-byte`):** All three were wrong; correcting `19200 -> 115200` (`6×` baud) and `96% -> 18.4%` (`~5.2×` lower utilisation) disproved the serial bottleneck hypothesis.

---

## Performance firmware experiment

### Intended design

The RC (`scripts/patches/rc/`, `rc-e8443d821d31`) hooked USB `IRQ67` (`sof_tick` at `0x0800F600`) for a 1 kHz SOF timebase, gated report emission (`rc_emit` at `0x0800F800`), added `0xB9` runtime mode selection (`selector` at `0x0800FD00`: Mode 0 native passthrough; Modes 1–3 `250/500/1000 Hz` with bounded causal extrapolation via `rc_extrap` at `0x0800FC00`; Modes 5–7 `250/500/1000 Hz` hold), and paired with **Louise Tablet Control** (`apps/louise/`), a mock-tested Windows UI enforcing that `confirmed` mode state can only come from measured wire cadence.

### Modelled results (`scripts/patches/rc/bench.ts` — **`Modelled` only**)

| Metric (over P1 Windows A–D) | Mode 0 (native) | Mode 3 (1000 Hz + extrap) | Mode 7 (1000 Hz hold) |
|---|---:|---:|---:|
| **Display-instant error** (pooled mean, 6 trajectories) | `1.719 mm` | **`0.884 mm`** | `1.719 mm` |
| **Sample-instant error** (pooled mean, 9,673 probes) | `0.996 mm` | **`0.376 mm`** | `0.996 mm` |
| **Mean lag** | `1.00 ms` *(wire frame only)* | **`2.51 ms`** *(4-win pooled)* | `3.69 ms` *(4-win pooled)* |
| **Extra reports vs. stock per 12 s window** | `0` | `9,470–9,809` | `9,470–9,809` *(mean `9,581`; Win A `9,476`)* |

Modeled `250 Hz` and `500 Hz` hold modes (`2.407 mm` and `1.898 mm`) were *worse* than stock. **Cadence alone buys zero positional accuracy**; only prediction changed modelled error.

### Why frequency is not sampling rate — and simulated vs. measured

> **1000 HID reports per second is not 1000 independent position samples per second.**

The digitizer controller produces new coordinates at its own physical cadence (~211 Hz wire rate with 79.3% duplicates when stationary in Window A). Emitting faster cannot create physical sensor samples. **Furthermore, every RC performance figure above is strictly `Modelled`:** the RC faulted before emitting a single pen report on physical silicon, and **Louise (`apps/louise/`) was never validated against a working RC on hardware**.

---

## Multi-agent engineering architecture

```text
                +-----------------------------------------------+
                |  Owner (Human — Larpbase)                     |
                |  decisions (XD-01..XD-09) · instruments       |
                |  policy overrides · hardware & release gates  |
                +-----------------------+-----------------------+
                                        |
                                        v
                +-----------------------------------------------+
                |  Primary Orchestrator — `ollie` persona       |
                |  Pi harness · DeepSeek V4.1 Flash (T3 Code)   |
                |  plan · brief · dispatch · reconcile · commit |
                +-----------------------+-----------------------+
                                        |
          +-----------------------------+-----------------------------+
          |                             |                             |
          v                             v                             v
+-------------------+         +-------------------+         +-------------------+
| Pi / DeepSeek     |         | Codex / GPT-6     |         | Antigravity /     |
| V4.1 Flash        |         | Luna              |         | Gemini 4 Hydrogen |
| RE, tooling, sim, |         | Adversarial       |         | Sourced surveys   |
| Phase 3 & RC code |         | review & Fortress |         | (W11-14, W17) &   |
| (W6-8, W15-16, P*)|         | (W9-10, 4 rounds) |         | audits / closure  |
+-------------------+         +-------------------+         +-------------------+
```

All agent tasks ran through specification lanes (`Light`, `Task`, `Heavy`), disjoint `OWNED PATHS:` briefs (`specs/templates/BRIEF.md`), mechanical governance checks (`bun run check`, `.claude/hooks/`), and the standing rule (`AGENTS.md` R0.11, `specs/ORCHESTRATION.md`) that **evidence outranks model authority**. Mid-project (`specs/ORCHESTRATION.md`, `78005ce`), quota policy shifted main execution to Pi/DeepSeek exclusively (with targeted external reviews), and Project Closure was later completed by parallel **Gemini 4 Hydrogen High** workstreams.

### Verified model participation

Distinguishing *requested/available* from *invoked* and *materially contributing* based on committed `specs/` records and all 47 commits in `git log` (full audit in [`docs/orchestration.md`](docs/orchestration.md)):

| Model | Requested | Invoked | Materially Contributed | Committed Repository Evidence |
|---|---|---|---|---|
| **DeepSeek V4.1 Flash** (`pi`) | Yes | **Yes** | **Yes** — primary orchestrator (`ollie`), campaign workers (`W6`–`W8`, `W15`–`W16`, `P3`–`P11`, `P18`–`P23`), RC & recovery implementation | `specs/ORCHESTRATION.md`, `worker-ledger.md`, commits `54d26fe`..`a03d448` |
| **GPT-6 Luna** (`codex`) | Yes | **Yes** | **Yes** — adversarial review (`W9`, `W10`) & 4 Recovery Fortress review rounds | `worker-ledger.md:34-35`, `contradiction-ledger.md:243`, `2026-12-09-recovery-fortress/review.md`, `e37d0d7` |
| **Gemini 4 Hydrogen** | Yes | **Yes** | **Yes** — `low`/`medium` survey workers (`W11`–`W14`, `W17`); `high` post-bootstrap audit lead & Project Closure workstreams | `worker-ledger.md:36-42`, `2026-12-06-post-bootstrap-audit/README.md:10`, closure `docs/` |
| **GPT-6.2 Sol** | Unverified in repo | Unverified in repo | **Not verified in committed `specs/` or `git log`** (`0` hits in `specs/` & `git log`; commits `7dcaae3`, `d09a64e`, `1039e70` do not name a model) | Credited only in secondary closure handoff notes; harness transcripts live outside Git |
| **GPT-6.2 Astra**, **Gemini 4 Carbon**, **Gemini 4 Neon** | Unverified in repo | **No evidence** | **No committed contribution found** (`0` hits in `specs/`, `scripts/`, `git log`) | Listed in closure mission prompts; not evidenced in committed work |

---

## The incident

Full chronology in [`docs/incident.md`](docs/incident.md). *(All capture log timestamps are UTC, shown alongside UTC+7 local time so the sequence aligns with Windows Kernel-PnP timestamps.)*

| Time (UTC+7 local / UTC) | Event |
|---|---|
| `21:55` / `14:55Z` (`4a9c482`) | **Error 31 (`ERROR_GEN_FAILURE`) diagnosed as STALL signal:** Windows PnP recorded `10` `28BD:0936 ↔ 28BD:FFF1` transitions in `22` minutes, each bootloader idle window **`~10.75 s`** (`CL-119`). |
| `22:03–22:04` / `15:03–15:04Z` (`3398897`) | `Bun.sleepSync(1)` deadlock fixed with blocking Win32 I/O (`cmd 1` -> `[1,1,0]`, `cmd 4` -> `0x3268`). Two RC deploy runs sent silent `cmd 2` and stopped (`rc-deploy-journal*.log`). `cmd 4` span map proved flash *was* erased. |
| `22:09–22:10` / `15:09–15:10Z` (`e4bb459`) | **Initial stock restore:** 39 frames (`0x08003808..0x0800AB07`), verified, device healthy on stock before RC flash (`restore-stock-journal.log`). |
| `22:17–22:22` / `15:17–15:22Z` (`6805103`, `643b543`) | **RC deployed (`XD-09`):** `cmd 2` silence handled; `rc-e8443d821d31.bin` (`425` `scripts/` tests green at build time, `270` Capstone checks) programmed across `0x08003808..0x0800FD1F`, every 4 KiB span verified, `SP` written last (`rc-install-journal.log`). Enumerated as `28BD:0936`. |
| `22:22:49` local | **Last successful enumeration** (`Kernel-PnP` event `1010`). Immediately failed functionally: OpenTabletDriver detected no tablet, pen motion did nothing, `MI_02` `WriteFile` timed out with Win32 error `121`, both LEDs flashed. |
| `22:23:13`, `22:27:21`, `22:27:54` | Three reconnects logged `Kernel-PnP` `1011` (`USB\VID_0000&PID_0002`, enumeration failure). Eight express-key reconnect tests produced no DFU. |
| `22:28–23:39` (`7dcaae3`..`1039e70`) | Independent binary RCA found the fatal `sof_tick` pointer bug and stack imbalance (`7dcaae3`), ruled out software recovery (`f7e9029`), and discovered the `PA15` reset-time DFU branch (`d09a64e`). |
| **`23:45:38.537` local** | Monitoring window logged **`DFU DETECTED!`** (`28BD:FFF1`, `ff00:1 in=65 out=65`) after an uninstrumented reset. |
| `23:46:41–23:46:52` / `16:46:41–16:46:52Z` (`a03d448`) | **One-pass stock restoration** (`emergency-stock-restore.log`, `XA-2ebae73ecb04`): erase, blank verify (`0xC084`), 39 frames, 4 KiB verify, `SP` last, `finalize` -> `28BD:0936` fully functional. |

Two misreadings defined the incident (`15` §3.3):
1. **Treating absence of signal as failure:** Misreading Win32 error `31` (`ERROR_GEN_FAILURE`) as "not delivered" hid ten successful `0xC8` transitions, and misreading `cmd 2` silence as failure nearly caused a second destructive erase.
2. **Conflating Windows PnP `1010`/`1011` hub events with MCU resets:** Because the Deco MW is battery-powered with firmware-controlled power hold (`PA5`), unplugging USB toggled the host USB hub without necessarily resetting the AT32F415—rendering three replugs and eight express-key tests meaningless.

---

## Root cause analysis & why the checks missed it

The RC replaced the `IRQ67` (`USBFS`) vector body at `0x080050EA` (`b.w 0x080052A4` -> `b.w 0x0800F600`), where `r0` holds `0x20000628` (the USB state object base). Stock at `0x08006414` reads `ldr r0, [r0, #0xc]` directly; `sof_tick` inserted an extra `ldr r0, [r0]` at `0x0800F634`:

```text
0x0800F62C  movw/movt r0, #0x20000628
0x0800F634  ldr  r0, [r0]       ; DEFECT: loads config word *(0x20000628), not a pointer
0x0800F636  cmp  r0, #0 ; beq   ; passes at reset while .bss == 0 -> tablet enumerates
0x0800F63A  ldr  r0, [r0, #0xc] ; faults once stock USB init writes 0x00010408 -> HardFault (B .)
```

Because `IRQ67` services every USB OTG interrupt and no watchdog is armed, the first post-init USB interrupt wedged the core in `HardFault_handler` (`0x08000A2C`) in **every mode, including Mode 0**. Separately, `refresh` (`0x0800F898`) and `loadStale` (`0x0800F942`) pushed `{r4, lr}` and exited via `pop {pc}`, and `rc_emit`/`rc_extrap` pushed 7 registers (`28 B`) against comments assuming `24 B` alignment (`docs/incident.md` §2.2).

**Why `425` RC-era unit tests (`660` total at closure) and `270` Capstone checks did not catch it:**
Every check verified *binary integrity* and *self-consistency* against the author's own TypeScript model (`fwModel.ts`), which assumed initialized state and guaranteed USB delivery. Not one test executed the patched ARM Thumb-2 interrupt handler under live register state or checked helper push/pop balance, and adversarial review was advisory rather than a pre-flash deployment gate ([`docs/verification.md`](docs/verification.md)). **Binary integrity is not executable correctness.**

---

## Recovery discovery

Because `cmd 2` erases `0x08003800..0x0801F3FF`, the resident bootloader (`0x08000000..0x0800341F`) was untouched. When the settings store (`0x0801C000`) is blank (`0xC084`), `sub_80029C4` falls through to `0x08002A32`, reading `GPIOA_IDR` pin 15 directly (`sub_8000A08`) with no matrix scan (`docs/recovery.md`):

```text
0x08002A2E  bl   0x080024c0       ; sub_8000A08(GPIOA, 1 << 15)
0x08002A32  cbz  r0, 0x08002a44   ; PA15 LOW  -> R5 = 1 -> stay in resident DFU (28BD:FFF1)
0x08002A3C  bl   0x08002710       ; PA15 HIGH -> SP gate -> jump to application
```

In the application GPIO table (`0x0800A64C`), row 10 maps `PA15` active-low to logical express button bit `0x80` (colloquially called `"K8"` in project notes—not a vendor term). **Crucial unknowns remain:** the electrical cause of the `23:45:38` reset was not instrumented (battery depletion is unproven), whether a key was held at that reset is unknown, physical PCB routing of an express key to `PA15` on this unit is unverified, and repeatability on any other unit or hardware revision is untested.

---

## Lessons learned

1. **Static verification is not runtime correctness:** Passing disassembly and unit checks confirm byte placement and model self-consistency, never interrupt-context behaviour at 72 MHz.
2. **Self-consistency is not independent verification:** Tests written against the author's own assumptions share the author's bugs (`ldr r0, [r0]`, `65-byte` vendor OUT report).
3. **Adversarial review must gate deployment:** Independent audits caught real defects both before and after the brick, but only post-hoc review examined `sof_tick`.
4. **A recovery path must be reset-reachable before flashing:** Software-triggered DFU and firmware-latched power (`PA5`) disappear when `HardFault_handler` wedges the MCU.
5. **Verify silent destructive commands by read-back:** `cmd 2` completes silently; blind retries risk destructive double-erases (`6805103`).
6. **Separate absence of signal from negative proof:** Win32 error `31`, silent `cmd 2`, and Windows PnP `1010`/`1011` hub events repeatedly misled diagnosis.
7. **Model consensus and test counts are weak proxies:** Multiple agents agreeing or 660 green assertions cannot substitute for arithmetic or silicon execution.
8. **Know when firmware complexity stops paying:** With a digitizer-bound ~211 Hz sensor and 79.3% stationary duplicates, host-side prediction wins on safety and simplicity.

---

## Future research & open questions

The owner chose to retain stock firmware and use host-side resampling via **OpenTabletDriver**, where prediction faults affect only a software filter rather than flash memory. The archive remains open for study around four unresolved questions ([`docs/limitations.md`](docs/limitations.md)):

1. What is the digitizer's true physical scan rate on `USART2` RX (`PA2`/`PA3` logic-analyser capture), and does `B2 02 <M>` alter it?
2. Can the separate RF SoC (`USART3`) reach the AT32F415's reset or power rails?
3. Could a corrected emitter be validated in a hardware-in-the-loop (HIL) emulator or sacrificial test bench before touching silicon?
4. Is there a vendor-documented recovery path or verified `PA15` PCB trace for `IT850B`?

Any future experimental deployment should require **independent execution-level simulation/HIL verification**, **sacrificial test hardware**, and a **hardware-proven reset-to-DFU path** tested before the first write.

---

## Beyond Firmware: Host-Side Input Optimization

Following the decision to keep `XHW-01` permanently on **stock firmware**, Phase II evaluated legitimate **OpenTabletDriver (`0.6.8.1`)** host-side plugins for the owner's actual play setup: **`Windows Ink Absolute Mode`**, a **custom `107.685 × 60.57281 mm`** 16:9 tablet area centered at `(103.03615, 60.26008) mm` (`0°` rotation -> `1920 × 1080`, `17.83 px/mm`), and **`osu!lazer` (`180 Hz`)** tuned for fast jumps, flicks, DTHR, and consistency-oriented skill grinding ([`docs/hostOptimization.md`](docs/hostOptimization.md)).

### Findings & selected configuration

- **`osu!lazer` pipeline verification (`input.json`):** `osu-framework` enables `OpenTabletDriverHandler` by default and deprecated `IgnoredInputHandlers` in `framework.ini`; inspection of active `%AppData%\osu\input.json` verified `OpenTabletDriverHandler` is already **`Enabled: false`**, while `PenHandler` (`Sensitivity: 1.0`) cleanly receives external OTD Windows Ink input without double-driver conflict.
- **Why stock `17.83 px/mm` favors minimal zero-delay filtering (`Profile B` active):** Because this custom `16:9` sub-area magnifies raw digitizer units by `1.887×` compared to full-width mapping (`1 px = 11.217` counts), uncompressed `2–3` count hover noise yields `0.283 px` stationary RMS (`p99 = 0.571 px`), while millisecond smoothing scales up linearly in pixels. Setting **[`presets/otd/B-minimal-antijitter.json`](presets/otd/B-minimal-antijitter.json)** (`Kuuube's CHATTER EXTERMINATOR SMOOTH`, `Strength = 12` in `PreTransform`) active delivers a **`71.4%` modeled stationary jitter reduction** (`0.283 -> 0.081 px` RMS) while keeping `0.54 px` `90°` turn accuracy, `100.0%` `0.35 mm` micro-movement preservation, `0.00%` overshoot, and **`+0.00 ms` added algorithmic lag** (though USB/driver/display physical latency remains non-zero).
- **Smoothness-oriented alternative (**[`presets/otd/E-recommended-chatter-plus-resample.json`](presets/otd/E-recommended-chatter-plus-resample.json)**):** Pairs `Chatter Exterminator SMOOTH (S = 12)` ahead of `Temporal Resampler` (`1000 Hz`, `Prediction Ratio = 0.0`, extrapolation disabled, `Maximize Frequency = false`), cutting `180 Hz` circular contour error `2.7×` (`5.51 -> 2.04 px`, `~995 Hz` synthetic output rate) at the trade-off of **`3.5–5 ms` additional modeled lag** (`+3.50 ms` fast sweep, `+5.0 ms` slow continuous tracking) and `2.06 px` `90°` direction-change rounding.
- **Exclusions & evidence boundary:** Predictive extrapolation, `Reconstructor`, `Slimy Scylla`, `Stroke Snapping`, and the unindexed `Hover Bridge` fork were excluded from active play. Offline benchmarks ([`scripts/host/bench.ts`](scripts/host/bench.ts)) and runtime OTD verification confirm filter behavior and reversibility across all five preserved presets ([`presets/otd/`](presets/otd/)); human aiming performance depends on player feel, with no guarantees of improved accuracy, endurance, or PP.

---

## Agent personalities

This project was operated through custom personas written by the owner—intentional, eccentric, fictional identities layered over stock language models ([`docs/personalities.md`](docs/personalities.md)):

- **Ollie** — the primary orchestrator's tradesman voice: camp, profane, allergic to hedging (`"bench is lit"`, `"rail's hot. name it."`).
- **Olivia** — the owner-persona inside Ollie's prompt (*"the one who opened the door"*): terse, shorthand-driven, never "the user."
- **Nyx** — a second persona in a separate configuration: quieter, lowercase, framed in a void rather than a workshop, demonstrating that voice and capability are independent layers.

**What they are and are not:** Personas are communication styles authored by the human owner. They add **zero** technical capability, are not conscious or autonomous, and are not independent authors—the `0x0800F634` bug shipped while Ollie was in full voice.

> **absolute ollie, built by olivia.**

---

## Acknowledgements

- **The human operator (Larpbase)** — conceived the experiment, authored the personas, funded and risked the hardware, and insisted on preserving the failure honestly.
- **Ollie / Pi (`DeepSeek V4.1 Flash`)** — primary orchestration, worker campaigns, tooling, and the RC firmware implementation (including the `0x0800F634` SOF-hook pointer defect).
- **Independent binary investigators** — `GPT-6 Luna` (adversarial campaign review `W9`/`W10` and 4 Recovery Fortress review rounds) and the post-incident binary RCA/recovery work recorded in `7dcaae3`..`1039e70` *(attributed in secondary closure handoff notes to `GPT-6.2 Sol`; unverified in committed repo files)*.
- **Gemini 4 Hydrogen** — five sourced campaign tasks (`W11`–`W14`, `W17`), post-bootstrap audit lead, and the four parallel Project Closure workstreams.
- **The tablet (`XHW-01`)** — survived everything without permanent hardware damage.

---

## Documentation & repository layout

| Document | Contents |
|---|---|
| [`docs/architecture.md`](docs/architecture.md) | Hardware, flash/scatter layout, USB OTG FS, `USART2`/`USART3`, GPIO, IC-902 bootloader, retired RC |
| [`docs/findings.md`](docs/findings.md) | Consolidated `F-01..F-58`, negative findings `N-01..N-16`, measured vs. modelled tables |
| [`docs/incident.md`](docs/incident.md) | Full postmortem chronology, instruction-level root cause, 8 consolidated mistakes |
| [`docs/recovery.md`](docs/recovery.md) | Recovery Fortress architecture and the `PA15` ("K8") discovery + non-claims |
| [`docs/verification.md`](docs/verification.md) | Verification stack, coverage gaps, vacuous-verifier history, non-gating review |
| [`docs/orchestration.md`](docs/orchestration.md) | Multi-agent architecture, specification lanes, verified model participation table |
| [`docs/personalities.md`](docs/personalities.md) | Ollie, Olivia, and Nyx: creative registers vs. underlying models and safeguards |
| [`docs/limitations.md`](docs/limitations.md) | Open questions (`A1`–`A10`), preserved corrections (`B1`–`B14`), explicit non-claims |
| [`docs/hostOptimization.md`](docs/hostOptimization.md) | Phase II OTD `0.6.8.1` plugin survey, osu!lazer pipeline & compliance audit, `A–E` benchmarks, rollback |
| [`docs/publication.md`](docs/publication.md) | Privacy/Git history audit, licensing options, retired labels, safety disclaimer |
| [`CONTRIBUTING.md`](CONTRIBUTING.md) | Archive contribution rules and non-destructive verification commands |

```text
specs/          governance, decisions (XD-01..09), hypotheses, questions, dossiers, XHW-01
scripts/        acquisition, static analysis, build/patch (rc/ RETIRED), verification, recovery, host/
presets/otd/    reproducible A-E OpenTabletDriver 0.6.8.1 presets (16:9 area preserved)
apps/louise/    Louise Tablet Control GUI (165 mock tests; never validated on RC hardware)
artifacts/      manifests (XA-*), captures, journals (blobs/ & builds/*.bin excluded by .gitignore)
docs/           consolidated engineering archive reports, publication notes, and host optimization
```

*(Note: historical `specs/results/` dossiers cite `.scratch/fw/work/` listings and dumps that are gitignored and absent in a fresh clone; public docs cite firmware addresses, commit hashes, and tracked manifests instead.)*

## Note for future contributors & licensing

This repository is a closed research archive. Contributions that improve documentation accuracy or offline analysis reproducibility are welcome; pull requests that add firmware flashing guidance or present modelled results as hardware measurements will be declined (see [`CONTRIBUTING.md`](CONTRIBUTING.md)).

No `LICENSE` file has been selected yet (owner decision; recommended options in [`docs/publication.md`](docs/publication.md)). **The XP-Pen Deco MW stock firmware (`f6e8eb565043…`) and vendor tools are third-party property and are not redistributed here**—only their SHA-256 hashes, addresses, and analysis findings are published.
