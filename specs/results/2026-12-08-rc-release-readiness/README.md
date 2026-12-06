---
id: XPD-RES-2026-12-08-rc-release-readiness
kind: research
title: "Performance Firmware Release Candidate — status BLOCKED, with the exact prerequisites named"
scope: [firmware, device-write, recovery]
lifecycle: active
reviewed: 2026-12-08
date: 2026-12-08
baseline: XA-f6e8eb565043
evidence:
  - "static: specs/results/2026-12-08-rc-recovery-gate/README.md"
  - "static: specs/results/2026-12-08-rc-instruction-verification/README.md"
  - "static: specs/results/2026-12-08-rc-headervalidate/README.md"
  - "static: specs/results/2026-12-06-hwcampaign-control/contradiction-ledger.md"
---

# Release readiness — Performance Firmware Release Candidate

## STATUS: **BLOCKED**

Two independent mandatory gates fail. Neither is a matter of confidence or caution; both are findings.

| Gate | Verdict |
|---|---|
| **§6 recovery** | **RECOVERY NOT ESTABLISHED** |
| **§4 cave ownership** | **SATISFIED** — both builds rebuilt on proven-unowned flash and re-verified |

The owner's instruction was explicit: *"Do not hide unresolved blockers behind conditional or optimistic
wording."* So: there is no deployment-ready release candidate. What exists is a working pipeline, two builds
whose machine code is verified and whose placement is not, and a precise statement of what is missing.

---

## 1. Firmware version and status

| | |
|---|---|
| Designation | Experimental Firmware v0.1 (no Release Candidate) |
| Status | **BLOCKED** |
| Binaries on disk | 3, all invalidated or non-deployable |
| Flashed | **nothing, ever** |

---

## 2. Implemented features

| Feature | State |
|---|---|
| Build pipeline (Thumb encoder, patcher, verifier, CLI, manifests) | **working** |
| Independent Capstone verification tooling | working, but was vacuous until corrected — see §6 |
| Diagnostic counters (Build A) | implemented; **binary invalidated by cave ownership** |
| Header-validated parser (Build E) | implemented; **binary invalidated by cave ownership** |
| Independent USB report generation | **not implemented** |
| Adaptive resampling | **not implemented — refuted as worthwhile** |
| Clock optimisation | **not implemented — refuted as useless** |
| Clean-room replacement firmware | feasibility only; **no toolchain** |

**Build E is the only build that changes behaviour**, and its measured effect is real: **−34.7 % phantom reports
and −87.4 % lost reports at a loud fill** (7.9×), with no change at a quiet fill and 0.003 % CPU. That is the
one demonstrated performance improvement in the project.

---

## 3. Performance comparison

| Metric | Stock | Build A `counters` | Build E `headervalidate` |
|---|---|---|---|
| Genuine acquisition rate | ≤211/s | unchanged | unchanged |
| Native report throughput | 210.91/s | unchanged | unchanged |
| USB emission rate | 210.91/s | unchanged | unchanged |
| Phantom reports per lost character (loud fill) | 1.3849 | unchanged | **0.9048 (−34.7 %)** |
| Lost reports per lost character (loud fill) | 15.1315 | unchanged | **1.9048 (−87.4 %)** |
| Missing-report rate (window C) | 14.1 % | unchanged | **not reduced** — see below |
| Mean transport latency | 1.403 ms | +~0.01 ms (E) | unchanged (E) |
| Data freshness | 3.761 ms mean | unchanged | unchanged |
| CPU | 642 cy/report | +~30 cy | +9–12 cy on cave entry |
| RAM | 48 B | +4 B | **+0** |
| Flash | ~29 KiB | +88 B | +46 B |
| Pressure / tilt / hover / buttons | — | bytes 0–9 identical | bytes 0–9 identical |

**Crucial qualifier:** Build E **does not reduce the 14.1 % missing-slot rate.** It reduces the *corruption*
that follows a lost character — fewer phantom coordinates, fewer cascading losses. Stock already loses exactly
one visible slot per event; the improvement is in accuracy and in resisting a pathological input, not in rate.

---

## 4. Native versus synthetic report rate

| | Native | Synthetic |
|---|---|---|
| Achieved | 210.91/s measured | **not implemented** |
| Demonstrated ceiling | 220 dots/s (candidate part, **I**) | 1000/s is bus-legal |
| What it would carry | real samples | 212 Hz of information at 1000 Hz cadence |
| Status | not improved by any build | refuted as worthwhile (see §5) |

**No synthetic build exists.** The resampling branch was closed on measured grounds, not on preference.

---

## 5. Architectural alternatives — final positions

| Alternative | Verdict | Decisive evidence |
|---|---|---|
| Native throughput (baud, framing, transports) | **closed** | wire 18 % utilised; controller not transport-limited |
| Parser resynchronisation | **closed, negative** | 5 of 8 variants recover **zero**; ceiling 0 % of visible gaps |
| **Header validation** | **implemented and effective** | −34.7 % phantoms, −87.4 % cascading loss at loud fill |
| Independent USB report generation | **viable, unbuilt** | fits in 1 % of core at the lowest clock tier |
| Adaptive resampling | **refuted as worthwhile** | 250 Hz cadence ceiling, blind reversal gate, no effect on stalls |
| Clock optimisation | **closed** | MCU binds at 188,324 rep/s; panel interval unchanged 72→144 MHz |
| Clean-room replacement | **feasible, build-blocked** | no ARM toolchain; panel semantics unknown |
| DMA / bare-metal | **no measurable gain** | −0.12 pp and −0.28 pp on a 99.4 %-idle core |

---

## 6. Validation results

**Passing:** `bun run check` 0/0 · `bun test scripts` **289 pass, 0 fail** · stock archive **0 findings** ·
per-build seven structural checks · Capstone branch and literal audit (67 checks).

**And a validation failure that matters:** the project's own `capstone_verify.py` was **vacuous**. Its literal
parser threw so **zero literal checks ever ran**; it counted literal-pool words as instructions; one assertion
ended in `... or True` and could never fail. It printed `VERIFICATION PASSED` while checking less than it
claimed.

**This was the second silently-skipping verifier in one session.** The standing rule now: *a verifier's coverage
must be demonstrated, not assumed; a check that cannot fail is not a check.*

---

## 7. Compatibility assessment

**Verified in the image, not on a host:** report bytes 0–9 are byte-identical to stock in every build;
descriptor, endpoint sizes and packet length unchanged; bootloader and settings regions byte-identical.

**Not verified anywhere:** enumeration, HID report parsing by a real host stack, pressure, tilt, hover, buttons,
sleep/wake, reconnect. **No compatibility claim beyond byte-identity is made.**

**One open compatibility question:** report bytes 10–11 carry no field in the descriptor, so a conforming host
ignores them — but this repository's own `decodePenReport` reads `raw[10] << 16` as an X high byte and must mask
them. That is a property of our tooling, not the device.

---

## 8. Deployment and stock restoration readiness

### What is established

- Both stock acquisitions preserved, read-only, hash-pinned, verifier reports **0 findings**.
- Bootloader and settings regions byte-identical in every built image (checked on every build).
- The full change inventory per build, byte by byte, with addresses and before/after values.

### What is NOT established — and this is the blocker

**Recovery.** The program command **verifies nothing**: `R0` from the write call is destroyed and never tested,
the poll result is never read, and two silent-skip paths still report success. **"Successful flash" means the
framing was well-formed.**

**The one-way door:** a bad write is recoverable **only if the application's SP word is not plausible**. If it is
plausible but the application is broken, the bootloader is gone. There is no watchdog and `HardFault_handler` is
`B .`.

**The missing prerequisite, precisely:** a `cmd 3` write into blank store slots followed by a hand power-cycle,
in the three-step form specified in the recovery dossier — because `sub_80026D0` returns the *first* valid id-1
record, so a naive append is confounded by the existing record at `0x0801C240`.

**And no host implementation of the framed protocol exists in this repository.** Every operation shells out to
the vendor CLI, whose writes are labelled `FFF3` and whose `dfu` drives `MI_02` — the wrong interface, proven
inert.

### Cave ownership — **RESOLVED**

Both builds originally placed code inside **`0x0800AB08..0x0800ED3F`**. That address range was investigated properly, and the outcome corrected my own diagnosis in one direction while confirming it in another.

**What I got wrong:** scatter entry 1's `fn 0x0800A4C0` is not a copy — it is `movs r0,#0; stm r1!,{r0}; subs r2,r2,#4; bne`, a **zero-fill** that never reads the source field. The copy routine sits 14 bytes earlier at `0x0800A4B2`. **Nothing was ever copied from `0x0800AB08` into RAM.**

**What I got right:** the address was still **unowned**. Replaying the decompressor from its own listing yields 1160 bytes out of 721 from stream `0x0800A830..0x0800AB00` — which leaves `0x0800AB08` **seven bytes past live data**, inside entry 0's over-declared length, holding entry 1's filler source field.

**The "references" into the blank region were not references.** Seven 32-bit words pointed inside `0x0800ED40..0x0801BFFF`. Four of them carry `0x0800F04F` — which is the instruction encoding `4f f0 00 08` for `mov.w r8,#0`, not a load. The rest were misaligned decode artifacts inside compressed data. No branch, no table branch, no `movw`/`movt` reaches that region.

**Relocated, with proof:** caves now at `0x0800F400` (68 B) and `0x0800F460` (20 B) — one 1 KiB page, 116 of 1024 bytes used. `0xFF` throughout; zero 16-bit words image-wide; 1,729 bytes above `0x0800ED3F`, 52,224 below settings; outside bootloader and app.

**Structurally fixed, not just moved:** `FREE_FLASH` narrowed to `0x0800ED40..0x0801BFFF` and `SCATTER_DATA` is now refused per byte by `validatePatch`, so the old placement **cannot be rebuilt**.

| Build | Old (invalid) | New (verified) |
|---|---|---|
| `counters` | `96c774d410b9…` | **`cb49f935d91805b9f1435a5d09533fcf58aa934d0759fe3c740d2db275d7d5ee`** |
| `headervalidate` | `90ac48058131…` | **`19e6b093b171a9516f0b…`** |

### And the verifier now proves it can fail

The rebuilt `capstone_verify.py` resolves literals from Capstone operands, emits literal pools as `.word` spans so they are never counted as code, and replaces the `or True` with three real target checks — including "a branch into free flash must land on bytes this build wrote."

| Binary | Result |
|---|---|
| `counters-cb49f935d918` | **36 checks, 0 failed** |
| `headervalidate-19e6b093b171` | **63 checks, 0 failed** |
| `counters-96c774d410b9` (old) | **FAILS 4 checks** — `scatter-volume-untouched` first, at `0x0800AB08` |
| `--self-test` | **catches 10 of 10** named corruptions |

**That last row is the point.** The tool now fails the binary it previously passed. A check that cannot fail is not a check, and this one now demonstrably can.

---

## 9. Known limitations and remaining risks

1. **Nothing has been executed on silicon.** All behavioural claims are simulation.
2. **Both binaries are invalidated** pending cave relocation.
3. **The program command cannot confirm a write.** Post-flash verification is not available from the device.
4. **No watchdog**; `HardFault` is an infinite loop.
5. **Explaining the 14.1 % hover loss remains open.** It is a suppression state with ~14 ms relaxation; two
   mechanisms were refuted; the diagnostic build that would separate them is one of the invalidated binaries.
6. **Controller identity is inference.** HW0868 is supported by three convergent lines and confirmed by none.
7. **Never zero brick risk.** Not claimed, not implied.

---

## 10. Exact scope of the proposed owner authorization

**Nothing is proposed for approval yet.** Both mandatory gates fail, and the instruction is to mark the candidate
blocked if recovery cannot be established offline. It cannot.

When the two prerequisites are met, the transaction that would be proposed is bounded and reversible:

1. Flash the relocated, re-verified **Build A `counters`** first — it changes no behaviour and produces the
   measurement that closes the last open question.
2. Capture 12 s of hover with the existing tool; decode `Δseq` and `Δwaste`.
3. Only then consider **Build E**, which is the performance change.
4. Halt on any unexpected device state, any failed verification, or any operation outside the named scope.
5. Rollback is a re-flash of the stock image, which is preserved and hash-verified.

**This instruction does not authorize any of that, and neither do I.**

---

## What this does not grant

No device interaction, no firmware write, no flashing, no protection modification, no out-of-spec clock
operation, no hardware modification. This is a status report, not an authorization.
