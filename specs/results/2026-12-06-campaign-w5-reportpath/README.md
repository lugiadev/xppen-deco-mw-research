---
id: XPD-RES-2026-12-06-campaign-w5-reportpath
kind: research
title: "Report path closed: the class callback table is copied from a compressed RW image, slot +0x14 is sub_8009D90 and not the report sender, the report sender is installed at +0x1C and is reached from the USB ISR; the EXINT handler table is never written and its guard order is the configured-line order"
scope: [firmware, usb, report-rate, transport]
lifecycle: active
reviewed: 2026-12-06
date: 2026-12-06
baseline: XA-f6e8eb565043
evidence:
  - "static: artifacts/manifests/XA-f6e8eb565043-deco-mw-main-flash-second.md"
  - "static: specs/results/2026-12-06-app-static-architecture-6/README.md"
  - "static: specs/results/2026-12-06-campaign-backlog/README.md"
  - "static: artifacts/manifests/XA-533566435270-deco-mw-app-callgraph.md"
---

Grades: **verified**, **inference**, **unknown**. Every address is an address in `XA-f6e8eb565043`;
the working copy used for analysis is byte-identical to that artifact (sha256
`f6e8eb565043…4c850`, `bun run scripts/acq/verifyStock.ts` → `archive intact — 0 findings`).

---

## 0. The two gaps, and the one thing that unblocked both

Both gaps failed to close in earlier passes for the same reason, and it is not a subtlety in the
code. `scripts/fw/idaAnalyze.py` writes its listing over `CODE_START..CODE_END` =
`0x08003970..0x0800AB07`. The image is `0x08000000..0x080020000`. Everything outside that window
was never on the page, so "`sub_8009F8C` has no caller **in the listing**" was read as "no caller".

The second blocker is storage. The initial contents of `0x20000000..0x20000488` are **LZ-compressed**
in flash. A dword scan of the image can never find a code pointer that lives in a compressed stream,
so "no contiguous run of 11 code pointers could be its initialiser" was a true observation about an
uncompressed image and a false conclusion about the firmware.

Both are fixed here. `scripts/fw/idaFull.py` emits a listing over the whole image and over every
address IDA decoded, including the 508-byte unclaimed hole at `0x080065A8..0x080067A4`, which turns
out to hold the RTX `"main"` thread body — the only caller of `sub_8009D54`. The RW image is
recovered by reimplementing `sub_8003E0C` and driving it from the scatter table at `0x0800A810`.

**Headline results.** Slot `+0x14` of the table at `0x200001C0` is **`sub_8009D90`**, not
`sub_8009F8C`. The report sender `sub_8009F8C` is installed at slot **`+0x1C`**, and it **is**
reachable from the USB interrupt `sub_80052A4` (IRQ 67) through `0x20000234 → 0x20000208[+0x0C] →
sub_8005B78 → 0x200001C0[+0x1C]`. The EXINT handler table at `0x200015E4..0x2000160C` is **written by
nothing**, sits in `.bss`, and is zero for the whole run; its guard order is exactly the
configured-EXINT-line order, which is why the guard ids repeat.

---

## 1. Instruments, and their limits

| Instrument | What it establishes | Limit, stated |
| --- | --- | --- |
| `scripts/fw/idaFull.py` (new) | 14 904 decoded instructions over 660 functions plus 344 uncovered ranges, whole image | IDA recovers what flow analysis finds; a pointer-only entry point stays unclaimed. The gap list is emitted (`gaps.txt`) so the blank spots are visible rather than assumed empty |
| `scripts/fw/scan2.ts` (scratch) | whole-image 16-bit Thumb `BL`/`B.W` decode to a target; dword search for an exact value; runs of code pointers | a linear 16-bit scan decodes literal-pool data as instructions, so it can over-report branches and never under-reports one |
| `scripts/fw/movwt.ts` (scratch) | `MOVW`/`MOVT` pairs that build a 32-bit constant inline | — |
| `scripts/fw/cptr.ts` (scratch) | every aligned flash dword that resolves into a recovered function, clustered | interior-of-function targets are counted, so it over-reports |
| `scripts/fw/pintable.ts` (scratch) | decodes the 11×20-byte EXINT line table at `0x0800A64C` | field roles inferred from `sub_8006C5C`'s reads |
| `scripts/fw/lzdump.ts`, `lzscore.ts`, `lzfinal.ts` (scratch) | reimplementation of `sub_8003E0C`, the RW-image decompressor, plus parameter selection | see §2.2; the parameter set is chosen by structural fit, then independently validated |
| `scripts/fw/memAccess.ts` (existing, `XPD_LISTING` override added) | every store whose target resolves into a requested RAM range, including indexed stores with a known base | tracks registers in straight-line code only; a value carried across a call is unknown. Values in `R4-R11` survive calls |

Coverage is therefore: all recovered code, plus every byte the image can address by literal. The
residual hole is code that no vector, no branch and no literal points at.

---

## 2. The startup image — what writes RAM before `main` runs

### 2.1 The scatter table

`Reset_handler @0x08000184` is the **boot** vector table's reset. The application's reset is
`sub_8003984` at vector index 1 of the second table at `0x08003800`. It runs
`sub_8004CCC` (clock/VTOR, ending `STR R1,[VTOR]` with `R1 = 0x08000000`) then branches to
`loc_8003970`, which sets `SP = 0x200046C0` and calls `sub_8003DE8`. **verified**

`sub_8003DE8` walks two 16-byte region descriptors from `0x0800A810` to `0x0800A830` and calls
each region's fourth word with `(R0, R1, R2)` = the first three words. The table: **verified**

| Region | word0 (src) | word1 (dst) | word2 (len) | word3 (fn) |
| --- | --- | --- | --- | --- |
| A | `0x0800A830` | `0x20000000` | `0x0488` | `sub_8003E0C` — **decompressor** |
| B | `0x0800AB08` | `0x20000488` | `0x4238` | `sub_800A4C0` — **zero-fill** |

Region B's source is erased flash (`0xFF`), which is the tell that the source word is filler: the
routine at `0x0800A4C0` is `MOVS R0,#0; loop: STM R1!,{R0}; SUBS R2,#4; BNE`, i.e. it never reads
`R0` as a source. So:

- **`.data` = `0x20000000..0x20000488`**, initialised by decompression. **verified**
- **`.bss` = `0x20000488..0x200046C0`**, zero-filled. **verified**
- stack top `0x200046C0` = end of `.bss`, consistent with `loc_8003970`. **verified**

This is the answer to "from what source": not a flash table of pointers and not literals. A
compressed image, unpacked at startup.

### 2.2 Recovering the `.data` image

`sub_8003E0C` is a byte-oriented LZ codec: a control byte carries a literal-run length in `ctrl & 7`
(escaped to a following byte when zero), a back-reference/zero-run count in `ctrl >> 4` (likewise
escaped when zero), and bit 3 selects "copy `count` bytes from `dst - [next byte]`" versus "emit
`count` zero bytes".

The literal-run count is `r3 - 1`, not `r3` — the loop is entered at the `SUBS` at `0x08003e30`, so
a count of 1 emits nothing. The back-reference count is ambiguous from the text alone: `0x08003e4a`
is `ADDS R2,R2,#2`, and the loop at `0x08003e56` is entered at the `SUBS`, which reads as `r2 + 3`
but is empirically `r2 + 2`. The parameter set was therefore selected by structural fit, scored as
"how many 4-byte-aligned dwords in the output resolve to an **exact** function start in
`funcs.tsv`" — a property random bytes cannot fake (p ≈ 1.5 × 10⁻⁷ per dword):

| literal | zero-run | back-ref | source bytes used of 728 | exact code-pointer dwords |
| --- | --- | --- | --- | --- |
| `r3-1` | `r2` | `r2+2` | 721 | **30** |
| `r3-1` | `r2` | `r2+4` | 705 | 7 |
| `r3-1` | `r2` | `r2+3` | 719 | 3 |
| `r3-1` | `r2+1` | any | 649–719 | 0 |

Three competing readings collapse to 3, 7 and 0. The winner is not close. **verified** (for the
parameter set), **inference** (for any individual byte).

Two independent checks, both of which land exactly:

1. **Hand-decode of the first four tokens.** `11 73 c2 01` → zero-run 1, literals `c2 01`, zero-run 7;
   `62 0c` → literal `0c`, zero-run 6; `d9 10` → back-reference of 15 bytes from `dst-0x10`.
   Output: `00 c2 01 00 00 00 00 00 00 00 0c 00 00 00 00 00` at `0x20000000` — i.e.
   **`0x20000000 = 0x0001C200`** and its mirror at `0x20000010`. The `r2+2` count is what makes the
   mirror land. **verified**
2. **The configuration descriptor lands where the code says it does.** `sub_8009DC8` returns
   `unk_2000004C + 0x24 = 0x20000070` and writes `0x5B` to the caller's length word. The recovered
   image has `09 02 5b 00 03 01 00 80 23` at exactly `0x20000070`, with three interface
   descriptors, three HID descriptors, and endpoint descriptors at `0x8B`, `0xA4`, `0xBD`, `0xC4`
   whose `wMaxPacketSize` are 8, 10, 12 and 64 — the endpoint set established in the previous
   passes. **verified**

Recovered image written to `.scratch/fw/work/ram-image.bin` (18 112 bytes,
`0x20000000..0x200046C0`).

---

## 3. GAP A — who drives the report sender

### 3.1 `sub_8005ABE` does not fill the object; it stores three pointers to it

The premise in the brief is wrong and the correction matters, because it changes the search.
`sub_8005ABE(otg, 1, &dword_2000026C, &unk_200001C0, &unk_20000250)` performs three stores and no
table population: **verified**

```
08005acc  STR.W R5,[R7,#0x5EC]   ; otg[0x5EC] = &dword_2000026C   (arg2)
08005ad4  STR.W R4,[R7,#0x5E4]   ; otg[0x5E4] = &unk_200001C0     (arg3)
08005ad8  STR.W R0,[R7,#0x5E8]   ; otg[0x5E8] = &unk_20000250     (arg4)
08005ade  BL    sub_8005226      ; endpoint state init on the otg object
08005ae2  LDR.W R0,[R7,#0x5E8]   ; R0 = &unk_20000250
08005ae6  LDR   R0,[R0]          ; R0 = *0x20000250 = sub_800579C|1
08005aec  BX    R0               ; tail-dispatch into the third table's entry 0
```

`sub_8005226` initialises endpoint state at `otg+0x11C`, `otg+0x374`, `otg+0x112`, `otg+0x114` and
calls `sub_800646A`, `sub_800606C`, `sub_8005F34`, `sub_80064FE`, `sub_8005FA0`, `sub_8006388`. It
stores nothing into `0x200001C0..0x20000200`. **verified** (`memAccess.ts`, whole image)

So `0x200001C0`, `0x20000250` and `0x2000026C` are three callback tables. `otg[0x5E4]` points at the
one this gap is about.

### 3.2 Every store into `0x200001C0..0x20000200`

**None.** Three independent instruments agree:

1. `memAccess.ts` over the full-image listing, `0x200001C0..0x20000200`: `no resolved or indexed
   stores found`. Eight literal loads, all reads: `sub_8002EDC` (+0x20), `sub_8002F68` (+0x20 twice),
   `sub_80030CC` (+0x04), `sub_8005894` (+0x2C twice), `sub_8009D54` (+0x00), `sub_800A084` (+0x00).
2. Whole-image dword scan for any value in `0x200001C0..0x20000210`: five hits, all literal-pool
   entries, none a store site.
3. IDA cross-references over the whole database (`xrefs.tsv`): `0x200001C0` — 2 code refs, both
   address loads; `0x200001C4` — 1 load; `0x200001D4` — **one read, `xtype 3`, at `0x08009d58`**;
   `0x200001E0` — 2 loads; `0x200001EC` — 2 loads. **Nothing writes any slot.**

And the image contains **zero `MOVT` instructions** and **zero `MOVW`/`MOVT` pairs**, so no RAM
address can be materialised inline: every `0x2000xxxx` in the image must come from a literal pool,
which makes the literal scan *complete* for address materialisation, not merely suggestive.
**verified**

The object's initial contents come from region A of the scatter table (§2). That is the answer to
"flash table? literals?": **a compressed RW-data image**, unpacked by `sub_8003E0C`.

### 3.3 Slot `+0x14` is `sub_8009D90`

From the recovered image, the object at `0x200001C0` is a HID class callback table: **verified**

| offset | address | value | target |
| --- | --- | --- | --- |
| `+0x00` | `0x200001C0` | `0x08009DD5` | `sub_8009DD4` — open `0x81`/`0x82`/`0x83`/`0x03` with the sizes from §2.2 |
| `+0x04` | `0x200001C4` | `0x08009E19` | `sub_8009E18` — close the same four endpoints |
| `+0x08` | `0x200001C8` | `0x08009E99` | `sub_8009E98` — SETUP handler (standard requests + HID class requests) |
| `+0x0C` | `0x200001CC` | `0` | — |
| `+0x10` | `0x200001D0` | `0` | — |
| **`+0x14`** | **`0x200001D4`** | **`0x08009D91`** | **`sub_8009D90`** |
| `+0x18` | `0x200001D8` | `0x08009DA1` | `sub_8009DA0` — endpoint write (guard, then `sub_800519E`) |
| `+0x1C` | `0x200001DC` | `0x08009F8D` | **`sub_8009F8C`** — the report sender |
| `+0x20` | `0x200001E0` | `0` | — |
| `+0x24` | `0x200001E4` | `0` | — |
| `+0x28` | `0x200001E8` | `0x08009DC9` | `sub_8009DC8` — return the configuration descriptor at `0x20000070`, `wTotalLength = 0x5B` |
| `+0x2C` | `0x200001EC` | `0x0000031A` | not a pointer |

`sub_8009D90` is four instructions:

```
08009d90  PUSH {R7,LR}
08009d92  ORR.W R1,R1,#0x80
08009d96  BL   sub_8005146       ; endpoint control register write
08009d9a  MOVS R0,#0
08009d9c  POP  {R7,PC}
```

Entered as `sub_8009D54()` → `sub_8009D90(R0 = otg = 0x20000628, R1 = 0x83)`. So the call site in
the thread body is **"set bit 7 on endpoint 0x83"** — a stall/NAK style endpoint control write, not a
report. **verified** (value and target), **inference** (the register-level reading of `ORR #0x80`).

The gap's premise — "`sub_8009F8C` is installed at `+0x14`" — is therefore **refuted**. It is at
`+0x1C`.

### 3.4 Every invocation of `sub_8009F8C`, and of slot `+0x14`

- **`sub_8009F8C` has zero direct callers in the whole image.** `scan2.ts callers 0x08009F8C` → 0,
  over a 16-bit linear decode of all 131 072 bytes. **verified**
- **No dword anywhere in the image equals `0x08009F8C` or `0x08009F8D`.**
  `scan2.ts ptr 0x08009F8D` and `ptr 0x08009F8C` → nothing. So it is never installed as a flash
  function pointer. **verified** — and this is exactly the search that cannot see the real
  installation, because the installation is compressed (§0).
- Its only reference in the image is the `.data` slot `+0x1C`, and that slot is read **once**:
  `sub_8005B78 @0x08005b7e` (`LDR R1,[R1,#0x1C]`, null-checked, `BLX R1`). **verified**
- Slot `+0x14` (`0x200001D4`) is read **once**: `sub_8009D54 @0x08009d58`, with **no null check** —
  which is only safe because the slot is statically non-zero. **verified**
- `sub_8009D54` has exactly one caller: `BLMI @0x08006640` in the RTX `"main"` thread body, guarded
  by `LSLS R0,R5,#0xC` / `IT MI` — i.e. taken when thread-flag **bit 19** (`0x00080000`) is set.
  **verified**

### 3.5 The USB interrupt path — yes, it exists

`sub_80052A4` is the body of IRQ 67's handler. Vector index 83 of the app table at `0x08003800`
holds `sub_80050E8`, a two-instruction trampoline (`B.W sub_80052A4`); `sub_80052A4` has exactly one
caller, that trampoline. It dispatches nine times through `[[0x20000234] + n]`.
`[0x20000234] = 0x20000208` in the recovered image, and `0x20000234` has no writer, so this is a
static binding. The nine sites and their slots: **verified**

| slot | dispatch site | entry |
| --- | --- | --- |
| `+0x00` | `0x0800532a` | `sub_8005A18` |
| `+0x04` | `0x0800544c` | `sub_8005960` |
| `+0x08` | `0x08005308` | `sub_8005BA2` |
| **`+0x0C`** | **`0x0800550a`** | **`sub_8005B78`** |
| `+0x10` | `0x08005608` | `sub_8005B4A` |
| `+0x14` | `0x080054c2` | `sub_8005F06` |
| `+0x18` | `0x0800549c` | `sub_8005B34` |
| `+0x1C` | `0x080056ee` | `sub_8005AEE` |
| `+0x20` | `0x08005706` | `sub_8005AFC` |

`sub_8005B78` is the per-endpoint-service hook:

```
08005b78  PUSH {R7,LR}
08005b7a  LDR.W R1,[R0,#0x5E4]    ; R1 = otg[0x5E4] = 0x200001C0
08005b7e  LDR   R1,[R1,#0x1C]     ; the report sender
08005b80  CBZ   R1, return
08005b82  BLX   R1                ; sub_8009F8C(otg)
```

So the chain the brief was looking for is:

```
IRQ 67  sub_80052A4
  → [0x20000234] = 0x20000208, slot +0x0C          (static .data pointer)
  → sub_8005B78
  → [otg[0x5E4]] + 0x1C = 0x200001DC               (static .data pointer)
  → sub_8009F8C                                    (busy-byte guard)
  → sub_8006B40 → sub_800A140 → sub_8009E3C → sub_80051F8
```

**This is the natural per-endpoint-service report, and it is the only path that exists.** The report
sender is not driven by the thread; it is driven by the endpoint-service callback, exactly as a HID
interrupt-IN implementation should be. **verified**

Note the two neighbouring hooks are *not* null-guarded: `sub_8005AEE` reads `[[otg+0x5E4]+0x20]`
and `sub_8005AFC` reads `[[otg+0x5E4]+0x24]`, both zero in the recovered image, and both followed by
an unconditional `BLX`. **verified** (the reads and the zeros). They are only reached on the
corresponding xfer-complete events, and whether those events can fire with a null class hook is
**unknown** — see §6.

### 3.6 `sub_8009D64` — the chain's sibling

`sub_8009D64` (called twice from the thread body, at `0x0800662c` and `0x08006764`) is the teardown:
it clears `byte_20000533`, disables EXINT line 12 on GPIOA, and signals `0x1000`. It is on the
de-initialisation path, not the send path. **verified**

---

## 4. GAP B — the EXINT per-event handler table

### 4.1 Every store into `0x200015E4..0x2000160C`

**None.** The same three-instrument result as §3.2:

1. `memAccess.ts` over the full-image listing, `0x200015E4..0x2000160C`: no resolved and no indexed
   store. One literal load, inside `sub_8006BE4` itself.
2. Whole-image dword scan for any value in `0x200015E4..0x20001610`: **one hit**, the literal-pool
   entry at `0x08006c44` that `sub_8006BE4` loads. Nothing else in the image names that range.
3. IDA cross-references: every one of `0x200015E4`, `…E8`, `…EC`, `…F0`, `…F4`, `…F8`, `…FC`,
   `0x20001600`, `…04`, `…08`, `…0C` has xrefs **only from `sub_8006BE4`**, all reads (`xtype 3`) or
   the single pool entry.

**And the range is in `.bss`.** `0x200015E4 > 0x20000488`, so it is inside the zero-filled region
from §2.1. It is therefore `0` from reset and stays `0`. `sub_8006BE4` finds a null at every slot it
tries and returns without calling anything, for every event id. **verified**

The brief's premise that "no contiguous run of 11 code pointers could be its initialiser" is correct
and now explained: there is no initialiser, because there is no initialisation. The only runs of 11+
code pointers in the whole image are the two vector tables (45 entries each, at `0x08000038` and
`0x08003838`). **verified** (`cptr.ts`: 180 aligned flash dwords resolve into a function, in 31
clusters, all identified).

### 4.2 Why the guard ids repeat — the finding that makes the table legible

`sub_8006BE4` is not indexed by event id. It is a **linear walk over the configured lines**, and the
guard id for each slot *is the EXINT line number of the pin-table row that slot belongs to*. The
guard order is `4, 15, 8, 9, 8, 7, 6, 5, 4, 3, 15`; the configured-line order from the pin table at
`0x0800A64C` is `4, 15, 8, 9, 8, 7, 6, 5, 4, 3, 15`. **Identical, term for term.** **verified**

That is the whole explanation for the repeated guards: three lines appear twice because the table
carries *alternative port assignments* for them, and the walk tries the first row's slot, and if it
is null falls through to the second row's slot for the same line. This is a fallback chain by
construction, not a special case bolted on.

### 4.3 The configured-line table at `0x0800A64C`, decoded

11 rows of 20 bytes, walked by `sub_8006C5C` (called once, from `sub_80067A4` at `0x080067ca`), which
calls `sub_8006ECA` for the port select and `sub_8006E4C` for the line config, then registers the
dispatcher by `sub_8006E20(sub_8006BE4|1)` → `off_20001588`. **verified** (`sub_8006E20` is a
first-writer-wins slot: `CBNZ R1, skip` / `STR R0,[R2]`).

| row | port | line | mode | guard id in `sub_8006BE4` | slot | handler |
| --- | --- | --- | --- | --- | --- | --- |
| 0 | GPIOA | 4 | 2 | 4 | `0x200015E4` | none |
| 1 | GPIOB | 15 | 2 | 15 | `0x200015E8` | none |
| 2 | GPIOA | 8 | 2 | 8 | `0x200015EC` | none |
| 3 | GPIOB | 9 | 1 | 9 | `0x200015F0` | none |
| 4 | GPIOB | 8 | 1 | 8 | `0x200015F4` | none |
| 5 | GPIOB | 7 | 1 | 7 | `0x200015F8` | none |
| 6 | GPIOB | 6 | 1 | 6 | `0x200015FC` | none |
| 7 | GPIOB | 5 | 1 | 5 | `0x20001600` | none |
| 8 | GPIOB | 4 | 1 | 4 | `0x20001604` | none |
| 9 | GPIOB | 3 | 1 | 3 | `0x20001608` | none |
| 10 | GPIOA | 15 | 1 | 15 | `0x2000160C` | none |

Mode 0/1/2 is the EXINT trigger/config nibble: `sub_8006E4C` maps 0 → `0x04`, 1 → `0x28`,
2 → `0x28` via the constant `0x284804`, and `sub_8004268` writes the line's config nibble per set
bit. Rows 0–2 are mode 2, rows 3–10 mode 1. **inference** (the nibble meanings; the values are
**verified**).

### 4.4 The event-id → handler map

**There is no map.** Every slot is null in the initial image and no instruction writes the range, so
the map is empty for all ids. `sub_8006BE4` returns having called nothing. **verified**

What the *code structure* says each slot is reserved for is §4.3's table: slot `i` is the handler
slot for the pin-table row `i`, keyed by that row's line number. The handler that *would* be looked
up for each id:

| event id | slots consulted, in order | subsystem that slot would wake |
| --- | --- | --- |
| 0 | — (id 0 is not in the guard chain; the guard chain starts at 3) | `sub_8003E68` dispatches id 0; falls out of `sub_8006BE4` untouched |
| 1, 2 | — | `sub_8003F4C` / `sub_8003F70` dispatch ids 1 / 2; fall out untouched |
| 3 | `0x20001608` (row 9, PB3) | — |
| 4 | `0x200015E4` (row 0, **PA4**), then `0x20001604` (row 8, PB4) | — |
| 5 | `0x20001600` (row 7, PB5) | — |
| 6 | `0x200015FC` (row 6, PB6) | — |
| 7 | `0x200015F8` (row 5, PB7) | — |
| 8 | `0x200015EC` (row 2, **PA8**), then `0x200015F4` (row 4, **PB8**) | — |
| 9 | `0x200015F0` (row 3, PB9) | — |
| 10–14 | — (not in the guard chain: lines 10–14 are not configured) | `sub_8003E8C` dispatches ids 10–15; only 15 is in the chain |
| 15 | `0x200015E8` (row 1, PB15), then `0x2000160C` (row 10, PA15) | — |

So the dispatcher is dead scaffolding in this build: lines are configured, the dispatcher is
registered, and no handler is ever installed. Whether that is a vendor bug, a build that lost its
registrar, or a deliberate "configure now, register later, never register" is **unknown**. It is
not recoverable from the image, because a negative about absence has no witness.

### 4.5 Which event id is the digitiser

Two candidates are named in the brief, both of which are in the pin table: **PA4 = row 0, guard id
4**, and **PB8 = row 4, guard id 8**.

The evidence points at PA4, and it points there through the polling path, not the interrupt path:

- `sub_8006C48(n)` reads pin `n` straight out of the pin table (`[table + n·20]` = port,
  `[table + n·20 + 4]` = pin) and calls `sub_8006E34(port, pin)`. **verified**
- `sub_8009750` calls `sub_8006C48(0)` — **row 0, GPIOA pin 4** — from a state machine that advances
  a millisecond counter (`0x2000056C`), a report counter (`0x2000055E`), and ends in
  `MULS R0,R1` with 100 → `sub_8006A60(counter·100)`, the report-cadence function. That is the
  digitiser sampling loop. **verified** (`sub_8006C48(0)`); **inference** (that this loop is the
  pen sampler)
- `sub_80095B0` scans *every* row except 1 and 2 (`SUB R11,#1; CMP #2; BCC skip`) — a debounced
  key/pin matrix scan, not a pen sampler. **inference**
- Neither function has a direct `BL` caller; both are bound as RTX timer functions from the
  callback/attribute pairs at `0x0800A7B0` and `0x0800A7B8`, created by `sub_80067A4`
  (`osTimerNew`-shaped call `sub_80086AC`). **verified** (the pointers), **inference** (the binding)

So: **if the pen event were dispatched, its id would be 4 (PA4, slot 0)**, with id 8 (PB8, slot 4)
belonging to the key scan. And **in this build it is not dispatched at all** — the pin is sampled by
a 1 kHz RTX timer instead (§4.4). That is consistent with the table being empty: the vendor's
delivery for these lines is polling.

`sub_8003E8C` (IRQ 40) dispatches lines 15..10 → ids 15..10; `sub_8003FDC` (IRQ 23) dispatches lines
9..5 → ids 9..5; `sub_8003E68`/`sub_8003F4C`/`sub_8003F70`/`sub_8003F94`/`sub_8003FB8` (IRQ 6/7/8/9/10)
dispatch lines 0/1/2/3/4 → ids 0/1/2/3/4. **id is the EXINT line number, throughout, no exceptions.**
**verified** — vector indices 22–26, 39 and 56 of the table at `0x08003800` map to IRQ 6–10, 23 and 40
respectively, matching the brief.
---

## 5. Negative results — exactly why each search failed, and what would have worked

These are the expensive ones and they are worth their own section, because each failure has a shape
that will recur.

**N1 — "`sub_8009F8C` has no caller."** *Was* true of the listing and false of the image. Cause:
`idaAnalyze.py` writes `CODE_START..CODE_END` = `0x08003970..0x0800AB07` over an image spanning
`0x08000000..0x080020000`. Method that succeeds: iterate `idautils.Functions()` instead of an
address range (`scripts/fw/idaFull.py`), and emit the *uncovered* ranges so a blank spot is a named
gap rather than an assumed absence. Consequence: 14 904 instructions instead of 11 908, and a
508-byte hole at `0x080065A8..0x080067A4` that turns out to contain the thread body.

**N2 — "no contiguous run of 11 code pointers could be the EXINT initialiser."** A true
observation, an invalid inference. The table is in `.bss`; the run does not exist because the
contents do not exist. Method that succeeds: establish the `.bss`/`.data` boundary first (§2.1) and
then ask whether the range is in it. A run-search cannot distinguish "initialised elsewhere" from
"never initialised" until that boundary is known.

**N3 — "the configuration descriptor has no flash copy, therefore `bInterval` is unrecoverable."**
`XA-376a67bc9faf` is `absent: true`, and a flash copy of the descriptors does not exist
uncompressed. Both true. The descriptors *are* in flash — compressed, from `0x0800A830`. Method
that succeeds: find the scatter table, reimplement the decompressor. A dword scan of an image
whose `.data` is compressed will never find a pointer or a descriptor that lives there, and the
`sweep_unclaimed` in `idaAnalyze.py` cannot see it either, because it looks for instructions.

**N4 — "`off_20001588` is never written."** Corrected in an earlier pass, re-corrected here:
`sub_8006E20 @0x08006e26` does write it (`STR R0,[R2]`), reached from `sub_8006C5C @0x08006c86`.
The reason a symbol grep misses it is that the store's operand is `[R2]`, carrying no symbol. This
is the failure mode `memAccess.ts` exists to prevent, and it is why every store claim in §3.2 and
§4.1 is made by an instrument that tracks registers rather than by grep.

**N5 — "no `MOVW`/`MOVT`"** is a *useful* negative: `movwt.ts` finds 58 `MOVW` and **0 `MOVT`**, and
0 complete pairs. That is what licenses the claim that a literal-pool scan is complete for RAM
address materialisation, and it is the reason §3.2 and §4.1 can be called verified rather than
merely suggestive.

---

## 6. Open, and what would settle it

| # | Question | Grade | What would settle it |
| --- | --- | --- | --- |
| 1 | Can `sub_8005AEE` / `sub_8005AFC` be reached with class slots `+0x20` / `+0x24` null? Both are unconditional `BLX` through a null. | unknown | Decompile `sub_80052A4`'s xfer-complete state machine and prove which flag bits gate `0x080056ee` / `0x08005706`; then show whether those bits are reachable for EP0 only |
| 2 | Are the EXINT vectors NVIC-enabled anywhere? The only two `sub_8006C94` calls target NVIC lines 38 and 39 at priority 5 — not 6/7/8/9/10/23/40. | unknown | A dedicated NVIC-write sweep (`0xE000E100`/`0xE000E400`) rather than a `sub_8006C94` grep |
| 3 | Is `sub_8009D90` genuinely "stall endpoint", and is flag bit 19 ever raised? | inference | Cross-reference every `osThreadFlagsSet`-shaped call for a `0x80000` mask; the constant does not appear as an immediate in the recovered text |
| 4 | Is the decompressor's back-reference count `r2+2` or `r2+3`? | inference (resolved by fit) | An encoder, or a second image from the same toolchain whose decompressed `.data` is known. The 30-vs-3 separation is strong; it is not the same as reading the instruction |
| 5 | Does `0x200001EC` (class slot `+0x2C`, value `0x0000031A`) have a meaning? | unknown | It sits in the same table and is non-pointer; likely a size or a bitfield |

---

## 7. Byproduct worth carrying forward (not this ticket's deliverable)

Recorded because it changes the cost of two outstanding questions, and because both were stated as
blockers elsewhere. Neither is analysed here.

1. **`bInterval` is recoverable after all**, from the descriptor set now visible at `0x20000070`
   (§2.2): EP `0x81` `wMaxPacketSize 8`, `bInterval 1`; EP `0x82` 10, `1`; EP `0x83` 12, `1`;
   EP `0x03` 64, `20`. All three interrupt-IN endpoints are `bInterval = 1 ms`. This directly
   contradicts pass 6 §1's "`bInterval` is not recoverable from this artifact". **inference**, but
   the descriptor head is the part of the decode validated two independent ways in §2.2.
2. **USART3's initial baud is 115200, not zero.** `0x20000010 = 0x0001C200`, and `0x20000000 =
   0x0001C200` for USART2, matching `sub_8006B28`'s channel-1/channel-2 layout exactly
   (`[0x20000000]` and `[0x20000000+0x10]`). `sub_8006B28` is called only for channel 1, so USART2 is
   re-clocked to 19200 at runtime while USART3 keeps 115200 — i.e. **USART3 is not dead**, and pass
   6 §7's "if that field is zero, USART3 cannot function" does not apply. **verified** by hand-decode
   of the first four compressed tokens (§2.2).

---

## What this does not grant

No device operation was performed. No firmware was modified, written, flashed or patched, and no
`device-write`, `artifact-intake`, `hardware-mod` or `release` grant was used or sought. Every claim
above derives from the preserved artifact `XA-f6e8eb565043` and from tooling that reads a working
copy. `artifacts/blobs/` and `artifacts/stock/` were not touched; `bun run scripts/acq/verifyStock.ts`
reports `archive intact — 0 findings`. `XD-06`/`XD-07` remain `active` with `grants: []`.
