// origin: new — static call graph from the IDA listing.
//
// Answers "what calls what" from the listing instead of by eye. The eye produced two wrong
// function extents in the previous pass; this script is the measurement that replaced it.
//
#!/usr/bin/env bun
/**
 * callGraph — recover the application's static call structure from an IDA listing.
 *
 * Reads `.scratch/fw/work/listing.txt` (produced by `scripts/fw/idaAnalyze.py`) and emits
 * `.scratch/fw/graph.json`: per-function direct calls, tail calls, literal-pool references,
 * `DCD` data references, and immediates. Indirect calls via `BLX Rn` are resolved when the
 * register was loaded from a `=sym` literal in the immediately preceding window — that is a
 * heuristic and every such edge is tagged `heuristic: true` so a reader never mistakes it
 * for a confirmed edge.
 *
 * Why this exists: the listing is 11.9k lines of Thumb, and answering "what calls what" by
 * eye produced two wrong function boundaries. The graph is the measurement; the eye was the
 * instrument that lied.
 *
 * Usage:
 *   bun scripts/fw/callGraph.ts build
 *   bun scripts/fw/callGraph.ts stats
 *   bun scripts/fw/callGraph.ts callers <name>
 *   bun scripts/fw/callGraph.ts path <from> <to>
 *   bun scripts/fw/callGraph.ts reach <name> [maxDepth]
 *   bun scripts/fw/callGraph.ts lit <substring>
 *   bun scripts/fw/callGraph.ts show <name>
 *
 * Analysis only. Reads the working copy, never the archive.
 */

const LISTING = ".scratch/fw/work/listing.txt";
const OUT = ".scratch/fw/graph.json";

type Fn = {
  name: string;
  start: number;
  size: number;
  calls: string[];
  tailcalls: string[];
  heur: string[];
  lits: string[];
  dcd: string[];
  imm: number[];
  has: { svc: boolean; mrs: boolean; cpsid: boolean; bx_lr_exit: boolean };
};

const FN_START = /^;\s-+\s(\S+)\s-+$/;
const INSN = /^([0-9a-f]{8}) {2,}(\S+)\s*(.*)$/;
/** Instruction forms whose operand C is a resolvable code/data symbol. */
const CALL = /^(BL|B\.W|BL\.W|B|BLX|BLT|CMBEQ)$/;
const SYM = /^(sub_[0-9A-Fa-f]+|loc_[0-9A-Fa-f]+|def_[0-9A-Fa-f]+|\w+)(\+1)?$/;

/** Registers that are actually written by a mnemonic, best effort. Empty = writes nothing. */
function destReg(mnemonic: string, operands: string): string | null {
  if (/^(CMP|CMN|TST|TEQ|BX|B|B\.W|BL|BL\.W|IT|ITT|ITTT|ITTE|ITTEE|CBZ|CBNZ|NOP|DSB|ISB|DMB|SVC|PUSH|POP|BIC|AND|ANDS|ORR|ORRS|EOR|LSLS|LSRS|ASRS|MOVS?|LDRB|LDRH|LDRSB|LDRSH|LDRD|UDF|DCD|DCB|ALIGN|MRS)$/.test(mnemonic)) {
    // These either do not write a register or write a low one we treat separately.
    if (!/^(MOV|MOVS|MOV\.W|LDRB|LDRH|LDRSB|LDRSH|LSLS|LSRS|ASRS)$/.test(mnemonic)) return null;
  }
  if (/^(MOV|MOVS|MOV\.W|MOVW|MOVT|LDR|LDRB|LDRH|LDRSB|LDRSH|ADR|ADD|ADDS|ADD\.W|SUB|SUBS|SUB\.W|LSL|LSLS|LSR|LSRS|ASR|ASRS|MOVW|MOVT|MUL|MULS)$/.test(mnemonic)) {
    return operands.split(",")[0].trim();
  }
  // Two-operand-dest wrappers: ORR Rd,Rn,#imm style already covered; skip others.
  return null;
}

function build(): Fn[] {
  const raw = require("node:fs").readFileSync(LISTING, "utf8").replace(/\r/g, "");
  const lines = raw.split("\n") as string[];
  const fns: Fn[] = [];
  let cur: Fn | null = null;
  let pendStart = 0;
  let pendSize = 0;
  const litByReg = new Map<string, string>();

  const flush = () => {
    if (!cur) return;
    cur.start = pendStart;
    cur.size = pendSize;
    fns.push(cur);
    cur = null;
  };

  for (const line of lines) {
    const fm = FN_START.exec(line);
    if (fm) {
      flush();
      const nextSym = fm[1];
      // Size is monotonic per listing; the address of the next `; ----` block bounds it.
      cur = {
        name: nextSym, start: 0, size: 0,
        calls: [], tailcalls: [], heur: [], lits: [], dcd: [], imm: [],
        has: { svc: false, mrs: false, cpsid: false, bx_lr_exit: false },
      };
      pendStart = nextStartAfter(nextSym);
      pendSize = 0;
      litByReg.clear();
      continue;
    }
    const m = INSN.exec(line);
    if (!m) continue;
    const addrS = m[1];
    const mnemonic = m[2];
    // IDA appends resolved targets as `; sym` comments; strip them so operand parsing sees only code.
    const ops = m[3].split(";")[0].trim();
    const addr = parseInt(addrS, 16);

    if (mnemonic === "DCD") {
      const sym = ops.trim();
      if (/^(sub_|loc_|def_|\w+)/.test(sym)) cur?.dcd.push(sym.replace(/\+1$/, ""));
      pendSize = Math.max(pendSize, addr + 4 - pendStart);
      continue;
    }
    pendSize = Math.max(pendSize, addr + 2 - pendStart);

    if (!cur) continue;

    // Literal pool load → record symbol and remember which register holds it.
    const lm = /^([Rr]\d+|R1[0-2]),\s*=(\(?[^)\s]+\)?)$/.exec(ops);
    if (lm && /^(LDR|LDR\.W)$/.test(mnemonic)) {
      const sym = lm[2].replace(/[()]/g, "").replace(/\+1$/, "");
      cur.lits.push(sym);
      litByReg.set(lm[1].toUpperCase(), sym);
      continue;
    }

    if (CALL.test(mnemonic)) {
      const t = ops.split(",")[0].trim();
      const sm = SYM.exec(t);
      if (sm) {
        const target = t.replace(/\+1$/, "");
        if (/^loc_|^def_/.test(target)) {
          // intra-function control flow; not an edge
        } else if (mnemonic === "BX" || mnemonic === "BLX") {
          const known = litByReg.get(t.toUpperCase());
          if (known) cur.heur.push(known);
          else cur.calls.push(`?INDIRECT(${t})`);
        } else if (/^B\.W$|^B$/.test(mnemonic) && pendSize && false) {
          cur.tailcalls.push(target);
        } else if (/^B\.W$|^B$/.test(mnemonic)) {
          cur.tailcalls.push(target);
        } else {
          cur.calls.push(target);
        }
      }
      continue;
    }
    if (mnemonic === "BX" && /^(R\d+|LR)$/.test(ops.trim())) {
      const known = litByReg.get(ops.trim().toUpperCase());
      if (known) cur.heur.push(known);
      if (ops.trim() === "LR") cur.has.bx_lr_exit = true;
      continue;
    }
    if (mnemonic === "BLX") {
      const known = litByReg.get(ops.trim().toUpperCase());
      if (known) cur.heur.push(known);
      else cur.calls.push(`?INDIRECT(${ops.trim()})`);
      continue;
    }

    const im = /#(-?0x[0-9A-Fa-f]+|-?\d+)$/.exec(ops) ?? /,#(-?0x[0-9A-Fa-f]+|-?\d+)/.exec(ops);
    if (im) cur.imm.push(parseInt(im[1].replace(/^0x/, "0x"), 0) * (im[1].startsWith("0x") ? 1 : 1));
    if (mnemonic === "SVC") cur.has.svc = true;
    if (mnemonic === "MRS") cur.has.mrs = true;
    if (mnemonic === "CPSID") cur.has.cpsid = true;

    const d = destReg(mnemonic, ops);
    if (d) litByReg.delete(d.toUpperCase());
  }
  flush();

  // Dedupe while preserving order.
  for (const f of fns) {
    f.calls = [...new Set(f.calls)];
    f.tailcalls = [...new Set(f.tailcalls)];
    f.heur = [...new Set(f.heur)];
    f.lits = [...new Set(f.lits)];
    f.dcd = [...new Set(f.dcd)];
  }
  return fns;
}

/** Next `; ---- NAME ----` symbol's address, used to bound the current function. */
let symbolAddrs: Map<string, number> | null = null;
function nextStartAfter(name: string): number {
  if (!symbolAddrs) {
    symbolAddrs = new Map();
    const txt = require("node:fs").readFileSync(".scratch/fw/work/funcs.tsv", "utf8").replace(/\r/g, "");
    for (const row of txt.split("\n")) {
      const p = row.trim().split("\t");
      if (p.length >= 2) symbolAddrs.set(p[1], parseInt(p[0], 16));
    }
  }
  return symbolAddrs.get(name) ?? 0;
}

async function load(): Promise<Fn[]> {
  const f = Bun.file(OUT);
  if (!(await f.exists())) throw new Error(`no graph at ${OUT}; run: bun scripts/fw/callGraph.ts build`);
  return (await f.json()) as Fn[];
}

const cmd = process.argv[2] ?? "stats";

if (cmd === "build") {
  const fns = build();
  await Bun.write(OUT, JSON.stringify(fns, null, 0));
  console.log(`built ${OUT}: ${fns.length} functions, ${fns.reduce((a, f) => a + f.calls.length + f.tailcalls.length + f.heur.length, 0)} edges`);
} else if (cmd === "stats") {
  const fns = await load();
  const edges = fns.reduce((a, f) => a + f.calls.length + f.tailcalls.length + f.heur.length, 0);
  const indirect = fns.flatMap(f => f.calls.filter(c => c.startsWith("?INDIRECT")));
  console.log(`functions        ${fns.length}`);
  console.log(`edges            ${edges}`);
  console.log(`  direct calls   ${fns.reduce((a, f) => a + f.calls.length, 0)}`);
  console.log(`  tail calls     ${fns.reduce((a, f) => a + f.tailcalls.length, 0)}`);
  console.log(`  resolved indir ${fns.reduce((a, f) => a + f.heur.length, 0)} (heuristic)`);
  console.log(`  unresolved     ${indirect.length}`);
  console.log(`svc users        ${fns.filter(f => f.has.svc).length}`);
  console.log(`mrs users        ${fns.filter(f => f.has.mrs).length}`);
} else if (cmd === "callers") {
  const fns = await load();
  const target = process.argv[3];
  for (const f of fns) {
    const direct = [...f.calls, ...f.tailcalls].filter(c => c === target);
    const heur = f.heur.filter(c => c === target);
    if (direct.length) console.log(`${f.name}  direct`);
    if (heur.length) console.log(`${f.name}  indirect(heuristic)`);
  }
} else if (cmd === "show") {
  const fns = await load();
  const f = fns.find(x => x.name === process.argv[3]);
  if (!f) { console.log("not found"); } else {
    console.log(`@0x${f.start.toString(16)} size ${f.size}`);
    console.log(`calls     ${f.calls.join(" ") || "-"}`);
    console.log(`tail      ${f.tailcalls.join(" ") || "-"}`);
    console.log(`indirect  ${f.heur.join(" ") || "-"}`);
    console.log(`lits      ${f.lits.join(" ") || "-"}`);
    console.log(`dcd       ${f.dcd.join(" ") || "-"}`);
    console.log(`imm       ${f.imm.map(n => "0x" + n.toString(16)).join(" ") || "-"}`);
    console.log(`flags     ${Object.entries(f.has).filter(([, v]) => v).map(([k]) => k).join(" ") || "-"}`);
  }
} else if (cmd === "lit") {
  const fns = await load();
  const pat = process.argv[3];
  const hits = fns.filter(f => [...f.lits, ...f.dcd].some(l => l.includes(pat)));
  for (const f of hits) {
    const which = [...f.lits, ...f.dcd].filter(l => l.includes(pat));
    console.log(`${f.name.padEnd(20)} ${[...new Set(which)].join(" ")}`);
  }
} else if (cmd === "reach") {
  const fns = await load();
  const byName = new Map(fns.map(f => [f.name, f]));
  const maxDepth = parseInt(process.argv[4] ?? "99", 10);
  const seen = new Set<string>();
  let frontier = [process.argv[3]];
  let d = 0;
  while (frontier.length && d <= maxDepth) {
    const next: string[] = [];
    for (const n of frontier) {
      if (seen.has(n)) continue;
      seen.add(n);
      const f = byName.get(n);
      if (!f) continue;
      for (const c of [...f.calls, ...f.tailcalls, ...f.heur]) {
        if (!c.startsWith("?")) next.push(c);
      }
    }
    if (d < maxDepth) console.log(`depth ${d}: ${frontier.length} node(s)`);
    frontier = next;
    d++;
  }
  console.log(`total reachable ${seen.size}`);
  if (process.argv.includes("--list")) console.log([...seen].sort().join("\n"));
} else if (cmd === "path") {
  const fns = await load();
  const byName = new Map(fns.map(f => [f.name, f]));
  const from = process.argv[3], to = process.argv[4];
  const prevQ = new Map<string, string | null>([[from, null]]);
  let q = [from];
  while (q.length) {
    const next: string[] = [];
    for (const n of q) {
      if (n === to) {
        const chain: string[] = [];
        let c: string | null = n;
        while (c) { chain.push(c); c = prevQ.get(c) ?? null; }
        console.log(chain.reverse().join(" -> "));
        process.exit(0);
      }
      const f = byName.get(n);
      if (!f) continue;
      for (const c of [...f.calls, ...f.tailcalls, ...f.heur]) {
        if (c.startsWith("?") || prevQ.has(c)) continue;
        prevQ.set(c, n);
        next.push(c);
      }
    }
    q = next;
  }
  console.log(`no path ${from} -> ${to}`);
} else {
  console.log("usage: build|stats|callers <name>|path <from> <to>|reach <name> [depth]|lit <pat>|show <name>");
}
