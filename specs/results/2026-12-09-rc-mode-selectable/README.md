---
id: XPD-RES-2026-12-09-rc-mode-selectable
kind: research
title: "Performance RC — runtime mode selection, span-verified writes, and rollback"
scope: [firmware, recovery, deployment]
lifecycle: active
reviewed: 2026-12-09
date: 2026-12-09
baseline: XA-f6e8eb565043
evidence:
  - "auto: bun test scripts -> 425 pass, 0 fail"
  - "auto: py scripts/verify/capstone_verify.py artifacts/builds/rc-e8443d821d31.bin -> 270 checks, 0 failed"
  - "static: specs/results/2026-12-06-hwcampaign-control/contradiction-ledger.md"
  - "static: artifacts/builds/rc-e8443d821d31.manifest.json"
---


# The RC is mode-selectable at runtime

## The artifact

| | |
|---|---|
| Binary | `artifacts/builds/rc-e8443d821d31.bin` |
| **sha256** | **`e8443d821d314bda1a86e462dff63ec877f4db5c0c98e7a7baabdd39e72ee33c`** |
| Size | `131072` B |
| Changed bytes | 771, all declared by patch `rc` |
| Capstone | **270 checks, 0 failed** |
| Tests | 425 pass / 0 fail across 25 files |

Supersedes `rc-3924e81e52f6` (no runtime selection) and `rc-07485ac507fc` (selector bits wrong).

## Selecting a mode

Vendor OUT command **`0xB9`**, payload byte 2:

```
02 B9 <mode>          report ID 2, vendor command 0xB9, mode byte
```

| Mode | Bits 0..1 | Bit 2 | Cadence | Extrapolation |
|---:|---|---|---|---|
| 0 | `00` | — | native (stock) | — |
| 1 | `01` | 0 | 250 Hz | on |
| 2 | `10` | 0 | 500 Hz | on |
| 3 | `11` | 0 | **1000 Hz** | **on** |
| 5/6/7 | `01/10/11` | 1 | 250/500/1000 Hz | off |

Bit 2 exists so a hold run and an extrapolate run differ by one RAM byte, not two flashes.

**Why `0xB9`.** `sub_800A29C` dispatches vendor commands through a 9-case TBB at `0x0800A2E8`:
`SUBS R0,R1,#0xB0 ; CMP R0,#8 ; BHI default`. `0xB9 − 0xB0 = 9 > 8`, so `0xB9` falls to the default
arm, which handles only `0xCC`, `0xF2` and `0xFE`. It was unused and is now claimed.

## How mode 0 stays stock

**The hook is four bytes.** `0x0800A2E0` was `SUB.W R0,R1,#0xB0`; it is now `B.W 0x0800FD00`.

**The cave** (32 bytes at `0x0800FD00`, assembled from `scripts/patches/rc/selector.s`):

```
0x0800fd00  b929       cmp  r1, #0xb9
0x0800fd02  07d1       bne  0x0800fd14
0x0800fd04  054b       ldr  r3, [pc, #0x14]      ; -> 0x200046E0
0x0800fd06  a278       ldrb r2, [r4, #2]
0x0800fd08  02f00702   and  r2, r2, #7           ; bits 0..2 only
0x0800fd0c  1a70       strb r2, [r3]
0x0800fd0e  0120       movs r0, #1
0x0800fd10  faf72dbb   b.w  0x0800a36e           ; stock epilogue, pop {r4-r6,pc}
0x0800fd14  a1f1b000   sub.w r0, r1, #0xb0
0x0800fd18  faf7e4ba   b.w  0x0800a2e4           ; stock CMP R0,#8
```

Every other vendor command replays the stock subtraction and the stock compare. The selector is
written by a **byte store of a masked value** — a wider mask would let an out-of-range mode through,
and a halfword or word store would touch `+0x01`, which belongs to the resampler.

**Nothing writes the selector at boot.** Mode 0 is the power-on state because the only store to
`0x200046E0` in the image is inside the `0xB9` arm, and the device never sends itself a vendor
command. The emitter then takes its stock branch: `ands r0,#3 ; beq native`.

Verified by test, not by reading: the literal at `0x0800FD1C` is `0x200046E0`, the mask bytes are
`02f00702`, the store is `1a70`, and the cave does not overlap `rc_extrap` (`0x0800FC00 + 232 =
0x0800FCE8`).

## Recovery: the blocker that was actionable, resolved

`cmd 3` verifies nothing — it loop-exits at `0x08002E3A` and answers `{03}` for a written record and a
skipped one alike (CL-111). But **`cmd 4` is a real oracle**: it reads a length with `LDRH.W` at
`0x08002E1E` and returns a CRC the device computed over its own flash.

`scripts/bootloader/verifySpans.ts` turns that into write verification:

- the image is split into **4 KiB spans** (one erase page, so a failure localises to a page)
- each span's expected CRC is computed by the host before the write
- each span is asked for by CRC after the write and compared
- **silence is a failure**, not a skip; `retries` re-asks on silence only — a wrong CRC is an answer
- the summary never says "match" when a span did not

Of the nine rows in the CL-116 failure matrix, this resolves **rows 1, 2, 3, 4 and 7** — the ones that
were silent because the bootloader does not check. They are now detectable by the host.

**The 16-bit length trap is guarded twice.** `0x20000` truncates to `0x0000`, and CRC of zero bytes is
`0x0000` — the vendor's own recorded failure. `rangeCrcRequest` throws on a length above `0xFFFF`;
`planSpans` throws on a span above it. Both have negative tests.

## Rollback

`scripts/bootloader/rollback.ts` builds the way back from the archived stock image, and refuses
anything else:

- `stock.length` must be 128 KiB, else throw
- `stockSha256` must equal `f6e8eb565043…`, else **refuse** — rolling back to something that merely
  looks like stock silently changes the device's identity
- the write target is the application region only; the bootloader is never written

Three fidelities, and the module will not blur them:

| Fidelity | Meaning |
|---|---|
| `byte-exact` | image restored **and** the store page restored from a snapshot |
| `image-only` | image restored, store gone: **boots**, settings lost |
| `unverifiable` | no stock identity: refused before it starts |

`recordsFromStore` pulls id-1 records newest-first, because `sub_80026D0` returns the **first** valid
match on page 1 — restoring oldest-first would leave the device reading the wrong one.

## Verification performed

| Check | Result |
|---|---|
| `bun run check` | 0 error, 0 warning |
| `bun test scripts` | **425 pass, 0 fail** |
| `capstone_verify.py rc-e8443d821d31` | **270 checks, 0 failed** |
| `verifyStock.ts` | archive intact, 0 findings |
| selector hook → cave | `b.w 0x800fd00` at `0x0800a2e0`, decoded back |
| cave → selector literal | `0x200046E0`, not the report buffer |
| cave → stock fallback | `sub.w r0,r1,#0xb0` then `b.w 0x0800a2e4` |
| cave overlap | clears `rc_extrap` end `0x0800FCE8` |
| rollback image | byte-identical to the stock application region |
| stock store | 2 id-1 records found, restorable |

## Genuinely unresolved deployment blockers

These are not recommendations. They are the things that remain true after everything above.

1. **One-way door, undetectable in principle.** A skipped record **above the SP word** leaves the boot
   gate passing into erased flash. Span verification finds it *after* the write — but by then the
   device may already have left the bootloader. Detection is not recovery. Mitigation: order the
   record stream so the SP word's 8 bytes are the **last** span verified before `cmd 5`, which narrows
   the window; it does not close it.
2. **No on-device fallback.** `HardFault_handler` is `B .` at `0x08000A2C`, there is no watchdog, and
   the boot gate at `sub_8002710` tests SP plausibility only. Nothing on the silicon catches a bad
   image.
3. **The store cannot be read back.** There is no host command that returns store contents, so a
   snapshot can only be taken if the application exposes it — which it does not. `image-only` is the
   only honest fidelity available today.
4. **`UDIV` has never executed on this silicon.** The stock image contains zero divides and no
   `__aeabi_idiv`; `rc_extrap` adds the instruction class. Architecturally obligatory on ARMv7E-M,
   encoder and decoder agree — that is three converging lines, not an execution.
5. **Mode 0 is not free.** The SOF hook and the capture still run. Byte-identical output is not zero
   cost, and nobody has priced it.
6. **Nothing here was flashed.** Every behavioural number is a model over captured data. The span
   oracle has never been pointed at the device.

## What would clear the deployment gate

An owner-accepted decision granting `device-write`, covering: `cmd 1` info, `cmd 4` over a blank span
and over a known span (to confirm the CRC algorithm matches the host's), then `cmd 3` writing a single
4 KiB span of the stock image back over itself, then `cmd 4` again. That exercises erase-adjacent
behaviour, the program path and the oracle in one cycle without changing a byte of the image.

## What this does not grant

Nothing here authorizes a device operation. No `device-write`, no flashing, no erase. The binary was
built offline and verified statically; it has never been sent to the tablet, and the span oracle has
never been pointed at the device. The gates named in `XD-02` stand unchanged, and a further cycle
requires a new owner-accepted decision with a verified recovery procedure.
