---
id: XPD-RES-2026-12-08-tb1-framed-protocol
kind: research
title: "Track B / TB-1 — the bootloader's framed protocol implemented on the host, and the silent failures it cannot report: command 3 acknowledges every frame whether it wrote or skipped, command 2's reply carries no status byte at all, command 5 answers nothing either way, and command 4 is the only instrument on the device"
scope: [firmware, bootloader, protocol, flash, recovery, device-write]
lifecycle: active
reviewed: 2026-12-08
date: 2026-12-08
baseline: XA-f6e8eb565043
evidence:
  - "static: artifacts/blobs/deco-mw/ic902-main-f6e8eb565043.bin — sha256 f6e8eb5650433c5fb9589d985b1989c0181dbd65c37b0250d865e3aaaaf4c850, 131072 B, file offset = address − 0x08000000; byte-identical to .scratch/fw/work/dump2.bin"
  - "static: .scratch/fw/work/listing.txt and .scratch/fw/work/listing-full.txt — IDA listings; every address below re-decoded from the blob with Capstone 5.0.7 (py -3) before being written down"
  - "static: artifacts/manifests/XA-e9f12ebab458-deco-mw-main-flash.md — the recorded 'Device range CRC: 0x0000' failure, reconstructed in §7"
  - "static: artifacts/manifests/XA-f6e8eb565043-deco-mw-main-flash-second.md — settings block 0x01C1DE..0x01C27F changes between reads; the store is live device state"
  - "auto: bun test scripts/bootloader — 71 tests, 1663 assertions, 0 failures (frame layer, mock, transaction, silent-failure matrix)"
  - "auto: bun run check — record and provenance checks pass with this dossier present"
---

Grades: **FACT** (read from the bytes at the cited address, or produced by a command in this repo and
quoted), **INFERENCE** (a reading that a second decoding or a measurement could overturn),
**NOT MEASURED** (needs the device, a vendor document, or silicon).

No device was contacted while producing this. `artifacts/` was read only. Every device behaviour in
`scripts/bootloader/mockDevice.ts` is either cited to an address or marked as a guess in §5.4.

---

## 0. What this delivers, and the one screen that matters

The task was a prerequisite, not a result: *"the recovery prerequisite cannot even be tested until
this exists."* It exists now, and implementing it made the protocol look worse, not better.

| Question | Answer | § |
| --- | --- | --- |
| Is the frame protocol fully implemented on the host? | **Yes** — build, escape, CRC-16/XMODEM, report split, reply parse, commands 1–5, byte for byte with `sub_8002BF0` / `sub_80031A0`. | 2, 3 |
| Does command 3 tell the host whether a record was written? | **No, and it never can.** The write result is destroyed at `0x08002DDE`; the reply is the walker's loop-exit path on *every* exit, success or skip. | 4.1 |
| Does the erase report a status? | **No — it transmits one byte.** `0x08002D1C` sets the reply length to 1; the second byte written at `0x08002D32` is outside the length. *(This corrects XPD-RES-2026-12-08-rc-recovery-gate §1.1, which reads `{3, 1}` / `{2, 1}`.)* | 4.2 |
| Is there a read command? | **No.** The only way to learn a byte is a CRC bisection over a 16-bit oracle. | 4.3 |
| Is `cmd 5` observable? | **No.** A taken jump and a refused jump are both silence; only re-enumeration as `28BD:0936` distinguishes them. | 4.5 |
| Can a host prove a flash succeeded? | **Region-wise, yes** — command 4 over the span, compared against the CRC the host computes. 16 bits per comparison, so a span check is strong and a whole-flash check is not. | 6.3 |
| Can a host recover the settings the erase destroys? | **Only if it already has the bytes.** A CRC fingerprint is not a backup. | 7 |
| Is anything here blocked on hardware? | Yes: §9 lists eight items that no amount of offline work settles. | 9 |

---

## 1. The frame, from the decoder outwards

Everything in this section is **FACT** unless marked. The decoder is `sub_8002BF0` at `0x08002BF0`;
the encoder is `sub_80031A0` at `0x080031A0`.

### 1.1 Grammar

```
frame   := 0x01 (payload ‖ crc16_le) 0x04          ; escaped bytes below
crc16   := CRC-16/XMODEM over `payload` only, poly 0x1021, init 0, no xorout
escape  := 0x10 prefix for the set {0x01, 0x04, 0x10}; every other byte is literal
payload := one command byte followed by that command's operands
```

| Element | Value | Address |
| --- | --- | --- |
| SOF | `0x01`; outside a frame it zeroes the accumulator index (a resync, not a phase) | `0x08002C4A`, `0x08002C96` |
| EOF | `0x04`; ends the frame and runs the CRC compare | `0x08002C70`, `0x08002CB0` |
| Escape | `0x10`, set = `(1 << b) & 0x10012` for `b <= 0x10` — i.e. `{01, 04, 10}` | `0x08002C5E`, `0x080031E4`, `0x080031EC` |
| CRC trailer | computed over the payload, stored little-endian at `payload[len]`, `payload[len+1]` | `0x08002CB8`, `0x080031B6`, `0x080031C8` |
| CRC table | 16 nibble entries at `0x0800324A`, consumed high nibble first | `0x080025AC` |

The table at `0x0800324A` decodes to `0000 1021 2042 3063 4084 50A5 60C6 70E7 8108 9129 A14A B16B
C18C D1AD E1CE F1EF`; the test recomputes it from the polynomial and compares, and also checks
`CRC16("123456789") = 0x31C3`, so the host and the device agree byte for byte rather than
approximately.

### 1.2 The escape is not symmetric, and that matters

The encoder escapes the *whole* body, CRC included (`0x080031D4..0x08003200` walks `len + 2` bytes).
The decoder treats `0x10` as a pending-escape flag held in RAM at `0x2000027C` — so the flag survives
a report boundary, and a frame may end one report with a dangling `0x10` and continue in the next.

The decoder's `0x01` case is not "start a frame": it is "reset the index" (`0x08002C96`). Frames are
delimited by `0x04` alone. That is why a payload byte `0x04` must be escaped and why an unescaped
`0x04` with two bytes accumulated is thrown away without a dispatch (`0x08002CA2`, `0x08002CE2`).

### 1.3 Report plumbing

- One 64-byte report is popped from the ring at `0x20000224` per main-loop pass (`0x08002B08`), into
  the buffer at `0x20000294` (`0x08002BF8`).
- The scan is bounded by `R5 = 0x40` (`0x08002C10`), so it consumes at most 64 bytes per call.
- **The accumulator index is never cleared by a completed frame.** `0x08002CDE` clears the tick
  counter at `0x2000025C`, not the index. Every frame must therefore carry its own `0x01`.
- **One frame per report.** `0x08002CE8` dispatches and `0x08002E5E` returns; bytes after the `0x04`
  in the same report are discarded, not buffered.
- The accumulator holds at most 1000 bytes: at `0x08002C2E` an index `>= 0x3E8` is restarted at 0
  *before* the next byte is stored. A frame may accumulate exactly 1000 bytes; the 1001st corrupts it.
- The reply is written into `0x200015A4`, which is **never cleared**, and sent as a full 64 bytes
  (`0x0800316C`). Everything after the reply's `0x04` is stale bytes from an earlier, longer reply.
  A host that keeps parsing past the terminator will happily parse the previous reply again.

### 1.4 What the host does about it

`scripts/bootloader/protocol.ts` mirrors each of those decisions and documents the address:

| Host function | Mirrors |
| --- | --- |
| `crc16` | `0x080025AC` + table at `0x0800324A` |
| `escapePayload` / `unescapePayload` | `0x080031D4` / `0x08002C5E..0x08002C94` |
| `buildFrame` | `0x080031A0..0x08003210`; refuses a body over 1000 bytes |
| `splitReports` | pads with `0x01`, the only byte that is a no-op outside a frame (`0x08002C96`) |
| `parseReport` | first `0x01`, unescape to the first `0x04`, verify, discard the rest |
| `parseProgramReply` / `parseEraseReply` | reject any payload wider than one byte — the phantom status byte must not be accepted |

---

## 2. The command set

Five commands. The dispatcher subtracts 1 and bounds the result at 4 (`0x08002CF8`), and the jump
table at `0x08002D04` is `03 09 19 8D 98` — decoded by hand to `0x08002D0A`, `0x08002D16`,
`0x08002D36`, `0x08002E1E`, `0x08002E34`. Anything else falls to `0x08002E44` with nothing staged,
so **an unknown command produces no report at all**.

| cmd | request payload | reply payload | source of the reply bytes |
| --- | --- | --- | --- |
| 1 info | `{01}` | `{01, 01, 00}` (3 bytes) | `0x08002D0A` sets len 3; `0x08002D10` writes `0x0001` over bytes 3..4 |
| 2 erase | `{02}` | `{02}` (1 byte) | `0x08002D1C` sets the length register to 1; `0x08002D32` writes a second byte the length excludes |
| 3 program | `{03, records…}` | `{03}` (1 byte) | `0x08002E3A`: len 1, same byte for **every** exit of the walker |
| 4 range CRC | `{04, addr:u32le, len:u16le}` | `{04, crc_lo, crc_hi}` (3 bytes) | `0x08002E1E` reads the length with `LDRH.W`; `0x08002E22` reads the address; `0x08002E2E` sets len 3 |
| 5 finalize | `{05}` | **none at all** | `0x08002E34`; a passing gate never returns from `sub_8002BAC`, a failing one leaves the length at 0 |

Cross-check from the device records: `XA-e9f12ebab458` prints `boot info … status/state 1/0`, which
is exactly command 1's `{01, 01, 00}`. That is the one reply the vendor tool ever quoted, and it is
the only reply with room for a second field.

### 2.1 The correction to the previous dossier

`XPD-RES-2026-12-08-rc-recovery-gate` §1.1 annotates the default reply block as
`STRB R0,[R1,#3] ; status = 1` and `MOV R0,#1 / STRH R0,[R1] ; len = 3`. The instruction bytes say
the opposite: `movs r0,#3` / `strb r0,[r1,#3]` and `movs r0,#1` / `strh r0,[r1]`. The length is **1**,
the byte at offset 3 is **3**, and the encoder at `0x080031A0` only transmits `payload[0..len)` plus
the CRC. So the status byte is written and never sent; a host that reads a status byte is reading the
CRC's low byte. This dossier's implementation parses the one-byte payload and throws on anything
wider.

The practical consequence is unchanged in direction and worse in degree: command 3 does not say "1",
it says nothing, because there is no status field at all.

---

## 3. Command 3's record stream

`cmd 3` carries a run of Intel-HEX-shaped records and the walker is `0x08002D36..0x08002DF0`.

| Field | Bytes | Address |
| --- | --- | --- |
| length `len` | 1 | `0x08002D4C` |
| address high, low (big-endian) | 2 | `0x08002D92` → `LSLS`/`REV` at `0x08002D9A..0x08002D9C` |
| type | 1 | `0x08002D56` |
| data | `len` | pointer stored at `0x08002D5A`, used at `0x08002DD0` |
| checksum | 1 | summed at `0x08002D6A..0x08002D7E`; the record sums to 0 mod 256 |

| Type | Effect | Address |
| --- | --- | --- |
| 0 data | `address = base + (hi << 8 \| lo)`, written 4 bytes at a time | `0x08002D92..0x08002DD0` |
| 4 extended linear | `base = (d0 << 8 \| d1) << 16` | `0x08002DF2` |
| 2 extended segment | `base = (d0 << 8 \| d1) << 8` — **not** Intel HEX's `<< 4` | `0x08002E04` |
| other | both base words zeroed, the walk continues | `0x08002E16` |

Three constraints the host must respect, and two hazards it inherits:

1. **Records are whole within a frame.** The walker restarts at `payload[1]` on every call and keeps
   no record state (the `state.len`/`state.ptr` fields at `0x20000280`/`0x20000284` are only for the
   inner word loop). A frame cut inside a record is parsed as garbage. `programFrames` cuts on
   record boundaries.
2. **Data lengths are multiples of 4.** For 1–3 remaining bytes the firmware copies them onto the
   stack and programs the resulting word (`0x08002DB6..0x08002DC2`), so the tail is stack residue.
   The encoder refuses a non-multiple of 4.
3. **Each frame carries its own extended-address record.** The base lives in RAM at
   `0x2000028C`/`0x20000290` and survives a frame — which means a dropped frame silently re-points
   every later record in the span. The transaction re-emits the base in every frame for 7 bytes.
4. Hazard: the range check at `0x08002DA8` tests `address - 0x08003800 <= 0x1C800` against the
   record's **start only**. A record that starts in range and ends past `0x08020000` will write past
   the end of flash. **INFERENCE**: the word store at `0x0800061E` would fault; nothing checks.
5. Hazard: a `cmd 3` frame with fewer than three payload bytes underflows the remaining-length
   arithmetic at `0x08002D42` (`1 - 3 = 0xFFFFFFFE`) and the walker reads past the payload into stale
   accumulator bytes — possibly programming them. **NOT MODELLED**: the mock stops at the payload
   boundary. The host never sends such a frame; a fuzzer would.

---

## 4. What each command can and cannot report

### 4.1 Command 3 reports that the frame arrived

```
08002dc8  b      loc_80002DDA              ; out-of-range skip path
08002dce  mov    r0, r5                    ; address
08002dd0  bl     sub_80024A6               ; program word -> returns 0/1
08002dd4  ldrb   r2, [r7, #4]              ; state.len
08002dd6  ldrd   r1, r5, [r7, #8]          ; state.ptr, state.addr
08002dda  adds   r1, #4
08002ddc  adds   r5, #4
08002dde  uxtb   r0, r2                    ; <-- R0 destroyed two instructions after the write
```

`sub_80024A6` returns a boolean (unlock + `sub_80005F0` + relock, `0x080024A6..0x080024BE`), and
`sub_80005F0` clears the PG bit after `sub_800066E` polls the controller **without reading the
result** (`0x08000620`, then `0x08000B76` is just `CR &= ~1`). So PGERR(2), WRPTERR(3) and
timeouts(5) produced by `sub_8000580` never reach any caller. Then `0x08002DDE` overwrites the
return value anyway. Two independent reasons the result cannot be reported, and a third: the reply
is built at `0x08002E3A`, which is the walker's normal exit.

### 4.2 Command 2 reports that the erase command ran

The reply is one byte. The record at `0x08002D22` (boot state 3) *is* written before the erase, and
the erase then destroys the page holding it. A failing page erase is invisible: `sub_80023F8`
returns 0 on every path (`0x08002422`) and the reply has no room for a status.

### 4.3 Command 4 is the only instrument, and it is 16 bits

`crc16(flash[address .. address+length))`. Two limits, both structural:

- the length field is 16 bits, so a request for `0x20000` asks for **zero** bytes and answers
  `0x0000` (§7);
- 16 bits of checksum, so one span comparison accepts a wrong span with probability 2⁻¹⁶. That is
  fine per span and useless for a single whole-image comparison.

There is **no read command**. A byte-exact backup is a CRC bisection, which is why the vendor tool's
recovery ran at ~250 B/s for 8m40s (`XA-e9f12ebab458`).

### 4.4 Command 1 is fixed

Three bytes, `{01, 01, 00}` on this bootloader. It reports nothing about flash size, version or
protection — the tool's "128 KiB, 0x08000000..0x0801FFFF" line is the tool's own table for the IC
profile, which is exactly the mismatch `XA-e9f12ebab458` records.

### 4.5 Command 5 is silence

`sub_8002BAC`: clear the boot state byte, write the record, `SYST` re-init, then `sub_8002710`. If
the gate passes, control leaves the bootloader and never returns — the reply is never built. If the
gate fails, it returns to `0x08002E44` with a staging length of 0 — nothing is sent. Identical on the
wire. The only evidence is what the USB device enumerates as afterwards.

---

## 5. The mock

`scripts/bootloader/mockDevice.ts` + `decoder.ts` + `program.ts` + `flash.ts`. It is a simulation of
the *decoded instructions*, not of a datasheet.

### 5.1 Modelled faithfully, cited

| Behaviour | Cite |
| --- | --- |
| Frame state machine incl. escape carry, index reset, 1000-byte wrap, one frame per report | `0x08002C22..0x08002CE6` |
| Reply lengths per command, escape set, un-cleared TX buffer | `0x08002D0A..0x08002E44`, `0x080031A0` |
| Record walker incl. both silent skips and the dropped write result | `0x08002D36..0x08002DF0` |
| 111-page erase from `0x08003800`, ending `0x0801F400` | `0x08002D28` → `0x080023F8` |
| Program window `address - 0x08003800 <= 0x1C800` | `0x08002DA8..0x08002DAE` |
| Store: 32 slots scanned, record layout, first-valid-wins, allocator, journal page | `0x080026AC`, `0x080026D0`, `0x08002810` |
| Gate `(SP & 0x2FFE0000) == 0x20000000` then `BX` reset | `0x08002710..0x08002740` |
| Boot state written as 3 before the erase, 0 before the jump | `0x08002D1E`, `0x08002BAC` |

### 5.2 Modelled as a decision, marked

| Behaviour | Why it is a decision |
| --- | --- |
| PGERR leaves the word unchanged | The FPEC is STM32F1-shaped (`0x40022010` CR, `0x4002200C` SR, unlock keys at `0x08000638`), but what a rejected write does to the word is not established. **NOT MEASURED** |
| Erase failure leaves the page intact and returns | Modelled so row 7 of §6 can exist; the real controller's failure mode is **NOT MEASURED** |
| The application re-arms the latch with state 1 when it starts | The stock store holds state 1 at `0x0801C240` and this bootloader only writes 0 or 3, so something else writes 1; the application carries its own store code at `0x08007284`/`0x0800772C`. **INFERENCE** |
| Strap idle/asserted around the GPIO read | `0x080029F8` holds states 1/3 in DFU when the pin reads high, `0x08002A2E` sends states 0/2 to the gate when it reads high — the two senses differ, so which is the real board state is **NOT MEASURED** |

### 5.3 Not modelled at all

- Timing of any kind. No erase duration, no frame rate, no timeouts.
- Read-out protection, option bytes, `FLASH_OBR` (which the bootloader never touches).
- State 2's restore-from-`0x08011800` path (`0x08002A12`), beyond an opt-in approximation.
- The `cmd 3` underflow in §3.5.
- The OUT ring's depth: `0x20000224`'s initialiser was not found in the image, so `ringDepth: 4` is a
  guess and only exists so queue overflow can be tested.

---

## 6. The silent-failure matrix

Each row is a test in `scripts/bootloader/silentFailures.test.ts`; "naive" means a host that sends
the frames and accepts the acknowledgements, which is the only thing the protocol offers.

| # | Injected | Host sees | Device state | Caught by | Recoverable |
| --- | --- | --- | --- | --- | --- |
| 1 | One record's checksum wrong | `{03}` from that frame | One 32-byte block never written | command 4 over the span | yes — re-erase and rewrite |
| 2 | Record addressing below `0x08003800` | `{03}` | Nothing written | command 4 over the span | yes |
| 3 | Program without an erase | `{03}` for every frame; every frame acknowledged | Every non-blank word raised PGERR and kept its value | command 4 over the span | yes |
| 4 | One OUT report dropped on the wire | silence for that frame, `{03}` for the rest | One whole frame's span missing | command 4, or the absence of an ack | yes |
| 5 | A skipped record **above** the stack-pointer word | `{03}` | Vector table partly `0xFF`, gate still passes, device jumps into garbage | nothing on the wire — this is the one-way door | **no** |
| 6 | `cmd 5` on an erased application | silence | Gate refused, bootloader stays up | re-enumeration check | yes |
| 7 | One page erase fails | `{02}` | Page keeps its content | command 4 against the CRC of a blank page | yes |
| 8 | `cmd 4` asked for `0x20000` bytes | `{04, 00, 00}` | unchanged | nothing — the answer is `0x0000` for a blank **and** a full device | n/a |
| 9 | The store before and after the erase | `{02}` | Records gone, nothing written back | a fingerprint, not a backup: the bytes are unrecoverable | **no** |

Row 5 is the row that decides the release argument: a hole anywhere other than the stack-pointer
word is fatal *and* invisible, and it is fatal precisely because the gate checks only that one word.

Row 4 has a second half worth naming: because a dropped frame is silent and a processed frame is
also silent for `cmd 5`, a host that does not verify cannot distinguish "frame lost" from "frame
fine". The transaction's answer is that every program frame is followed by a `cmd 4` of the span it
wrote, which is both the verification and the flow-control barrier — the device processes commands in
order, so a `cmd 4` reply proves the preceding frames were consumed.

---

## 7. The vendor tool's `0x0000`, reconstructed

`XA-e9f12ebab458` records:

```
Local CRC16/XMODEM: 0x86FF   vs   Device range CRC: 0x0000   -> FAILED
```

**INFERENCE**, and the arithmetic is exact: the request's length field is read with `LDRH.W`
(`0x08002E1E`), so 131072 (`0x20000`) arrives as `0x0000`; `crc16` of zero bytes with init 0 is
`0x0000`; the reply is `{04, 00, 00}`. The tool's whole-image query could never have worked, on any
firmware, regardless of the bytes in flash. Row 8 of §6 demonstrates it against the mock.

This also explains why the tool's own backup path is a bisection rather than a range query: the
16-bit window forces chunking, and `read` is implemented as "recover bytes through READ_CRC".

---

## 8. Settings preservation

The store is `0x0801C000`..`0x0801C7FF`: two 1 KiB pages, 32 records of 32 bytes each per page.
**FACT** from `0x080026D8` (`CMP R6,#0x400` bounds the scan to one page) and `0x080026E2..0x080026F8`
(the record layout).

### 8.1 What the stock unit holds

Parsed out of the artifact with the device's own validity test (`byte[0x1E] == 0xFF` and
`sum8(0..30) == byte[0x1F]`), page 1 only:

| Slot | Address | id | len | data |
| --- | --- | --- | --- | --- |
| 5 | `0x0801C0A0` | 4 | 27 | `00 93 61` + `1.15.20251111181243` — the build string |
| 6 | `0x0801C0C0` | 3 | 6 | `02 43 F5 9B FA D6` |
| 9 | `0x0801C120` | 2 | 4 | `01 01 00 64` |
| 18 | `0x0801C240` | 1 | 12 | `01 00 02 00` — **boot state 1, counter 2** |
| 19 | `0x0801C260` | 6 | 3 | `01 00 00` |

Slots 0–4, 7, 8, 10–17 hold records whose marker byte is `0x00`: deleted. Their `sum8` is one lower
than a fresh sum would be, because deleting flips one `0xFF` to `0x00`, which is the checksum's own
control on the delete. Page 2 (`0x0801C400`) is entirely `0xFF`.

### 8.2 What the erase does, in order

1. `0x08002D1E` sets the RAM boot state byte to **3**.
2. `0x08002D22` calls `sub_800292C(1, …)`: the store invalidates older id-1 records and appends a new
   one — landing at page 1 slot 20, the first slot with `byte[0] == 0xFF && byte[0x1E] == 0xFF`
   (`0x080026AC`).
3. `0x08002D2A` erases pages 0..110 from `0x08003800`. The store's two pages are pages 98 and 99 of
   that run, and page 110 starts at `0x0801F000`, so **both store pages are erased**, the marker
   from step 2 included. The mark survives only a *partial* erase — which is exactly its purpose.
4. `0x08002D30` stages the reply, which is sent after the whole window is done.

Above `0x0801F400` (pages 111–127) nothing is erased, and `cmd 3`'s window still accepts writes there
— those three pages plus the bootloader's own 14 KiB are the only flash the erase leaves alone.

### 8.3 What a host can do about it

**Before:** nothing that recovers bytes. Command 4 gives a 16-bit fingerprint of a page
(`storeCrcBefore` in the transaction result). The bytes exist only if a prior full dump does
(`XA-f6e8eb565043`), or after a CRC bisection at ~250 B/s.

**After:** command 3 can write a 32-byte record into any blank slot the host names
(`STORE_BASE + slot*32`). The device's allocator cannot be invoked from the host — `sub_80026AC` is
called only from `sub_800292C` and `sub_8002810` — so the host picks the slot, and the transaction
checks the slot is blank first (writing a `0x1E` marker that is already `0x00` cannot resurrect the
record, and a stale marker is what makes the reader return an old record).

Four ways the restore goes wrong, all of them real:

1. **The append is confounded.** `sub_80026D0` returns the **first** valid record with the id
   (`0x080026FA`). A restored id-1 record at slot 18 is shadowed by anything the bootloader appends
   at a lower slot afterwards — `cmd 5` writes exactly that. The test named "restoring id 1 into a
   high slot is shadowed by the record command 5 appends" demonstrates it: the write lands and reads
   back by CRC, and the reader still returns slot 0.
2. **The delete can fail silently.** Invalidating an older record is a byte program of `0x00` over
   the `0x1E` marker (`0x080027FC` → `sub_800243C`). If that word is write-protected or the program
   is rejected, the old record stays valid and keeps winning. The test "an older record wins when
   the newer one's marker could not be cleared" is that scenario.
3. **The slot is one-shot.** A written slot can only be cleared by an erase, and the erase is
   all-or-nothing over 111 pages. A failed restore consumes a slot until the next full erase.
4. **Page 2 is not a hiding place.** The reader never scans `0x0801C400`, and at boot
   `0x08002810` replays page 2 into page 1 and erases it — so anything parked there is either
   invisible or relocated.

So: a host can restore records it already has, into slots it chooses, and can verify each with
command 4. It cannot read them out, cannot ask the device to allocate, and cannot make a restored
record win against a later append for the same id.

---

## 9. The deployment transaction

`scripts/bootloader/deployment.ts`. Ordered, with the stopping condition named.

| Step | Action | Verification | Stops if |
| --- | --- | --- | --- |
| 1 | preflight (offline) | alignment, program window, erase window, stack-pointer gate, reset vector | any check fails — nothing has been sent |
| 2 | identity | `28BD:FFF1` enumerated | the device is in the application |
| 3 | `cmd 1` | `{01, 01, 00}` | no reply |
| 4 | `cmd 4` on the store page | CRC recorded as a fingerprint | no reply |
| 5 | `cmd 2` (optional) | reply `{02}` | no reply |
| 6 | `cmd 4` over the erased window | equals the CRC of blank | mismatch |
| 7 | `cmd 3` per span, records packed to ≤900 bytes, one base record per frame | reply `{03}` per frame | no reply |
| 8 | `cmd 4` per span after its frames | equals the CRC the host computed | mismatch |
| 9 | `cmd 5` | **nothing**; then re-enumeration | still enumerating as `28BD:FFF1` |
| 10 | optional record restore | per-slot blank check, then CRC read-back | slot not blank, or CRC mismatch |

### 9.1 What a green run proves

- The device was in the bootloader and answered command 1 (identity and liveness).
- Every span of the image matches the CRC of what the host intended to write, at 16 bits per span.
- Every erase in the window produced blank flash.
- The device left the bootloader and re-enumerated as the application.

### 9.2 What it cannot prove

- **That a specific word was written.** Only the aggregate CRC of a span. A single-word write failure
  is visible as a span mismatch and nothing more; the cause (PGERR, WRPTERR, a timeout, a dropped
  frame) is unrecoverable from the wire.
- **That the erase took the time it should have.** No timing is measured here at all.
- **That the jump happened rather than the gate being refused.** Only re-enumeration separates them,
  and re-enumeration is a host-side observation, not a protocol one.
- **Anything about the settings** beyond the two page CRCs.
- **That the image will run.** The gate is one masked word; the deployment checks the reset vector
  offline, which is a host convention, not a device guarantee.

### 9.3 The recovery story, qualified

With the latch at 0 — which is what `cmd 5` writes — a **power cycle returns to the bootloader**
unless the application itself re-arms the latch. That is a much better position than "a completed
flash is a one-way door": a broken application that never runs leaves the latch at 0, and the unit
comes back as `28BD:FFF1` on the next power cycle. The door closes when the application starts
successfully enough to write the record (`0x0801C240` shows it did: state 1, counter 2), and stays
closed if that application then hangs. **INFERENCE**, resting on the modelled application behaviour
in §5.2 and on `0x08002AB4`'s `state == 1` test.

---

## 10. Files

| Path | Lines | What it is |
| --- | --- | --- |
| `scripts/bootloader/protocol.ts` | 273 | frame build/parse, escape, CRC, payload codecs |
| `scripts/bootloader/decoder.ts` | 107 | the receive state machine (mock side) |
| `scripts/bootloader/hexrecords.ts` | 154 | record encode/parse and the extended base rules |
| `scripts/bootloader/program.ts` | 109 | command 3's walker, isolated so its silence is readable |
| `scripts/bootloader/flash.ts` | 286 | flash model, FPEC semantics, the store |
| `scripts/bootloader/mockDevice.ts` | 339 | the command layer and boot state |
| `scripts/bootloader/preflight.ts` | 60 | the checks that need no device |
| `scripts/bootloader/deployment.ts` | 310 | the transaction |
| `scripts/bootloader/transport.ts` | 64 | the transport seam and `Session` |
| `scripts/bootloader/fixtures.ts` | 53 | stock image, fresh device, `ask`/`send` |
| `scripts/bootloader/*.test.ts` | 4 files | 71 tests, 1663 assertions |

Run: `bun test scripts/bootloader`. Nothing here opens a device, resolves a USB path or shells out.

---

## 11. What needs hardware or vendor support

Eight things this work deliberately does not settle. Each one is a question with an instrument named.

1. **The OUT ring depth** (`0x20000224`). Its initialiser is not in the image. Until it is measured,
   the host must assume the ring can overflow and must not pipeline frames. *Instrument: a session
   that sends N reports back-to-back without waiting; count the replies.*
2. **What a rejected word program does to the word.** PGERR's effect is modelled as "unchanged".
   *Instrument: program a word twice with known values on a scratch page and read the CRC back.*
3. **The GPIO the boot path reads twice** (`0x080029F8`, `0x08002A2E`, GPIOB bit 15). Which signal,
   and which polarity. It decides whether a power cycle boots the application, holds DFU, or jumps.
   *Instrument: hold the unit in each state across a power cycle and watch enumeration.*
4. **Whether the application re-arms the latch**, and how early. That is the boundary of §9.3's
   recovery window. *Instrument: `cmd 4` the store page before and after a boot.*
5. **Erase and program timing.** No rate, duration or timeout in this dossier is a measurement.
   *Instrument: timestamps around `cmd 2` and each `cmd 3` during a real session.*
6. **Whether the bootloader answers after a full erase.** The mock says yes (nothing in the erase
   path clears the USB state before the reply is staged), but no session on record has ever erased.
   *Instrument: E1/E2 of `XPD-RES-2026-12-08-rc-recovery-gate` §6.*
7. **Byte-exact read-back of any region.** Requires either a vendor read command this bootloader does
   not have, or the bisection at ~250 B/s. *Instrument: none offline.*
8. **The vendor tool's actual frame sequence.** Every claim here is from the firmware. The tool's
   chunk sizes, ordering, timeouts and retry policy are in a binary this dossier did not open.
   *Instrument: a HID capture of a real update.*

Two of these — 3 and 4 — change the recovery verdict more than anything else in the document, and
both are one power cycle of work with a unit in hand.

---

## What this does not grant

Results are evidence. Implementation runs from an accepted plan, never from a result.

Nothing here authorises a device write. The code under `scripts/bootloader/` has no USB path, no
device handle and no process spawn; it is a model, a codec and a transaction description. A
deployment on XHW-01 or any other unit needs a `device-write` decision that quotes the owner, and
the recovery argument in §9.3 rests on two INFERENCES (§5.2, item 4) that only hardware can convert
into facts. The silent-failure rows in §6 are the reason: rows 5 and 9 are unrecoverable, and rows
1–4 are only survivable because the host spends a `cmd 4` per span to find them.
