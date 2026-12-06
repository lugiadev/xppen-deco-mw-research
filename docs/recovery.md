# Recovery Architecture and the PA15 ("K8") Discovery

This document records the project's **Recovery Fortress** deployment architecture (`scripts/recovery/`, `scripts/bootloader/liveTransport.ts`) and the **PA15 / logical button `0x80` ("K8")** bootloader-entry finding that enabled stock restoration after the RC HardFault incident.

---

## 1. Recovery Fortress Architecture

The Recovery Fortress was designed before any flash write to defend against host-side, transport-side, and partial-programming failures on the AT32F415 (`XHW-01`, resident bootloader at `0x08000000..0x08003420`).

### 1.1 Capability Gating: `DeviceWriteGrant`

`scripts/bootloader/liveHid.ts` is the sole module in the bootloader stack capable of issuing HID writes (`scripts/acq/hid.ts` stays descriptor-only with `dwDesiredAccess = 0`). The live transport (`LiveBootloaderTransport` in `scripts/bootloader/liveTransport.ts`) is separated by type from the offline simulator and requires a `DeviceWriteGrant`:

- **Private constructor + runtime guard:** TypeScript's `private` keyword is erased at runtime, so the constructor explicitly checks `Array.isArray(records) && records.length > 0` and throws `MissingGrantError` on fabricated objects.
- **No bypasses:** No `unsafe()`, `force()`, or environment-variable escape exists.
- **Governance-coupled:** `DeviceWriteGrant.fromRepository()` scans `specs/decisions/*.md` for `lifecycle: active` **and** `device-write` in `grants`.
- **Re-checked on every send:** Both the `LiveBootloaderTransport` constructor and `send()` assert `grant.isGranted`.
- **Explicit report-ID refusal:** `reportShape()` refuses to guess a report ID when `outputReportByteLength === logical + 1` unless an explicitly measured `reportId` is supplied (`probeReportId.ts` measures it via `cmd 1` / `cmd 4` without writing flash).

*(Note on closure state: at handoff, `XD-08` and `XD-09` both retained `lifecycle: active` with `grants: [device-write]`. During Project Closure, `XD-08` was transitioned to `superseded` by `XD-09`, and `XD-09` withdrew `grants: []` so the closed archive holds zero active `device-write` grants.)*

### 1.2 Mock-Only Recovery Engine: `Recovery.run()`

`scripts/recovery/recovery.ts` enforces:

```ts
requireState(device instanceof RecoveryDevice, "offline mock required");
```

This guard was intentionally kept strict rather than parameterised for live hardware. `Recovery` uses an append-only SQLite `Journal` (`scripts/recovery/journal.ts`) serialized via a `.lock` database (`PRAGMA busy_timeout = 0; BEGIN IMMEDIATE`) and protected by SQLite `BEFORE UPDATE` and `BEFORE DELETE` triggers (`RAISE(ABORT, 'append only')`). Every mutation step logs `intent` -> `dispatch` -> `verified`; any open `dispatch` (including `finalize` or `erase`) refuses replay on re-entry.

### 1.3 Live Transaction Ordering (`liveDeploy.ts`) and SP-Last

Because the resident bootloader's `cmd 3` verifies nothing (`0x08002E3A` returns `{03}` for both written and skipped records, and `sub_80005F0` ignores `PGERR`/`WRPTERR`/timeouts per CL-111), `scripts/recovery/liveDeploy.ts` enforces strict forward-only ordering with an append-only TSV journal (`timestamp \t event \t detail`):

1. **Journal audit before logging:** If `journalPath` exists and holds more `\tattempt\t` lines than `\tok\t` lines without `\tcomplete\t`, `liveDeploy` stops in `precheck` without appending a new `attempt` or replaying the interrupted transaction.
2. **Precheck:** Verifies `grant.isGranted`, non-empty `appContentEnd(image) <= STORE_BASE`, `PROTECTED` bounds (`0x08000000..0x08003420` bootloader and `0x0801C000..0x0801C7FF` settings store), exact `FLASH_SIZE` (`131072` B), SHA-256 against `expectedSha256`, and live `28BD:FFF1` identity.
3. **Single erase (`cmd 2`) + independent blank verification (`cmd 4`):** Sends `cmd 2` **once**, waits (`eraseSettleMs`, default `4000 ms`), and verifies `cmd 4` CRCs over every 1 KiB span of `APP_BASE..bodyEnd` and `STORE_BASE` (`0x0801C000`) match blank (`0xFF`, 1 KiB CRC `0xC084`).
4. **Program body (`0x08003808..bodyEnd`):** Streams `programFrames()` split on Intel-HEX-style record boundaries (never slicing a 32-byte record across frames, since the bootloader drops partial records silently while still replying `{03}`).
5. **Verify body (`cmd 4`):** Verifies every 4 KiB span against the image.
6. **Arm SP last (`arm-sp`):** Programs the reset vector at `APP_BASE + 4` (`0x08003804`) first, then the 4-byte initial stack pointer at `APP_BASE` (`0x08003800`) **as the final 4 bytes written**.
7. **Verify head (`cmd 4`), finalize (`cmd 5`), confirm (`28BD:0936`):** Re-verifies `0x08003800..0x08003807`, sends `cmd 5` (requiring silence, stopping if any reply arrives), and polls `transport.identity()` for `28BD:0936`.

**Why SP-last matters — and its structural limit:** The bootloader jump gate `sub_8002710` (`0x08002710`) checks only `(*(u32*)0x08003800 & 0x2FFE0000) == 0x20000000` before jumping to `*(u32*)0x08003804`. Leaving `0x08003800` erased (`0xFFFFFFFF`) until the end guarantees that any interruption before step 6 leaves the device in the resident bootloader. However, SP-last **narrows** the window rather than closing it: corruption landing *after* SP is written, or an ambiguous `cmd 5` transition, still cannot be undone without bootloader access.

### 1.4 23-Scenario Failure Matrix (`failureMatrix.json`)

`scripts/recovery/failureMatrix.json` defines **23** requested failure scenarios (`recovery.test.ts`) plus **13** combination/regression scenarios (`recoveryRegression.test.ts`, **36 total**), classified across four axes (`detectable`, `preventable`, `recoverable`, `mustStop`). They cover silent erase/program failures, skipped/corrupted/duplicated/truncated/rejected records, partial programming, invalid reset vector, plausible SP with corrupted body, CRC mismatch/collision, verification timeout, USB disconnect, power interruption, host process crash (`crashFixture.ts`), wrong image/device identity, settings-store loss, lost enumeration, unerasable tail writes (`0x0801F400..0x0801FFFF`), and post-finalize model flash checks (`review.md` Rounds 1–4).

### 1.5 Silent `cmd 2` Fix (`6805103`, CL-119)

Initially, `liveDeploy.ts` expected a reply to `cmd 2` and stopped when none arrived (`rc-deploy-journal.log`, `rc-deploy-journal-2.log`). A read-only `cmd 4` map proved the erase had completed: **`cmd 2` never replies on hardware.** Commit `6805103` changed `liveDeploy.ts` to send `cmd 2` once, log an absent reply as expected (`none (expected: cmd 2 is silent)`), sleep to allow flash erase completion, and decide outcome strictly by `cmd 4` blank read-back — stopping without repeating `cmd 2` if any span fails to read as `0xFF`.

### 1.6 What Fortress Prevented vs. Structurally Could Not Prevent

| Outcome / Threat | Prevented or Caught by Fortress? | Mechanism / Reason |
|---|---|---|
| Unauthorized write without active grant | **Yes** | `DeviceWriteGrant` + `LiveBootloaderTransport` type separation |
| Wrong artifact flashed | **Yes** | Precheck SHA-256 binding and `PROTECTED` region checks |
| Partial/corrupted flash write before finalize | **Yes** | Record-boundary framing, 4 KiB `cmd 4` verification, SP-last ordering |
| Blind retry of silent erase (`cmd 2`) or finalize (`cmd 5`) | **Yes** | Append-only journal audit + single-send `cmd 2` with `cmd 4` blank read-back |
| Accidental writes to bootloader or settings store | **Yes** | `appContentEnd` < `STORE_BASE` and `PROTECTED` checks |
| Settings loss during `cmd 2` erase | **No (detectable only)** | `cmd 2` erases 111 pages (`0x08003800..0x0801F3FF`), including store pages 98–99 (`0x0801C000..0x0801C7FF`); no bootloader read path exists |
| **Byte-verified, functionally broken application** | **No (structurally out of scope)** | **Fortress verified that the intended bytes landed in flash; it could not verify that those bytes were functionally correct** |

---

## 2. The PA15 ("K8") Emergency Recovery Discovery

After `rc-e8443d821d31.bin` wedged the MCU in `HardFault_handler` (`0x08000A2C`), software-triggered DFU (`HidD_GetIndexedString(0xC8)`) was unreachable. An audit of the resident bootloader (`0x08000000..0x08003420`) in `ic902-main-f6e8eb565043.bin` uncovered a reset-time DFU entry path (`d09a64e`, `a56090e`, `specs/results/2026-12-09-incident-report/README.md`, `specs/results/2026-12-08-cl17-recovery/README.md`).

### 2.1 Boot Decision and Blank Settings Store (`0x080029C4..0x08002A44`)

On MCU reset, `main` (`sub_80029C4`) replays any pending compaction journal (`sub_8002810`) and calls `sub_800290C(1)` to look up boot-state record `id = 1` in `0x0801C000..0x0801C3FF` (journal at `0x0801C400`):

- Because `cmd 2` erases 111 pages starting at `0x08003800`, page index 98 (`0x0801C000`) and page index 99 (`0x0801C400`) were wiped (`cmd 4` verified `0xC084` blank at `0x0801C000`).
- With no valid `id = 1` record, `0x080029DC` (`cbz r1, 0x08002A02`) zeroes the 12-byte RAM boot-state struct (`state = 0`) and takes **branch B** (`0x08002A2A..0x08002A44`), confirmed directly by Capstone disassembly of `ic902-main-f6e8eb565043.bin`:

```text
0x08002A2A:  48 46        mov   r0, sb           ; sb = GPIOA (0x40010800)
0x08002A2C:  0f 21        movs  r1, #0xf         ; pin 15 (PA15)
0x08002A2E:  ff f7 47 fd  bl    0x080024c0       ; -> sub_8000A08(GPIOA, 1 << 15)
0x08002A32:  38 b1        cbz   r0, 0x08002a44   ; PA15 LOW  -> jump to DFU branch
0x08002A34:  ...                                 ; PA15 HIGH -> increment boot count
0x08002A3C:  ff f7 68 fe  bl    0x08002710       ; SP gate -> jump to application
0x08002A40:  00 25        movs  r5, #0
...
0x08002A44:  01 25        movs  r5, #1           ; R5 = 1 -> stay in resident DFU pump (0x08002A80 -> sub_8002BF0)
```

### 2.2 Direct Pin Read (`sub_8000A08`) and Logical Button `0x80`

Disassembly of `sub_8000A08` confirms the bootloader reads `GPIOA_IDR` directly with **no matrix scan and no column drive**:

```text
0x08000A08:  80 68        ldr   r0, [r0, #8]     ; GPIOx_IDR
0x08000A0A:  08 40        ands  r0, r1           ; mask 1 << 15
0x08000A0C:  18 bf        it    ne
0x08000A0E:  01 20        movne r0, #1
0x08000A10:  70 47        bx    lr
```

Earlier in `sub_8002748`, `0x08002788` configures `PA15` as an input with pull-up (`mode 1 -> 0x48 -> BSRR`), so `PA15` defaults high (`1`) unless pulled low externally at reset.

In the application firmware (`specs/results/2026-12-06-campaign-w5-reportpath/README.md`, `specs/results/2026-12-09-incident-report/README.md`):
- Row 10 of the 11-row GPIO pin table at `0x0800A64C` is `GPIOA` pin `15`.
- The key scanner `sub_80095B0` treats row 10 as active-low via direct GPIO read.
- Callbacks at `0x0800A48C` (`orr r1, r1, #0x80`) and `0x0800A49C` (`bic r1, r1, #0x80`) set and clear **logical button bit `0x80`** — the eighth logical express button.

### 2.3 The `23:45:38` DFU Window and One-Pass Restore (`a03d448`)

After earlier USB replugs and 8-key reconnects failed (because battery power hold kept the wedged MCU from resetting), a monitoring window recorded:

```text
[22:59:30.022] USB enumeration ...
[23:43:02.894] Device absent
[23:45:38.537] DFU DETECTED!
```

The device enumerated as `28BD:FFF1` (`ff00:1 in=65 out=65`, `1:6 in=8`), confirming it had entered the resident bootloader. At `2026-12-06T16:46:41.703Z` (`23:46:41` local, `emergency-stock-restore.log`, `XA-2ebae73ecb04`), stock restoration completed in a single pass (`cmd 1` OK -> `cmd 2` once -> blank verified -> 39 frames `0x08003808..0x0800AB07` -> body verified -> reset vector + SP last -> head verified -> `cmd 5` at `16:46:52.028Z` -> `28BD:0936` complete at `16:46:52.593Z`).

---

## 3. What Remains Unknown / Do Not Overclaim

Treat this recovery as a **documented research observation on `XHW-01`**, **not** as a repeatable recovery procedure:

| Item | Current Epistemic Status | Prohibited Claim |
|---|---|---|
| **Cause of the `23:45:38` reset** | **Unresolved / not instrumented.** No electrical, voltage, or current measurement exists. | Do **not** claim battery depletion caused the reset. |
| **Whether an express key was held at reset** | **Unknown.** With a blank store, `PA15` is consulted at `0x08002A32`, but no instrument recorded pin voltage or key state at `23:45:38`. | Do **not** claim a specific key-hold triggered recovery. |
| **PCB wiring of PA15 to a physical key** | **Unverified.** Firmware maps row 10 (`GPIOA` pin 15) to logical button bit `0x80`; physical board traces on this PCB revision were never inspected. | Do **not** claim physical wiring is confirmed or universal. |
| **Origin of the label "K8"** | **Colloquial project label only.** Derived from the 8th logical button (`0x80`); the physical silkscreen label is unverified. | Do **not** claim "K8" is a vendor or firmware term. |
| **Repeatability across units or states** | **Unverified.** Never re-tested; depends on a blank store (or absent `id=1` record) and a genuine MCU reset. | Do **not** claim this recovery is proven, repeatable, safe, or applicable to other Deco MW units or hardware revisions. |
