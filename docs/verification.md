# Verification Stack, Coverage Gaps, and Failures

> **The core lesson:** Binary integrity is not executable correctness. Passing **660 unit tests** (at peak) and **270 Capstone static checks** coexisted with an image (`rc-e8443d821d31.bin`) that wedged the microcontroller in `HardFault_handler` on its first post-init USB interrupt. Test counts measure effort and structural conformance to internal specs; they do not establish runtime correctness.

---

## 1. What the Verification Stack Actually Checked

Every tool in the stack was real and none was fabricated. Together, they verified **byte placement, encoding round-trips, governance invariants, protocol codecs, and offline models**:

| Layer | Tool / Command | Latest Observed Result | What It Proved |
|---|---|---|---|
| **Patch pipeline & structural checks** | `scripts/build/build.ts` (`patch.ts`, `verify.ts`) | Built `rc-e8443d821d31.bin` (`771` changed bytes, all declared) | Output size `131072` B, bootloader (`0x08000000..0x08003420`) and settings (`0x0801C000..0x0801C7FF`) identical to stock, `SP`/`Reset` declared, no op in `SCATTER_DATA` (`0x0800A830..0x0800ED3F`), every changed byte declared |
| **Assembly** | Keystone `0.9.2` via `scripts/patches/rc/assemble.py` | **Drifted on current tree (`exit 1`)** — see §1.1 | Assembled `sof.s`, `emit.s`, and `extrap.s` (with `KS_MODE_V8` for `udiv`); checked allowed mnemonics, external call targets, absence of PC-relative loads, single `rc_extrap` call, and byte-identity of `SOF_BYTES` with `emitterBytes.ts` |
| **Independent disassembly** | Capstone `5.0.7` via `scripts/verify/capstone_verify.py` | **270 checks, 0 failed** (`exit 0`); `--self-test`: **10/10 caught** (`exit 0`) | Separated `.word` literal pools from code, checked no `udf`, verified every branch target is inside image, halfword-aligned, lands on a decodable instruction, and (in free flash `0x0800ED40..0x0801BFFF`) lands on bytes the build wrote; verified PC-relative literals hold RAM or flash addresses |
| **Unit & model tests** | `bun test --timeout 15000` | **660 pass, 0 fail** after `XD-08`/`XD-09` closure (`659 pass, 1 fail` at handoff across 36 files; `2.48M` assertions) — see §1.2 | Tested `fwModel.ts` arithmetic against 20 hand-computed vectors, LZ decompressor, framed bootloader codec, rate meter, Louise UI reducer, SP-last ordering, and all 36 `Recovery` failure-matrix/regression cases |
| **Governance & spec consistency** | `bun run check` (`scripts/specs/build.ts --check`) | **0 errors, 0 warnings** (`exit 0`, `701 ms`) | Verified decision/grant front matter, acceptance instruments, artifact manifests/SHA-256 bindings, and generated views |
| **Hardware round trip** | `deployLive.ts` / `probeReportId.ts` (`cmd 1` + `cmd 4`) | `cmd 1 -> [1,1,0]`; `cmd 4` matched stock `0x3268` (`1 KiB` at `0x08003800`) | Proved the synchronous Win32 HID transport speaks the resident bootloader's framed protocol (`reportId = 0x00`) on real silicon |

### 1.1 Observed `assemble.py --check` Drift

`specs/results/2026-12-08-rc-integrated/README.md` recorded `py scripts/patches/rc/assemble.py --check` passing on `rc-3924e81e52f6` (`688` bytes across 3 caves). When runtime mode selection (`selector.s`, `0x0800FD00`, 32 bytes) was added for `rc-e8443d821d31` in commit `b323fb3`, `SELECTOR_ORIGIN` and `SELECTOR_BYTES` were appended to `scripts/patches/rc/rcBytes.ts` without adding `SELECTOR` to `assemble.py`. As a result, `py scripts/patches/rc/assemble.py --check` currently exits `1` (`rcBytes.ts has drifted from the sources`).

### 1.2 Handoff `bun test` Failure (`659 pass, 1 fail`) and Closure Resolution

At peak (`7dcaae3`), the suite had 660 passing tests (`425` in `scripts/` at RC build time per `2026-12-09-rc-mode-selectable`). At closure handoff, `bun test --timeout 15000` ran **660 tests across 36 files** with **659 passing and 1 failing**:
- `scripts/bootloader/liveTransport.test.ts:33` failed because `XD-09-rc-deployment-retry.md` was added with `lifecycle: active` and `grants: [device-write]` while `XD-08-performance-rc-deployment.md` still kept `lifecycle: active`, so `DeviceWriteGrant.fromRepository()` returned `["XD-08-performance-rc-deployment", "XD-09-rc-deployment-retry"]`.
- **Closure resolution:** `XD-08` was marked `superseded` by `XD-09`, `XD-09` withdrew its consumed grant (`grants: []`), and `liveTransport.test.ts:33` now verifies that `DeviceWriteGrant.fromRepository()` throws `MissingGrantError` in the closed repository.

---

## 2. What the Verification Stack Assumed and Missed

Every layer answered *"are the bytes on disk and in flash the bytes the author wrote?"* None answered *"will these bytes execute safely inside the stock firmware's interrupts at 72 MHz?"*

### 2.1 Specific Technical Coverage Gaps

| Coverage Gap | What Was Assumed | What It Missed in `rc-e8443d821d31.bin` |
|---|---|---|
| **1. No interrupt-context execution** | Tested `fwModel.ts` in TypeScript (`runFw()`) starting from initialised state, supplied `mode`, pre-decoded arrivals, and guaranteed USB delivery | Never executed `sof_tick` (`0x0800F600`) under ARM Thumb-2 register state; the fatal `ldr r0, [r0]` at `0x0800F634` was never executed by any test or emulator |
| **2. No object-layout validation against stock** | Assumed `[0x20000628] + 0x0C` was a pointer-to-pointer indirection (stated directly in `sof.s` comments) | Missed that stock `0x08006414` treats `r0 = 0x20000628` as the object base (`ldr r0, [r0, #0xc]`), not a handle to dereference |
| **3. No stack-balance or SP-alignment check** | Capstone verified instruction decoding and branch targets, not prologue/epilogue pairing or SP mod 8 | Missed that `refresh` (`0x0800F898`) and `loadStale` (`0x0800F942`) push `{r4, lr}` and exit via `pop {pc}` (`0x0800F8B6`, `0x0800F8D4`, `0x0800F8D8`, `0x0800F958`), loading saved `r4` into `PC`; also missed `rc_emit` and `rc_extrap` pushing 7 registers (`28` bytes) despite `"24 bytes pushed"` alignment comments |
| **4. No differential testing against stock** | Tested `rc_extrap` arithmetic and mode-0 `fwModel` identity | Never ran a Thumb-2 emulator comparing patched `IRQ67` (`0x080050EA`) entry/exit against stock `0x080050EA -> 0x080052A4` across pre-init and post-init USB state |
| **5. No reset / retained-SRAM / blank-store HIL checks** | Tested `liveDeploy` and `Recovery` against `MockBootloader` and `FlashModel` | Mock did not model hardware-level USB enumeration failures, battery-powered VBUS retention, or `cmd 2` reply silence (discovered only on hardware) |
| **6. No hardware-in-the-loop (HIL) emitter test** | `cmd 1` + `cmd 4` round trip validated bootloader framing and transport only | No instrumented HIL test ran the patched application firmware; the first time `sof_tick` ran on real silicon was on the owner's only tablet |

### 2.2 Metrology and Model-vs-Measurement Confusion

- All RC performance numbers (e.g., mode 3 `0.884 mm` displayed error vs mode 0 `1.719 mm`, `~9,500` / `9,476` extra synthetic reports per window, `2.51 ms` vs `3.69 ms` lag) came from **offline simulation** (`scripts/patches/rc/fwModel.ts` and `bench.ts`) replayed over captured stock arrival timestamps (`p1-20261206T020502Z-usbpcap-win{A,B,C,D}.pcap`).
- **Zero RC reports were ever measured on a wire** because the RC faulted before emitting any pen traffic.
- The only device-measured cadence rates in the repository are from **stock** firmware (`2026-12-06-p1-stock-baseline`): `210.91 Hz` (Window A), `210.81 Hz` (Window B), `182.01 Hz` (`182.1 Hz` in `bench.ts`, Window C), and `202.25 Hz` (Window D).

### 2.3 Simulator vs. Hardware Discrepancies Found Earlier (CL-118)

Two defects had already demonstrated how green mock tests could fail on silicon:
1. **Vendor OUT length (`33` vs `65` bytes):** `apps/louise` originally built 65-byte vendor OUT reports (passing `165` mock tests), whereas live `MI_02` declares `out=33` (`reportId = 2` + 32-byte payload). `WriteFile` rejects mismatched lengths (`specs/results/2026-12-09-live-recovery-validation/README.md`).
2. **`0xF2` idle heartbeat:** Absent from the `9,677`-report active-pen corpus, but observed twice in a 10-second idle hardware capture (`~5000 ms` apart).

---

## 3. Vacuous Verifier History and Non-Gating Adversarial Review

### 3.1 Vacuous Checks in `capstone_verify.py` (CL-108, CL-109)

The verifier itself failed silently twice before hardening:
1. **Split-branch skip (`beea7b2`):** When only the first halfword of a 4-byte Thumb `b.w` changed (`0x080098A2`), `changed_runs` split the instruction and silently skipped verifying the branch while printing `VERIFICATION PASSED`. Fixed by coalescing short gaps.
2. **Dead literal parser, data-as-code, and `or True` tautology (`beea7b2` -> `c235248`, CL-109):**
   - `find_literals()` parsed `ins.op_str.split("#")[-1]` as hex; Capstone 5 renders `[pc, #0x38]`, leaving trailing `]`, throwing `ValueError` caught by `continue`, so **zero literal checks ran** while printing `VERIFICATION PASSED`.
   - Literal-pool words were decoded as Thumb instructions (over-reporting instruction count).
   - `check(tgt < APP_LO or tgt > APP_HI or True, "target classification", "")` could never fail.
3. **Unowned cave placement (`CL-108`, `CL-112`):** Early `counters` and `headervalidate` builds placed caves at `0x0800AB08` / `0x0800AB4C` / `0x0800AB60` inside `SCATTER_DATA` (`0x0800A830..0x0800ED3F`) while the pipeline's `writable-region` check accepted any declared cave without checking scatter ownership. Fixed in `c235248` by narrowing `FREE_FLASH` to `0x0800ED40..0x0801BFFF`, enforcing `SCATTER_DATA` per-byte in `validatePatch()`, and adding `--self-test` (`10/10` corruptions must break their named checks, later generalized from hardcoded `0x0800F400` in `2bffe37`).

### 3.2 Non-Gating Adversarial Review

Independent adversarial reviews repeatedly caught real bugs when run:
- **GPT-6 Luna** (`recovery-fortress/review.md`, Rounds 1–4; `hwcampaign-w9-adversarial`) uncovered counterexamples in recovery journal replay, post-finalize flash corruption, and shared-clock reasoning.
- **Post-incident RCA (`7dcaae3`, `d09a64e`):** Independent binary investigation uncovered the `sof_tick` `0x0800F634` pointer dereference and the `refresh`/`loadStale` stack mismatches after the brick, and the `PA15` reset-time bootloader entry path. *(Secondary closure handoff notes attribute these investigations to `GPT-6.2 Sol`, whereas committed `specs/` and `git log` records do not name a model; see [`docs/orchestration.md`](orchestration.md).)*

**Process failure:** Independent review was **advisory, not gating**. No independent instruction-level review of `sof.s`, `emit.s`, or `extrap.s` against stock USB state structures ran before deployment to `XHW-01`.
