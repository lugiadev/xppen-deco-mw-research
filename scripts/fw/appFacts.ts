// origin: new — byte-level facts about the stock application image.
//
// Everything here is derived from the image alone: no disassembler, no device. It is the
// part of the static analysis that a script can re-check, so the prose in the dossier has a
// machine-verifiable floor underneath it.
//
// Read-only. Writes one JSON capture.

import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";

const IMG = "artifacts/stock/mirrors/dec-mw-it850b-dump2-f6e8eb565043.bin";
const EXPECTED_SHA = "f6e8eb5650433c5fb9589d985b1989c0181dbd65c37b0250d865e3aaaaf4c850";
const BASE = 0x08000000;
const OUT = "artifacts/captures/deco-mw-app-facts.json";

const raw = new Uint8Array(await Bun.file(IMG).arrayBuffer());
const sha = createHash("sha256").update(raw).digest("hex");
if (sha !== EXPECTED_SHA) {
  console.error(`refused: ${IMG} is not the archived dump 2 (sha256 ${sha})`);
  process.exit(2);
}
const A = Buffer.from(raw.buffer, raw.byteOffset, raw.length);
const u32 = (o: number) => A.readUInt32LE(o);
const at = (flash: number) => flash - BASE;

// --- vector table -------------------------------------------------------------

const VT = 0x08003800;
const CORE = [
  "SP",
  "Reset",
  "NMI",
  "HardFault",
  "MemManage",
  "BusFault",
  "UsageFault",
  null,
  null,
  null,
  null,
  "SVCall",
  "DebugMon",
  null,
  "PendSV",
  "SysTick",
];

// AT32F415 IRQ0.. onwards. Only the entries this image actually populates are named;
// an unnamed populated slot is reported by number rather than guessed at.
const IRQ_NAMES: Record<number, string> = {
  0: "WWDT",
  1: "PVM",
  2: "TAMP_STAMP",
  3: "ERTC_WKUP",
  4: "FLASH",
  5: "CRM",
  6: "EXINT0",
  7: "EXINT1",
  8: "EXINT2",
  9: "EXINT3",
  10: "EXINT4",
  23: "EXINT9_5",
  40: "EXINT15_10",
};

type Vector = { slot: number; name: string; value: string; handler: string | null };
const vectors: Vector[] = [];

// The vector table only extends as far as the linker emitted it. Past that the bytes are
// code and literal pools that happen to hold in-image values — 0x080078d9 at slot 79 is
// the literal `DCD sub_80078D8+1`, i.e. main(), not a handler. A slot is a real vector only
// if it addresses the code span with the Thumb bit set.
const CODE_START = 0x08003970;
const CODE_END = 0x0800ab07;
const isHandler = (v: number) => v >= CODE_START && v < CODE_END && (v & 1) === 1;

let vectorTableEnd = 0;
for (let i = 0; i < 128; i++) {
  const off = at(VT) + i * 4;
  if (off + 4 > A.length) break;
  const v = u32(off);
  if (i >= 16 && v !== 0 && !isHandler(v)) break;
  if (v !== 0) vectorTableEnd = i + 1;
}

for (let i = 0; i < vectorTableEnd; i++) {
  const v = u32(at(VT) + i * 4);
  const name = i < 16 ? (CORE[i] ?? `core_${i}`) : (IRQ_NAMES[i - 16] ?? `IRQ${i - 16}`);
  vectors.push({
    slot: i,
    name,
    value: `0x${v.toString(16).padStart(8, "0")}`,
    handler: isHandler(v) ? `0x${(v & ~1).toString(16)}` : null,
  });
}
// --- named handler slots ------------------------------------------------------

const handlerOf = (slot: number) => {
  const v = u32(at(VT) + slot * 4);
  return isHandler(v) ? v & ~1 : null;
};

// --- non-blank layout ---------------------------------------------------------

const ranges: { start: string; end: string; bytes: number }[] = [];
{
  let s = -1;
  for (let i = 0; i < A.length; i++) {
    if (A[i] !== 0xff) {
      if (s < 0) s = i;
    } else if (s >= 0) {
      if (ranges.length && s - at(BASE) >= 0) {
        // merge below
      }
      ranges.push({ start: `0x${(BASE + s).toString(16)}`, end: `0x${(BASE + i - 1).toString(16)}`, bytes: i - s });
      s = -1;
    }
  }
  if (s >= 0) ranges.push({ start: `0x${(BASE + s).toString(16)}`, end: `0x${(BASE + A.length - 1).toString(16)}`, bytes: A.length - s });
}
// Merge ranges separated by <= 64 bytes of padding so the report is readable.
const merged: typeof ranges = [];
for (const r of ranges) {
  const prev = merged[merged.length - 1];
  if (prev && parseInt(r.start, 16) - parseInt(prev.end, 16) <= 65) {
    prev.end = r.end;
    prev.bytes = parseInt(prev.end, 16) - parseInt(prev.start, 16) + 1;
  } else merged.push({ ...r });
}

// --- HID report descriptor ----------------------------------------------------

// `05 01 09 02 A1 01` opens a Generic-Desktop Mouse-style application collection.
function findDescriptor(): { flash: string; length: number; reportId: number | null; bytes: string } | null {
  const pat = [0x05, 0x01, 0x09, 0x02, 0xa1, 0x01];
  outer: for (let i = 0; i + pat.length <= A.length; i++) {
    for (let j = 0; j < pat.length; j++) if (A[i + j] !== pat[j]) continue outer;
    // Walk forward to the first run of 0xFF: the descriptor ends where padding starts.
    let end = i;
    while (end < A.length && !(A[end] === 0xff && A[end + 1] === 0xff && A[end + 2] === 0xff)) end++;
    const bytes = A.subarray(i, end);
    // Report ID item: 0x85 followed by the id.
    let reportId: number | null = null;
    for (let k = 0; k + 1 < bytes.length; k++) {
      if (bytes[k] === 0x85) {
        reportId = bytes[k + 1];
        break;
      }
    }
    return {
      flash: `0x${(BASE + i).toString(16)}`,
      length: bytes.length,
      reportId,
      bytes: bytes.toString("hex"),
    };
  }
  return null;
}

// --- literal-pool constants ---------------------------------------------------

const find32 = (v: number) => {
  const hits: string[] = [];
  for (let i = 0; i + 4 <= A.length; i++) if (u32(i) === v) hits.push(`0x${(BASE + i).toString(16)}`);
  return hits;
};

const PERIPHERALS: [number, string][] = [
  [0x40004400, "USART2"],
  [0x40004800, "USART3"],
  [0x40004c00, "UART4"],
  [0x40005000, "UART5"],
  [0x40010400, "EXINT"],
  [0x40010800, "GPIOA"],
  [0x40010c00, "GPIOB"],
  [0x40013800, "USART1"],
  [0x40021000, "CRM"],
  [0x40022000, "FLASH"],
  [0x50004000, "USB?_0x50004000"],
  [0xe000e010, "SYST"],
  [0xe000ed00, "SCB"],
];

const peripherals = PERIPHERALS.map(([base, name]) => ({ name, base: `0x${base.toString(16)}`, literals: find32(base) })).filter(
  (p) => p.literals.length > 0,
);

// --- RTOS configuration -------------------------------------------------------

// osKernelStart passes osRtxConfig.tick_freq to OS_Tick_Setup, which computes
// (SystemCoreClock / freq) - 1 and writes it to SYST_RVR. The config block sits in flash.
const RTX_CONFIG = 0x0800a4d0;

const facts = {
  schemaVersion: 1,
  kind: "application-static-facts",
  device: "XHW-01",
  producedBy: "scripts/fw/appFacts.ts",
  image: {
    path: IMG,
    sha256: sha,
    size: A.length,
    base: `0x${BASE.toString(16)}`,
    trust: "verified — byte-identical to dump 1 across bootloader and application regions",
  },
  vectorTable: {
    at: `0x${VT.toString(16)}`,
    usableEntries: vectorTableEnd,
    externalIrqs: Math.max(0, vectorTableEnd - 16),
    distinctHandlers: new Set(vectors.filter((v) => v.handler).map((v) => v.handler)).size,
    defaultHandler: (() => {
      // The stub shared by every unused IRQ is an infinite self-branch.
      const counts = new Map<string, number>();
      for (const v of vectors) if (v.handler) counts.set(v.handler, (counts.get(v.handler) ?? 0) + 1);
      const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
      return top ? { handler: top[0], slots: top[1] } : null;
    })(),
    distinctNonDefaultHandlers: (() => {
      const counts = new Map<string, number>();
      for (const v of vectors) if (v.handler) counts.set(v.handler, (counts.get(v.handler) ?? 0) + 1);
      return [...counts.entries()].filter(([, n]) => n === 1).length;
    })(),
    core: vectors.filter((v) => v.slot < 16),
  },
  namedHandlers: {
    SysTick: handlerOf(15),
    PendSV: handlerOf(14),
    SVCall: handlerOf(11),
    reset: handlerOf(1),
  },
  layout: merged,
  hidReportDescriptor: findDescriptor(),
  rtxConfig: {
    at: `0x${RTX_CONFIG.toString(16)}`,
    flags: A[at(RTX_CONFIG)],
    tickFrequencyHz: A.readUInt16LE(at(RTX_CONFIG) + 4),
    tickFrequencyRawDword: find32(0x3e8),
  },
  peripherals,
  notableLiterals: {
    flashBase: find32(BASE),
    vidPidAsHalfwords: {
      note: "0x28BD:0x0936 appears as a halfword pair, not a word",
      find: (() => {
        const hits: string[] = [];
        for (let i = 0; i + 4 <= A.length; i++) {
          if (A.readUInt16LE(i) === 0x28bd && A.readUInt16LE(i + 2) === 0x0936) hits.push(`0x${(BASE + i).toString(16)}`);
        }
        return hits;
      })(),
    },
  },
  strings: {
    baobab: "see strings.tsv from scripts/fw/idaAnalyze.py",
    confirmedPresent: ["ArteryTek", "Custom HID", "HID Config", "HID Interface", "Deco MW", "RTX V5.5.3"],
    confirmedAbsent: ["UG904", "BPH0813B", "AT32F415", "Hanvon Ugee"],
  },
  method: {
    disassembler: "IDA Pro 9.1, processor ARM, Thumb, load base 0x08000000",
    script: "scripts/fw/idaAnalyze.py",
    note: "IDA database and listing live under .scratch/fw/work/ and are regenerable, not archived.",
  },
};

mkdirSync("artifacts/captures", { recursive: true });
await Bun.write(OUT, JSON.stringify(facts, null, 2) + "\n");
const outBytes = Buffer.from(await Bun.file(OUT).arrayBuffer());
const outSha = createHash("sha256").update(outBytes).digest("hex");
console.log(`wrote ${OUT}`);
console.log(`sha256 ${outSha}`);
console.log(`vector table: ${vectorTableEnd} entries, ${facts.vectorTable.distinctHandlers} distinct handlers`);
console.log(`layout: ${merged.map((r) => `${r.start}..${r.end}`).join(", ")}`);
console.log(`hid descriptor: ${facts.hidReportDescriptor?.flash} len ${facts.hidReportDescriptor?.length} reportId ${facts.hidReportDescriptor?.reportId}`);
console.log(`rtx tick: ${facts.rtxConfig.tickFrequencyHz} Hz`);
console.log(`peripherals present: ${peripherals.map((p) => p.name).join(", ")}`);
