// origin: new — RAM write tracer for the IDA listing.
//
// Why this exists: three separate investigations stalled on the same failure. A symbol such as
// `off_20001588` or `dword_20000000` appears in the listing only on the `LDR R2,=sym` that loads its
// ADDRESS; the actual store is `STR R0,[R2]` and carries no symbol at all. Grepping the symbol finds
// the loads and makes a written variable look unwritten. That mistake produced two wrong conclusions
// (pass 3's "off_20001588 is never written", pass 5's "no baud literal exists").
//
// This tool tracks register values through straight-line code within each function and reports every
// store whose target address can be resolved into a requested range. It also reports indexed stores
// whose base is in range, because those are precisely the ones a symbol grep can never see.
//
// Usage:
//   bun scripts/fw/memAccess.ts <lo> <hi> [--all]
//     lo/hi are hex addresses, e.g. 0x20000000 0x20000200
//   --all also shows literal loads of addresses inside the range.
//
// Analysis only. Reads the working-copy listing; never the archive.

const LISTING = process.env.XPD_LISTING ?? ".scratch/fw/work/listing.txt";
const FUNCS = ".scratch/fw/work/funcs.tsv";

type Val = { a: number | null }; // a = known absolute address, null = unknown

const HEXSYM = /_(?:[0-9A-Fa-f]{6,})$/;

function symAddr(name: string): number | null {
  const m = HEXSYM.exec(name.trim());
  if (!m) return null;
  return parseInt(m[0].slice(1), 16);
}

/** Parse `[Rn,#imm]`, `[Rn,Rm]`, `[Rn,Rm,LSL#2]`, `[Rn]!`, `[Rn,#imm]!` etc. into a base + offset. */
function memOperand(ops: string): { base: string; imm: number; indexed: boolean; writeback: boolean } | null {
  const m = /\[(R\d+|SP|LR|PC)(.*?)\]/.exec(ops);
  if (!m) return null;
  const base = m[1].toUpperCase();
  let rest = m[2] ?? "";
  const writeback = /\S\]!/.test(ops) || rest.startsWith("!");
  rest = rest.replace(/^!/, "").replace(/!$/, "");
  const immM = /#(-?0x[0-9A-Fa-f]+|-?\d+)/.exec(rest);
  const imm = immM ? parseInt(immM[1].startsWith("-0x") ? "-" + immM[1].slice(3) : immM[1], 10) : 0;
  const indexed = /R\d+/.test(rest.replace(/LSL.*$/, "").trim());
  return { base, imm: Number.isFinite(imm) ? imm : 0, indexed, writeback };
}

const STORE = /^(STR|STRB|STRH|STRD|STR\.W|STRB\.W|STRH\.W|STM|STMDB|STM\.W|STREX)$/;
const LOAD_LIT = /^(LDR|LDR\.W)$/;
const ALU_ADD = /^(ADD|ADDS|ADD\.W|ADDW)$/;
const ALU_SUB = /^(SUB|SUBS|SUB\.W)$/;
const MOVE = /^(MOV|MOVS|MOV\.W|MOVW)$/;
const MOVE_REG = /^(MOV|MOVS|MOV\.W)$/;

async function main() {
  const lo = parseInt(process.argv[2], 16);
  const hi = parseInt(process.argv[3], 16);
  const showLoads = process.argv.includes("--all");

  const raw = (await Bun.file(LISTING).text()).replace(/\r/g, "");
  const lines = raw.split("\n");

  // Function name → start address, so we can reset register state at each boundary.
  const fnStart = new Map<string, number>();
  for (const row of (await Bun.file(FUNCS).text()).replace(/\r/g, "").split("\n")) {
    const p = row.trim().split("\t");
    if (p.length >= 2) fnStart.set(p[1], parseInt(p[0], 16));
  }

  let curFn = "?";
  let env = new Map<string, Val[]>();
  const findings: string[] = [];
  const loads: string[] = [];

  const set = (r: string, v: Val[]) => env.set(r.toUpperCase(), v);
  const get = (r: string): Val[] => env.get(r.toUpperCase()) ?? [{ a: null }];

  const clamp = (vs: Val[]) => {
    const out: Val[] = [];
    let sawUnknown = false;
    for (const v of vs) {
      if (v.a === null) {
        if (!sawUnknown) { out.push({ a: null }); sawUnknown = true; }
      } else if (!out.some((o) => o.a === v.a)) out.push({ a: v.a });
    }
    return out.slice(0, 8);
  };

  for (const line of lines) {
    const fnM = /^;\s-+\s(\S+)\s-+$/.exec(line);
    if (fnM) {
      curFn = fnM[1];
      env = new Map();
      continue;
    }
    const m = /^([0-9a-f]{8}) {2,}(\S+)\s*(.*)$/.exec(line);
    if (!m) continue;
    const addr = parseInt(m[1], 16);
    const mnemonic = m[2];
    const ops = (m[3] ?? "").split(";")[0].trim();
    if (!ops && !STORE.test(mnemonic)) continue;

    // --- value tracking -------------------------------------------------
    const lit = /^([Rr]\d+|R1[0-2]),\s*=(\S+)$/.exec(ops);
    if (lit && LOAD_LIT.test(mnemonic)) {
      const a = symAddr(lit[2]);
      if (a !== null && a >= lo && a < hi && showLoads) {
        loads.push(`  ${curFn}  @0x${addr.toString(16)}  loads address of 0x${a.toString(16)} into ${lit[1]}`);
      }
      set(lit[1], a !== null ? [{ a }] : [{ a: null }]);
      continue;
    }

    const movImm = /^([Rr]\d+|R1[0-2]),\s*#(-?0x[0-9A-Fa-f]+|-?\d+)/.exec(ops);
    if (movImm && MOVE.test(mnemonic)) {
      set(movImm[1], [{ a: parseInt(movImm[2], 16) }]);
      continue;
    }

    const movReg = /^([Rr]\d+|R1[0-2]),\s*(R\d+|R1[0-2])$/.exec(ops);
    if (movReg && MOVE_REG.test(mnemonic)) {
      set(movReg[1], get(movReg[2]));
      continue;
    }

    const addImm = /^([Rr]\d+|R1[0-2]),\s*(?:#(-?0x[0-9A-Fa-f]+|-?\d+))$/.exec(ops);
    if (addImm && /^(ADD|ADDS|ADD\.W|ADDW|SUB|SUBS|SUB\.W)$/.test(mnemonic)) {
      const delta = parseInt(addImm[2], 16) * (ALU_SUB.test(mnemonic) ? -1 : 1);
      set(addImm[1], clamp(get(addImm[1]).map((v) => ({ a: v.a === null ? null : v.a + delta }))));
      continue;
    }

    const addReg3 = /^([Rr]\d+|R1[0-2]),\s*(R\d+|R1[0-2]),\s*#(-?0x[0-9A-Fa-f]+|-?\d+)$/.exec(ops);
    if (addReg3 && /^(ADD|ADDS|ADD\.W|ADDW|SUB|SUBS|SUB\.W)$/.test(mnemonic)) {
      const delta = parseInt(addReg3[3], 16) * (ALU_SUB.test(mnemonic) ? -1 : 1);
      set(addReg3[1], clamp(get(addReg3[2]).map((v) => ({ a: v.a === null ? null : v.a + delta }))));
      continue;
    }

    // --- store inspection ----------------------------------------------
    if (STORE.test(mnemonic)) {
      if (mnemonic.startsWith("STM")) {
        const mm = /^(?:STM[A-Z.]*\s+)?(R\d+)/.exec(ops);
        const base = mm ? get(mm[1]) : [{ a: null }];
        const hit = base.filter((v) => v.a !== null && v.a >= lo - 0x40 && v.a < hi + 0x40);
        if (hit.length) findings.push(`  ${curFn}  @0x${addr.toString(16)}  ${mnemonic} ${ops}   (block store at 0x${hit.map((h) => h.a!.toString(16)).join(",")})`);
      } else {
        const mem = memOperand(ops);
        if (mem) {
          const baseVals = mem.base === "PC" ? [{ a: null }] : get(mem.base);
          const resolved = baseVals
            .filter((v) => v.a !== null)
            .map((v) => ({ a: v.a! + mem.imm }))
            .filter((v) => v.a >= lo && v.a < hi);
          if (resolved.length) {
            findings.push(`  ${curFn}  @0x${addr.toString(16)}  ${mnemonic} ${ops}   → writes 0x${resolved.map((r) => r.a.toString(16)).join(",0x")}`);
          } else if (mem.indexed) {
            // Base known and in range, index unknown: a store we cannot pin down but must not ignore.
            const near = baseVals.filter((v) => v.a !== null && v.a >= lo - 0x100 && v.a < hi + 0x100);
            if (near.length) findings.push(`  ${curFn}  @0x${addr.toString(16)}  ${mnemonic} ${ops}   → INDEXED store near 0x${near.map((n) => n.a!.toString(16)).join(",")} (offset unresolved)`);
          }
        }
      }
      // A store clobbers nothing in our model; the destination register is a source here.
    }

    // --- clobber on call -----------------------------------------------
    if (/^(BL|BLX|B\.W)$/.test(mnemonic)) {
      if (mnemonic !== "B.W") {
        // Caller-saved registers are unreliable across a call. Keep R4-R11 (callee-saved in AAPCS).
        for (const r of ["R0", "R1", "R2", "R3", "R12", "LR"]) set(r, [{ a: null }]);
      }
    }
    if (/^(LDR|LDRB|LDRH|LDRSB|LDRSH|LDRD|LDM|POP|MRS|ADR)$/.test(mnemonic)) {
      // Generic loads inherit an unknown value into their destination register.
      const dst = /^(R\d+|R1[0-2])/.exec(ops);
      if (dst) set(dst[1], [{ a: null }]);
    }
    if (mnemonic === "POP") {
      for (const r of ["R0", "R1", "R2", "R3", "R12"]) set(r, [{ a: null }]);
    }
  }

  console.log(`range 0x${lo.toString(16)}..0x${hi.toString(16)}`);
  if (findings.length === 0) console.log("no resolved or indexed stores found");
  else {
    console.log(`${findings.length} store site(s):`);
    for (const f of findings) console.log(f);
  }
  if (showLoads && loads.length) {
    console.log(`\n${loads.length} literal load(s) of addresses in range:`);
    for (const l of loads) console.log(l);
  }
}

await main();
