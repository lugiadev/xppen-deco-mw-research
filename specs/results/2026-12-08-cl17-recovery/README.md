---
id: XPD-RES-2026-12-08-cl17-recovery
kind: research
title: "CL-17 resolved: the boot-state store is a boot latch, not a memory — an erased store boots the application, and the unrecoverable state is a half-programmed application with the latch gone"
scope: [firmware, bootloader, flash, recovery, device-write]
lifecycle: active
reviewed: 2026-12-08
date: 2026-12-08
baseline: XA-f6e8eb565043
evidence:
  - "static: .scratch/fw/work/dump2.bin — sha256 f6e8eb56…c850, 131072 bytes, file offset = address − 0x08000000"
  - "static: .scratch/fw/work/lf.txt — IDA 9.1 full-image listing (0x08000000..0x0801FFFF), both vector tables seeded"
  - "static: .scratch/fw/work/funcs.tsv — 660 recovered function extents"
  - "static: .scratch/fw/cl17.ts — exhaustive 4-byte-aligned literal scan for 0x0801C000..0x0801C7FF; two bootloader sites, four application sites"
  - "static: .scratch/fw/rec.ts — record generator; reproduces the live record at 0x0801C240 byte-for-byte"
  - "device: artifacts/manifests/XA-e9f12ebab458-deco-mw-main-flash.md — 131072/131072 bytes read through 28BD:FFF1 at ~250 B/s over ~8m40s; commands were served for that whole window"
  - "static: specs/results/2026-12-06-hwcampaign-w6-bootloader/README.md — bootloader architecture, command table, flash routines"
  - "static: specs/results/2026-12-06-hwcampaign-control/contradiction-ledger.md#CL-17 — the open item this resolves"
---

Grades: **FACT** (read from the bytes, address cited), **INFERENCE** (a reading a second decoding could
overturn, or one that rests on a single device observation), **NOT MEASURED**. No device was contacted
while producing this. Nothing under `artifacts/blobs/`, `artifacts/stock/` or `artifacts/captures/` was
touched.

---

## 0. The answer, in one screen

CL-17 recorded that the erase window covers the boot-state store and asked what the device does when the
store is gone. The device does **not** brick, and it does **not** wait in DFU. It reads the absence of a
valid record as `state = 0`, and `state = 0` means **boot the application immediately**.

| store contents | bootloader behaviour |
| --- | --- |
| valid record, `state = 1` or `3` | DFU mode. Serves commands. Self-exits after **4 325 375** loop ticks (measured ~8m40s) if nothing else moves it |
| valid record, `state = 0` | branch taken → `sub_8002710()` → application runs in ~0 ticks |
| valid record, `state = 2` | falls through to the same tail as `state = 0` |
| **absent / erased / zeroed / bad checksum** | `sub_800290C(1)` returns 0 → the 12-byte state block is zeroed → `state = 0` → **boot the application** |

So CL-17's implied hazard is real but it is aimed at the wrong target. The erased store is not the
injury; it is the *removal of the latch* that keeps the bootloader's command channel open. A blank store
plus a bootable application is a healthy device. A blank store plus a blank or half-written application
is a unit that hands control to whatever is at `0x08003800` and never comes back, because the command
pump `sub_8002BF0` has exactly one call site and that call site is inside the DFU branch.

One further consequence, and it is the load-bearing one for any deployment proposal: **the vendor's own
erase command (`cmd 2`) destroys that latch by design.** It writes `state = 3` and then erases the page
that holds it. From the moment the erase walks past `0x0801C000` until `cmd 5` lands — the whole
program phase, minutes long — a power cut is not recoverable through the bootloader.

---

## 1. Where the store is read — the exhaustive answer

**FACT.** `.scratch/fw/cl17.ts` scans every 4-byte-aligned word in `0x08000000..0x08003800` for any value
in `0x0801C000..0x0801C7FF`. There are **two** literal sites in the bootloader:

| pool address | value | owner |
| --- | --- | --- |
| `0x08002850` | `0x0801C400` | `sub_8002810` (journal replay) |
| `0x08002908` | `0x0801C000` | `sub_8002854` (compaction) |

`sub_8002854` derives the scratch page arithmetically (`ADD.W R8, R0, #0x400`), which is why only one
literal appears for two pages. **No bootloader site references `0x0801C800..0x0801CFFF`.** The store is
nominally 2 KiB / 64 records; the code only ever touches two 1 KiB pages — the table at `0x0801C000`
and the journal at `0x0801C400`. The other 3 KiB of the classic "32 records × 32 bytes over 4 KiB" is
present in the addressing arithmetic (`CMP R1,#0x400` in `sub_80026AC`) but never reached, because
`sub_80026AC` only walks the one page.

Nothing else in the bootloader reads the store. The application has its own copy of the same library at
`0x080072A8` / `0x08007284` / `0x08007768` / `0x08007840` and its own literals at `0x080072DC`,
`0x08007764` and `0x0800781C`; that is a separate reader and is out of scope here.

### 1.1 The primitives

```
sub_80025EC(rec)                  sum8 over rec[0..0x1E]  (31 bytes), accumulated in u16, low byte returned
sub_80026AC()                     first free slot;  free ⟺ rec[0]==0xFF && rec[0x1E]==0xFF
                                  0 if every slot in the 0x400-byte scan is occupied
sub_80026D0(id)                   first valid record with rec[0]==id; 0 if none
sub_80027E8(id)                   delete: up to 0x1F times, find record, program 0x00 over rec[0x1E]
sub_8002810()                     journal replay  (runs first in main, before any read of id 1)
sub_8002854()                     compaction      (scratch out, erase table, program back)
sub_800290C(id)                   `id -> rec+1` (data pointer) or 0; rejects id 0 and 0xFF
sub_800292C(id, src, len)         write; rejects id 0/0xFF and len > 0x1C
```

### 1.2 How a record is validated

**FACT**, from `sub_80026D0` at `0x080026D0`:

```
R7 = 0x0801C000
for (off = 0; off != 0x400; off += 0x20) {
    rec = R7 + off
    if (rec[0]    != id)   continue      ; id match
    if (rec[0x1E] != 0xFF) continue      ; validity marker
    if (rec[0x1F] != sum8(rec)) continue ; checksum
    return rec
}
return 0
```

Three tests, in that order. `len` at `rec[0x1D]` is **not** validated on read — only on write
(`sub_800292C` rejects `len > 0x1C`). A record with `len = 0` and a correct sum8 is accepted, and `main`
then copies 12 bytes out of it regardless. That is a latent over-read of the record's zero padding, not a
memory-safety issue inside the bootloader, but it means **`len` is advisory on the read path** and a
hand-built record only has to satisfy id, marker and checksum.

### 1.3 What happens when the record is absent, zeroed, or fails its checksum

**FACT.** All three collapse to the same value, because `sub_800290C(1)` returns a pointer or 0 and
`main` does not distinguish the cases:

| condition | why the lookup fails | returned |
| --- | --- | --- |
| page erased | `rec[0] == 0xFF` ≠ 1 | 0 |
| page zeroed | `rec[0] == 0x00` ≠ 1 and `rec[0x1E] == 0x00` ≠ 0xFF | 0 |
| id 1 present, marker `0xFF`, bad sum8 | third test fails; the scan continues to the end | 0 |
| id 1 present, marker cleared to `0x00` (deleted) | second test fails | 0 |

and `main` at `0x080029DC`:

```
080029cc  R0 = 1
080029ce  BL sub_800290C          ; find id 1
080029d2  R1 = R0
080029dc  CBZ R1, loc_8002A02     ; absent -> zero the 12-byte block, state = 0
080029de  R4 = 0x2000025C
080029e2  R0 = R4 + 0x14
080029e6  BL sub_80001A8          ; memcpy(0x20000270, rec+1, 12)
080029ea  LDRB R0, [R4,#0x14]     ; state = data[0]
```

`loc_8002A02` writes `0x20000270 = 0`, `0x20000274 = 0`, `0x20000278 = 0` — state, and the two words
after it — then rejoins at `0x08002A2A`. **The absent case and the `state = 0` case are the same code
path from that point on.** There is no separate "no store" branch anywhere in the image.

### 1.4 The journal, and why it cannot help CL-17

**FACT.** `sub_8002810` runs at `0x080029C8`, **before** the `id 1` lookup:

```
sub_8002810:
  if (sub_80026AC() == 0) return sub_8002854()      ; no free slot -> compact instead
  if (*(u8*)0x0801C400 == 0xFF) return              ; journal blank -> nothing to replay
  for (off = 0; off != 0x400; off += 0x20)
      sub_800292C(journal[off], journal[off+1], journal[off+0x1D])
  sub_80023F8(0x0801C400, 1)                        ; erase the journal
```

This is a real power-fail journal for the **compaction** window: `sub_8002854` erases the journal first
(`0x08002864`), copies every valid table record into it (`0x0800289A`), then calls
`sub_8002378(0x0801C000, 0x0801C400, 0x400)` which erases the table page and programs 1 KiB from the
journal. An interruption between the erase and the last programmed word is repaired on the next boot.

It does nothing for CL-17, because `cmd 2` erases **both** pages in one ascending sweep: 111 pages from
`0x08003800`, page index 98 = `0x0801C000`, page index 99 = `0x0801C400`. The journal is destroyed by
the same command that destroys the table.

---

## 2. The record format, byte-exact

**FACT.** Thirty-two bytes, little-endian, produced by `sub_800292C` at `0x08002982..0x080029B0`:

| offset | width | field | written by |
| --- | --- | --- | --- |
| `0x00` | 1 | parameter id (1 = boot state) | `STRB.W R6,[R7,#1]!` |
| `0x01` | 28 | data, zero-padded, `len` bytes meaningful | `sub_80001DA` (memset 0) then `sub_80001A8` |
| `0x1D` | 1 | data length, ≤ `0x1C` | `STRB R4,[R7,#0x1D]` |
| `0x1E` | 1 | validity marker, `0xFF` | `MOVS R0,#0xFF` / `STRB` |
| `0x1F` | 1 | sum8 of `record[0x00..0x1E]`, 31 bytes | `sub_80025EC` |

For id 1, `data` is a 12-byte block: `data[0]` = boot state, `data[1]` unused, `data[2..3]` = a u16 boot
counter that the bootloader increments in RAM at `0x08002A36`/`0x08002A46` and only persists when
`sub_8002BAC` rewrites the record.

Byte-exact confirmation, both directions:

- `.scratch/fw/rec.ts` builds `{id=1, data={01 00 02 00 …}, len=12, 0xFF, sum8}` and reproduces the live
  record at `0x0801C240` in `dump2.bin` **byte-for-byte**, including `sum8 = 0x0F`.
- The delete path is the checksum's control: `sub_80027E8` programs a single `0x00` over `rec[0x1E]`, and
  every deleted record in the stock table then has a computed sum8 exactly **one greater** than the
  stored byte — the difference between a `0xFF` and a `0x00` in the 31-byte sum. See §5.

---

## 3. The boot decision, traced from reset

**FACT** unless marked. The chain is `Reset_handler` `0x08000184` → `sub_800020C` (scatter-load) →
`main` = `sub_80029C4`.

```
sub_80029C4  (main)
  sub_8002748      peripheral init
  sub_8002810      journal replay                        §1.4
  p = sub_800290C(1)                                     §1.2
  if (!p) { RAM[0x20000270..0x2000027B] = 0 }            ; state = 0
  else    { memcpy(RAM[0x20000270], p, 12) }
  state = RAM[0x20000270]

  if (state == 1 || state == 3) {                        ; ---- branch A, 0x080029EC
      if (PA15 != 0)  R5 = 1                             ;      0x080029FC  CBNZ -> DFU
      else            R5 = 0                             ;      application path
  } else {                                               ; ---- branch B, 0x08002A0E
      if (state == 2) sub_8002378(0x08003800, 0x080046C0, RAM[0x20000274])   ; no-op, see below
      if (PA15 == 0)  R5 = 1                             ;      0x08002A32  CBZ  -> DFU
      else          { RAM[0x20000272]++ ; sub_8002710() ; jump if the app is plausible
                      R5 = 0 }
  }

  RAM[0x20000272]++ ; sub_8002B98(1) ; sub_80030CC()    ; USB bring-up, unconditional
  loop:
      if (R5) sub_8002BF0()                             ; THE ONLY CALL SITE, 0x08002A80
      tick = ++RAM[0x2000025C]
      if (tick > 0x41FFFF) {
          tick = 0x41FFFF
          if (state == 1 && (*(u32*)0x08003800 & 0x2FFE0000) == 0x20000000)
              sub_8002BAC()                             ; persist state 0, USB deinit, jump
          else tick = 0
      }
      sub_8003220()                                     ; sets the "USB up" flag only
```

`sub_8002710` at `0x08002710` is unchanged from the W6 reading: it tests
`(*(u32*)0x08003800 & 0x2FFE0000) == 0x20000000`, sets PSP, `CONTROL = 0`, MSP and branches to
`*(u32*)0x08003804`. No version check, no checksum, no signature. It returns via `BXNE LR` when the test
fails.

`state == 2` at `0x08002A12` calls `sub_8002378(0x08003800, 0x080046C0, min(RAM[0x20000274], 0xE000))`,
which is the erase-and-program helper aimed at RAM. `sub_800051C` rejects `0x200046C0` through its
`> 0x0807FFFF` branch, so the call is a no-op — the same dead path W6 recorded.

### 3.1 The pin that decides, and what it actually reads

**FACT.** `sub_80024C0(port, index)` = `(*(u32*)(port+8) & (1<<index)) ? 1 : 0` — GPIO `IDR` at offset
`0x08`. Both branches test `index 0xF` = **PA15**.

**FACT.** `sub_8002748` configures it with `sub_80024D8(GPIOA, 0xF, 1)` at `0x08002788`. The mode byte
comes from the table at `0x284804`: mode 0 → `0x04`, mode 1 → `0x48`, mode 2 → `0x28`. `sub_800068C`
then branches on the byte (`0x080006CC..0x080006E4`):

```
CMP R9, #0x48 ; ... ; BEQ 0x080006E4     ; 0x48 -> skip
CMP R9, #0x28 ; IT EQ ; STREQ R3,[R0,#0x14]   ; 0x28 -> BRR   (ODR bit = 0 -> pull-DOWN)
0x080006E4: STR R3, [R0,#0x10]                ;        BSRR  (ODR bit = 1 -> pull-UP)
```

Mode `0x48` writes **BSRR**, so PA15 is an input with the pull-up enabled and **reads 1**.
For contrast PA4 is configured mode 2 (`0x08002794`), which writes **BRR** and reads 0; that matters
because `0x08002A98` reads PA4 and, if it were high, would pin the tick and disable the jump block
permanently.

**INFERENCE, corroborated by device evidence.** PA15 = 1 is the only value consistent with the archive.
`XA-e9f12ebab458` records 131 072 bytes read through the bootloader at ~250 B/s over ~8m40s, which is a
byte-at-a-time `cmd 4` oracle; `sub_8002BF0` — the frame decoder that answers `cmd 4` — has exactly one
call site, `0x08002A80`, guarded by `R5`. The host got replies, therefore `R5 = 1`, therefore branch A
was taken with `state ∈ {1,3}`, therefore PA15 read non-zero. The static pull-up and the observed
behaviour agree.

The same measurement pins the tick rate: 4 325 375 ticks in ~520 s ≈ **8.3 kHz**, which is why the
self-exit lands at 8m40s.

### 3.2 The DFU latch, in one table

| persisted `state` | PA15 (this unit = 1) | `R5` | command pump | immediate jump | self-exit at 0x41FFFF |
| --- | --- | --- | --- | --- | --- |
| 1 | 1 | 1 | **yes** | no | **yes** |
| 3 | 1 | 1 | yes | no | no (`state != 1`), tick resets |
| 1 or 3 | 0 | 0 | no | no | yes |
| 0, 2, absent | 1 | 0 | no | **yes** (`sub_8002710`) | no |
| 0, 2, absent | 0 | 1 | yes | no | no |

Row 1 is the DFU session the archive captured. Row 4 is the erased-store case: **the bootloader boots the
application immediately**, and if `sub_8002710` returns — because the word at `0x08003800` is not a
plausible stack pointer — the device falls into row 4 with `R5 = 0`, i.e. **no command pump, no timeout,
no jump**. It enumerates as `28BD:FFF1` because `sub_80030CC` has already run, and it answers nothing.

That last state is the only true dead end this analysis found, and it is not entered by erasing the store.
It is entered by erasing the store **and** leaving `0x08003800` unbootable.

---

## 4. What the vendor's own commands do to the latch

**FACT.** The dispatcher is `TBB` at `0x08002D00` over `cmd-1` for commands 1..5.

| cmd | handler | effect on the store |
| --- | --- | --- |
| 1 | `0x08002D0A` | none. Reply is a hardcoded `{len=3, cmd=1, status=1, state=0}`; the `state` byte is a constant, not the live value |
| 2 | `0x08002D16` | **writes `state = 3`** via `sub_800292C(1, RAM+0x14, 12)`, then `sub_80023F8(0x08003800, 0x6F)` = erase 111 pages. The erase begins at page 0 and reaches the store at **page 98** and the journal at **page 99** |
| 3 | `0x08002D36` | programs words from `0x08003800` up to offset `0x1C800`, i.e. `0x0801C000` is **inside** the writable window at offset `0x18800` |
| 4 | `0x08002E1E` | range CRC-16 over `(u32 addr, u16 len)`; reads flash directly |
| 5 | `0x08002E34` | `sub_8002BAC`: if `state != 0`, set `state = 0` and persist; then USB deinit and jump |

`sub_8002BAC` at `0x08002BB0` guards the write with `CBZ R0, loc_8002BC8` on the **state byte**, so if the
RAM state is already 0 it writes nothing and jumps. That is why `cmd 5` after a `cmd 2` whose record was
erased still creates a fresh `state = 0` record — the RAM copy is 3, not 0.

The erase is ascending and one page at a time (`sub_80023F8`, `0x080023F8`: `base &= ~0x3FF`, then
`pages` iterations of `sub_800051C(addr)`, `addr += 0x400`). Consequences:

- pages 0..97 erase the application `0x08003800..0x0801BFFF`;
- page 98 erases the boot-state table;
- page 99 erases the journal;
- pages 100..110 erase `0x0801C800..0x0801F3FF`;
- `0x0801F400..0x0801FFFF` is **not** erased by this command and is `0xFF` in both stock reads.

So the erase produces, in order, "application gone, latch intact" and then, 13 pages later, "application
gone, latch gone".

Two ends of the sequence are worth naming:

- **Power lost before page 98.** The store still holds `state = 3` → row 2 → the bootloader comes up in
  DFU and waits. Recoverable.
- **Power lost after page 98, before `cmd 5`.** The store is blank → `state = 0` → row 4 → the bootloader
  jumps to `0x08003800`. During the program phase `cmd 3` writes that page first, so the stack-pointer
  test passes and control goes to a **partially written application**. If the vector page has not been
  written yet, the test fails and the unit parks in the inert loop instead.

That is CL-17, stated correctly: the injury is not the erased store, it is the erased store removing the
only latch that keeps the recovery channel open for the duration of the program phase.

---

## 5. The stock image at `0x0801C000..0x0801C0FF`

**FACT**, read from `dump2.bin` (file offset = address − `0x08000000`):

```
+0x000  04 00 93 61 ff ff ff ff ff ff ff ff ff ff ff ff  ff ff ff ff ff ff ff ff ff ff ff ff ff ff ff ff
+0x020  02 01 01 00 63 00 00 00 00 00 00 00 00 00 00 00  00 00 00 00 00 00 00 00 00 00 00 00 00 04 00 6a
+0x040  02 01 01 00 64 00 00 00 00 00 00 00 00 00 00 00  00 00 00 00 00 00 00 00 00 00 00 00 00 04 00 6b
+0x060  06 01 00 00 00 00 00 00 00 00 00 00 00 00 00 00  00 00 00 00 00 00 00 00 00 00 00 00 00 03 00 09
+0x080  06 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00  00 00 00 00 00 00 00 00 00 00 00 00 00 03 00 08
+0x0a0  04 00 93 61 87 eb 30 e9 31 2e 31 35 2e 32 30 32  35 31 31 31 31 31 38 31 32 34 33 00 00 1b ff
+0x0c0  03 02 43 f5 9b fa d6 00 00 00 00 00 00 00 00 00  00 00 00 00 00 00 00 00 00 00 00 00 00 06 ff ad
+0x0e0  06 02 00 00 00 00 00 00 00 00 00 00 00 00 00 00  00 00 00 00 00 00 00 00 00 00 00 00 00 03 00 0a
```

Validation of the first eight slots:

| slot | address | verdict | id | len | marker | sum8 stored / computed |
| --- | --- | --- | --- | --- | --- | --- |
| 0 | `0x0801C000` | torn | 4 | 255 | `0xFF` | `FF` / `DD` |
| 1 | `0x0801C020` | deleted | 2 | 4 | `0x00` | `6A` / `6B` |
| 2 | `0x0801C040` | deleted | 2 | 4 | `0x00` | `6B` / `6C` |
| 3 | `0x0801C060` | deleted | 6 | 3 | `0x00` | `09` / `0A` |
| 4 | `0x0801C080` | deleted | 6 | 3 | `0x00` | `08` / `09` |
| 5 | `0x0801C0A0` | **valid** | 4 | 27 | `0xFF` | `50` / `50` |
| 6 | `0x0801C0C0` | **valid** | 3 | 6 | `0xFF` | `AD` / `AD` |
| 7 | `0x0801C0E0` | deleted | 6 | 3 | `0x00` | `0A` / `0B` |

Slot 0 is a torn write: four bytes programmed (`04 00 93 61`) and the rest `0xFF`. It is the id-4 version
record, re-written later at slot 5 as `00 93 61 87 eb 30 e9 "1.15.20251111181243"` — the bootloader's own
build stamp. Twelve more slots at `0x0801C100..0x0801C1FF` follow the same pattern (deleted duplicates,
then a valid id-2 at slot 9).

### 5.1 The boot-state record, and the read gap that hides it

**FACT**, scanning the whole page in `dump2.bin`:

| slot | address | verdict | id | len | data (first 12) |
| --- | --- | --- | --- | --- | --- |
| 14 | `0x0801C1C0` | deleted | 1 | 12 | `01 00 01 00 …` |
| 16 | `0x0801C200` | deleted | 1 | 12 | `00 00 02 00 …` |
| **18** | **`0x0801C240`** | **valid** | **1** | **12** | **`01 00 02 00 …`** |
| 19 | `0x0801C260` | valid | 6 | 3 | `01 00 00` |
| 0..19 | — | 44 blank, 15 deleted-or-torn | | | |

Counts over all 64 slots: **5 valid, 44 blank, 15 deleted or torn.** The page has never been compacted —
slot 20 onward is blank — so slot order is write order, and the history of the boot state reads
`1 → 0 → 1`, with the counter going `1 → 2 → 2`. The `state = 0` write is the bootloader's own
`sub_8002BAC`; the two `state = 1` writes preserve the counter, which only the application's copy of the
library does (it memcpys the record then sets `data[0]`).

This matters for the record and it is worth writing down: **`0x0801C240` is inside
`0x0801C200..0x0801C27F`, the range dump 1 returned as all `0xFF`.** The one record that decides whether
the device boots is the one record the first read could not see. Any future instrument that reads the
store must be validated against dump 2 at exactly this address before its output is trusted; "the store
is blank" and "the read failed" are otherwise indistinguishable, and they produce opposite conclusions.

---

## 6. Can a valid record be built offline? Yes, and the construction is exact

**FACT.** `{id = 1, data, len = 12, marker = 0xFF, sum8 over the 31 preceding bytes}`. `.scratch/fw/rec.ts`
builds it and reproduces the live stock record byte-for-byte.

```
state = 1, counter 0   :  01 01 00 00 00 00 00 00 00 00 00 00 00 00 00 00
                          00 00 00 00 00 00 00 00 00 00 00 00 00 0c ff 0d
state = 1, counter 2   :  01 01 00 02 00 00 00 00 00 00 00 00 00 00 00 00
                          00 00 00 00 00 00 00 00 00 00 00 00 00 0c ff 0f
state = 0, counter 2   :  01 00 00 02 00 00 00 00 00 00 00 00 00 00 00 00
                          00 00 00 00 00 00 00 00 00 00 00 00 00 0c ff 0e
```

The minimal recovery record is the first one. It is 32 bytes, it fits one `cmd 3` chunk, and it needs a
**blank page** — `sub_80024A6` programs words, it cannot clear bits, so the page must be erased first.

`sum8` is a plain byte sum: `id + Σdata + len + 0xFF`, low byte. Nothing else. That means the format is
**not a security control** — a record can be forged by anyone who can reach the page — and it also means
a record cannot be corrupted into validity by accident: any single-bit change breaks the sum.

---

## 7. The recovery procedure

Stated as procedure, with the evidence grade per step. No step here has been executed on XHW-01.

### 7.1 Case A — store erased, application intact

**No action required.** The bootloader takes branch B with `state = 0`, calls `sub_8002710`, the
stack-pointer test passes, and the application runs. The device is a tablet, roughly instantly. `FACT`
from §3.

The application's own library then owns the page again: it reads id 1, uses it, and rewrites records as
its own logic dictates. Nothing needs to be restored by hand.

**This is the case that CL-17 was afraid of, and it is benign.**

### 7.2 Case B — store erased, application not intact

**Not recoverable through the bootloader.** `FACT` from §3.2 row 4 plus §3.1: the jump test fails or
passes arbitrarily, `R5 = 0`, the command pump never runs, and there is no timeout that can rescue it
because the self-exit is gated on `state == 1`. Nothing is listening on `28BD:FFF1`.

The only remaining instrument is SWD on the AT32F415 pads — a `hardware-mod` operation, not authorized by
anything on file, and out of scope for this dossier.

The way to avoid ever being here is §7.3, and the way to *know* which case you are in is a single `cmd 4`
range CRC over `0x08003800..0x0800380F` against a known-good 16-byte vector page. If the bootloader
answers at all, the bootloader is running, and if it answers in DFU mode you are in row 1 or 2 and safe.

### 7.3 The safe update sequence

The vendor sequence (`cmd 2` → `cmd 3` → `cmd 5`) is unsafe as written because `cmd 2` removes the latch
for the whole program phase. The device-side fix needs no new capability: **`cmd 3` can write
`0x0801C000`**, because the program guard compares the offset from `0x08003800` against `0x1C800` and
`0x0801C000` is at `0x18800`. `FACT` from §4.

```
1. transition                       app writes state = 1, reboots
2. cmd 1                            confirm the bootloader is in DFU and talking
3. cmd 4 over 0x08003800..0x0800380F   --- optional pre-flight: capture the current vector page
4. cmd 2                            erase 111 pages; the latch is now gone
5. cmd 3, offset 0x0000..0x1C7FF    program the application
6. cmd 3, address 0x0801C000        program the 32-byte state-1 record from section 6
                                       ^^^ this is the step the vendor tool does not perform
7. cmd 4 over 0x08003800..0x0801FFFF   verify, in chunks small enough to keep the 16-bit length honest
8. cmd 5                            persist state 0, USB deinit, jump
```

Step 6 restores the latch *before* the first power cycle after the erase, so a power cut at any point
from step 4 onward lands in row 1 or 2 of §3.2 and the device is serviceable again on the next plug-in.
Without step 6 there is a multi-minute window in which a power cut hands control to a half-written
application.

Two honest caveats on §7.3:

- **The `cmd 3` wiring is `FACT`; the host-side framing is not.** The device side is verified: escape set
  `{0x01, 0x04, 0x10}` with `0x10` as prefix, an unescaped `0x04` terminating a frame, `payload[0]` =
  command, and CRC-16/XMODEM (`poly 0x1021`, `init 0`, non-reflected, `xorout 0`) computed over every
  byte that precedes the two trailing CRC bytes. The nibble table at `0x0800324A` was regenerated from
  those parameters and matches all sixteen entries. What is **NOT MEASURED** is whether the request frame carries a leading
  `u16` length: the *reply* buffer clearly does (`STRH R0,[R5]` = 3 at `0x08002D0C`, and `sub_80031A0`
  CRCs `len` bytes starting at `+2` then stuffs `{u16 len, payload, u16 crc}` behind HID report ID 1), but
  the parser at `0x08002C2A` maintains that field itself and appends incoming bytes at `+2`, so on the
  request side it behaves as bookkeeping rather than as a header. A host implementation must be validated
  against `artifacts/captures/deco-mw-dump-2026-12-06T04-38-26-906Z.json` before it is trusted with a
  write.
- **There is no end-to-end check.** `cmd 4` takes a `u16 len`, so a whole-region CRC of `0x20000`
  truncates to `0x0000` — the W6 finding, still true. Verification has to be chunked, and the tool's own
  local CRC constant has never been reproduced. A write is therefore verified only as well as the host
  chooses to verify it.

### 7.4 Why `exit-dfu` is not the recovery path

`FACT`, from `XA-6b675b80e361` and `XA-e9f12ebab458`: `xppen-tools.exe exit-dfu` refuses with
`[ERROR] Bootloader runtime identity is invalid`, **before any frame reaches the device**. The refusal is
a host-side pre-flight identity check, not an error code from `cmd 5`. `cmd 5` itself is a 40-byte
function, it is present, and it is the same code the self-exit calls.

So the archive's "`exit-dfu` has never succeeded" is a statement about the tool, not about the
bootloader. It does not make `cmd 5` unavailable; it makes it unavailable **through that CLI**. And it
does not matter for §7.3, because step 6 gives the device a latch that ends the session on its own after
4 325 375 ticks even if nothing ever sends `cmd 5`.

### 7.5 A replug does not enter DFU — and that is the point

The `0xC8` indexed-string request is handled by the **application**, not the bootloader; the bootloader
has no such request handler and no HID string interface beyond its own descriptors. So "re-plug to get
back into DFU" is only true when the application is running, and the application is exactly what is
missing in case B. `XD-05`'s recovery line — "a physical unplug/replug … this is the actual recovery" —
is correct for a healthy unit and **wrong for the CL-17 window**, because the replug lands in the
bootloader and the bootloader then has to decide, and its decision is `state`.

---

## 8. The honest risk statement

An erased boot-state store does **not** brick the device. It removes a latch. With the application
intact the unit boots normally and the store is rebuilt by the application without intervention.

What is unrecoverable through the bootloader is **a blank store plus a non-bootable application**, and
the vendor's own erase command manufactures that state deliberately: `cmd 2` writes `state = 3`, then
erases 111 pages in ascending order, and page 98 is the latch. From that moment until `cmd 5` lands —
the entire program phase, minutes at ~250 B/s — the next power-on is decided by whatever is at
`0x08003800`.

For any deployment proposal this means three things, in order of weight:

1. **The recovery story cannot rest on `exit-dfu` or on a replug.** Neither is available in the window
   that matters. A recovery story that names them is describing a different failure than the one that
   will happen.
2. **Any write path that uses `cmd 2` must be paired with a `cmd 3` write of a `state = 1` record at
   `0x0801C000` before the first power cycle**, or it accepts a multi-minute window of unrecoverable
   exposure on a unit whose firmware image has never been proven restorable.
3. **A unit that has been through an interrupted `cmd 2`/`cmd 3` must not be power-cycled to "see if it
   comes back."** If it comes back it boots a half-written application; if it does not, it parks in a
   loop with no command service. In both cases the next useful instrument is SWD, not a USB cable.

None of that is a reason not to build. It is a statement about which step of the flash sequence is
load-bearing, and it is now a named step with named bytes rather than an open contradiction.

---

## 9. What changes in the record

- **CL-17** moves from "open, and it changes the risk picture" to **resolved**. The store is a boot
  latch. The erase destroys it. The consequence is "boot the application", not "stay in DFU" and not
  "brick". The residual hazard is the program-phase window.
- `XPD-RES-2026-12-06-hwcampaign-w6-bootloader` §3e should be read with one correction: the bootloader
  does **not** "jump to the application when the record is absent because the stack pointer looks
  plausible" as a special case — it takes the ordinary `state = 0` path, which is the same path the
  device takes on every normal power-up.
- The stock record at `0x0801C240` is `state = 1`, which is a **transition request**, not the steady
  state. Both dumps were taken through the bootloader, i.e. inside the window the application had just
  opened. A future read of the store taken from the runtime will most likely show `state = 0`.
- `XA-599b6d487c13` and `XA-e9f12ebab458`'s "the device self-exits after ~8–10 minutes" now has a
  mechanism: `tick > 0x41FFFF` at `0x08002AA6`, gated on `state == 1`, at ~8.3 kHz.

---

## What this does not grant

Nothing. This dossier is evidence, not authority.

- It grants **no device access** — no read, no write, no DFU entry, no CRC oracle against XHW-01. Every
  step of §7.3 needs an active decision granting `device-write` and a fresh cycle.
- It grants **no licence to write `0x0801C000`**. The write is *reachable* through `cmd 3` and the bytes
  are known; reachable is not authorized, and the `device-write` class in `specs/INDEX.md` covers it.
- It grants **no host implementation**. The frame layout of §7.3 is device-side only; the request header
  question is marked NOT MEASURED and must be settled against the capture before any write path is used.
- It grants **no verified recovery image.** `XA-e9f12ebab458` failed its own verification, and §7.3
  verifies a write no better than the host chooses to. A restore has still never been demonstrated.
- It grants **no read-out-protection determination** and no claim that `0x0801C000` can be written on any
  unit other than the one whose image was read.
- It grants **no hardware finding.** PA15's pull-up is a firmware configuration, not a measurement of the
  board; the inference that it reads 1 rests on one device session and one capture.
- It grants **no change to `specs/NOW.md`, `specs/INDEX.md` or any lifecycle field.** Recording CL-17's
  resolution in the contradiction ledger is a Coordinator action, not this dossier's.
