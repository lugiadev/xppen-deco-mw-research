---
id: XPD-RES-2026-12-08-rc-cave-ownership
kind: research
title: "Cave ownership: the two Build A caves moved out of the boot scatter volume into a page no byte of the image names — and the finding that the scatter's second entry is a zero-fill, not a copy"
scope: [firmware, binary-patch, flash-layout, scatter-load, verification, thumb2]
lifecycle: active
reviewed: 2026-12-08
date: 2026-12-08
baseline: XA-f6e8eb565043
verdict: "cave page 0x0800F400..0x0800F7FF is unowned by every reference the image contains; the previous address 0x0800AB08 is the scatter table's own src field and was never proved unowned"
method: "Stock image disassembled with Capstone 5.0.7 (third-party ARM decoder). Ownership measured four ways: every 32-bit word at every byte offset, every 16-bit halfword at every byte offset, every branch encoding at every halfword offset, and every movw/movt pair. Table-branch reach settled by arithmetic on the tbb/tbh encoding. The scatter decompressor replayed independently in Python from its own listing and cross-checked against the check the campaign record published for it. No project encoder or simulator used for any measurement in this record. Zero device I/O; artifacts/ read only."
evidence:
  - "static: artifacts/blobs/deco-mw/ic902-main-f6e8eb565043.bin — 131072 bytes, sha256 f6e8eb5650433c5fb9589d985b1989c0181dbd65c37b0250d865e3aaaaf4c850, file offset = address − 0x08000000"
  - "static: scatter table at 0x0800A810, entry 0 {src 0x0800A830, dst 0x20000000, len 0x488, fn 0x08003E0C}, entry 1 {src 0x0800AB08, dst 0x20000488, len 0x4238, fn 0x0800A4C0}; the loop bound at 0x08003DFC compares the cursor against 0x0800A830, so the table is exactly two entries"
  - "static: 0x0800A4C0 disassembles to `movs r0,#0; b 0x0800A4C8; stm r1!,{r0}; subs r2,r2,#4; cmp r2,#0; bne 0x0800A4C4; bx lr` — a zero-fill. It never reads r0 (the src field), so no byte at 0x0800AB08 is copied anywhere at boot"
  - "static: 0x0800A4B2 disassembles to `ldm r0!,{r3}; subs r2,r2,#4; stm r1!,{r3}; cmp r2,#0; bne 0x0800A4B2; bx lr` — the word copy lives 14 bytes earlier and is not the function the table names"
  - "offline: independent replay of 0x08003E0C — 1160 bytes produced from 721 consumed, stream 0x0800A830..0x0800AB00; produces 00 c2 01 00 at 0x20000000 and 09 02 5b 00 03 01 00 80 at 0x20000070, both of which XPD-RES-2026-12-06-campaign-unlock-scatterload already recorded from an unrelated acquisition path"
  - "static: seven 32-bit words in the whole image fall inside 0x0800ED40..0x0801BFFF — 0x08002C1A, 0x08002D3E, 0x08008041, 0x080084D3, 0x08009222, 0x080095C8, 0x0800A8BE — and no 16-bit word does. All seven adjudicated in §2"
  - "static: zero branch encodings at any halfword offset, of any class, target 0x0800ED40..0x0801BFFF, and zero movw/movt pairs reconstruct an address there. The only hit, 0x08003CDA blx 0x0801017C, is a decode at +2 inside `lsl.w r0,r0,ip` at 0x08003CD8"
  - "static: every tbb in the image sits at or below 0x0800A2E8; tbb reaches at most 510 bytes, so 0x0800A2EE is the furthest byte any table branch can reach. No tbh exists in the image"
  - "auto: py scripts/verify/capstone_verify.py artifacts/builds/counters-cb49f935d918.bin artifacts/blobs/deco-mw/ic902-main-f6e8eb565043.bin — 36 checks, 0 failed, exit 0"
  - "auto: py scripts/verify/capstone_verify.py --self-test … — 10/10 named corruptions caught, exit 0. Each check was shown able to fail"
  - "auto: py scripts/verify/capstone_verify.py artifacts/builds/counters-96c774d410b9.bin … — 4 checks fail on the previous placement (scatter-volume-untouched, changed-bytes-in-writable-flash, and both hook targets). Same tool, same run, identity build passes"
  - "auto: py scripts/verify/rcIndepAudit.py — 65 checks, 0 failed, exit 0, against the relocated build"
  - "auto: bun test scripts/build scripts/patches — 119 pass, 0 fail, including a new refusal test for the scatter spans"
  - "static: artifacts/builds/counters-cb49f935d918.bin — 131072 bytes, sha256 cb49f935d91805b9f1435a5d09533fcf58aa934d0759fe3c740d2db275d7d5ee, crc16/ccitt-false 0x105a; manifest regenerated beside it"
---

# Cave ownership: where the caves are allowed to live

## 0. The answer in one screen

| Question | Answer | § |
| --- | --- | --- |
| Was the cave at `0x0800AB08` really copied into the stack region every boot? | **No.** The scatter entry that names `0x0800AB08` is a zero-fill (`fn 0x0800A4C0`, `movs r0,#0; stm r1!,{r0}`). It writes `0x20000488..0x200046BF` with zeros and never reads the src field. The previous records read the table's four fields and inferred a copy; the function's own disassembly says otherwise. | 1 |
| Does that make the old address safe? | **No.** It is the table's own `src` field, seven bytes past the end of the compressed stream, and inside the 0x1B7 bytes that entry 0's declared length over-reaches. The image contradicts itself about who owns `0x0800AB08..0x0800ACB7`, so ownership was not proved. | 1.3 |
| What does reference the blank region `0x0800ED40..0x0801BFFF`? | Seven 32-bit words and one branch decode. Every one is an instruction encoding, a compressed-stream byte, or a misaligned decode. Nothing loads, jumps or stores there. | 2 |
| Where are the caves now? | `0x0800F400` (68 bytes) and `0x0800F460` (20 bytes), both inside the single 1 KiB page `0x0800F400..0x0800F7FF`, 1,729 bytes above the far end of the scatter's widest declared span. | 3 |
| Does the build still say the same thing? | Yes. Same patch id `counters`, same 95 changed bytes, same hook sites, same register discipline — new sha256 `cb49f935d918…`. | 4 |
| Is the Capstone verifier trustworthy now? | It was vacuous in three separate ways. All three are fixed, and every check is now demonstrated able to fail by corrupting the image ten different ways. | 5 |
| Does the verifier catch the old placement? | Yes — 4 failures on `counters-96c774d410b9.bin`, including `scatter-volume-untouched` firing on its first changed byte. | 5.4 |

The one-line summary: **the defect that was reported is not the defect that exists, and the fix is
still required** — a cave may not sit in bytes whose owner the image does not settle.

## 1. What the scatter table says, and what its functions do

### 1.1 The table

```
0x0800A810  30 a8 00 08 | 00 00 00 20 | 88 04 00 00 | 0c 3e 00 08   entry 0
0x0800A820  08 ab 00 08 | 88 04 00 20 | 38 42 00 00 | c0 a4 00 08   entry 1
0x0800A830  11 73 c2 01 …                                          entry 0's source begins
```

The walker at `0x08003DE8` sets `R4 = 0x0800A810`, `R5 = 0x0800A830`, and loops `while (R4 < R5)`,
sixteen bytes at a time. The bound is the payload base, so **the table is exactly two entries** and
the six-entry reading in the first pipeline record is a misread of compressed bytes.

### 1.2 Entry 1 is a zero-fill. This is the correction.

`0x0800A4C0`, decoded by Capstone from the stock bytes:

```
0800A4C0  0020     movs   r0, #0
0800A4C2  01e0     b      0x0800A4C8
0800A4C4  01c1     stm    r1!, {r0}
0800A4C6  121f     subs   r2, r2, #4
0800A4C8  002a     cmp    r2, #0
0800A4CA  fbd1     bne    0x0800A4C4
0800A4CC  7047     bx     lr
```

The caller `0x08003DF4` does `LDM.W R4,{R0,R1,R2}` then `BLX R3`, so `R0 = src`, `R1 = dst`,
`R2 = len`. This function overwrites `R0` with zero on its first instruction and stores that zero
four bytes at a time. It is `memset(dst, 0, len)`. **The `src` field is furniture.**

Fourteen bytes earlier, at `0x0800A4B2`, sits the routine that *does* copy — `ldm r0!,{r3}` /
`stm r1!,{r3}` — which is almost certainly where the copy reading came from. The table names
`0x0800A4C0`, and `0x0800A4C0` zero-fills.

| Claim in the earlier records | What the bytes do |
| --- | --- |
| "Every boot copies 16,952 bytes from `0x0800AB08` into RAM `0x20000488`" | The boot writes 16,952 **zeros** to `0x20000488..0x200046BF`. Flash is not read. |
| "88 bytes of code get copied into the stack area" | They do not. The 88 cave bytes land nowhere; the destination receives zeros. |
| "the cave is also executed from a region that is not free" | Execution from `0x0800AB08` is real. Whether the region is free is §1.3, and the answer is *not proved either way*. |

The destination arithmetic is worth keeping: `0x20000488 + 0x4238 = 0x200046C0`, which is exactly the
application's initial SP. Entry 1 describes a zero-initialised region that ends at the stack top —
the shape of a Keil ZI segment descriptor, whose `src` field is a linker placeholder holding the
first address after all initialised data. That placeholder is the number `0x0800AB08`.

### 1.3 Entry 0, and the seven bytes nobody owns

Replaying `0x08003E0C` from its own listing — literal run is `ctrl & 7` minus one, zero run is
`ctrl >> 4`, match is `ctrl >> 4` plus two, stream ends when the destination cursor reaches
`dst + len`:

```
consumed 0x0800A830..0x0800AB00   (721 bytes)
produced 1160 bytes
payload[0x00:0x10]  00 c2 01 00 00 00 00 00 00 00 0c 00 00 00 00 00
payload[0x70:0x78]  09 02 5b 00 03 01 00 80
```

`00 c2 01 00` is 115200 on USART2 and USART3; `09 02 5b 00 03 01 00 80` is the configuration
descriptor header. Both are the values `XPD-RES-2026-12-06-campaign-unlock-scatterload` published
from a different instrument, so the replay is checked against something it did not produce.

That leaves the ownership question in the open exactly as the image states it:

| Span | Says what | Evidence |
| --- | --- | --- |
| `0x0800A830..0x0800AB00` | 721 bytes of live compressed stream | replayed, §1.3 |
| `0x0800AB01..0x0800AB07` | seven zero bytes of pad | hexdump |
| `0x0800AB08..0x0800ACB7` | inside entry 0's **declared** length (`0x488` from `0x0800A830`) | table arithmetic |
| `0x0800AB08` | entry 1's `src` field, which its function does not read | table + disassembly |

`0x0800AB08` is therefore inside a declared span of entry 0, is the declared (unused) source of entry
1, and is seven bytes above live compressed data. **That is not provable freedom. It is an argument
between two table entries about the same bytes.** A cave there couples the patch to a linker
decision and to a stream length, and nothing in the image settles it. That is the ownership defect,
and it is why the caves moved.

## 2. Every reference into `0x0800ED40..0x0801BFFF`, adjudicated

Ownership was measured against the whole blank region, not against the chosen page.

### 2.1 32-bit words: seven, none a pointer

| Address | Word | What the enclosing instruction is | Verdict |
| --- | --- | --- | --- |
| `0x08002C1A` | `0x0800F04F` | `4f f0 00 08` = `mov.w r8, #0`. The "pointer" is the instruction encoding itself: halfword `0xF04F` then halfword `0x0800`. No memory operand. | not a reference |
| `0x08002D3E` | `0x0800F04F` | same instruction, different function | not a reference |
| `0x08009222` | `0x0800F04F` | same instruction, application code | not a reference |
| `0x080095C8` | `0x0800F04F` | same instruction, application code | not a reference |
| `0x08008041` | `0x080108F1` | misaligned: `add.w r1,r2,#8` at `0x08008040` contributes `F1 08 01`, `str r0,[r1]` at `0x08008044` contributes `08` | not a reference |
| `0x080084D3` | `0x080104EA` | misaligned: `bic.w r1,r0,r4` at `0x080084D2` contributes `EA 04 01`, `mov r0,r1` at `0x080084D6` contributes `08` | not a reference |
| `0x0800A8BE` | `0x08012310` | inside entry 0's compressed stream, eight bytes before the raw report descriptor at `0x0800A9FF` | not a reference |

The four `mov.w r8, #0` sites are the useful part of this table: a byte-pattern scan alone produces
four bootloader "references to flash" that are pure encoding, which is exactly why the brief said
not to guess at them. The two in the bootloader are inside routines that loop on
`0x2000027C`/`0x20000DD0` state; the two in the application are the same compiler idiom.

### 2.2 16-bit halfwords: none

Zero halfwords in the image equal any address in the region, at any byte offset.

### 2.3 Branches: one decode, and it is not an instruction

Every halfword offset was decoded, so the sweep over-approximates every possible entry point. One
hit: `0x08003CDA  blx 0x0801017C`. At the real instruction boundary that address holds
`00 fa 0c f0` = `lsl.w r0, r0, ip` beginning at `0x08003CD8`; the decode starts at `+2` and reads
`0c f0 50 ea`. `0x08003CDA` is not an instruction start in any code path, and the target it
"reaches" would fault if it were taken, since `0x0801017C` is `0xFF` fill.

### 2.4 Table branches: reachable by arithmetic, not by the data

`tbb [pc, rn]` reaches `PC + 2×offset` with a byte offset, at most 510 bytes. The highest `tbb` in the
image is at `0x0800A2E8`, so the furthest byte any table branch can reach is `0x0800A2EE` — 19,794
bytes below the region. No `tbh` exists in the image, and a `tbh` is the only table branch that could
reach this far. Twelve `tbb` sites were enumerated and their inline tables checked: none reaches the
region either.

### 2.5 `movw`/`movt` pairs: none

No pair within sixteen bytes of each other reconstructs a value in the region. Direct constants: no
32-bit word in the image equals `0x0800F400`, and no 16-bit word equals `0xF400`.

### 2.6 The region itself

`0x0800ED40..0x0801BFFF` is 52,928 bytes, all `0xFF`, in one unbroken run. It is above the scatter
volume, below the settings block `0x0801C000..0x0801C7FF`, and outside the bootloader
(`0x08000000..0x08003420`) and the application (`0x08003800..0x0800AB07`).

The six conditions the ticket set, applied:

| Condition | Result |
| --- | --- |
| (a) all `0xFF` in stock | 52,928 bytes, no exception |
| (b) no 32-bit or 16-bit word points in | 7 words, all adjudicated in §2.1; 0 halfwords |
| (c) outside both scatter source ranges | `0x0800F400` > `0x0800ED3F`, the wider of the two |
| (d) outside the settings pages | `0x0800F400` < `0x0801C000` by 52,224 bytes |
| (e) outside bootloader and application | 18,681 bytes above the application's last byte, 52,224 below settings |
| (f) every nearby referenced address explained | §2.1–§2.5 |
| (g) added here: no branch, table branch or reconstructed immediate reaches it | §2.3–§2.5 |

## 3. The chosen address

```
0x0800F400  builder cave   68 bytes   0x0800F400..0x0800F443
            gap            28 bytes   0x0800F444..0x0800F45F
0x0800F460  receive cave   20 bytes   0x0800F460..0x0800F473
```

**Why here.** It is the first 1 KiB-aligned address above the scatter volume, so both caves occupy a
single page `0x0800F400..0x0800F7FF` of which 116 bytes are used, and a future flash write is
confined to one erase unit whichever of 1 KiB or 2 KiB granularity the part uses. It sits 1,729
bytes above the far end of entry 1's declared span and 1,024 bytes above the largest span any
entry actually describes after padding, which is margin against the payload growing on the next
compiler pass — the previous address had exactly seven bytes of it. It is 3,440 bytes above the
false-positive `mov.w` word at `0x0800F04F`, so the cave does not overlap a byte pattern an audit
already has to explain. And it is inside the 52,928-byte run whose every reference is accounted for
in §2, in a page that no 16-bit or 32-bit word in the image equals.

**The third cave moved with it.** `headervalidate` was placed at `0x0800AB60` for no better reason
than topping the previous patch. Narrowing the free-flash region is what makes the guard real, and a
guard that refuses a region while another patch writes there is not a guard; that cave is now
`0x0800F4A0`, the next free sixteen-byte slot in the same page.

## 4. Relocation, rebuild, and what the encoder produced

The cave bodies are unchanged in content. Both are `Thumb` `B.W`/`BL` tail transfers whose ±16 MB
reach covers any address in a 128 KiB image, so only the origin moved, and the assembler recomputed
the literal-pool displacements from the new origin.

| before | after | bytes | decoded |
| --- | --- | --- | --- |
| `0x08006A54` `BL 0x08006934` | `08 f0 d4 fc` | 4 | `bl 0x0800F400`, delta +35,240 |
| `0x080098A2` `B.W 0x0800990C` | `05 f0 dd bd` | 4 | `b.w 0x0800F460`, delta +23,482 |
| builder cave | `0x0800F400`, 68 B | 68 | ends `0x0800F438 b.w 0x08006934` |
| receive cave | `0x0800F460`, 20 B | 20 | ends `0x0800F46C b.w 0x0800990C` |

Independent decode of the emitted bytes, not the encoder's own word for it:

```
0800F400  dff83820  ldr.w  r2, [pc, #0x38]    ; -> 0x0800F43C = 0x20007FF2
0800F404  1388      ldrh   r3, [r2]
0800F406  dff83820  ldr.w  r2, [pc, #0x38]    ; -> 0x0800F440 = 0x20007FF0
0800F40A  b2f800c0  ldrh.w ip, [r2]
…
0800F438  f7f77cba  b.w    0x08006934          ; stock sender, LR untouched
0800F43C  20007ff2                            ; literal
0800F440  20007ff0                            ; literal

0800F460  dff80c20  ldr.w  r2, [pc, #0xC]     ; -> 0x0800F470 = 0x20007FF2
0800F464  1388      ldrh   r3, [r2]
0800F466  03f10103  add.w  r3, r3, #1
0800F46A  1380      strh   r3, [r2]
0800F46C  faf74eba  b.w    0x0800990C          ; stock parser, LR untouched
0800F470  20007ff2                            ; literal
```

Both literal slots resolve to the counter RAM addresses, both pools live inside the cave that reads
them, and the two tail branches land on the stock continuations at `0x08006934` and `0x0800990C`.

**Build.** `bun run scripts/build/build.ts counters`, seven checks ok:

| item | value |
| --- | --- |
| built image | `artifacts/builds/counters-cb49f935d918.bin` |
| sha256 | `cb49f935d91805b9f1435a5d09533fcf58aa934d0759fe3c740d2db275d7d5ee` |
| crc16/ccitt-false | `0x105A` (stock `0xD425`) |
| changed bytes | 95 in 5 runs |
| runs | `0x08006A54..57`, `0x080098A2`, `0x080098A4..A5`, `0x0800F400..F443`, `0x0800F460..F473` |
| manifest | `artifacts/builds/counters-cb49f935d918.manifest.json` — regenerated, op list re-derived at the new addresses |
| previous | `counters-96c774d410b9.bin`, sha256 `96c774d410b9d74956ca6bab43b9334f42b0a337dce16e78d51e6a5e1a987a73`, kept on disk |

Nothing else moved: the same patch id, the same two hook sites, the same register contract, the same
RAM counters at `0x20007FF0`/`0x20007FF2`, the same bootloader, settings block and vector table.

## 5. The verifier: three defects fixed, and a proof that it can fail

### 5.1 What was wrong

| defect | why it made the tool vacuous |
| --- | --- |
`int(ins.op_str.split("#")[-1], 16)` | Capstone renders a PC-relative load as `r2, [pc, #0x38]`. `split("#")[-1]` is `0x38]`, `int()` throws, the bare `except: continue` swallows it, and **the literal table was always empty**. Every literal check was dead code. |
| Pools counted as code | `decode()` walked linearly through literal-pool words and reported them as instructions, inflating the instruction count and emitting phantom branches from data. |
| `check(tgt < APP_LO or tgt > APP_HI or True, …)` | An `or True` at the end of a disjunction. It cannot fail. It was labelled "target classification" and classified nothing. |

### 5.2 What the checks are now

Literal targets are resolved from Capstone operands (`CS_OP_MEM` with base `pc`, so
`Align(insn + 4, 4) + disp`), not from the rendered string. A first pass collects every address read
by a PC-relative load; the second pass emits one `.word` row per such span and decodes around it, so
a pool is data no matter which instruction reads it. The instruction count is the count after that
separation. The vacuous disjunction is replaced by three real checks — target inside the image,
target in application or free flash, and, when the target is in free flash, **the target must be a
byte this build wrote** — which is the check that separates a cave entry from a jump into blank
flash.

### 5.3 The checks, and their corruptions

`--self-test` corrupts a copy of the built image once per check and requires that check to fail.
A check that stays green under its own corruption is reported as a failure *of the instrument*.

| check | corruption fed to it | result |
| --- | --- | --- |
| `bootloader-identical` | one byte at `0x08000010` | caught |
| `settings-identical` | one byte at `0x0801C100` | caught |
| `vector-table-sp` | SP := `0x20000000` | caught |
| `vector-table-reset` | reset := `0x08003001` | caught |
| `scatter-volume-untouched` | one byte at `0x0800A900`, inside the LZ stream | caught |
| `changed-bytes-in-writable-flash` | one byte at `0x08003500`, the gap below the vector table | caught |
| `region 0x0800f400 has no undefined instruction` | `udf #0` at the cave head | caught |
| `branch 0x0800f400 target inside the image` | `b.w 0x08100000`, past the end of the image | caught |
| `literal at 0x0800f43c holds an address` | `0xDEADBEEF` in the pool | caught |
| `branch 0x08006a54 lands on bytes this build wrote` | `bl 0x08010000`, free flash never written | caught |

`SELF-TEST PASSED: every check was shown to fail`. Ten of ten.

### 5.4 The instrument applied to both builds

Same tool, same stock image, same run:

| image | result |
| --- | --- |
| `counters-cb49f935d918.bin` (relocated) | 36 checks, 0 failed |
| `identity-f6e8eb565043.bin` (zero ops) | 7 checks, 0 failed |
| `counters-96c774d410b9.bin` (previous placement) | 32 checks, **4 failed** |

The four failures on the old build are `scatter-volume-untouched` (first change at `0x0800AB08`),
`changed-bytes-in-writable-flash` (`0x0800AB08` is above the application region and below free
flash), and both hook targets leaving application-or-free-flash. That is the ownership defect stated
as a machine-checkable failure, and it is the reason the old binary is superseded rather than merely
disliked.

`py scripts/verify/rcIndepAudit.py` — the evaluator-based audit — was re-pinned to the new build and
re-run: **65 checks, 0 failed**. Two adjudication carve-outs it used to need are gone, because the
caves no longer sit inside the compressed data blob: nothing stock reads them, nothing stock branches
into them, and there is no decode artefact left to excuse.

## 6. What this record changes in the repo

| file | change |
| --- | --- |
| `scripts/patches/diagnosticCounter.ts` | caves `0x0800AB08`/`0x0800AB4C` → `0x0800F400`/`0x0800F460` |
| `scripts/patches/headervalidate.ts` | cave `0x0800AB60` → `0x0800F4A0`, new build `headervalidate-19e6b093b171.bin` |
| `scripts/build/patch.ts` | `FREE_FLASH` narrowed to `0x0800ED40..0x0801BFFF`; new `SCATTER_DATA` spans refused by `validatePatch` per byte |
| `scripts/build/patch.test.ts`, `verify.test.ts`, `headervalidate.test.ts` | probe addresses moved; three assertions on the new floor; a refusal test for the scatter spans |
| `scripts/verify/capstone_verify.py` | rewritten: operand-based literal resolution, pool separation, and the three real checks, plus `--self-test` |
| `scripts/verify/rcIndepAudit.py` | cave constants, build path and branch offset re-pinned; two obsolete carve-outs removed |

`validatePatch` now refuses a write into `0x0800A830..0x0800AB00` or `0x0800AB08..0x0800ED3F`
outright, so the previous placement cannot be rebuilt by accident even inside the application
region.

## 7. Open items

1. **`0x0800AB08..0x0800ACB7` is still unexplained by the image.** Entry 0's declared length
   over-reaches its stream by `0x1B7` bytes; entry 1's `src` sits in the middle of that. Both are
   consistent with a linker that pads a compressed segment descriptor to a page, but nothing measured
   here proves it. It no longer matters to the build, and it is the reason the patch no longer goes
   near it.
2. **The raw 265-byte report descriptor at `0x0800A9FF..0x0800AB07` lies inside entry 0's declared
   span.** Either the descriptor is stored twice or the span over-declares; the replay stops at
   `0x0800AB00`, which is consistent with the latter, but a full section-by-section read of that
   blob is not in this record.
3. **Nothing here says the previous binary would have misbehaved on the device.** It would not have.
   The zero-fill never reads those bytes. The fix is ownership and margin, not a crash.
4. **Page granularity is inferred, not measured.** The cave page is 1 KiB-aligned and inside a 2 KiB
   sector at the same time, so the statement holds under either, but the part's erase granularity was
   not established from the device.

## What this does not grant

No device write, no flash, no DFU, no bootloader entry. This record produced bytes on this
workstation and nothing else; `device-write` remains ungranted and `XHW-01` remains untouched.

No measurement of report rate, latency, sample count or scheduling. The counters were relocated, not
recalled; nothing here bears on the 500–1000 Hz hypothesis, and `XPD-RES-2026-12-08-rc-instruction-verification`
remains the place where the cave's arithmetic was checked against the wire codec.

No verdict that the previous binary was invalid, corrupting or dangerous. §1.2 refutes the copy
mechanism that was reported; the correction is filed here and does not retroactively authorise
anything the earlier records said.

No ownership beyond this image. `0x0800F400..0x0800F7FF` is unowned *in
`f6e8eb5650433c5fb9589d985b1989c0181dbd65c37b0250d865e3aaaaf4c850`*. A second dump, a second
firmware revision or a vendor updater that writes the region is a different question and gets its own
record.

No authority to build, flash or ship. A build is an artifact in `artifacts/builds/`; it is not a
release, not a device result and not a decision. Nothing here raises anything up the ladder past
`static` and `offline`.
