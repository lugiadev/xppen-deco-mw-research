---
id: XPD-RES-2026-12-08-rc-recovery-gate
kind: research
title: "Release-candidate recovery gate: the bootloader verifies nothing, restores nothing, and the latch that keeps it reachable is destroyed before the first byte of an update lands — recovery is not established offline"
scope: [firmware, bootloader, flash, recovery, device-write, release]
lifecycle: active
reviewed: 2026-12-08
date: 2026-12-08
baseline: XA-f6e8eb565043
evidence:
  - "static: .scratch/fw/work/dump2.bin — sha256 f6e8eb5650433c5fb9589d985b1989c0181dbd65c37b0250d865e3aaaaf4c850, 131072 B, file offset = address − 0x08000000"
  - "static: .scratch/fw/work/lf.txt — IDA 9.1 full-image listing; every address below re-decoded from dump2.bin halfwords"
  - "static: .scratch/fw/work/bl-data.bin +0x1A8 — the USB init function pointer 0x080015E9, the only route to NVIC IRQ 67"
  - "auto: bun run scripts/build/build.ts counters — seven checks, verification ok"
  - "auto: bun run scripts/acq/verifyStock.ts — archive intact, 0 findings; 128 differences, all 0xFF in dump 1, all inside 0x01C000..0x01C27F"
  - "static: artifacts/manifests/XA-db6ccaeaae05-xppen-tools-windows.md + .scratch/tool/xppen-tools.exe — sha256 dd00dca6…fac7, import table holds no network library"
  - "device: artifacts/manifests/XA-5a427546edab-deco-mw-dfu-roundtrip.md — the `dfu` command did not move the device"
  - "device: specs/results/2026-12-06-ic904-bootloader-identification/README.md — the working transition is GET_DESCRIPTOR(STRING,0xC8) on MI_00"
  - "static: specs/results/2026-12-08-cl17-recovery/README.md — boot-latch semantics; §3.2 row 4 corrected here"
---

Grades: **FACT** (read from the bytes at a cited address, or produced by a command in this repo and
quoted), **INFERENCE** (a reading a second decoding could overturn), **NOT MEASURED**. No device was
contacted while producing this. `artifacts/` was read only. Nothing has ever been written to XHW-01.

---

## 0. The answer in one screen

**RECOVERY NOT ESTABLISHED.** A reliable recovery mechanism does not exist offline, and the three
candidates the owner already excluded are not the only ones that fail.

| Question | Answer | § |
| --- | --- | --- |
| Does `cmd 3` verify a written word? | **No.** No read-back, no CRC, no compare. The reply is written unconditionally, and two separate silent-skip paths report the same success. | 1 |
| Does `cmd 2` verify an erase? | **No.** Returns 0 unconditionally; the reply is `{2, 1}` regardless. | 1.4 |
| What happens when the application is invalid? | Two branches, and they are not the same outcome. The stack-pointer test failing **parks** the bootloader and it stays serviceable; the test passing **hands control away permanently**. | 2 |
| Can the device be talked to after a bad write? | Only if the stack-pointer test **fails**. If it passes — which is the normal case once `cmd 3` has written the vector page — nothing enumerates and nothing answers. | 3 |
| Does DFU entry depend on the application? | **Yes.** The only reachable DFU entry on this unit is a persisted boot-state record that the *application* writes before resetting. | 3.4 |
| Does the vendor tool have an offline restore path for this device? | No network dependency at all, and no usable write path either: its write commands are labelled for PID `FFF3`, and its `dfu` cannot even reach this bootloader. | 4 |
| Is anything about this established offline? | The *design* of a safe sequence whose every window is bounded. Not one step of it has been executed. | 8 |

The single missing prerequisite is named in §6: three writes into a blank slot and one power-cycle,
on one device, once.

---

## 1. What the bootloader's program command actually verifies: nothing

### 1.1 The handler, address by address

`cmd 3` enters at **`0x08002D36`**. The frame is `{u16 len, u8 cmd, …chunks…}` already CRC-checked
by `sub_80025AC` before dispatch, and each chunk is
`{u8 chunk_len, u16 segment(BE), u8 type, u8 data[chunk_len], u8 sum8}`. `FACT`.

Per-chunk sum, at `0x08002D6A..0x08002D7E`:

```
08002d6a  CBZ  R5, loc_8002D76
08002d6c  LDRB.W R4, [R6], #1
08002d70  SUBS R5, #1
08002d72  ADD  R3, R4
08002d74  B    loc_8002D6A
08002d76  SUB.W R9, R9, R8
08002d7a  LSLS R3, R3, #0x18        ; test the low byte of the sum
08002d7c  MOV  R6, R2
08002d7e  BNE  loc_8002D46          ; sum != 0  ->  SKIP this chunk, next one
```

**A chunk whose sum is wrong is skipped and the handler continues.** No error, no status, no abort.
`FACT`.

The program path for `type = 0`, `0x08002D92..0x08002DF0`:

```
08002d92  LDRH.W R4, [R11,#1]              ; segment
08002d96  LDRD.W R2, R3, [R7,#0x10]        ; running address bases
08002d9a  LSLS R4, R4, #0x10
08002d9c  REV  R4, R4
08002d9e  ADD  R3, R4
08002da0  ADDS R5, R3, R2                  ; target address
08002da2  STR  R5, [R7,#0xC]
08002da4  LSLS R2, R0, #0x18               ; chunk_len
08002da6  BEQ  loc_8002D46                 ; nothing to write
08002da8  ADDS R2, R5, R6                  ; R6 = 0xF7FFC800 = -0x08003800
08002daa  CMP.W R2, #0x1C800
08002dae  BHI  loc_8002DC6                 ; out of range -> advance, DO NOT WRITE
08002db0  ...
08002dca  LDR  R1, [R1]                    ; one word of data
08002dce  MOV  R0, R5
08002dd0  BL   sub_80024A6                 ; <-- program one word
08002dd4  LDRB R2, [R7,#(byte_20000280-0x2000027C)]   ; R0 already overwritten
08002dd6  LDRD.W R1, R5, [R7,#8]
08002dda  ADDS R1, #4
08002ddc  ADDS R5, #4
08002dde  UXTB R0, R2                      ; <-- R0 = chunk_len, return value gone
08002de0  CMP  R0, #3
08002de2  MOV.W R0, #0
08002de6  STRD.W R1, R5, [R7,#8]
08002dea  IT HI
08002dec  SUBHI R0, R2, #4
08002dee  STRB R0, [R7,#(byte_20000280-0x2000027C)]
08002df0  B    loc_8002DA4
```

**`R0` from the program helper is destroyed two instructions later at `0x08002DDE` and never
tested.** `FACT`.

The reply, at `0x08002E3A`:

```
08002e3a  LDR  R1, =word_200011BA
08002e3c  MOVS R0, #3
08002e3e  STRB R0, [R1,#3]        ; status = 1
08002e40  MOVS R0, #1
08002e42  STRH R0, [R1]           ; len = 3
08002e44  ...                      ; falls into the common send
```

`{len = 3, cmd = 3, status = 1}` is written on **three** different ways out of the handler: falling
out of the chunk loop (`0x08002CE8` → `0x08002CEC` → `0x08002E5E` is the *only* early exit, and it
needs an empty ring), the `remaining < 5` guard at `0x08002D46`/`0x08002D4A` (`BCC 0x08002E3A`), and
the end of the chunk loop. There is no path that reports anything but 1. `FACT`.

One qualification, because it makes the protocol worse rather than better: the reply is *built*
unconditionally but *sent* conditionally. `sub_80031A0` returns a flag and `0x08002E50`
`CBZ R0, locret_8002E5E` drops the frame when it is zero. A host that receives nothing therefore
cannot distinguish "the bootloader is busy", "the frame was dropped", and "the write failed" — all
three look like silence. `FACT`.

### 1.2 The layer underneath also reports nothing

`sub_80024A6(addr, value)` at `0x080024A6`:

```
080024a6  PUSH {R4,R5,R7,LR}
080024a8  MOV  R4, R1                 ; R4 = value
080024aa  MOV  R5, R0                 ; R5 = addr
080024ac  BL   sub_8000638            ; FPEC unlock
080024b0  MOV  R0, R5
080024b2  MOV  R1, R4
080024b4  BL   sub_80005F0            ; program word
080024b8  BL   sub_8000ACE            ; relock, and: R4 = (R0 == 0)
080024bc  MOV  R0, R4                 ; return that boolean
080024be  POP  {R4,R5,R7,PC}
```

`sub_8000ACE` is `CLZ.W R0,R0` / `LSRS R4,R0,#5` at `0x08000ACE..0x08000AD2`: it **overwrites `R4`
with `(status == 0)`**, and `sub_80005F0` never returns 0 (its domain is 1..5, see the table below).
So the wrapper returns a constant **0** and the caller discards it anyway.

**The only channel that carries the flash controller's verdict is the one register the handler
reloads over.** `FACT`.

`sub_80005F0` at `0x080005F0` has a pre-write gate and a post-write poll:

```
080005f0  PUSH {R4-R6,LR}
080005f2  MOV  R5, R0
080005f4  LDR  R0, =ERRFR_16          ; 0xF8003B01
080005f6  BL   sub_8000B98            ; (addr + 0xF8003B01) >> 11  vs 8
080005fa  BHI  loc_8000602
080005fc  BL   sub_8000B3A            ; wait-clean, budget 0xF000
08000600  B    loc_800060C
08000602  LDR  R0, =0x807FFFF
08000604  CMP  R5, R0
08000606  BHI  loc_8000628            ; above 0x0807FFFF -> return 4
08000608  BL   sub_8000B90            ; wait-clean, budget 0xF000
0800060c  CMP  R0, #4
0800060e  BNE  locret_800062A         ; controller not clean -> RETURN, NO STORE
08000610  LDR  R6, =0x40022010        ; FLASH_CR
08000612  LDR  R0, [R6]
08000614  ORR.W R0, R0, #1            ; PG
08000618  STR  R0, [R6]
0800061a  MOV.W R0, #0xF000
0800061e  STR  R4, [R5]               ; the actual store
08000620  BL   sub_800066E            ; poll while BITS=="busy", budget 0xF000
08000624  B.W  loc_8000B76            ; clear PG, return — STATUS NEVER READ
```

and `sub_8000580` at `0x08000580` defines what the poll could have said:

| return | meaning |
| --- | --- |
| 1 | `FLASH_SR` bit 0 — busy |
| 2 | `FLASH_SR` bit 2 — programming error |
| 3 | `FLASH_SR` bit 4 — write-protect error |
| 4 | clean |
| 5 | poll budget exhausted (`0x08000650` / `0x08000666..0x08000668`) |

`sub_800066E` loops while the status is 1 and decrements a budget; on exhaustion it returns and the
caller relocks anyway. **`loc_8000B76` at `0x08000B76` clears `PG` and returns without testing what
the poll found.** A `PGERR` (2), a `WRPRTERR` (3) or an exhausted poll (5) after the store is never
observed by anything above `sub_80005F0`. `FACT`.

So there are **two** silent no-op paths — the pre-write clean gate, and the out-of-range advance —
and they are indistinguishable from a successful write at the protocol level.

### 1.3 What this does to the meaning of "successful flash"

`status = 1` from `cmd 3` means: *the frame's CRC was right, the chunk's `sum8` was right, and the
chunk's declared range was inside `0x08003800..0x0801FFFF`.* It does **not** mean a byte landed in
flash. Byte-level certainty can only come from a separate read-back:

- `cmd 4` is the only read instrument, it returns a 16-bit CRC over a 16-bit length
  (`0x08002E1E` `LDRH.W R1,[R11,#7]`), and the zero-length fast path at `0x080025B2` turns a `0x20000`
  request into `0x0000`. Verification must be chunked.
- There is no `read` command. Any restore is verified only as well as the host chooses to verify it,
  and the host has never verified anything.

### 1.4 The erase command, for comparison

`cmd 2` at `0x08002D16`:

```
08002d16  LDR  R1, =dword_20000270      ; the 12-byte state block in RAM
08002d18  MOVS R0, #3
08002d1a  MOVS R2, #0xC
08002d1c  MOVS R4, #1
08002d1e  STRB R0, [R1]                 ; data[0] = 3     <-- latch FIRST
08002d20  MOVS R0, #1
08002d22  BL   sub_800292C              ; persist state = 3
08002d26  LDR  R0, =dword_8003800
08002d28  MOVS R1, #0x6F                ; 111 pages
08002d2a  BL   sub_80023F8              ; erase, ascending, 1 KiB at a time
08002d2e  MOVS R0, #2
08002d30  STRH R4, [R5]                 ; len = 1 ... status = 1
```

`sub_80023F8` ends at `0x0800241E..0x08002424` with `BL sub_80005A8` (clear `MER`) and
`MOVS R0,#0` — **it returns 0 unconditionally** whatever the pages did. `FACT`.

The ordering matters for §8: the latch is set to 3 *before* the sweep, and the sweep reaches the
latch at page 98. That ordering is the only thing that makes a mid-erase power cut survivable.

---

## 2. What the bootloader does when the application is invalid

### 2.1 The gate

`sub_8002710` at `0x08002710`:

```
08002710  LDR  R0, =dword_8003800
08002712  LDR  R2, =0x2FFE0000
08002714  LDR  R1, [R0]
08002716  ANDS R1, R2
08002718  CMP.W R1, #0x20000000
0800271c  IT NE
0800271e  BXNE LR                    ; implausible -> RETURN
08002720  LDR  R1, [R0,#4]           ; reset vector
08002722  LDR  R2, =dword_2000025C
08002724  STRD.W R1, R1, [R2,#0xC]
08002728  LDR  R1, [R0]
0800272a  MSR.W PSP, R1
0800272e  MOVS R1, #0
08002730  MSR.W CONTROL, R1
08002734  ISB.W SY
08002738  LDR  R0, [R0]
0800273a  MSR.W MSP, R0
0800273e  LDR  R0, [R2,#0xC]
08002740  BX   R0                   ; never returns
```

No checksum, no signature, no length, no version, no reset-vector plausibility. One `ANDS`/`CMP`
against a mask, and then `BX` into whatever word sits at `0x08003804`. `FACT`.

### 2.2 The two outcomes, and why they are not the same

`main` is `0x080029C4`. The decision at `0x080029DC..0x08002A42`:

```
080029cc  MOVS R0, #1
080029ce  BL   sub_800290C            ; find parameter id 1
080029d2  MOV  R1, R0
080029dc  CBZ  R1, loc_8002A02        ; absent -> zero the 12-byte block, state = 0
080029ea  LDRB R0, [R4,#0x14]         ; state
080029ec  CMP  R0, #1
080029ee  IT   NE
080029f0  CMPNE R0, #3
080029f2  BNE  loc_8002A0E            ; ---- B
080029f4  MOV  R0, R9                 ; GPIOA
080029f6  MOVS R1, #0xF               ; PA15
080029f8  BL   sub_80024C0
080029fc  CBNZ R0, loc_8002A44        ; PA15 != 0 -> R5 = 1  (DFU)
080029fe  MOVS R5, #0
08002a00  B    loc_8002A46
...
loc_8002A0E:                          ; ---- B: state is 0, 2, or anything else
08002a0e  CMP  R0, #2
08002a10  BNE  loc_8002A2A
08002a12  ... sub_8002378(dst=0x08003800, …)   ; dead: RAM target, no-op (§5 of W6)
loc_8002A2A:
08002a2a  MOV  R0, R9
08002a2c  MOVS R1, #0xF
08002a2e  BL   sub_80024C0            ; PA15 again
08002a32  CBZ  R0, loc_8002A44        ; PA15 == 0 -> R5 = 1  (DFU)
08002a34  LDR  R0, =dword_2000025C
08002a36  LDRH R1, [R0,#0x16]         ; boot counter
08002a38  ADDS R1, #1
08002a3a  STRH R1, [R0,#0x16]
08002a3c  BL   sub_8002710            ; try the jump
08002a40  MOVS R5, #0                 ; reached only if the gate returned
08002a42  B    loc_8002A4E
08002a44  MOVS R5, #1                 ; DFU
```

So, with the store blank (`state = 0`) and `PA15 = 1` — the two facts that hold on XHW-01 — the
branch taken is `0x08002A2E..0x08002A3C`, i.e. **`sub_8002710` is called and its return is the whole
difference between two very different devices**:

| word at `0x08003800` | gate | control | USB | command pump | recoverable |
| --- | --- | --- | --- | --- | --- |
| masked ≠ `0x20000000` (erased, `0xFFFFFFFF`) | returns | stays in the bootloader | initialised | **runs** (§3.1) | yes, `cmd 3` over USB |
| masked = `0x20000000` | jumps | gone — `sub_8002710` never returns | bootloader's stack torn down, PSP/MSP replaced | **no** | only if the application runs |

`FACT` for the register flow; the second row's consequences are `INFERENCE` and are what §3 and §5
are about.

### 2.3 Is there a timeout

There is one tick counter and one self-exit, and both are gated on `state == 1`:

```
08002aa6  LDR  R0, [R7]               ; tick
08002aa8  MOV  R1, R10                ; 0x41FFFF
08002aaa  CMP  R0, R10
08002aac  BLS  loc_8002AD4            ; not yet
08002aae  MOV  R0, R10
08002ab0  STR.W R10, [R7]             ; clamp
08002ab4  LDRB R0, [R7,#0x14]         ; state
08002ab6  CMP  R0, #1
08002ab8  BNE  loc_80002AD0           ; not 1 -> do nothing useful
08002aba  ...                         ; SP test, then sub_8002BAC
08002ad0  MOVS R0, #0
08002ad2  STR  R0, [R7]               ; tick = 0 — and around it goes
```

In the parked state the timeout **fires and resets the counter**. It is not a rescue, it is a
heartbeat. There is no watchdog behind it: the IWDG/WWDG block at `0x40003000`/`0x40002C00` appears
nowhere in the bootloader image, and `HardFault_handler` at `0x08000A2C` is `B .` — a two-byte trap.
`FACT`. A hang is therefore permanent until a power cycle, and a power cycle repeats the same
decision.

---

## 3. Is the device enumerable in DFU after a bad application write

Three separate questions hide in that one, and they have different answers.

### 3.1 Does the bootloader still serve after deciding not to enter DFU — corrected

`XPD-RES-2026-12-08-cl17-recovery` §3.2 row 4 states that with a blank store and an implausible
application the device has "no command pump, no timeout, no jump", and that nothing is listening on
`28BD:FFF1`. **That is wrong about the pump, and the error is material.**

`R5` is not fixed at the decision. It is re-derived on every pass of the loop, at
`0x08002AD8..0x08002AF0`, and all three exits from that block go back to the loop head `0x08002A66`:

```
08002ad4  BL   sub_8003220            ; sets byte_20001C1A = 1
08002ad8  MOVS R5, #0
08002ada  CMP  R6, #0
08002adc  BEQ  loc_80002A66           ; R5 = 0 on this edge
08002ade  MOVS R5, #1
08002ae0  BL   sub_8002704            ; returns byte_20001C1A
08002ae4  CMP  R0, #0
08002ae6  BNE  loc_80002A66           ; R5 = 1 on this edge
08002ae8  MOV  R0, R10
08002aea  STR.W R10, [R7]
08002aee  MOVS R5, #0
08002af0  B    loc_80002A66
```

decoded from the halfwords themselves (the listing and the bytes agree):

| address | bytes | halfword | branch target |
| --- | --- | --- | --- |
| `0x08002AD4` | `00f0 a4fb` | BL | `0x08003220` |
| `0x08002AD8` | `0025` | `MOVS R5,#0` | — |
| `0x08002ADA` | `002e` | `CMP R6,#0` | — |
| `0x08002ADC` | `c3d0` | `BEQ` −122 | **`0x08002A66`** |
| `0x08002ADE` | `0125` | `MOVS R5,#1` | — |
| `0x08002AE0` | `fff7 10fe` | BL | `0x08002704` |
| `0x08002AE4` | `0028` | `CMP R0,#0` | — |
| `0x08002AE6` | `bed1` | `BNE` −132 | **`0x08002A66`** |
| `0x08002AEE` | `0025` | `MOVS R5,#0` | — |
| `0x08002AF0` | `b9e7` | `B` −142 | **`0x08002A66`** |

`sub_8002704` (`0x08002704`) is `LDRB R0,[0x20001C1A]; BX LR`. That byte is set to 1 by
`sub_8002B98(1)` at `0x08002A50` before the loop, and re-set every pass by `sub_8003220` at
`0x08002AD4`, so `CMP R0,#0` / `BNE` always takes the branch that leaves `R5 = 1`. `R6` is set to 1
at `0x08002A92` on the pump path and would be 0 only if `sub_8002704` had returned 0, which cannot
happen. `FACT`.

**Consequence, and it is the load-bearing correction in this dossier:** from the second loop pass
onward `R5 = 1`, `0x08002A7C` `LSLS R0,R5,#0x1F` / `0x08002A7E` `BEQ` does not divert, `0x08002A80`
`BL sub_8002BF0` runs, and **the framed command pump is serviced in exactly the state cl17 called
inert.**

What that state is *not* is a DFU latch: `state = 0`, so `cmd 5` behaves as a boot attempt, the
self-exit never arms, and nothing persists.

### 3.2 Is USB up in that state — yes, and by a route worth naming

`main` reaches `0x08002A4E` from every path and runs two calls before the loop:

```
08002a4e  MOVS R0, #1
08002a50  BL   sub_8002B98            ; byte_20001C1A = 1
08002a54  BL   sub_80030CC            ; full USB device init
```

`sub_80030CC` (`0x080030CC`) is the whole stack: guard byte at `0x200002D5`, the PLL select from the
system-frequency word at `0x20000114`, `0x1000` → `RCC_AHBENR` (USB clock), then `sub_800190A` with
the descriptor tables. At `0x08003124` it loads `unk_200001A8` and at `0x08003130` calls
`sub_800190A`; that function stores the pointer at `[R7+0x5E8]` (`0x08001924`) and then does
`LDR R0,[R7,#0x5E8]` / `LDR R0,[R0]` / `BX R0` (`0x0800192E..0x08001938`) — a **function pointer
call**.

The target is at `bl-data.bin + 0x1A8` = RAM `0x200001A8`, and the value there is **`0x080015E9`**,
i.e. `sub_80015E8|1`. That function is the USB GPIO/clock bring-up and it enables two interrupts:

```
08001638  LDR  R0, =0x1000043
0800163a  STR  R0, [SP,#var_24]       ; {irq=0x43=67, pri=0, sub=0, enable=1}
08001640  BL   sub_8000A60            ; NVIC enable
08001644  LDR  R0, =0x1000006
08001646  STR  R0, [SP,#var_24]       ; {irq=6, …}
0800164a  BL   sub_8000A60
```

`sub_8000A60` (`0x08000A60`) writes `1 << (irq & 0x1F)` to `NVIC_ISER_0 + 4*((irq>>5)&7)`, and the
`0xE000E100` literal at `0x08000AAC` is the only NVIC base in the bootloader. **IRQ 67 — USBFS — is
enabled as part of USB init, which is unconditional.** `FACT`.

`sub_80015E8` has no direct caller in the listing and no pointer to it anywhere in `dump2.bin`;
the pointer lives only in the compressed `.data` image, which is why a literal scan of flash finds
nothing. That is the whole reason the earlier reading of this path went wrong.

So the parked bootloader enumerates as `28BD:FFF1`, `FF00:0001`, In=64/Out=64, and answers `cmd 1`
and `cmd 4` — the descriptors and the pump are the same ones the DFU session used.

### 3.3 The one case where nothing enumerates

If the word at `0x08003800` masks to `0x20000000`, `sub_8002710` runs `BX R0` and **never returns**.
The bootloader's command pump never runs again, on this boot or any future one, because the next
power-up re-runs the same decision from the same persisted state. `FACT` for the control flow;
`INFERENCE` for what the half-written application then does, which is between "hangs" and "runs
garbage". A `BX` to an erased reset vector (`0xFFFFFFFF`) is a fault with `HardFault_handler = B .`,
i.e. a permanent hang with the USB core already torn down.

`cmd 3` writes the vector page **first** — offset `0x0000` is the first chunk the vendor tool sends
and the first chunk a hand-rolled writer would send — so the dangerous precondition is created by the
write itself, within the first report of a multi-minute operation.

### 3.4 So: does DFU entry depend on the application

Yes, twice over.

1. **As a mode.** The DFU branch (`state ∈ {1,3}`, `PA15 = 1`) is the only state in which the
   self-exit arms and in which `cmd 5` is the documented way out. `state` is a 32-byte record, and
   the only writer of `state = 1` on a healthy unit is **the application**, acting on
   `GET_DESCRIPTOR(STRING, 0xC8)` on `MI_00` before it resets
   (`XPD-RES-2026-12-06-ic904-bootloader`). A device whose application cannot serve that request
   cannot be moved into DFU by the host.
2. **As a hardware state.** The only application-independent way into DFU is `PA15 == 0` at boot
   (`0x08002A32` `CBZ`). On this unit PA15 is configured as an input with the pull-up (`mode 0x48`
   → `BSRR`, `0x080006E4`) and reads 1. Driving it low means reaching the pin — a `hardware-mod`,
   not a USB operation, and never tested.

---

## 4. The vendor tool's restore path, and what it actually depends on

| Question | Answer | Evidence |
| --- | --- | --- |
| Does it call a server, check a licence, or need an account? | **No.** The import table is `HID.DLL`, `KERNEL32.dll`, `MSVCP140.dll`, `SETUPAPI.dll`, `VCRUNTIME140*.dll` and the CRT. No `winhttp`, `wininet`, `ws2_32`, `urlmon`, `dnsapi`. No `http` string anywhere in 386 560 bytes. | `static:` `.scratch/tool/xppen-tools.exe`, sha256 `dd00dca6…fac7` |
| Does it need a serial lookup? | It *reads* one (`HidD_GetSerialNumberString`, the MCU UID at `0x1FFFF7E8` rendered as 24 hex chars), but only for display and identity; there is no remote side to look it up against. | `static:` W6 §2.3; tool imports |
| Does it need a vendored firmware package? | Only for `update`. Our restore does not use `update`: the stock image is on this disk, hash-pinned, and `verifyStock` reports 0 findings. | `auto:` `bun run scripts/acq/verifyStock.ts` |
| Can it write this bootloader? | **Unestablished, and probably not.** Its own help text assigns `erase`/`program`/`update` to PID `FFF3`; `--bootloader-only` is labelled 901/903, not 902; our bootloader reports IC **902** at PID `FFF1`. | `static:` `XA-db6ccaeaae05`, offsets `0x47d50`, `0x454e0`, `0x46eb8` |
| Can it even enter this bootloader? | **No.** `xppen-tools dfu --runtime-pid 0936` left `28BD:0936` on the bus (`runtimeDisappeared: false`, `devices: []`). The transition only fires on `MI_00`; the tool drives `MI_02`. | `device:` `XA-5a427546edab`; `XPD-RES-2026-12-06-ic904-bootloader` |
| Does it verify a write? | It computes a local `CRC16/XMODEM` and compares it to a device range CRC (`0x1400251a8`). The device's range CRC is broken only for `len > 0xFFFF`, so a chunked comparison would work — but the tool's own local constant has never been reproduced from the file (`0x86FF` and `0x50E5` for the same 131 072 bytes). | `static:` `XA-db6ccaeaae05`; W6 §3d |

**There is no documented vendor restore path for this unit.** `exit-dfu` refuses before a frame leaves
the host (`[ERROR] Bootloader runtime identity is invalid` — a host-side pre-flight identity check,
not a device code), and the CLI has never once succeeded across three cycles. What actually returns
the device to runtime is the bootloader's own tick, gated on `state == 1`
(`tick > 0x41FFFF`, `0x08002AA6`, 4 325 375 ticks at ≈8.3 kHz ≈ 8m40s).

None of this is a network dependency. All of it is a **capability** dependency, and the capability is
missing.

---

## 5. The four failure modes

"Possible" below means *recovery through the bootloader's own USB channel*. Anything that reaches
the silicon with a probe is out of scope: SWD is a `hardware-mod`, ungranted, and the option bytes are
still unmeasured (`FLASH_OBR` appears nowhere in the bootloader — it cannot observe read-out
protection at all).

| # | Failure mode | Recovery | Why |
| --- | --- | --- | --- |
| 1 | **Unsuccessful update** — the write path errors, or power is lost mid-sequence | **unknown**, and window-dependent | The protocol cannot report it (§1). Whether it is recoverable depends entirely on which window the interruption lands in, and the window table is §8.2. Two of the four windows are bounded and recoverable **by design**; one is a one-way door; one is recoverable only because the erase orders its pages. |
| 2 | **Invalid application execution** — a complete image that hangs, faults, or never yields | **impossible through USB** | `sub_8002710` jumps whenever the SP masks right, and it jumps on *every* subsequent boot because the decision is re-derived from the same store. `HardFault_handler` is `B .` (`0x08000A2C`). No watchdog. A completed-but-broken app is a hang loop with no DFU. The only way back is the application serving `0xC8` — the thing it is failing to do. |
| 3 | **Lost runtime enumeration** — the app runs but never presents `28BD:0936` | **impossible through USB** | Same gate, same consequence: the host cannot ask for the transition because the interface that answers is gone, and the bootloader is not running. A pen that tracks but never enumerates is still a unit that cannot be re-flashed. |
| 4 | **Settings preservation** | **partially possible, lossy, and the loss is nameable** | `cmd 2` erases pages 0..110, which includes the parameter table (page 98) and the journal (page 99). Restoring from the stock image restores the *snapshot* taken on 2026-12-06, not the live values — `verifyStock` shows the two reads differ by 128 bytes, all inside `0x01C200..0x01C27F`, i.e. the device rewrites its own records during normal use. Anything the owner changed after 2026-12-06 is gone, and it is gone at the erase, before a single byte of new firmware is written. |

Modes 2 and 3 are the ones that decide the gate. They are not mitigated by power, by structural
verification of the image, or by an erased latch — an erased latch makes them *more* likely, because
without a latch the bootloader jumps on the first power-up instead of waiting.

`counters` does not touch the USB stack, the descriptor set, the panel protocol, or the vector table
(`bootloader-identical`, `settings-identical`, `vector-table`, `writable-region` all pass). That
reduces the *probability* of modes 2 and 3. It does not change the *severity*, which is total.

---

## 6. The exact missing prerequisite

Not a document. Not a signature. **Three writes and one power-cycle.**

### 6.1 What is actually absent

| Layer | State |
| --- | --- |
| Device-side `cmd 3` | Present, understood, and provably unable to report a failure (§1) |
| A safe ordering that bounds every window | Designed (§8.1) |
| A **host** implementation of the framed protocol | **Absent.** `scripts/acq/*` shells out to `xppen-tools.exe` for every operation. No escape state machine, no CRC-16/XMODEM frame builder, no chunk header — `grep` finds none, and `probeDfu.ts`/`dumpFirmware.ts`/`mapFirmware.ts` are explicit that they never program. |
| Any frame ever written to XHW-01 | **None.** Nothing has been flashed. |
| Evidence that a `state = 1` record produces DFU on a power cycle | **None.** Every DFU session on record was entered by the application's `0xC8`, with the latch at 1 already. |
| Evidence that a `cmd 3` write is byte-exact | **None.** No write has been read back because no write has happened. |

### 6.2 The prerequisite, stated as an experiment

**E1 — the latch write.** On XHW-01, in DFU (entered by `0xC8` on `MI_00`, already proven twice):

1. `cmd 4` over `0x0801C000..0x0801C3FF` — record the page's CRC as a before-state. Read-only.
2. Fix the target from the slot map in §6.3: the live `id = 1` record is the last valid one, blank
   slots run from 20 upward, and the journal is empty.
3. Perform the three writes of §6.4 — **in that order**, and not as a single `state = 1` write. §6.3
   explains why one write would prove nothing.
4. Confirm each reply is `{3, 1}` — and treat that as *no evidence of a write* (§1.3).
5. `cmd 4` over each written word-range and compare with the CRC computed offline. This is the only
   evidence that counts, and it is available **before** any power cycle and before any consequence.
6. **Power-cycle the tablet by hand.** This is the measurement.
7. Observe: does `28BD:FFF1` enumerate before `28BD:0936` does?
8. `cmd 5`, or a second replug, to return to runtime.

**Why this specific cut is the right one.** It writes 64 bytes into blank slots plus one word over
a marker byte. No erase anywhere; no valid record is destroyed except the one that has to be to make
the experiment mean anything; programming can only turn 1s into 0s, so a torn write yields a record
that fails the id/marker/sum8 tests and is ignored by `sub_80026D0`. The worst outcome of any single
step is "the store reads as absent → state 0 → the stock application boots normally". It is the only
write on this device whose failure mode is bounded before any evidence exists about the host
implementation.

**E2 — the dress rehearsal, and it is the one that actually gates the RC.** Once E1 has passed, a
full `cmd 2 → cmd 3(app, vector header last) → cmd 3(latch) → cmd 5` cycle writing the **stock image
back over stock**, under §8.1's ordering. That changes no byte of the application, and it is the only
operation that validates the erase path, the multi-minute program phase, the chunked `cmd 4`
verification, and the `cmd 5` handoff together. Its named loss is the live settings block (§5,
mode 4), and its residual exposure is §8.3.

Only after E2 does the RC's own flash become a bounded operation. Until then the RC is
**deployment-blocked**, and the precondition it is blocked on is not a document, a review, or a
second opinion — it is *a write to this device that has already been done once without consequence*.

### 6.3 The confound that would make a naive latch test meaningless

`sub_80026D0(1)` returns the **first** valid record with `id == 1`, scanning upward from `0x0801C000`
in 32-byte steps (cl17 §1.2). It does not return the newest. Writes append to the first free slot,
so the *newest* record is always the *highest* one, and the only reason a new value ever takes effect
is that `sub_800292C` deletes the old one first (`sub_80027E8` programs `0x00` over the marker at
`+0x1E`). `FACT`.

The consequence for E1, stated plainly: **writing `state = 1` into a blank slot while a valid
`state = 1` record already sits below it changes nothing and proves nothing**, because the scan finds
the old record first. The device would enter DFU for the wrong reason. Verified against the actual
page — `bun run .scratch/slots.ts` over `dump2.bin`:

| slot | address | verdict | id | len | marker | sum8 stored/computed |
| ---: | --- | --- | ---: | ---: | ---: | --- |
| 0 | `0x0801C000` | torn (4 bytes programmed) | 4 | 255 | `FF` | `FF`/`DD` |
| 1–4 | `0x0801C020…080` | deleted | 2,2,6,6 | | `00` | stored = computed − 1 |
| **5** | `0x0801C0A0` | **valid** | 4 | 27 | `FF` | `50`/`50` |
| **6** | `0x0801C0C0` | **valid** | 3 | 6 | `FF` | `AD`/`AD` |
| 7,8 | `0x0801C0E0…100` | deleted | 6,2 | | `00` | — |
| **9** | `0x0801C120` | **valid** | 2 | 4 | `FF` | `6B`/`6B` |
| 10–17 | `0x0801C140…220` | deleted | 1,6,1,6,1,6,1,6 | | `00` | — |
| **18** | **`0x0801C240`** | **valid** | **1** | **12** | **`FF`** | **`0F`/`0F`** |
| **19** | `0x0801C260` | **valid** | 6 | 3 | `FF` | `09`/`09` |
| 20–31 | `0x0801C280…3E0` | **blank** | — | — | — | — |

journal `0x0801C400..0x0801C7FF`: **32/32 blank** — nothing to replay, and the repair path is idle.

Note what the arithmetic proves about the delete path: every deleted record's **stored** sum is exactly
**one less** than its recomputed sum, because one byte of the summed 31 changed from `0xFF` to `0x00`
and `0x00 − 0xFF ≡ +1 (mod 256)`. That is the checksum's own control on the delete, and it is why a
torn delete is detectable rather than silent.

### 6.4 The three-step form

| step | write | read-back (`cmd 4`) | what it proves | what it risks |
| --- | --- | --- | --- | --- |
| **1** | 32 B at **`0x0801C280`** (slot 20): id `0x7F`, data zero ×28, len `00`, marker `FF`, sum8 **`7E`** | `0x0801C280..0x0801C29F` = expected | host framing, chunk header, addressing, word programming, and the CRC oracle — end to end | nothing: no code looks up id `0x7F`; one store slot consumed |
| **2** | one word `00 0C 00 0F` at **`0x0801C25C`** — slot 18's marker `FF`→`00` | `0x0801C240..0x0801C25F` no longer validates | the delete operation, i.e. the *other* write primitive | the store becomes absent if step 3 fails → `state = 0` → stock app boots. Bounded |
| **3** | 32 B at **`0x0801C2A0`** (slot 21): `state = 1`, counter unchanged — the exact 32 bytes cl17 §6 builds | equals `.scratch/fw/rec.ts` output for that input | the latch itself, with no competing record anywhere below it | a torn record fails validation → absent → stock app boots. Bounded |
| **4** | — | **power-cycle by hand** | DFU entry that does not involve the application at all | — |

Step 1's `sum8` is `0x7F + 0x00×29 + 0xFF = 0x17E → 0x7E`. Step 2 is a word write and it is
physically clean: the target word is `00 0C FF 0F` and the value to program is `00 0C 00 0F`, so no
bit is asked to go 0 → 1 — which is exactly the constraint `sub_80024A6` operates under. Step 3 must
land where no earlier slot holds a valid `id = 1`, which is why step 2 precedes it.

Two checksums ride on every one of these writes and they are computed over different things:

- the **chunk** `sum8` at `0x08002D6A..0x08002D7E`, a byte sum over `chunk_len + 5` bytes
  (`chunk_len`, the two segment bytes, `type`, and the data). Wrong → the chunk is **silently
  skipped** and the reply is still `{3, 1}`;
- the **record** `sum8` at offset `0x1F` of the 32 bytes, a byte sum over the record's own first 31
  bytes. Wrong → `sub_80026D0` rejects the record and the boot decision is unchanged.

Both are byte sums with no polynomial and no key. Neither is a control against a mistake; both are a
control against a *torn* write, which is the only failure this device can actually have.

The step-3 record is byte-identical to the live slot-18 record (`01 01 00 02` + 26 × `00` + `0C FF 0F`),
because the counter is carried across. That is deliberate: the expected read-back is already on disk,
and a mismatch can only mean the write went somewhere it wasn't asked to.

If step 3's power-cycle shows `28BD:0936` and not `28BD:FFF1`, the record was written correctly and
was still not read — that is a different and more interesting failure than a bad write, and the two
are separable precisely because step 3's read-back already passed.

### 6.5 What E1 does **not** establish

E1 says nothing about `cmd 2`'s erase, nothing about a multi-minute program phase, nothing about
whether the host implementation survives a retry, and nothing about modes 2 and 3 in §5 — a latch at
`state = 1` protects the *window*, not a completed-but-broken application. E2 is what closes those,
and E2 cannot be reached without E1.

---

## 7. Preservation in the image versus preservation during programming

These are different facts and the earlier record runs them together.

### 7.1 In the image — proven, on every build

| check | result |
| --- | --- |
| `bootloader-identical` | `0x08000000..0x08003420` identical to stock |
| `settings-identical` | `0x0801C000..0x0801C7FF` identical to stock |
| `vector-table` | `SP=0x200046C0`, `reset=0x08003985` — stock values |
| `changed-bytes-accounted` | 95 changed bytes, all declared by the patch |
| `writable-region` | every write inside `0x08003800..0x0800AB07` or a declared cave |

`auto:` `bun run scripts/build/build.ts counters`, `verification ok`. Both `identity` and `counters`
carry the bootloader and the entire 2 KiB parameter store untouched, byte for byte. **The patch is
not what endangers the settings.** `FACT`.

### 7.2 During programming — destroyed before anything is written

`cmd 2` sets `state = 3` and then erases 111 pages from `0x08003800`, ascending, one page per
`sub_800051C` call, adding `0x400` each time:

| page | address | content destroyed |
| ---: | --- | --- |
| 0..97 | `0x08003800..0x0801BFFF` | the application |
| **98** | **`0x0801C000`** | **the parameter table — boot state, hotkeys, all of it** |
| **99** | **`0x0801C400`** | **the journal that repairs a torn compaction** |
| 100..110 | `0x0801C800..0x0801F3FF` | the rest of the 4 KiB parameter reservation, which the bootloader never reads |
| — | `0x0801F400..0x0801FFFF` | **not erased by this command** — `0xFF` in both stock reads |

This is not a property of our patch, or of our host code, or of anything this project wrote. It is
what *programming* does on this device, and it is done by the vendor's own command. `FACT` from the
page count at `0x08002D28` and the loop at `0x080023F8..0x0800241C`.

Two consequences that belong in the record:

1. **The settings cannot be preserved by writing a good image.** They can only be *restored to a
   snapshot*. The live values differ from the 2026-12-06 snapshot by 128 bytes and will differ again
   by the time any of this runs.
2. **The latch is destroyed by the same sweep that destroys the application,** and it is destroyed
   13 pages *after* the last application page — which is the only reason a power cut during the erase
   is survivable at all (§8.2, window A).

---

## 8. The safe sequence, and the windows it bounds

### 8.1 The ordering

The cl17 §7.3 sequence is right and it is worth restating with the correction from §3.1:

```
1  transition             app serves GET_DESCRIPTOR(STRING,0xC8) on MI_00; state=1 persisted; reset
2  cmd 1                 confirm DFU and talking
3  cmd 4                 chunked CRC over 0x08003800..0x0801FFFF  (before-state)
4  cmd 2                 state=3 persisted, then 111 pages erased ascending
5  cmd 3  0x0801C000     THE 32-BYTE state=1 RECORD — restore the latch NOW
6  cmd 3  0x08003804     the application body, THEN the reset vector
7  cmd 3  0x08003800     the STACK POINTER — written last, on purpose
8  cmd 4  chunked        verify against the expected CRC, 4 KiB windows, len <= 0xFFFF
9  cmd 5                 state=0 persisted, USB deinit, jump
```

Step 5 is the step the vendor tool does not perform and the step no host in this repo can perform
today (§6.1). Everything between step 4 and step 5 is one 32-byte program — one report.

**Steps 6 and 7 are a second, independent mitigation and they are the reason window C can be closed
without relying on the latch at all.** `sub_8002710` gates on nothing but the word at `0x08003800`.
If that word is still erased when the power dies, the gate fails, the bootloader parks, and per §3.1
it is still serving commands. So the stack-pointer word is written **last of everything**, and inside
the vector header the reset vector is written before it. Sequence and its interruption states:

| written so far | word at `0x08003800` | gate | outcome if power dies here |
| --- | --- | --- | --- |
| app body, `0x08003804` | `0xFFFFFFFF` | fails | parked, pump running, resume with `cmd 3` |
| `0x08003800` | `0x200046C0` | passes | the application is complete and bootable |

There is no state in between, because the two words are the last two programs in the sequence and
the SP is the final one. The only remaining gap is the tear of that single word program — tens of
microseconds at the end of a multi-minute operation — and even that tear is survivable in the common
case, because by then the reset vector has already been written and a jump reaches a complete
application. It is the irreducible minimum exposure, not zero exposure, and it is smaller than any
other ordering available on this device.

### 8.2 The windows, and what each one costs

| window | interruption lands | persisted state | word at `0x08003800` | next power-up | verdict |
| --- | --- | --- | --- | --- | --- |
| A | during `cmd 2`, before page 98 | 3 (written at `0x08002D1E` before the sweep) | erased | `state ∈ {1,3}`, PA15=1 → **DFU, no self-exit** | **recoverable** |
| A′ | during `cmd 2`, after page 98 | blank → 0 | erased | gate fails → **parked, pump running** (§3.1) | **recoverable** |
| B | between `cmd 2` and the step-5 record | blank → 0 | erased | same as A′ | **recoverable** |
| C | steps 6–7, before the SP word | 1 (step 5 landed) | erased | **DFU** — and even with step 5 skipped, parked | **recoverable** |
| C′ | steps 6–7 **without** step 5, forward header order, after the SP word lands | 0 | `0x200046C0` | gate passes → `BX` into a **partially written** application | **one-way door** — hang, `B .`, no watchdog, SWD only |
| D | after step 9 | 0 | `0x200046C0` | application runs | normal |

The dangerous window is not a place in the sequence — it is a **missing step**. With step 5 and the
reversed header order both present, every interruption lands in a state the bootloader can serve. With
step 5 skipped *and* the header written forward, the SP word lands first and the unit is one power cut
away from `BX` into a half-written application — hang, `B .`, no watchdog, SWD only.

That is a design argument, not a measurement. It is also the reason §6.2's step 3 matters: the design
is only as good as evidence that `cmd 3` writes what it is asked to write.

### 8.3 Residual risk — stated, not hedged

Even with E1 and E2 behind it, flashing `counters` is a write to a unit that:
- cannot verify its own writes, and reports success on two independent silent-skip paths (§1);
- jumps to any application whose first word masks right, and jumps again on every subsequent boot
  (§2.1);
- has no watchdog and a `B .` fault handler, so any hang is permanent (§2.3);
- has no application-independent USB recovery unless PA15 is pulled low with the case open (§3.4);
- and has exactly one unit in the world for this project.

**Zero brick risk is not on the table and this dossier does not claim it.** E1 and E2 buy a *measured*
recovery procedure rather than a designed one. They do not buy the case where the RC image completes,
boots, and fails to enumerate — §5 modes 2 and 3 — which no amount of recovery infrastructure fixes,
only SWD. The mitigation there is not procedural at all: it is that the RC writes 95 bytes in two
declared caves, touches neither the USB stack nor the vector table, and its behaviour is demonstrated
by simulation only (`scripts/patches/thumbSim.ts`), not on silicon.

---

## 9. What changes in the record

1. **`XPD-RES-2026-12-08-cl17-recovery` §3.2 row 4 is corrected.** With a blank store and an
   implausible application, `R5` is re-derived at `0x08002AD8..0x08002AF0` and the command pump
   **does** run from the second loop pass. The device is not inert; it is serving, without a latch.
   The correction strengthens the recovery design (§8.2 A′/B) and is the reason E1 can be attempted
   at all.
2. **"A successful flash" has no device-side meaning.** `cmd 3` cannot report failure along two
   independent paths (§1.2), and `cmd 2` returns 0 unconditionally. Every integrity claim must come
   from a chunked `cmd 4` read-back, and no such read-back has ever been taken after a write.
3. **DFU entry is an application capability, not a bootloader capability.** The bootloader only reads
   a flag; the application writes it. Modes 2 and 3 in §5 are therefore unrecoverable by construction,
   not by accident.
4. **The vendor tool is not a fallback.** No network dependency, but no write path for PID `FFF1`
   either — its own labels put `erase`/`program`/`update` on `FFF3` and `--bootloader-only` on 901/903.
5. **The settings loss is at the erase, not at the patch.** §7.2. Any deployment plan that says
   "settings are preserved" is describing the image and not the process.
6. **The RC is deployment-blocked on one bounded device write,** E1 in §6.2, and on one dress
   rehearsal, E2. Neither is a document review. Both are writes.

---

## What this does not grant

Nothing. This dossier is evidence, not authority.

- It grants **no device access** — no read, no write, no DFU entry, no CRC query against XHW-01. Every
  step of §6.2 and §8.1 needs an active decision granting `device-write` with its own acceptance block
  and its own recovery line.
- It grants **no host implementation**. §6.1 records that the framed protocol has never been
  implemented in this repo; writing it is work, and it is not authorized by this analysis.
- It grants **no recovery capability.** It establishes the opposite: recovery is not established
  offline, and the prerequisite is named precisely so it cannot be mistaken for a document.
- It grants **no claim that `cmd 3` writes are byte-exact**, that a `state = 1` record produces DFU on
  a power cycle, or that a latch-restore step survives a real program phase. Those are E1 and E2.
- It grants **no zero-brick claim** and no risk rating. §8.3 names the residual risk; the gate is a
  statement about evidence, not about probability.
- It grants **no read-out-protection determination.** `FLASH_OBR` appears nowhere in the bootloader;
  the bootloader cannot observe it, so SWD's viability is unmeasured.
- It grants **no change to `specs/NOW.md`, `specs/INDEX.md`, any lifecycle field or any decision.**
  Recording §9's corrections in the contradiction ledger and opening the E1 decision are Coordinator
  actions with owner authorization, not this dossier's.
