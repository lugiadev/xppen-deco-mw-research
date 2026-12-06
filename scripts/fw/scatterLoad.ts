// origin: new — Keil C-runtime scatter-load decompressor, reimplemented from the firmware.
//
// Why this exists: every literal search in the first six passes of this investigation was structurally
// doomed. The firmware does not store its initialised data in flash in plain form — it stores it
// COMPRESSED and decompresses it into RAM before `main` runs. That is why no baud literal exists, why
// the 91-byte USB configuration descriptor has no byte signature anywhere, and why no contiguous run of
// code pointers exists for the EXINT handler table. The data is there; it is just not readable by grep.
//
// Mechanism, read from the image:
//   sub_8003DE8  walks a table of 16-byte entries from 0x0800A810 to 0x0800A82F (two entries):
//                  entry = { src, dst, len, decompress_fn }
//                for each: R0=src, R1=dst, R2=len, then BLX decompress_fn
//   sub_8003E0C  the decompressor (entry 0's fn)
//   sub_8004C4->  a plain word-copy used by entry 1 (stack region)
//
// Entry 0: src 0x0800A830, dst 0x20000000, len 0x488, fn sub_8003E0C.
// That 0x488-byte region holds every runtime object this investigation has been unable to read:
//   +0x000  USART2 config   (baud lives here)
//   +0x010  USART3 config
//   +0x070  USB configuration descriptor (91 bytes, bInterval lives here)
//   +0x1C0  USB driver interface table (the slot sub_8009D54 calls)
//   +0x250  USB callback table     +0x26C  USB config table
//
// Decompressor logic, transcribed instruction by instruction from 0x08003E0C:
//   ctrl      = *src++
//   litLen    = ctrl & 7        ; 0 means "read the next byte"
//   matchLen  = ctrl >> 4       ; 0 means "read the next byte"
//   repeat (litLen-1) times:    *dst++ = *src++
//   if (ctrl & 8) { dist = *src++ ; copy (matchLen+2) bytes from dst-dist }
//   else          { write matchLen zero bytes }
//   until dst == dst + len
//
// Usage:
//   bun scripts/fw/scatterLoad.ts            # decompress and summarise
//   bun scripts/fw/scatterLoad.ts --dump     # also hex-dump key regions
//
// Analysis only. Reads the working-copy image; never the archive.

const IMAGE = ".scratch/fw/work/dump2.bin";
const BASE = 0x08000000;

const TABLE_START = 0x0800a810;
const TABLE_END = 0x0800a830; // exclusive; 2 entries of 16 bytes

type Entry = { src: number; dst: number; len: number; fn: number };

function decompress(img: Uint8Array, srcAddr: number, dst: Uint8Array, len: number) {
  let si = srcAddr - BASE;
  let di = 0;
  const dstEnd = len;

  const guard = 8_000_000; // bound the loop; a malformed blob must not hang the tool
  let steps = 0;

  while (di < dstEnd) {
    if (++steps > guard) throw new Error(`decompression exceeded ${guard} steps at dst+0x${di.toString(16)}`);

    const ctrl = img[si++];

    let litLen = ctrl & 7;
    if (litLen === 0) litLen = img[si++];

    let matchLen = ctrl >> 4;
    if (matchLen === 0) matchLen = img[si++];

    // literal run: the ARM loop decrements first, so a length of L copies L-1 bytes
    let r3 = litLen - 1;
    while (r3 > 0) {
      if (di >= dstEnd) break;
      dst[di++] = img[si++];
      r3--;
    }

    if (ctrl & 8) {
      // back reference
      const dist = img[si++];
      let p = di - dist;
      let r2 = matchLen + 2;
      r2 -= 1;
      while (r2 >= 0) {
        if (di >= dstEnd) break;
        // overlapping copies are allowed and intended (run-length style expansion)
        dst[di++] = dst[p++];
        r2--;
      }
    } else {
      // zero fill
      let r2 = matchLen;
      r2 -= 1;
      while (r2 >= 0) {
        if (di >= dstEnd) break;
        dst[di++] = 0;
        r2--;
      }
    }
  }
  return { consumed: si - (srcAddr - BASE) };
}

const img = new Uint8Array(await Bun.file(IMAGE).arrayBuffer());
const dv = new DataView(img.buffer);

const entries: Entry[] = [];
for (let a = TABLE_START; a < TABLE_END; a += 16) {
  const o = a - BASE;
  entries.push({
    src: dv.getUint32(o, true),
    dst: dv.getUint32(o + 4, true),
    len: dv.getUint32(o + 8, true),
    fn: dv.getUint32(o + 12, true),
  });
}

const showDump = process.argv.includes("--dump");

for (const [i, e] of entries.entries()) {
  console.log(`entry ${i}: src=0x${e.src.toString(16)} dst=0x${e.dst.toString(16)} len=0x${e.len.toString(16)} fn=0x${e.fn.toString(16)}`);

  if (e.fn !== 0x08003e0c) {
    console.log("  (not the decompressor — plain copy or zero-init; not expanded here)");
    continue;
  }

  const out = new Uint8Array(e.len);
  const r = decompress(img, e.src, out, e.len);
  console.log(`  decompressed ${e.len} bytes, consumed ${r.consumed} compressed bytes`);

  const dout = new DataView(out.buffer);
  const u32 = (off: number) => dout.getUint32(off, true);

  // --- the objects this campaign could not read ---
  console.log(`  [0x000] USART2 cfg  baud=${u32(0x00)}  (+4=0x${u32(0x04).toString(16)} +8=0x${u32(0x08).toString(16)} +C=0x${u32(0x0c).toString(16)})`);
  console.log(`  [0x010] USART3 cfg  baud=${u32(0x10)}  (+14=0x${u32(0x14).toString(16)} +18=0x${u32(0x18).toString(16)} +1C=0x${u32(0x1c).toString(16)})`);

  const descOff = 0x70 - e.dst + e.dst - 0x20000000; // 0x70
  const desc = out.slice(0x70, 0x70 + 0x5b);
  console.log(`  [0x070] config descriptor, first 9 bytes: ${Array.from(desc.slice(0, 9)).map((x) => x.toString(16).padStart(2, "0")).join(" ")}`);
  console.log(`          wTotalLength=${desc[2] | (desc[3] << 8)} bNumInterfaces=${desc[4]} bmAttributes=0x${desc[7].toString(16)} bMaxPower=${desc[8]}`);
  // walk the descriptor
  let p = 0;
  while (p < desc.length) {
    const bLength = desc[p];
    const bType = desc[p + 1];
    if (bLength === 0) break;
    if (bType === 0x05) {
      const addrB = desc[p + 2];
      const attr = desc[p + 3];
      const mps = desc[p + 4] | (desc[p + 5] << 8);
      const interval = desc[p + 6];
      console.log(`          ENDPOINT 0x${addrB.toString(16).padStart(2, "0")} attr=0x${attr.toString(16)} wMaxPacketSize=${mps} bInterval=${interval}`);
    } else if (bType === 0x04) {
      console.log(`          INTERFACE ${desc[p + 2]} alt=${desc[p + 3]} eps=${desc[p + 4]} class=0x${desc[p + 5].toString(16)} sub=0x${desc[p + 6].toString(16)} proto=0x${desc[p + 7].toString(16)}`);
    } else if (bType === 0x21) {
      console.log(`          HID desc bcdHID=0x${(desc[p + 2] | (desc[p + 3] << 8)).toString(16)} reportDescLen=${desc[p + 7] | (desc[p + 8] << 8)}`);
    }
    p += bLength;
  }

  console.log(`  [0x1C0] driver interface table (12 dwords):`);
  for (let k = 0; k < 12; k++) {
    const v = u32(0x1c0 + k * 4);
    const mark = k === 5 ? "   ← slot +0x14, the one sub_8009D54 calls" : "";
    console.log(`          +0x${(0x14 * 0 + k * 4).toString(16).padStart(2, "0")}  0x${v.toString(16).padStart(8, "0")}${mark}`);
  }

  console.log(`  [0x250] callback table (8 dwords): ${Array.from({ length: 8 }, (_, k) => "0x" + u32(0x250 + k * 4).toString(16)).join(" ")}`);
  console.log(`  [0x26C] config table   (8 dwords): ${Array.from({ length: 8 }, (_, k) => "0x" + u32(0x26c + k * 4).toString(16)).join(" ")}`);

  // does anything look like the digits 19200 elsewhere?
  for (let off = 0; off + 4 <= out.length; off += 4) {
    if (u32(off) === 19200) console.log(`  *** 19200 (0x4B00) found at region offset 0x${off.toString(16)} → RAM 0x${(e.dst + off).toString(16)}`);
  }

  if (showDump) {
    for (const [label, start] of [["USART cfgs", 0x00], ["config descriptor", 0x70], ["driver table", 0x1c0]] as const) {
      console.log(`\n  --- ${label} @ RAM 0x${(e.dst + start).toString(16)} ---`);
      const n = label === "config descriptor" ? 0x5b : 0x30;
      for (let i = 0; i < n; i += 16) {
        const row = Array.from(out.slice(start + i, Math.min(start + i + 16, start + n)));
        const hex = row.map((x) => x.toString(16).padStart(2, "0")).join(" ");
        const asc = row.map((x) => (x >= 32 && x < 127 ? String.fromCharCode(x) : ".")).join("");
        console.log(`  0x${(e.dst + start + i).toString(16)}  ${hex.padEnd(47)} ${asc}`);
      }
    }
  }
}
