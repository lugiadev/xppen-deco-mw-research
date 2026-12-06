---
id: XPD-RES-2026-12-06-hwcampaign-w6-bootloader
kind: research
title: "The 14 KiB bootloader, statically: AT32F415 Hanvon Ugee updater, five framed commands, a real CRC-16/CCITT with a 16-bit length that truncates a 128 KiB query to zero, and no flash-read command at all"
scope: [firmware, bootloader, usb, flash, dfu, recovery]
lifecycle: active
reviewed: 2026-12-06
date: 2026-12-06
baseline: XA-f6e8eb565043
evidence:
  - "static: .scratch/fw/work/dump2.bin — sha256 f6e8eb56…c850, 131072 bytes, file offset = address − 0x08000000"
  - "static: .scratch/fw/work/listing-full.txt — IDA 9.1 full-image listing (0x08000000..0x08020000), both vector tables seeded"
  - "static: .scratch/fw/work/funcs.tsv — 660 function extents; 210 of them below 0x08003800"
  - "static: .scratch/fw/work/gaps.txt — uncovered ranges used to place the inline pools and the scatter table"
  - "offline: bootloader RW image decompressed from 0x08003274 and written to .scratch/fw/w6/bl-data.bin (568 B), decoder validated byte-exact against data0x20000000.bin"
  - "device: specs/results/2026-12-06-ic904-bootloader-identification/README.md (28BD:FFF1 enumeration, info reply)"
  - "device: specs/results/2026-12-06-first-flash-read/README.md (128 KiB read, tool-side range CRC = 0x0000)"
---

Grades: **verified** (read from the bytes and closed arithmetically), **inference**, **unknown**.
No device was contacted. Nothing under `artifacts/blobs/` or `artifacts/stock/` was modified.

---

## 0. Method note that decides several answers

The bootloader is **not** a literal-searchable image. Its initialised data is LZ-compressed by the same
`__scatterload` scheme the application uses, so every descriptor, every identity string and the whole
USB class configuration live nowhere on the flash as plain bytes.

The bootloader's own scatter walker is `sub_800020C`. Its table is at **0x08003274** and holds two
16-byte entries `{src, dst, len, fn}`:

| # | src | dst | len | fn | what |
| --- | --- | --- | --- | --- | --- |
| 1 | `0x08003298` | `0x20000000` | `0x238` (568) | `sub_8000230` | LZ decompress — the entire RW image |
| 2 | `0x08003420` | `0x20000238` | `0x1be8` (7144) | `0x0800323c` | ZI zero-fill (12-byte word `memset`) |

The LZ token format was recovered by brute force and **validated byte-exact** against the already
recovered `data0x20000000.bin` before being used here:

```
ctrl = *src++
r3 = ctrl & 7        ; 0 => r3 = *src++
r2 = ctrl >> 4       ; 0 => r2 = *src++
copy (r3 - 1) literal bytes
if (ctrl & 8) { dist = *src++; copy (r2 + 2) bytes from dst - dist }
else            { dst += r2 }        ; r2 zero bytes, no data
```

Verified: decoding the application's region A `(src 0x0800A830, dst 0x20000000, len 0x488, fn
sub_8003E0C)` with this rule reproduces `data0x20000000.bin` with **0 differing bytes out of 1160**.
The same rule decodes the bootloader stream: 386 source bytes consumed of the 392-byte window,
568 bytes out, saved as `.scratch/fw/w6/bl-data.bin`.

Every claim below that mentions a descriptor, an identity string or a callback table comes from that
decompressed image, not from a string scan. `0x20000000` here means "bootloader RAM as linked", not a
live dump. `inference` applies to that mapping; the table structure itself is `verified`.

---

## 1. Does a vector table exist at 0x08000000, and what is the entry chain?

**Verified.** Yes. 92 dwords, `0x08000000..0x0800016f`, then code begins at `0x08000170`.

| offset | vector | value | handler |
| --- | --- | --- | --- |
| `0x000` | Initial SP | `0x20001e20` | — |
| `0x004` | Reset | `0x08000185` | `Reset_handler` @ `0x08000184` |
| `0x008` | NMI | `0x08000a5f` | `NMI_handler` |
| `0x00c` | HardFault | `0x08000a2d` | `HardFault_handler` |
| `0x010` | MemManage | `0x08000a5d` | `MemManage_fault_handler` |
| `0x014` | BusFault | `0x08000287` | `BusFault_handler` |
| `0x018` | UsageFault | `0x08002377` | `UsageFault_handler` |
| `0x02c` | SVCall | `0x08000df1` | `SVCall_handler` |
| `0x030` | DebugMonitor | `0x08000289` | `DebugMonitor_handler` |
| `0x038` | PendSV | `0x08000bad` | `PendSV_handler` |
| `0x03c` | SysTick | `0x0800019d` | `SysTick_handler` |
| `0x058` | IRQ 6 | `0x0800028d` | 34 B — EXTI0 (`inference`) |
| `0x05c..0x068` | IRQ 7–10 | `0x0800037x`/`394`/`3b8`/`3dc` | 34 B each — EXTI1..EXTI4 (`inference`) |
| `0x09c` | IRQ 23 | `0x08000401` | 146 B — EXTI9_5 (`inference`) |
| `0x0a4` | IRQ 25 | `0x08000f35` | 2 B thunk |
| `0x0b0` | IRQ 28 | `0x08000f37` | 2 B thunk |
| `0x0e0` | IRQ 40 | `0x080002b1` | 192 B — EXTI15_10 (`inference`) |
| `0x0e8` | IRQ 42 | `0x08000f45` | 8 B |
| `0x14c` | IRQ 67 | `0x08000f39` | 6 B — USBFS (`inference`; the app's USB ISR is IRQ 67) |

The 12 remaining non-zero external vectors are 2-byte `B self` traps at `0x0800019e`; every unused
slot is a `B self` too, not zero. `verified`.

Entry chain, all `verified` from the listing:

```
0x08000184  Reset_handler :  R0 = sub_8000E0C|1 ; BLX R0     ; SystemInit
                             R0 = 0x08000170|1  ; BX  R0     ; -> C start
0x08000170  loc_8000170   :  LDR.W SP, =0x20001E20
                             BL sub_800020C                  ; scatter-load both regions
0x08000178  sub_8000178   :  R0 = sub_80029C4|1 ; BX R0      ; -> main
0x080029C4  main          :  ...                            ; bare-metal superloop, never returns
```

`sub_8000E0C` (`SystemInit`, 258 B) writes `RCC_CR`/`RCC_CFGR` (`0x40021000`/`+4`), the flash
latency register, and one byte register outside the STM32F1-compatible set: it sets bit 2 of a byte at
**`0x40007050`**. The application's `SystemInit` at `0x08004CB8` does the identical write. `verified`
that both images do it; **unknown** what `0x40007050` is — it is not FPEC, RCC, GPIO, AFIO or USB.

### RTOS or bare metal?

**Bare metal. Verified.** No RTX string anywhere in the image (the application carries `RTX V5.5.3` at
`0x0800A804`; the bootloader carries nothing comparable). `PendSV_handler` is a 2-byte trap. `main`
is a `while(1)` that polls, and the only scheduler-like services are `SysTick`-based busy-wait delays
`sub_8002630(n)` / `sub_8002678(n)` which program `SYST_RVR` from a multiplier and spin on
`COUNTFLAG`.

---

## 2. Architecture summary

### 2.1 Image extent

| range | content | grade |
| --- | --- | --- |
| `0x08000000..0x0800016f` | vector table | verified |
| `0x08000170..0x08003229` | 210 functions, ≈12.4 KiB of code | verified |
| `0x0800322c..0x0800324a` | inline `memcpy` tail + 12-byte word `memset` | verified |
| `0x0800324a..0x08003269` | CRC-16/CCITT nibble table, 16 × u16 | verified |
| `0x0800326a..0x08003273` | 8 bytes `01 02 03 04 06 07 08 09` + pad — **unknown** | unknown |
| `0x08003274..0x08003293` | scatter-load table, 2 entries | verified |
| `0x08003298..0x08003419` | the one LZ stream (386 B used, 6 B pad) | verified |
| `0x08003420..0x080037ff` | **all `0xFF`** — 992 bytes of erased flash | verified |

The reported `Boot 0x08000000..0x080037FF` map is a **reservation, not the image**. The image ends at
`0x08003420`. `verified`.

### 2.2 RAM layout

| range | content | grade |
| --- | --- | --- |
| `0x20000000..0x20000044` | HID report descriptor, 69 bytes, `0x45` long | verified |
| `0x20000046..0x20000116` | identity string-descriptor block, `bLength`-patched by `sub_8003034` | verified |
| `0x20000118..0x2000013f` | USB class callback table (6 slots used) | verified |
| `0x20000144..0x2000015d` | serial-number descriptor buffer (`bLength` 0x1A) | verified |
| `0x20000160..0x20000183` | 9-entry USB handler table; `0x2000018c` points at it | verified |
| `0x20000190..0x200001a1` | device descriptor, 18 bytes | verified |
| `0x200001a2..0x200001a5` | LANGID string descriptor (`04 03 09 04`) | verified |
| `0x200001a8..0x200001df` | 14-entry descriptor-getter table | verified |
| `0x200001e0..0x20000221` | configuration descriptor, `wTotalLength = 0x42` | verified |
| `0x20000224..0x20000237` | RX ring: `{base 0x20001a12, head, tail, depth 8, stride 0x41}` | verified |
| `0x20000238..0x20000258` | parameter-record staging buffer + busy flag | verified |
| `0x2000025c..0x20000280` | delay/boot-state struct (`+0x14` state byte, `+0x16` counter, `+0x18` progress) | verified |
| `0x20000dd0..` | one frame buffer, `{u16 len, u8 data[]}` | verified |
| `0x200011ba..` | response buffer, `{u16 len, u8 payload[]}` | verified |
| `0x200015a4..` | 64-byte escaped outbound report | verified |
| `0x20001a12..0x20001c19` | the 8 × 65-byte report ring itself | verified |
| `0x20001c1a` | 1-byte liveness/keepalive flag, set once per superloop pass | verified flag, `inference` purpose |

Initial SP `0x20001e20` == the top of the ZI region `0x20000238 + 0x1be8`. The bootloader's whole RAM
footprint is `0x20000000..0x20001e20`.

### 2.3 USB stack

The bootloader has its own copy of the Artery device library, and it is the **same library the
application uses**. `verified` by string-set equality and function-shape equality:

| bootloader | application | role |
| --- | --- | --- |
| `sub_8001A38` (540 B), `sub_8001C5C`, `sub_8001D20`, `sub_8001D60`, `sub_8001DCC` | `sub_8005BEC`…`sub_800606C` | USB device core |
| `0x080015b4` → `"HID Config"` | `0x08005788` | string index 4 |
| `0x08001678` → `"HID Interface"` | `0x0800584c` | string index 5 |
| `0x080016a4` → `"ArteryTek"` | `0x08005874` | string index 1 (iManufacturer) |
| `0x080016c0` → `"Custom HID"` | `0x08005894` | string index 2 (iProduct) |
| `0x080016e0` → 12-byte UID from `0x1FFFF7E8` as 24 hex chars | `0x0800589a` | string index 3 (iSerial) |
| `0x080015e8` | `0x0800579c` | USB GPIO/clock bring-up |
| `0x080030cc` | — | PLL multiplier select for the USB clock |

`sub_80030CC` selects a PLL value from a **system-frequency word at `0x20000114`**:

| word at `0x20000114` | decimal | PLL value written by `sub_8000DE0` |
| --- | --- | --- |
| `0x02DC6C00` | 48 000 000 | `0x400000` |
| `0x08954400` | 144 000 000 | `0x8400000` |
| `0x05B8D800` | 96 000 000 | `0xC00000` |
| `0x07270E00` | 120 000 000 | `0x800000` |
| `0x044AA200` | 72 000 000 | `0` |

The bootloader's own `.data` carries `0x044AA200` — **it runs at 72 MHz**. `verified` for the table and
the value; the 48/72/96/120/144 interpretation is `verified` arithmetic on the constants.

### 2.4 USB descriptors (`verified`, from the decompressed image)

Device descriptor at `0x20000190`:

```
12 01 00 02 00 00 00 40  bd 28 f1 ff  00 01  01 02 03 01
bLength=18  DEVICE  bcdUSB=0x0200  class=0  sub=0  proto=0  ep0=64
            idVendor=0x28BD  idProduct=0xFFF1  bcdDevice=0x0100
            iMan=1  iProd=2  iSerial=3  bNumConfigurations=1
```

This is the first static confirmation of the `28BD:FFF1` identity that was reached live, and it is the
answer to *where* that VID:PID comes from: it is a **compressed `.data` byte array**, not flash
constant data. `verified`.

HID report descriptor at `0x20000000`, 69 bytes:

```
06 00 ff   Usage Page (0xFF00)        81 00   Input  (Array, 64 bytes)
09 01      Usage 1                    19 01   Usage Min 1
a1 01      Collection (Application)   29 40   Usage Max 0x40
19 01      Usage Min 1                91 00   Output (Array, 64 bytes)
29 40      Usage Max 0x40             c0      End Collection
15 00       Logical Min 0
26 ff 00    Logical Max 255           05 01 09 06 a1 01 85 06 …   second collection:
75 08       Report Size 8               Generic Desktop / Keyboard, Report ID 6
95 40       Report Count 64
```

`Usage Page 0xFF00`, `Usage 1`, 64-byte Input and 64-byte Output **is exact agreement** with the live
enumeration (`usage FF00:0001`, in 64, out 64). `verified`.

Configuration descriptor at `0x200001e0`: `09 02 42 00 02 01 00 80 23` — `wTotalLength = 0x42`,
2 interfaces, `bMaxPower` byte `0x23` (70 mA / 2). Two interface descriptors follow, one HID class with
a 9-byte HID descriptor and endpoint `0x81` (interrupt IN, 8 bytes, 3 ms), the other with endpoints
`0x82` and `0x02` at **64 bytes** — the command/response pair. `verified`.

### 2.5 Command dispatcher

Path, all `verified`:

```
EP 0x02 OUT (64 B)  ->  sub_8001D60 / sub_8001DCC   (USB core -> class)
                    ->  sub_8003190(buf, len)       (class dataOut)
                    ->  sub_8002B40(queue, buf, len) enqueue into ring 0x20001a12
main loop           ->  sub_8002BF0                 drain + frame + dispatch
```

`sub_8002BF0` (626 B) is the whole protocol engine. Per byte it runs an escape state machine over the
byte set `{0x01, 0x04, 0x10}` with `0x10` as the prefix (the mirror of the TX stuffer `sub_80031A0`),
assembles the frame at `0x20000DD0`, and then:

```
frame = { u16 total_len ; u8 cmd ; ...payload... ; u16 crc16 }
crc16 = sub_80025AC(frame_data, total_len - 2)      ; reject on mismatch
```

The five commands (`verified` — TBB table at `0x08002D04`, resolved arithmetically):

| cmd | handler | action | reply `{cmd, …}` |
| --- | --- | --- | --- |
| 1 | `0x08002d0a` | none | `{1, 0x01, 0x00}` — status 1, state 0 |
| 2 | `0x08002d16` | persist param 1 = 3, then `sub_80023F8(0x08003800, 0x6f)` = **erase 111 × 1 KiB from `0x08003800`** | `{2, 0x01}` |
| 3 | `0x08002d36` | chunked **program** | `{3, 0x01}` |
| 4 | `0x08002e1e` | **range CRC-16** over `(u32 addr, u16 len)` | `{4, crc_lo, crc_hi}` |
| 5 | `0x08002e34` | `sub_8002BAC()` — clear state, USB deinit, **jump to app** | none (device leaves DFU) |
| other | `0x08002e44` | reject | `{cmd, 0x00}` |

Command 1's reply is `{cmd, status, state}` with `status = 0x01`, `state = 0x00` — **exactly** the
`Boot state: ready (status 0x01, state 0x00)` line the vendor tool printed. `verified`.

Command 3's chunk header, `verified` from the dispatch body:

```
u8  chunk_len
u16 segment          (big-endian; becomes the high 16 bits of the running address)
u8  type             0 = program, 2 = reset running address, 4 = set high word, other = clear
u8  data[chunk_len]
u8  sum8             (over chunk_len + 5 bytes; the write is skipped if the sum ≠ 0 mod 256)
```

Program path per word: `sub_80024A6(addr, value)` = `sub_8000638` (FPEC key `0x45670123` /
`0xCDEF89AB`) → `sub_80005F0` (`FLASH_CR |= PG`, store, wait) → `sub_8000ACE` (relock). `verified`.

Command 4 reads **flash directly**, not through any buffer: `sub_80025AC(addr, len)` is entered with the
frame's own `u32` address and dereferences it byte by byte. `verified`.

Response path: `sub_80031A0` appends the CRC-16 and byte-stuffs into the 64-byte report at
`0x200015A4`; `sub_800316C` → `sub_8002F40` sends it on EP `0x82`. `verified`.

### 2.6 Flash routines

| function | role | grade |
| --- | --- | --- |
| `sub_8000638` | FPEC unlock (`KEYR = 0x45670123`, `0xCDEF89AB`) | verified |
| `sub_800066E` / `sub_8000580` | status wait / status classify (BSY, and two error bits) | verified |
| `sub_800051C(addr)` | **erase one 1 KiB page** — `FLASH_CR |= PER`, `FLASH_AR = addr`, `FLASH_CR |= STRT` | verified |
| `sub_80005B0(addr, byte)` | **program one byte/word** — `FLASH_CR |= PG`, `*addr = v`, wait | verified |
| `sub_80005F0(addr, value)` | program one word | verified |
| `sub_80024A6` / `sub_8002456` / `sub_8002486` | unlock + program + relock wrappers; `sub_8002486` masks interrupts | verified |
| `sub_80023F8(base, pages)` | erase `pages` consecutive 1 KiB pages | verified |
| `sub_8002378(dst, src, len)` | **erase the pages spanning `dst`, then program `len` bytes from `src`** — not a `memcpy` | verified |

Register literals present in the bootloader, exhaustively: `0x40022000`, `0x40022004`,
`0x4002200c`, `0x40022010` (FPEC), `0x40021000/04/14/18/1c` (RCC), `0x40010800` (GPIOA),
`0x40010000/400/414` (AFIO), `0x40007050` (unidentified), `0x1ffff7e8` (UID). **Nothing else.**

---

## 3. The five questions

### 3a. Is there a `read`/`dump` (flash → USB)? **No. `verified`.**

There is no such command. The framed protocol has exactly five commands (§2.5) and the only one that
touches flash read is the CRC. Independently:

- The only three call sites of the block-transfer helper `sub_8002378` are the parameter compaction
  (`0x080028c2`, `0x080028de`) and one call in `main` whose destination is RAM (`0x08002a26`).
- The only flash-reading loops in the image are the parameter lookups `sub_80026AC` / `sub_80026D0`
  (32-byte records at `0x0801C000`) and the compaction `sub_8002854`.
- No function copies flash into `0x200011ba` (response buffer), `0x200015a4` (report buffer) or the
  ring `0x20001a12`.

**Consequence, and it is the load-bearing one for the campaign.** The vendor tool's `read` is
documented as *"recovering bytes through READ_CRC"*. A **1-byte range CRC under this algorithm is a
bijection**: with `init = 0`, `crc = f(byte)` is one-to-one over the 256 byte values. So every byte of
flash can be recovered *one query at a time* through command 4, and the tool's `--double-read` is one
more query per byte. The arithmetic closes: 131 072 bytes in 520 s is 252 queries/s, i.e. **3.97 ms per
request**, which is a HID interrupt-IN at a 4 ms report interval. That is a mechanism, not a guess about
intent. Grade: `verified` for the absence of a read command and for the bijection; `inference` that the
tool uses it this way.

The recovered 131 072-byte image is therefore **not** the product of a read command that can be
inspected for read-out protection behaviour. It is the product of a CRC oracle. That is a different
kind of instrument and it deserves its own line in the campaign record.

### 3b. Does it enforce a read-out-protection check, or does it just read? **`verified`: neither.**

There is nothing to enforce, because there is no read. The bootloader never touches `FLASH_OBR`
(`0x4002201c`) or any option-byte register: the complete set of FPEC literals is `0x40022000`,
`0x40022004`, `0x4002200c`, `0x40022010`. There is no RDP test, no `0x1FFFF800` option-byte read, no
branch on a protection bit anywhere in the 12.4 KiB. `verified` negative.

So `read-out protection state` — still listed as not established in the first-read dossier — **cannot
be observed by this bootloader at all**. It is not a property of this image. Enumerating it would need
a different instrument (vendor updater, SWD, or the application itself).

### 3c. Any string, table or constant identifying the silicon, the IC model, or "IC 902"?

**Silicon: yes, and it is unambiguous. `verified`.**

The decompressed `.data` at `0x20000068..0x20000116` is a UTF-16LE descriptor block whose `bLength`
fields are patched at run time by `sub_8003034`. Its text, in place:

```
0x2000006a  "HK O_000000000000"
0x20000090  "_Hanvon Ugee"
0x200000a8  "_Boot Loader"
0x200000c8  "_20211206(xxxxxx)"
0x200000ea  "_AT32F415_BootLoader"
```

Read as one identity it is `HK O_000000000000_Hanvon Ugee_Boot Loader_20211206(xxxxxx)_AT32F415_BootLoader`.
That is the vendor (`Hanvon Ugee`), the product (`Boot Loader`) — which is the exact string the vendor
tool prints — a build date (`2021-12-06`), and the **part number `AT32F415`**.

Three independent corroborations of AT32F415, all `verified`:

1. The serial-number descriptor getter `sub_80016e0` reads the 12-byte unique ID from **`0x1FFFF7E8`**,
   sums the first two words and returns empty when the sum is zero, then emits 24 hex characters into a
   `bLength = 0x1A` string descriptor. `0x1FFFF7E8` is the STM32F1-family UID address and is where the
   AT32F415 keeps its UID.
2. The full peripheral map in §2.6 is the STM32F1-compatible Artery map — `0x40022000` FPEC,
   `0x40021000` RCC, `0x40010800` GPIOA, `0x40010000` AFIO with `EXTICR4` at `0x40010414`.
3. The FPEC unlock sequence `0x45670123`/`0xCDEF89AB` and `FLASH_CR` bit assignments (`PG = bit0`,
   `PER = bit1`, `STRT = bit6`) are the Artery/STM32F1 sequence.

Also `verified`, from the inline literal pool (not compressed, because string literals go to `.text`):
`"ArteryTek"`, `"Custom HID"`, `"HID Config"`, `"HID Interface"` — the Artery SDK `usbd_hid` demo string
set, unchanged.

**"IC 902": `verified` absent.** A literal scan of all 131 072 bytes at minimum length 4, plus the full
decompression of both RW regions, finds no `IC`, no `902`, no `IC 902`, no `IC902`, no `IT850B`, and no
`UG904`/`BPH0813B`/`Deco MW` in the bootloader. The `info` reply is two payload bytes. `IC 902` is the
vendor tool's own label for this VID:PID family, held in the tool's database, not in the device.

**Answer to the campaign's framing question:** "IC 902" is a tool-side name. The silicon is an
**AT32F415**, the updater is a Hanvon Ugee build dated 2021-12-06, and the descriptor set has been left
at the Artery demo defaults (`ArteryTek` / `Custom HID`), which is why a live string read only ever
showed the Artery identity and never the product identity — the product identity is in
`0x20000090`-adjacent compressed RAM, reachable only through a string index the tool does not request.

### 3d. Is there a CRC/checksum, and is it the one the tool calls? **Implemented, correct, and the 0x0000 is a length-field truncation. `verified`.**

Two distinct checksums exist; do not conflate them.

**Parameter-record checksum — `sub_80025EC`, 8-bit.** Sum of the first 31 bytes of a 32-byte record,
stored at byte `0x1f`, with `0xff` as the validity marker at byte `0x1e`. Used by `sub_80026AC`,
`sub_80026D0` and `sub_8002854` on the `0x0801C000` table. `verified`.

**Frame and range CRC — `sub_80025AC`, 16-bit.** This is a **real CRC-16/CCITT**, nibble-at-a-time:

```
crc = 0                                    ; init 0x0000
for each byte b:
    crc = ((crc << 4) & 0xffff) ^ tbl[((crc >> 12) & 0xf) ^ (b >> 4)]
    crc = ((crc << 4) & 0xffff) ^ tbl[((crc >> 12) & 0xf) ^ (b & 0xf)]
return crc                                 ; 16 bits, no reflection, no final XOR
```

with the 16-entry table at **`0x0800324a`**: `0000 1021 2042 3063 4084 50a5 60c6 70e7 8108 9129 a14a
b16b c18c d1ad e1ce f1ef`, i.e. polynomial `0x1021`. `verified` from both the table bytes and the loop.
This is CRC-16/CCITT-FALSE with a zero initial value (sometimes labelled XMODEM). The same routine is
the frame trailer check, so it runs on **every** command and cannot be dead code. `verified`.

**Why the device answered `0x0000` for a whole-image range query — the answer, and it is a bug in the
request, not in the firmware.** The length is parsed with a **16-bit** load:

```
0x08002e1e   LDRH.W R1, [R11, #7]      ; u16 length
0x08002e22   LDR.W  R0, [R11, #3]      ; u32 address
0x08002e26   BL     sub_80025AC
```

and `sub_80025AC` begins with a zero-length short circuit:

```
0x080025ae   LDR  R2, =0x0800324a      ; the table
0x080025b2   LSLS R4, R1, #0x10        ; R4 = len << 16
0x080025b4   ITT  EQ
0x080025b6   UXTHEQ R0, R3             ; return 0
0x080025b8   POPEQ {R4,R5,R7,PC}
```

A 128 KiB request is `0x20000`. Truncated to 16 bits it is `0x0000`. The routine therefore returns
**0x0000 immediately, without reading a single flash byte**. That is precisely what the tool printed,
twice. The CRC is neither broken nor stubbed; the request overflows a 16-bit field and lands exactly on
the zero-length fast path. `verified` from the code plus the arithmetic.

Practical rule this imposes: **a range-CRC query on this bootloader is valid only for `len ≤ 0xFFFF`,
and the correct comparison for a 128 KiB image is 32 sequential 4 KiB queries, not one query.**

One open discrepancy, `unknown`: this implementation over `dump2.bin` returns `0x50E5`, while the tool's
`Local CRC16/XMODEM` line reported `0x86FF`. None of six standard CRC-16 parameterisations (XMODEM 0000,
XMODEM FFFF, XMODEM 1D0F, KERMIT, X.25, MODBUS) reproduces `0x86FF` over the full 131 072 bytes, nor
over the first 0x44 KiB. Either the tool's local CRC covers a different byte span than the whole file,
or the tool uses a different algorithm than the one it names. It does not change the device-side
finding, but it means the dump's "verified" status cannot be reconstructed from the tool's own label.

### 3e. Does it reference the application region? **Yes, and the gate is a stack-pointer test. `verified`.**

`dword_8003800` — the dword **at** `0x08003800` — is referenced from a literal at `0x08002AF4` (inside
`main`), `0x08002BE8` (inside `sub_8002BAC`) and `0x08002E80` (inside `sub_8002E88`). It reads
`0x200046C0`, which is the application's initial stack pointer; `+4` reads `0x08003984`, its reset
vector. `verified`.

**The jump, `sub_8002710`:**

```
r0 = 0x08003800
if ((*(u32*)r0 & 0x2ffe0000) != 0x20000000) return     ; no plausible app -> stay in bootloader
r1 = *(u32*)(r0 + 4)                                   ; app reset vector (thumb bit included)
[0x20000268] = r1 ; [0x2000026c] = r1
PSP     = *(u32*)r0
CONTROL = 0
ISB
MSP     = *(u32*)r0
BX      r1
```

There is **no** version check, no checksum of the application, no length check and no signature. The
only gate is "bits 29:17 of the word at `0x08003800` equal `0x20000000`". Any content with a
plausible RAM stack pointer there receives control. `verified`; worth naming in the plan's destruction
analysis.

The same test appears in `main` (`0x08002abe..0x08002acc`) and in `sub_8002BAC`, the `exit-dfu` body:

```
sub_8002BAC:  if (state) { state = 0 ; sub_800292C(1) ; sub_8002630(1) }
              if ((*(u32*)0x08003800 & 0x2ffe0000) == 0x20000000) sub_8002E88()   ; USB deinit
              return sub_8002710()                                                  ; jump
```

**Bounds, `verified`:** the program path rejects a chunk whose running address plus 5 exceeds `0x1C800`
measured from `0x08003800` — i.e. the app window is `0x08003800..0x0801FFFF`, closing exactly on the map
the tool reports. The `erase` command issues `sub_80023F8(0x08003800, 0x6f)` = 111 pages = 113 664
bytes, ending at **`0x0801F400`**; the top 3 KiB `0x0801F400..0x0801FFFF` is **not** erased by that
command. `verified` arithmetic.

**Boot-state persistence — and it is not where the map says.** `main` reads the boot state as
`sub_800290C(1)` = "parameter id 1" from a **32-record × 32-byte table at `0x0801C000`**:

```
record[0]       parameter id
record[1..28]   data, ≤ 28 bytes
record[0x1d]    data length
record[0x1e]    0xFF  validity marker
record[0x1f]    sum8 over record[0..0x1e]      (sub_80025EC)
```

Lookup: `sub_80026D0(id)`; free-slot find: `sub_80026AC`; write: `sub_800292C(id, buf, len)` which stages
in `0x20000239`, writes one 32-byte record, then compacts through the scratch page at `0x0801C400`
(`sub_8002854`). `verified`.

So the `0x0801C000` block that both the tool's map *and* the application treat as settings lives
**inside** the app window, and the `erase` command wipes it: 111 pages from `0x08003800` covers
`0x0801C000..0x0801C3FF`. The 2025-11-11 version record the first read found at `0x0801C000` is one of
those 32-byte records. `verified`.

**RAM overlap, `verified`:** the bootloader's SP is `0x20001e20` and the application's is `0x200046C0`;
both images place their `.data` at `0x20000000`. The application's RAM image is
`0x20000000..0x200046C0` (18 112 bytes) and the bootloader's is `0x20000000..0x20001e20`, so **the
bootloader's entire RAM footprint is inside the application's**. Nothing in the bootloader preserves it
across the jump.

One path looks like it was *meant* to clear that RAM and does not: in boot state 2 the bootloader calls
`sub_8002378(appSP, appSP + 0xE000, progress)`, which is the **erase-and-program** helper, aimed at
`0x200046C0`. `sub_800051C` rejects the address through its `> 0x0807FFFF` branch and the call is a
no-op. `verified` mechanism; `inference` that the intent was a clear.

**A range test that is not the one you would expect, `verified` bytes, `unknown` intent:** both the erase
and the program helpers branch on

```
(addr + 0xF8003B01) >> 11 <= 8      ; i.e. addr <= 0x08000CFE
```

and the two branches issue the **identical** FPEC erase sequence; they differ only in which completion
poll they use (`sub_8000ABA` vs `sub_8000B68`). `0xF8003B01` is the literal at `0x080001C0`, which IDA
named `ERRFR_16`. It is not a protection gate — both branches write. What the boundary `0x08000D00`
corresponds to physically is `unknown`.

---

## 4. The digitiser controller: nothing. `verified` negative.

This is the answer the campaign should carry forward, and it is a clean one.

The bootloader's complete peripheral set, taken from every `0x4xxxxxxx` literal in the
`0x08000000..0x08003800` range:

```
0x40010000  0x40010400  0x40010414     AFIO / EVCR / EXTICR4
0x40010800                            GPIOA   (PA11/PA12 for USB, and 4 input pins read by main)
0x40021000  0x40021004  0x40021014
0x40021018  0x4002101c                RCC CR / CFGR / AHBENR / APB2ENR / APB1ENR
0x40022000  0x40022004  0x4002200c
0x40022010                            FPEC ACR / KEYR / SR / CR
0x40007050                            one byte, bit 2, in SystemInit — unidentified
0xe000e010..0xe000e018                SysTick
0x1ffff7e8                            UID
```

**No USART. No SPI. No I2C. No ADC. No timer other than SysTick. No second UART. No panel-init
sequence. No register map. No protocol table.** `verified` by exhaustive literal enumeration over the
whole boot region, and corroborated by the function inventory: 210 functions, none of which
initialises a serial peripheral.

Therefore:

- The bootloader **cannot** interrogate, re-initialise or restore the digitiser controller. Its only
  relationship with the panel is that it does not have one.
- Nothing in the bootloader bears on the digitiser controller's identity, its 19200 8N1 link, or the
  58-case frame parser. That identity has to come from the runtime firmware, and the campaign has
  already established the USART2 path there.
- The only state the bootloader and the application share is the 32-record parameter table at
  `0x0801C000` and RAM `0x20000000..0x20001e20`. Recovery reasoning can rely on those two and on
  nothing else.

One corollary worth writing down for the plan: because `0x0801C000` sits inside the erase window, a
failed update does not only lose the application — it loses the parameters, including whatever the
application's own configuration records are. `verified` from the erase count.

---

## 5. Things this analysis produced that were not asked for, and that change earlier conclusions

1. **`28BD:FFF1` is a compressed `.data` byte array, not flash constant data.** `verified`. Any future
   string or descriptor search of this image that does not decompress first will find neither the
   VID:PID nor the product string.
2. **`AT32F415` and `Hanvon Ugee` *are* in the bootloader.** `verified`. The first-read dossier's
   statement that `AT32F415`, `Hanvon Ugee` and `Deco MW` "appear nowhere in the image, in ASCII or
   UTF-16" is **correct for ASCII and wrong for the decompressed image**: `AT32F415` and
   `Hanvon Ugee` are present as UTF-16 inside the LZ stream at `0x08003298`. `Deco MW` genuinely is
   absent.
3. **`IC 902` is tool-side.** `verified` negative in firmware.
4. **The whole-range CRC failure is explained and is not an integrity signal.** `verified`: a 16-bit
   length field truncating `0x20000` to `0x0000`.
5. **The bootloader image ends at `0x08003420`**, not at the `0x080037FF` it reserves. `verified`.
6. **The application's USB stack is the same Artery library** as the bootloader's. `verified`.

---

## What this does not grant

Nothing. This dossier is evidence, not authority.

- It grants **no device access**, no read, no write, no DFU entry, and no permission to use the CRC
  oracle against XHW-01. That needs an active decision granting `device-write` and a fresh cycle.
- It grants **no recovery path**. The `exit-dfu` command (cmd 5) is `verified` to exist and `verified`
  to be the only jump-to-app path, but it has **never succeeded** on this unit; a physical replug
  remains the only proven recovery.
- It grants **no claim that the recovered 131 072-byte image is a verified backup.** The CRC-oracle
  mechanism in §3a is `inference`, the tool's local CRC constant is unreproduced (§3d `unknown`), and
  byte-level correctness of the 44 KiB region has not been established by an independent instrument.
- It grants **no read-out-protection determination.** §3b establishes only that this bootloader cannot
  observe it — not that the part is unprotected.
- It grants **no firmware capacity conclusion.** The `0x0807FFFF` bound in `sub_800051C` is a code
  constant and `verified`; whether the silicon is 128 KiB or 256 KiB is `unknown` and is not settled by
  it.
- It grants **no digitiser finding.** §4 is a verified negative inside `0x08000000..0x08003800` and says
  nothing about the runtime firmware.
- It grants **no licence to write to `0x0801C000`**, no interpretation of the parameter ids beyond
  id 1 = boot state, and no authority to change the boot-state value.
- It does not supersede `XPD-RES-2026-12-06-first-flash-read`, `XPD-RES-2026-12-06-campaign-synthesis`
  or `XPD-RES-2026-12-06-ic904-bootloader-identification`; where they disagree with §5 the byte-level
  evidence here wins, and the disagreement is named rather than resolved by fiat.
