---
id: XPD-RES-2026-12-08-rc-instruction-verification
kind: research
title: "Independent instruction audit of Build A with Capstone — every branch, literal and register the patch touches, decoded by a disassembler the project did not write"
scope: [firmware, binary-patch, verification, thumb2]
lifecycle: active
reviewed: 2026-12-08
date: 2026-12-08
baseline: XA-f6e8eb565043
method: "Capstone 5.0.7 (third-party ARM decoder) against the shipped bytes of artifacts/builds/counters-96c774d410b9.bin; literal pools separated by resolving every PC-relative load; the caves replayed by an evaluator built only from Capstone's output and compared to scripts/telemetry/codec.ts::pack('pair79') re-implemented from its written definition. No project encoder or simulator was used. Read-only on artifacts/. Zero device I/O."
evidence:
  - "static: artifacts/builds/counters-96c774d410b9.bin — 131072 bytes, sha256 96c774d410b9d74956ca6bab43b9334f42b0a337dce16e78d51e6a5e1a987a73 (matches the manifest)"
  - "static: artifacts/blobs/deco-mw/ic902-main-f6e8eb565043.bin — 131072 bytes, sha256 f6e8eb5650433c5fb9589d985b1989c0181dbd65c37b0250d865e3aaaaf4c850"
  - "static: artifacts/builds/identity-f6e8eb565043.bin — byte-identical to stock, re-hashed here"
  - "auto: py scripts/verify/rcIndepAudit.py — 67 checks, 0 failed, exit 0"
---

# Independent instruction audit of Build A

A second decoder looked at the shipped bytes. Capstone 5.0.7, not the project's `scripts/build/thumb.ts`
encoder and not `scripts/patches/thumbSim.ts`. A bug shared by those two would be invisible to both; it is
visible here.

**Verdict: the machine code is what the dossier says it is.** 67 of 67 checks pass. Three things disagree
with the project — one wrong sentence in the dossier, two defects in the project's own Capstone tool, and
one open risk about the address the cave was placed at. None of the three is a defect in the build.

## 1. Changed bytes, re-derived without the manifest

Independent diff of built against stock: **95 bytes in 4 runs**, matching the manifest's 95 and its list.

| address | bytes | note |
| --- | --- | --- |
| `0x08006A54..0x08006A57` | 4 | hook |
| `0x080098A2` | 1 | hook — `0x080098A3` is `0xF0` in both images |
| `0x080098A4..0x080098A5` | 2 | hook |
| `0x0800AB08..0x0800AB5F` | 88 | both caves and their literals |

96 bytes are covered by the four declared ops; 95 differ. The project's "96 bytes at four sites, 95 of which
differ" is exact. The identity build re-hashes to stock, byte for byte.

## 2. Both caves, disassembled, with literal pools separated

A literal pool in Thumb disassembles into plausible instructions. The separation rule used here is the only
mechanical one: every address a PC-relative load actually reads is data, everything else decodes as code.

```
builder cave
0800AB08  dff83820  ldr.w   r2, [pc, #0x38]      ; -> 0x0800AB44
0800AB0C  1388      ldrh    r3, [r2]             ; r3 = rxBytes
0800AB0E  dff83820  ldr.w   r2, [pc, #0x38]      ; -> 0x0800AB48
0800AB12  b2f800c0  ldrh.w  ip, [r2]             ; ip = frames
0800AB16  0cf1010c  add.w   ip, ip, #1
0800AB1A  a2f800c0  strh.w  ip, [r2]             ; frames = frames + 1
0800AB1E  0cf10002  add.w   r2, ip, #0           ; flag-free MOV
0800AB22  d200      lsls    r2, r2, #3           ; 8x
0800AB24  6244      add     r2, ip              ; 9x
0800AB26  6244      add     r2, ip              ; 10x
0800AB28  9b1a      subs    r3, r3, r2           ; 32-bit, may go negative
0800AB2A  0cf07f0c  and     ip, ip, #0x7f
0800AB2E  1a0a      lsrs    r2, r3, #8
0800AB30  02f00102  and     r2, r2, #1
0800AB34  d201      lsls    r2, r2, #7
0800AB36  4cea020c  orr.w   ip, ip, r2
0800AB3A  84f80ac0  strb.w  ip, [r4, #0xa]
0800AB3E  e372      strb    r3, [r4, #0xb]
0800AB40  fbf7f8be  b.w     0x08006934
0800AB44  f27f0020  .word   0x20007FF2           ; [data] literal for 0x0800AB08
0800AB48  f07f0020  .word   0x20007FF0           ; [data] literal for 0x0800AB0E

receive cave
0800AB4C  dff80c20  ldr.w   r2, [pc, #0xc]       ; -> 0x0800AB5C
0800AB50  1388      ldrh    r3, [r2]
0800AB52  03f10103  add.w   r3, r3, #1
0800AB56  1380      strh    r3, [r2]
0800AB58  fef7d8be  b.w     0x0800990C
0800AB5C  f27f0020  .word   0x20007FF2           ; [data] literal for 0x0800AB4C
```

The dumps match the dossier line for line: same 19 instructions in the builder cave, same 5 in the receive
cave, same mnemonics, same operands, same addresses. Two of the three "instructions" a naive linear decode
produces between `0x0800AB44` and `0x0800AB50` — `ldrb r2,[r6,#0x1f]` and `movs r0,#0` — are constants, not
code.

## 3. Branch correctness

| site | instruction | target | delta from PC | aligned | lands on |
| --- | --- | --- | --- | --- | --- |
| `0x08006A54` | `bl` | `0x0800AB08` | `+0x40B0` | yes | cave entry |
| `0x080098A2` | `b.w` | `0x0800AB4C` | `+0x12A6` | yes | cave entry |
| `0x0800AB40` | `b.w` (T4, unconditional) | `0x08006934` | `-0x4210` | yes | `push {r4,r5,r7,lr}` |
| `0x0800AB58` | `b.w` (T4, unconditional) | `0x0800990C` | `-0x1250` | yes | `push {r3,r4,r5,r6,r7,lr}` |

Both cave exits are T4 encodings: `10 J1 1 J2` form, no condition field, so there is no predicate that
could be false. All four deltas are three orders of magnitude inside the ±16 MB Thumb-2 range, every target
is halfword-aligned, and every target decodes to a real instruction whose prologue begins there.

The stock instructions were confirmed first: `0x08006A54` is `bl 0x08006934` (`ff f7 6e ff`) and
`0x080098A2` is `b.w 0x0800990C` (`00 f0 33 b8`). The delta is exactly the redirection and nothing else —
class preserved (call stays a call, tail branch stays a tail branch), target changed, 4 bytes in each place.

The BL/B.W distinction is load-bearing and it is right. `bl` writes `LR = 0x08006A58`, so the cave's
`b.w 0x08006934` enters the sender with the correct return address on `LR`; the sender's `push {r4,r5,r7,lr}`
saves it and returns to `0x08006A58`. The receive site is a tail branch that runs *after* `pop.w {r4,lr}`,
so `LR` already holds the caller of `sub_8009878`; the cave's `b.w` leaves it alone.

## 4. Register contract at each hook

Read off the surrounding code, not assumed.

**`0x08006A54` (send hook).** Immediately before it: `uxth r1,r5` then `mov r0,r4`. Live on entry: `r0 = r4 =
buffer`, `r1 = UXTH(r5) = length`, `r4` = buffer, `r5` = length, `r7` = frame base. The cave writes exactly
`r2`, `r3`, `ip` — and `ip` is dead across a call by AAPCS — plus memory through `r4` at `+0x0A` and `+0x0B`.
It does not write `r0`, `r1`, `r4` or `r5`, so the sender receives its arguments unchanged. The continuation
at `0x08006A58` is `pop.w {r4,r5,r7,lr}; b.w 0x080095A4`: it consumes no return value, no argument register
and no flag. The cave clobbers `APSR` through `SUBS`/`LSLS`/`LSRS`/`AND`; nothing reads a flag across the
call, so that is free.

**`0x080098A2` (receive hook).** `mov r1,r4` at `0x0800989C` sets the parser's second argument, then
`pop.w {r4,lr}` at `0x0800989E` restores `r4` and `LR` before the branch. The cave writes exactly `r2` and
`r3`, both caller-saved, and one memory location: `[r2]`. The parser prologue at `0x0800990C` reads only `r0`
and `r1` (`mov r5,r0; mov r4,r1`), so the two registers the cave clobbers are not arguments and not
callee-saved. `r4` is the register the brief singles out and it is untouched.

**Stores.** Four store sites in total: `[r4,#0x0A]`, `[r4,#0x0B]` in the builder cave, and `[r2]` (twice, a
read-modify-write) in the receive cave. Nothing writes through any other base register.

## 5. Literal pool integrity

| literal | seen by | resolves to | aligned | inside another op? |
| --- | --- | --- | --- | --- |
| `0x0800AB44` | `0x0800AB08` | `0x20007FF2` | 4-byte | no |
| `0x0800AB48` | `0x0800AB0E` | `0x20007FF0` | 4-byte | no |
| `0x0800AB5C` | `0x0800AB4C` | `0x20007FF2` | 4-byte | no |

Each `ldr` addressed `((PC) & ~3) + disp` with `PC = address + 4`, and each landed on the word the dossier
declares. The four declared ops are mutually disjoint — `0x08006A54..0x08006A57`, `0x080098A2..0x080098A5`,
`0x0800AB08..0x0800AB4B`, `0x0800AB4C..0x0800AB5F` — and each literal lives in the cave that reads it, so no
patch overwrites a literal another patch depends on.

Both targets are halfword-aligned, `0x20007FF2 + 2 = 0x20007FF4 <= 0x20008000`, and both sit above the
initial `SP = 0x200046C0`. A sweep of every raw 32-bit word in the image finds no other reference to
`0x20007FF0` or `0x20007FF2`: nothing else in the firmware reads or writes those four bytes.

## 6. Entry and collision scan

Decoding every halfword offset in the image — every legal Thumb branch encoding on every byte pair, an
over-approximation of the reachable set — produces exactly three branches into the cave span:

- `0x08006A54 bl -> 0x0800AB08` — the hook,
- `0x080098A2 b.w -> 0x0800AB4C` — the hook,
- `0x0800AAFA blo -> 0x0800AB0E` — **not code**.

The third is a decode of the data blob that ends the image at `0x0800A980..0x0800AB07`. It is inside a
literal-pool block: the `ldr` at `0x0800A9F4` reads the word at `0x0800AAE0` in the same block, the block
contains `vpmin.s16` at `0x0800A99A` and `vbit` at `0x0800AADA`/`0x0800A85C` — NEON instructions a Cortex-M4F
cannot execute — and every PC-relative load in it reads a non-address constant (`0x050C1044`, `0x293E036A`,
`0x68199C3D`). The block also ends a code run with an unconditional `b` at `0x0800AAEA`. Decisive: in stock,
`0x0800AB0E` is `FF FF` and does not decode, so a live stock branch to it would fetch an undefined
instruction on the first frame the panel sent. It is a constant that looks like a branch, not a branch.

The same sweep asked the reverse question the brief names: **is any stock literal read from a word the patch
overwrites?** One hit exists — `ldr` at `0x0800AA6C` resolving to `0x0800AB54`, which is the second halfword
of the receive cave's `add.w r3,r3,#1`. It is the same data blob (the "loads" around it read `0xFFFFFFFF`,
`0x050C1044`, `0x293E036A`) and no branch and no raw word anywhere in the image targets `0x0800AA6C`. It is
data that decodes as a load, not a load.

## 7. Behaviour: the machine code against the wire codec

The two caves were replayed through an evaluator whose only input is Capstone's decoded instruction stream —
a closed whitelist of thirteen mnemonics, aborting on anything it did not expect. Output was compared to
`pack("pair79")` re-implemented from `scripts/telemetry/codec.ts`: `b10 = (seq & 0x7F) | (((waste >> 8) & 1) << 7)`,
`b11 = waste & 0xFF`, with `waste = (bytes − 10 × frames) mod 2^16`.

**289 of 289 cases agree** over `frames, bytes ∈ {0, 1, 2, 9, 10, 19, 20, 127, 128, 129, 0xFF, 0x100, 0x7FFF,
0xFFF2, 0xFFF6, 0xFFFE, 0xFFFF}`, including both wrap edges. Bytes 0..9 of the report stay untouched in every
case. The receive cave increments by exactly one and tail-branches with `r0`, `r1`, `r4` intact in all 17
cases.

One arithmetic detail worth writing down because it reads like a bug and is not: `subs r3,r3,r2` is a full
32-bit subtract that goes **negative** whenever `bytes < 10 × (frames+1)` — the first frames after boot
always do, since `bytes` starts near zero. Only bits 0..8 of the result are used: `lsrs r2,r3,#8; and r2,r2,#1`
for the high waste bit and `strb r3` for the low eight. Bits 0..8 of a two's-complement negative value equal
bits 0..8 of the same value mod 512, so the published `waste` is correct mod 512 through every wrap. The
evaluator confirmed it at `frames=0xFFFF` and `bytes=0x0009`.

## 8. Findings

### 8.1 The dossier's "single sender call" is wrong, and the instrument survives it

`specs/results/2026-12-08-i2-diagnostic-counter/README.md` says the report builder calls the sender "from a
single site at `0x08006A54`" and refers twice to "the single sender call". The builder claim is right; the
sender claim is not. `sub_8006934` has **five** stock call sites:

| site | length | buffer |
| --- | --- | --- |
| `0x0800692E` | 10 | `SP + 6` |
| `0x0800699E` | 10 | `SP + 4` |
| `0x08006A54` | 12 | `0x2000050C` — the pen report |
| `0x0800996A` | 10 | `R7 + 0x12` = `0x20000502` |
| `0x0800998E` | 10 | `R7 + 0x12` = `0x20000502` |

Only `0x08006A54` lies inside `sub_80069A8`, which is exactly why the patch works: `frames` counts 12-byte
pen reports and nothing else. The other four push 10-byte messages from a different slot that ends at
`0x2000050B`, adjacent to the report buffer and not overlapping it. So the sequencing premise holds — but
the sentence that states it is false as written, and a reader who takes "single sender call" literally will
mis-model which reports increment `seq`. The correction is one clause: *the report builder's* single sender
call. Nothing in the shipped bytes changes.

### 8.2 The project's own Capstone check is blind to literal pools under Capstone 5

`scripts/verify/capstone_verify.py` was run against the same two images. It prints three defects:

1. **Its literal check never runs.** `find_literals` takes the last `#`-fragment of `op_str` and parses it as
   hex. Capstone 5 renders a Thumb literal load as `ldr.w r2, [pc, #0x38]` — the displacement, not a resolved
   address — so the fragment is `0x38]`, `int(...,16)` raises, and the handler `continue`s. Zero literal
   checks executed on a build with three literals. The output shows no `literal at` lines at all.
2. **It reports data as instructions.** It counted "30 instruction(s)" in the 88-byte changed region. Six of
   those rows are literal-pool words; three are distinct addresses (`0x0800AB44`, `0x0800AB48`, `0x0800AB5C`).
   It cannot tell code from constants, so its instruction count over-reports by 20 %.
3. **One of its checks is a tautology.** `check(tgt < APP_LO or tgt > APP_HI or True, "target
   classification", "")` has an `or True` term and can never fail.

These are defects in the verification tool, not in the build — the build passes both decoders. They matter
because a passing run of that script is currently cited as independent evidence, and under Capstone 5 two of
its checks are vacuous.

### 8.3 Open risk: the cave start address is named by a stock data word

`0x0800AB08` is not an anonymous address in this firmware. A 32-bit word at `0x0800A820` holds exactly
`0x0800AB08`, inside a metadata block that also contains the string `RTX V5.5.3` at `0x0800A804`:

```
0x0800A810  0x0800A830
0x0800A814  0x20000000
0x0800A818  0x00000488
0x0800A81C  0x08003E0C
0x0800A820  0x0800AB08
0x0800A824  0x20000488
0x0800A828  0x00004238
0x0800A82C  0x0800A4C0
```

`0x20000000 + 0x488 = 0x20000488` and `0x20000488 + 0x4238 = 0x200046C0`, which is the initial `SP` from the
vector table — so this block describes memory regions, and `0x0800A830` / `0x0800AB08` are their flash
anchors. The patch does **not** modify the word: 0 bytes changed at `0x0800A820`.

Two readings survive disassembly. If `0x0800AB08` is an exclusive end of the application region, the cave is
correctly placed outside the declared extent and nothing changes. If it is a region *start*, then something at
boot may copy or erase from `0x0800AB08` — and the cave now lives there. Capstone cannot settle which. This is
the one item in this audit that deserves a follow-up before the build meets silicon: resolve the consumer of
the descriptor at `0x0800A810`, not the patch.

### 8.4 Context: the encoder in the tree is not the one recorded at build time

The working-tree manifest for this build records `thumb.ts` at `4371c3a9…` and a later timestamp; the
committed manifest records `d1b97e66…`. The current `scripts/build/thumb.ts` hashes to `4371c3a9…` and differs
from the committed version only by an added `bcond` helper and condition-code table — `bl` and `bW` are
unchanged. The output hash is `96c774d4…` in both, so whatever rebuild wrote the current manifest reproduced
the binary byte for byte from a changed encoder. That is a determinism result in the build's favour. It is
also why this audit decodes the *binary* and not the source: the source that produced the bytes is no longer
the source in the tree, and the bytes are what gets flashed.

## 9. What Capstone cannot see

- **Timing and interrupt masking.** The caves add 19 instructions per report and 5 per received byte. Capstone
  cannot say what that costs in the USART2 ISR at 115200 baud.
- **Concurrency of the pair.** Each 16-bit access is single-copy atomic on ARMv7-M, but `bytes` and `frames`
  are read by two separate `LDRH`s. A preempting increment between them can produce one report whose `waste`
  is off by 10. Self-correcting on the next report; not visible statically.
- **Whether `sub_80069A8` can be re-entered.** If it can, the `LDRH/ADD/STRH` increment of `frames` is not
  atomic as a sequence and one report is lost from the count. The dossier's claim that the builder runs inside
  the USART2 ISR, one in-flight slot, is not something a disassembler can check.
- **Semantics of the `0x0800A810` descriptor** — see 8.3.

## 10. Reproduce

```
py scripts/verify/rcIndepAudit.py          # 67 checks, exit 0
py scripts/verify/rcIndepAudit.py --json   # same, machine-readable
```

Read-only: the script opens two build files and the stock blob, writes nothing, and does not import the
project's encoder or simulator.

## What this does not grant

This dossier is evidence about bytes on disk. It does not authorize flashing, a device write, protection
modification or any hardware change. It does not claim the counters are correct on silicon: Capstone decodes
instructions, it does not execute them, and the 289-case evaluation compares the cave's arithmetic to the wire
codec, not to a running MCU. It does not resolve the descriptor at `0x0800A810`. And it does not make the
build deployment-ready — a passing instruction audit is one precondition, not the last one.
