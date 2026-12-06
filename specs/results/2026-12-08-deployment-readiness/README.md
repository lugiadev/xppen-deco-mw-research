---
id: XPD-RES-2026-12-08-deployment-readiness
kind: research
title: "Deployment readiness — Experimental Firmware v0.1 first builds, verification results, and what is not ready"
scope: [firmware, device-write, recovery]
lifecycle: active
reviewed: 2026-12-08
date: 2026-12-08
baseline: XA-f6e8eb565043
evidence:
  - "offline: bun run scripts/build/build.ts counters — build, manifest, seven verification checks"
  - "static: specs/results/2026-12-08-cl17-recovery/README.md"
  - "static: specs/results/2026-12-08-i2-diagnostic-counter/README.md"
  - "static: artifacts/manifests/XA-f6e8eb565043-deco-mw-main-flash-second.md"
---

# Deployment readiness — v0.1

Owner milestone: *"a real experimental firmware binary ready for controlled device validation."* Two binaries
exist. One is ready for review. **Nothing has been flashed and nothing will be without explicit authorization.**

---

## 1. Builds produced

| Build | File | Size | sha256 | Status |
|---|---|---:|---|---|
| `identity` | `artifacts/builds/identity-f6e8eb565043.bin` | 131,072 | `f6e8eb5650433c5fb9589d985b1989c0181dbd65c37b0250d865e3aaaaf4c850` | **byte-identical to stock** |
| **`counters`** | `artifacts/builds/counters-96c774d410b9.bin` | 131,072 | `96c774d410b9d74956ca6bab43b9334f42b0a337dce16e78d51e6a5e1a987a73` | **ready for review** |

**Determinism proven:** `counters` was built twice and produced the identical hash both times. `identity`
produced a byte-identical copy of stock, which is the pipeline's own sanity check.

**Binaries are not committed to git.** The repository rule is that a binary enters as a manifest, never a blob.
The `.bin` files live on disk under `artifacts/builds/`; the manifests are committed. The binary is reproducible
from the manifest plus the immutable stock image, which is a stronger guarantee than storing the bytes.

---

## 2. What `counters` changes

**96 bytes written, 95 differ.** Every changed byte is declared by the patch and listed in the manifest.

| Address | Stock | Patched | Why |
|---|---|---|---|
| `0x08006A54` | `ff f7 6e ff` | `04 f0 58 f8` | `BL sub_8006934` → `BL` builder cave. Same length, same return address, `R0`/`R1` untouched |
| `0x080098A2` | `00 f0 33 b8` | `01 f0 53 b9` | `B.W sub_800990C` → `B.W` receive cave. A branch, not a call — `LR` already holds the caller's return |
| `0x0800AB08` | 68 × `FF` | builder cave | increment frames, compute waste, pack, store `buffer[10]`/`[11]`, tail-call the sender |
| `0x0800AB4C` | 20 × `FF` | receive cave | increment the byte counter, tail-call the parser |

### The telemetry encoding (`pair79`)

| Bits | Meaning |
|---|---|
| `b10[6:0]` | frames built, mod 128 |
| `b10[7]` | waste bit 8 |
| `b11` | waste bits 7:0 |

`waste = (USART2 bytes received) − 10 × (frames built)`, mod 2¹⁶.

**Why two counters and not one:** a single frames-built counter cannot distinguish *why* it failed to advance —
a lost UART character, a rejected frame, and a frame the panel never sent all look identical. The two deltas are
independent:

- **`Δseq > 1`** → reports were built and not delivered (USB/host side).
- **`Δwaste > 0`** → bytes arrived at the MCU that no accepted frame accounts for (panel/UART side).
- **both flat across a gap** → the panel simply paused.

**This is what separates CL-91's two surviving mechanisms** — "the panel stopped sending" versus "we lost a
character and resynchronised" — which no host-side measurement could ever do. That was the single highest-value
unknown in the project.

**Horizons:** `seq` repeats every 128 reports (0.61 s at 211 reports/s); `waste` every 512 discarded bytes.
Counters sit at `0x20007FF0`/`0x20007FF2`, the top of the free region and furthest from the descending stack
(`SP = 0x200046C0`).

---

## 3. Verification — all seven checks pass

| Check | Result |
|---|---|
| size | `131072` bytes, as expected |
| vector-table | `SP=0x200046c0`, `reset=0x08003985` — **stock values** |
| bootloader-identical | `0x08000000..0x08003420` byte-identical to stock |
| settings-identical | `0x0801C000..0x0801C7FF` byte-identical to stock |
| changed-bytes-accounted | **95 changed bytes, all declared** by the patch |
| writable-region | every write inside `0x08003800..0x0800AB07` or a declared cave |
| stock-identity | input sha256 and CRC-16/CCITT-FALSE `0xD425` confirmed before patching |

Output CRC-16/CCITT-FALSE: **`0x7DDE`** (stock `0xD425`).

### Offline behavioural simulation

**This is a simulation and is labelled as one.** No ARM execution is available on this machine, so
`scripts/patches/thumbSim.ts` decodes the emitted encodings, executes them against a flat 32 KiB RAM model, and
halts on branch-out.

Replayed against all four captures: **9,677 of 9,677 reports**, every consecutive pair `Δseq = 1` and
`Δwaste = 0`, and buffer bytes 0–9 byte-identical to stock. Injected faults: dropping one report gives
`Δseq = 2` with waste flat; ten discarded bytes give `Δwaste = 10` with seq flat; the `0xFFFF → 0` wrap yields
`9`, not a negative.

**It demonstrates logic, not execution on silicon.** A device run is the only thing that can promote it.

---

## 4. CL-17 resolved — recovery requirements

**The device does not brick.** The boot-state store is a **boot latch, not a memory**: an erased store is read
as a parameter miss and control **falls through to the application**. The device neither bricks nor waits in DFU.

**The unrecoverable state is narrower and different:** a **half-programmed application with the latch gone** —
i.e. a power interruption during a program phase that runs for minutes.

### Therefore the deployment requirements are

1. **Uninterruptible power for the whole flash operation.** This is the only hard precondition, and it is a
   property of the environment, not the firmware.
2. **The stock image in hand, verifiable by hash**, to restore by re-flashing if the application misbehaves.
   Both acquisitions are preserved, read-only, and the verifier reports `0 findings`.
3. **Bootloader and settings regions must remain untouched** by any patch. `counters` does not write to either,
   and the verifier checks it on every build.
4. **Do not pass the open command** (`B2 02` / `0xCC`) during validation. It rewrites USART2 to 19200, which caps
   the link at 192 reports/s, and opens an unbounded handshake with no watchdog. All captures to date are of the
   *unopened* state.

---

## 5. What is NOT ready

| Item | Status |
|---|---|
| **Device validation of any build** | **not attempted.** No flash has occurred |
| **Build B — parser resync** | designed and simulated in TypeScript, **not yet a registered binary patch** |
| Build C — newest-sample hold | not implemented |
| Stock-versus-experimental benchmark on device | blocked on device validation |
| HID compatibility test against a real host | blocked on device validation |
| Independent review of the patch bytes | **recommended before flashing** |

---

## 6. Readiness verdict

**`counters` is ready for controlled device validation, subject to owner authorization.**

It is a genuine flashable firmware image: deterministic, fully diffed, structurally verified, with the bootloader
and settings regions provably untouched, and a documented recovery path. Its behavioural correctness is
demonstrated **by simulation only**, and that limitation is stated rather than glossed.

**What it deliberately does not do:** it does not change report cadence, does not resample, does not alter the
descriptor, does not touch the panel protocol, and does not write outside two declared caves. It adds
instrumentation and nothing else — the smallest change that produces new information.

**Recommended sequence if authorized:**
1. Flash `counters` under uninterruptible power.
2. Capture 12 s of hover motion with the same tool that produced the four stock captures.
3. Decode `Δseq` and `Δwaste`. That single capture answers CL-91 — the last blocking unknown — using a build
   that changes no behaviour.

---

## 7. UPDATE — Build B cancelled on evidence (A2)

A parser study landed after this report and **cancels Build B**.

| Parser variant | Reports recovered |
|---|---:|
| scan-forward (P1) | **zero** |
| header-validated (P2) | **zero** |
| ring-occupancy (P3) | **zero** |
| budgeted (P4) | **zero** |
| anchored (P5) | 47.1 % of data loss, **0 % of visible gaps** |

The ring never holds more than 10 bytes on any stream, so **discard policy is irrelevant**; only *when a frame
ends* pays. And "the panel lost a character" is refuted independently: a memoryless channel predicts
`P(empty | prev empty) = 0.02` against a measured **0.50**, and the model cannot construct window C's
**25-slot holes**.

**What replaces it:** a suppression state with **~14 ms relaxation**, which reproduces 40–45 % of holes at
k ≥ 3 against a measured 39.8 % — converging exactly with P20's independent hazard curve.

**So `counters` remains the only build in v0.1, and it is the right one.** The loss is a state, not a corrupt
character, and `Δwaste` is what will show whether the MCU observes bytes during a gap.

---

## What this does not grant

No flashing, no device write, no protection modification, no out-of-spec clock operation, no hardware
modification. This report is a readiness assessment for owner review, not an authorization.
