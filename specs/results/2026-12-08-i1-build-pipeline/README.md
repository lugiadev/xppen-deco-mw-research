---
id: XPD-RES-2026-12-08-i1-build-pipeline
kind: research
title: "I1 build pipeline: a binary patcher, a Thumb encoder checked against the image, and an identity build that hashes to stock"
scope: [firmware, build-pipeline, reproducibility]
lifecycle: active
reviewed: 2026-12-08
date: 2026-12-08
baseline: XA-f6e8eb565043
evidence:
  - "auto: bun test scripts/build — 83 pass, 0 fail (39 encoder vectors read from the stock image)"
  - "auto: bun run scripts/build/build.ts identity — output sha256 f6e8eb5650433c5fb9589d985b1989c0181dbd65c37b0250d865e3aaaaf4c850, 0 changed bytes, verification ok"
  - "static: artifacts/builds/identity-f6e8eb565043.manifest.json"
---

# I1 build pipeline — binary patching, not C compilation

**Record:** XPD-RES-2026-12-08-i1-build-pipeline
**Subject:** `XA-f6e8eb565043` (`artifacts/blobs/deco-mw/ic902-main-f6e8eb565043.bin`, 131,072 bytes)
**Method:** Bun/TypeScript tooling under `scripts/build/`; the stock image is read-only input.
**Date:** 2026-12-08

Labels: **FACT** (observed on this machine, cited), **INFERENCE** (follows from a fact, not
observed end-to-end), **NOT MEASURED**.

## 0. Why patching

FACT — this machine has no ARM cross-compiler. `arm-none-eabi-gcc` and `clang` are absent from
`PATH`; the only `gcc` present is the host x86_64 build from scoop. Bun 1.4.0 and Python 3.13 are
the available runtimes. Nothing in this repo has ever compiled firmware, and no toolchain was
installed to make this record.

FACT — therefore the build strategy is **binary patching**: a named, declarative patch applied to
a hash-pinned copy of the stock image, producing a complete 131,072-byte image under
`artifacts/builds/`. The stock file is never written.

INFERENCE — patching constrains what a patch can express: it can rewrite instructions and data,
relocate small routines into free flash, and repoint literals, but it cannot add a linker step,
new sections, or compiler-generated code. Any patch that needs more than the free-flash cave is a
hypothesis about flash layout, not a build.

## 1. Measured regions

FACT — regions read directly from the stock image (offsets are `address - 0x08000000`):

| Region | Range | Size | Rule |
|---|---|---|---|
| Bootloader | `0x08000000..0x08003420` | 13,345 B | must stay byte-identical |
| Application | `0x08003800..0x0800AB07` | 29,448 B | writable; vector table at `0x08003800` |
| Free flash cave | `0x0800AB08..0x0801BFFF` | 70,904 B | writable; all `0xFF` in stock |
| Settings block | `0x0801C000..0x0801C7FF` | 2,048 B | must stay byte-identical |
| Second `0xFF` run | `0x0801C280..0x0801FFFF` | 15,744 B | **not** declared writable |

FACT — the vector table's first two words are `SP=0x200046C0` and `reset=0x08003985`.

FACT — the first `0xFF` run is exactly 70,904 bytes and ends one byte before the settings block;
it is the only cave the patcher declares. The second run sits after the settings block and is
deliberately left undeclared: nothing yet says what writes it.

NOT MEASURED — whether the bootloader or the vendor updater erases and reprograms `0x0800AB08+`
on a normal boot or firmware update. A relocated routine must not assume that cave survives.

## 2. Files

1. `scripts/build/bits.ts` — byte emission, register/immediate/alignment checks.
2. `scripts/build/thumb.ts` — modified immediates, MOV/MOVW/MOVT, branches, BX/BLX; re-exports
   the rest so a patch imports one module.
3. `scripts/build/ops.ts` — loads/stores and register arithmetic.
4. `scripts/build/asm.ts` — fixed-origin assembler with literal pool and label fixups.
5. `scripts/build/patch.ts` — constants, hash-pinned stock load, region/overlap validation, apply.
6. `scripts/build/verify.ts` — structural validation and CRC-16/CCITT-FALSE.
7. `scripts/build/patches.ts` — the declarative patch registry (currently `identity`).
8. `scripts/build/build.ts` — the CLI.
9. `scripts/build/thumb.test.ts`, `patch.test.ts`, `verify.test.ts`, `build.test.ts` — tests.

## 3. Encoder coverage and how it was checked

The test suite does not assert byte literals copied from a reference. For each vector it encodes
the instruction from its operands and compares against the stock image at the address where that
instruction actually sits. 39 vectors cover:

| Form | Encoder | Vector example |
|---|---|---|
| `MOVS Rd,#imm8` | `movsImm` | `0x08003a4e` `MOVS R4,#0x40` |
| `MOV.W Rd,#imm` (modified) | `movW` | `0x08003b20` `MOV.W R11,#0` |
| `MOVW` / `MOVT` | `movw`, `movt` | `0x08003c06` `MOVW R1,#0x433` |
| `LDR Rt,=literal` | `ldrLit` | `0x08003970`, `0x08003978`, `0x08003988` |
| `LDR/STR [Rn,#imm12]` | `ldrImm`, `strImm` | `0x08004844`, `0x080039dc` |
| `LDRB/STRB` (compact, imm12, negative imm8) | `ldrbImm`, `strbImm` | `0x0800409a`, `0x0800511a`, `0x080039b8` |
| `LDRH/STRH` | `ldrhImm`, `strhImm` | `0x08004f36`, `0x08004804` |
| `LDR/STR [Rn,Rm,LSL#n]` | `ldrReg`, `strReg` | `0x08003a02` |
| `ADD/ADDS/SUB/SUBS` (imm3, imm8, imm12, register) | `addsImm`, `subsImm`, `addW`, `subW`, `addsReg`, `subsReg`, `addReg` | `0x08003a8a`, `0x08003a8c`, `0x08003b3c` |
| `CMP` | `cmpImm`, `cmpReg` | `0x080039bc`, `0x08003b00` |
| `B` (T2) / `B.W` (T4) | `b`, `bW` | `0x08003a50`, `0x08003c00` |
| `BL` (T1) | `bl` | `0x08003974`, `0x08003a16` |
| `BX` / `BLX` | `bx`, `blx` | `0x0800397a`, `0x08003986` |
| `LSLS` / `LSRS` | `lslsImm`, `lsrsImm` | `0x08003aa2`, `0x08003b60` |
| `AND`/`ORR`/`BIC` (modified imm, with S) | `andImm`, `orrImm`, `bicImm` | `0x08003b4c`, `0x08003b1a`, `0x08003c60` |
| `ORR.W` register | `orrReg` | `0x08003a9e` |
| `NOP` | `nop` | none in the image; `0xBF00` is spec-derived |

FACT — `bun test scripts/build` reports 83 pass, 0 fail. That includes 39 image-derived vectors,
the modified-immediate round trip (`thumbExpandImm(0x400) == 0x80000000`,
`thumbExpandImm(0x980) == 0x00100000`), assembler pool/label resolution, and every refusal the
patcher makes.

NOT MEASURED — execution. No encoded instruction has been executed on the device or an emulator.
Byte equality with stock is evidence of *encoding*, not of *behaviour*.

## 4. Patcher rules

FACT — `applyPatch` refuses, before writing anything:

- an input whose SHA-256 is not `f6e8eb5650433c5fb9589d985b1989c0181dbd65c37b0250d865e3aaaaf4c850`;
- an op outside `0x08003800..0x0800AB07` and the declared cave;
- an op straddling a region boundary;
- an odd (non-halfword) address;
- two ops touching the same byte;
- an op with no note (the manifest would then carry bytes with no reason);
- any output path outside `artifacts/builds/`, and any path inside `artifacts/blobs`,
  `artifacts/stock` or `artifacts/captures`.

The verifier independently checks size, vector table, bootloader identity, settings identity,
per-byte accounting in both directions (changed byte with no declaration, declaration that never
landed), writable-region membership, and stock identity.

## 5. The identity build

```
$ bun run scripts/build/build.ts identity
output       artifacts/builds/identity-f6e8eb565043.bin
             sha256 f6e8eb5650433c5fb9589d985b1989c0181dbd65c37b0250d865e3aaaaf4c850  131072 bytes  crc 0xd425
verification ok
```

FACT — the identity output is byte-identical to stock: same SHA-256, same size, same
CRC-16/CCITT-FALSE (`0xd425`), zero changed bytes. A second run writes identical bytes; the
manifest differs only in its timestamp. The manifest is
`artifacts/builds/identity-f6e8eb565043.manifest.json` and records input/output hashes, the patch
ops, the byte-diff list, every verification check, the runtime versions and the SHA-256 of each
build source file.

FACT — `artifacts/builds/*.bin` is gitignored; the binary is regenerated from the manifest and
the source hashes, in line with the rule that a binary enters as a manifest, not a blob.

## 6. Commands

```
bun test scripts/build                              # 83 tests
bun run scripts/build/build.ts identity             # build one patch
bun run scripts/build/build.ts <patch> --out-dir artifacts/builds
```

Adding a patch: append an entry to `scripts/build/patches.ts` with ops at absolute addresses,
assemble bodies with `Asm` (origin inside the cave or at a free application address), then run the
CLI. The verifier and the manifest are the gate; a patch that cannot be accounted for byte-for-byte
does not ship.

## What this does not grant

Results are evidence. Implementation runs from an accepted plan, never from a result. This record
grants no device write, no flashing, no upload, and no claim that any patched image boots: it
establishes only that a stock-derived image can be built, hashed and structurally verified on this
machine, and that the encoder agrees with 39 real instructions. Nothing here was run on hardware.
