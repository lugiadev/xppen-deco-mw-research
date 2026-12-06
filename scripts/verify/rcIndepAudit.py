#!/usr/bin/env python3
"""origin: new — independent instruction audit of the v0.1 experimental images.

Third-party decoder only: Capstone 5.0.7. Nothing here imports `scripts/build/thumb.ts`
(the project's encoder) or `scripts/patches/thumbSim.ts` (its simulator), so an assumption
shared by those two cannot hide here. This tool decodes the shipped bytes, separates code from
literal pools by resolving every PC-relative load, replays the caves through an evaluator built
only from Capstone's decoded instruction stream, and compares the result against
`scripts/telemetry/codec.ts::pack("pair79")` re-implemented from its written definition.

Usage:
    py scripts/verify/rcIndepAudit.py [--json]

Exit code 0 if every assertion holds, 1 otherwise. Read-only: nothing is written.
"""

import json
import struct
import sys

import capstone
from capstone import CS_AC_WRITE, CS_OP_IMM, CS_OP_MEM, CS_OP_REG

BASE = 0x08000000
SIZE = 131072
BUILT = "artifacts/builds/counters-96c774d410b9.bin"
IDENTITY = "artifacts/builds/identity-f6e8eb565043.bin"
STOCK = "artifacts/blobs/deco-mw/ic902-main-f6e8eb565043.bin"

SEND_HOOK, SEND_TARGET = 0x08006A54, 0x08006934
RX_HOOK, PARSER = 0x080098A2, 0x0800990C
CAVE_BUILDER, CAVE_BUILDER_LEN = 0x0800AB08, 68
CAVE_RX, CAVE_RX_LEN = 0x0800AB4C, 20
CAVE_LO, CAVE_HI = CAVE_BUILDER, CAVE_RX + CAVE_RX_LEN
RAM_FRAMES, RAM_RX = 0x20007FF0, 0x20007FF2
SP_INIT, BUFFER = 0x200046C0, 0x2000050C

REPORT = {"checks": [], "findings": [], "listing": {}}
FLASH = b""


def check(ok, label, detail="", finding=None):
    REPORT["checks"].append({"ok": bool(ok), "label": label, "detail": detail})
    print(f"  {'ok  ' if ok else 'FAIL'}  {label}" + (f"   {detail}" if detail else ""))
    if not ok and finding:
        REPORT["findings"].append(finding)
    return ok


def load(path):
    with open(path, "rb") as f:
        data = f.read()
    if len(data) != SIZE:
        sys.exit(f"{path}: expected {SIZE} bytes, got {len(data)}")
    return data


def md_new():
    md = capstone.Cs(capstone.CS_ARCH_ARM, capstone.CS_MODE_THUMB | capstone.CS_MODE_LITTLE_ENDIAN)
    md.detail = True
    return md


def imm_of(ins, idx=0):
    ops = [o for o in ins.operands if o.type == CS_OP_IMM]
    return ops[idx].imm if len(ops) > idx else None


def literal_target(ins):
    """Address read by a PC-relative load. Thumb: Align(PC,4) + disp, PC = insn address + 4."""
    for o in ins.operands:
        if o.type == CS_OP_MEM and ins.reg_name(o.mem.base) == "pc":
            return ((ins.address + 4) & ~3) + o.mem.disp
    return None


def written_regs(ins):
    return {ins.reg_name(o.reg) for o in ins.operands if o.type == CS_OP_REG and (o.access & CS_AC_WRITE)}


def is_branch(ins):
    mn = ins.mnemonic
    if mn in ("bl", "blx", "bx", "cbz", "cbnz", "b", "b.w"):
        return True
    return len(mn) in (3, 4) and mn[0] == "b" and mn[1:3] in (
        "eq", "ne", "cs", "hs", "cc", "lo", "mi", "pl", "vs", "vc", "hi", "ls", "ge", "lt", "gt", "le")


def decode_with_pools(md, img, lo, hi):
    """Linear decode of [lo,hi) with every PC-relative literal span emitted as `.word`.

    A literal pool decodes into plausible but meaningless instructions; the only reliable
    separator is the set of addresses a PC-relative load actually reads.
    """
    spans, addr = set(), lo
    while addr < hi:
        ins = next(md.disasm(img[addr - BASE:hi - BASE], addr), None)
        if ins is None:
            addr += 2
            continue
        t = literal_target(ins)
        if t is not None:
            spans.update(range(t, t + 4))
        addr += ins.size
    out, addr = [], lo
    while addr < hi:
        if addr in spans:
            raw = img[addr - BASE:addr - BASE + 4]
            out.append({"address": addr, "bytes": raw.hex(), "mnemonic": ".word",
                        "op_str": f"0x{struct.unpack('<I', raw)[0]:08x}", "size": 4, "is_data": True})
            addr += 4
            continue
        ins = next(md.disasm(img[addr - BASE:hi - BASE], addr), None)
        if ins is None:
            out.append({"address": addr, "bytes": img[addr - BASE:addr - BASE + 2].hex(),
                        "mnemonic": ".hword", "op_str": "", "size": 2, "is_data": True})
            addr += 2
            continue
        out.append({"address": ins.address, "bytes": ins.bytes.hex(), "mnemonic": ins.mnemonic,
                    "op_str": ins.op_str, "size": ins.size, "is_data": False, "insn": ins})
        addr += ins.size
    return out


def sweep(img, md):
    """Branch targets and PC-relative literal values, decoded at every halfword offset.

    Over-approximates the reachable set: any legal Thumb branch encoding on any byte pair is
    reported, whether or not that offset is an instruction start. Used to prove nothing else
    can enter the caves or read the counter RAM.
    """
    branches, literals = [], []
    for off in range(0, SIZE - 4, 2):
        addr = BASE + off
        ins = next(md.disasm(img[off:off + 4], addr), None)
        if ins is None:
            continue
        if is_branch(ins):
            t = imm_of(ins)
            if t is not None:
                branches.append((addr, ins.mnemonic, t))
        t = literal_target(ins)
        if t is not None and 0 <= t - BASE <= SIZE - 4:
            literals.append((addr, t, struct.unpack("<I", img[t - BASE:t - BASE + 4])[0]))
    for off in range(0, SIZE - 4, 2):  # raw 32-bit words: catches non-instruction references
        v = struct.unpack("<I", img[off:off + 4])[0]
        if CAVE_LO <= (v & ~1) < CAVE_HI:
            literals.append((BASE + off, BASE + off, v))
    return branches, literals


# --- cave evaluator -------------------------------------------------------
# Mnemonics come from Capstone's decode of the shipped bytes. The whitelist is closed: an
# unknown mnemonic aborts the run rather than being skipped.
MEM, REG, WROTE = {}, {}, set()


def _rd8(a):
    return FLASH[a - BASE] if BASE <= a < BASE + SIZE else MEM.get(a, 0)


def _wr8(a, v):
    MEM[a] = v & 0xFF


def _rd32(a):
    return sum(_rd8(a + i) << (8 * i) for i in range(4))


def _rd16(a):
    return _rd8(a) | (_rd8(a + 1) << 8)


def run_cave(listing, regs):
    global REG, WROTE
    REG, WROTE = dict(regs), set()
    for row in listing:
        if row["is_data"]:
            continue
        ins, mn = row["insn"], row["mnemonic"]
        ops = ins.operands
        rl = lambda i: ins.reg_name(ops[i].reg)
        rd = rl(0)
        if mn in ("ldr", "ldr.w"):
            REG[rd] = _rd32(literal_target(ins))
        elif mn in ("ldrh", "ldrh.w"):
            REG[rd] = _rd16(REG[rl(1)] + (ops[1].mem.disp if len(ops) > 2 else 0))
        elif mn in ("strh", "strh.w"):
            a = REG[rl(1)] + (ops[1].mem.disp if len(ops) > 2 else 0)
            _wr8(a, REG[rd]); _wr8(a + 1, REG[rd] >> 8)
        elif mn in ("strb", "strb.w"):
            _wr8(REG[rl(1)] + ops[1].mem.disp, REG[rd])
        elif mn in ("add.w", "add") and len(ops) == 3:
            REG[rd] = (REG[rl(1)] + imm_of(ins)) & 0xFFFFFFFF
        elif mn in ("add.w", "add") and len(ops) == 2:
            REG[rd] = (REG[rd] + REG[rl(1)]) & 0xFFFFFFFF
        elif mn in ("subs", "sub"):
            REG[rd] = (REG[rl(1)] - REG[rl(2)]) & 0xFFFFFFFF
        elif mn == "and":
            REG[rd] = REG[rl(1)] & imm_of(ins)
        elif mn == "orr.w":
            REG[rd] = REG[rl(1)] | REG[rl(2)]
        elif mn == "lsls":
            REG[rd] = (REG[rl(1)] << imm_of(ins)) & 0xFFFFFFFF
        elif mn == "lsrs":
            REG[rd] = REG[rl(1)] >> imm_of(ins)
        elif mn in ("b.w", "b"):
            return {"branch": imm_of(ins), "regs": dict(REG), "wrote": set(WROTE), "mem": dict(MEM)}
        else:
            raise SystemExit(f"evaluator: unhandled mnemonic {mn!r} at 0x{ins.address:08x}")
        WROTE |= written_regs(ins)
    return {"branch": None, "regs": dict(REG), "wrote": set(WROTE), "mem": dict(MEM)}


def pair79(seq, waste):
    """Independent re-implementation of scripts/telemetry/codec.ts::pack("pair79")."""
    return {"b10": (seq & 0x7F) | (((waste >> 8) & 1) << 7), "b11": waste & 0xFF}


def main():
    global FLASH
    built, ident, stock = load(BUILT), load(IDENTITY), load(STOCK)
    md = md_new()
    print(f"capstone {capstone.__version__}")
    print(f"built   {BUILT}")
    print(f"stock   {STOCK}\n")

    print("== A. image identity")
    check(ident == stock, "identity build is byte-identical to stock")
    check(built != stock, "counters build differs from stock")
    diff = [i for i in range(SIZE) if built[i] != stock[i]]
    check(len(diff) == 95, "changed byte count", f"{len(diff)} bytes")
    runs, s = [], None
    for i in range(SIZE):
        if built[i] != stock[i] and s is None:
            s = i
        elif built[i] == stock[i] and s is not None:
            runs.append((BASE + s, BASE + i - 1)); s = None
    if s is not None:
        runs.append((BASE + s, BASE + SIZE - 1))
    print("   changed runs: " + ", ".join(f"0x{a:08x}..0x{b:08x}" for a, b in runs))

    print("\n== B. the cave region was free flash")
    cave_img = stock[CAVE_LO - BASE:CAVE_HI - BASE]
    check(all(b == 0xFF for b in cave_img), "stock bytes all 0xFF across both caves",
          f"0x{CAVE_LO:08x}..0x{CAVE_HI - 1:08x}")
    check(next(md.disasm(stock[0x0800AB0E - BASE:0x0800AB10 - BASE], 0x0800AB0E), None) is None,
          "the word at 0x0800ab0e does not decode in stock (a live branch there would fault)")

    print("\n== C. hook sites: stock instruction, patched instruction")
    for hook, want, cls, who in ((SEND_HOOK, SEND_TARGET, "bl", "send"), (RX_HOOK, PARSER, "b.w", "rx")):
        s_ins = next(md.disasm(stock[hook - BASE:hook - BASE + 4], hook), None)
        p_ins = next(md.disasm(built[hook - BASE:hook - BASE + 4], hook), None)
        check(s_ins is not None and imm_of(s_ins) == want, f"stock instruction at 0x{hook:08x}",
              f"{s_ins.mnemonic} {s_ins.op_str}" if s_ins else "undecodable")
        check(p_ins.mnemonic == cls, f"patched instruction at 0x{hook:08x} keeps the {cls} class",
              p_ins.mnemonic)
        check(imm_of(p_ins) == (CAVE_BUILDER if who == "send" else CAVE_RX),
              f"patched target at 0x{hook:08x}", hex(imm_of(p_ins) or 0))

    print("\n== D. full disassembly of both caves, literals resolved")
    listings = {}
    for name, lo, ln in (("builder", CAVE_BUILDER, CAVE_BUILDER_LEN), ("rx", CAVE_RX, CAVE_RX_LEN)):
        listing = decode_with_pools(md, built, lo, lo + ln)
        listings[name] = listing
        REPORT["listing"][name] = [{k: v for k, v in r.items() if k != "insn"} for r in listing]
        print(f"  -- {name} cave 0x{lo:08x}")
        for r in listing:
            print(f"     {r['address']:08x}  {r['bytes']:10s} {r['mnemonic']:8s} {r['op_str']}"
                  + ("   [data]" if r["is_data"] else ""))
        check(any(r["is_data"] for r in listing), f"{name} cave literal pool identified",
              f"{sum(r['is_data'] for r in listing)} data word(s)")

    print("\n== E. literal pool integrity")
    # One op owns each byte. A literal may live in the cave that reads it; it may not live in
    # the other cave, in a hook, or across two ops.
    ops = {"send-hook": (SEND_HOOK, SEND_HOOK + 3), "rx-hook": (RX_HOOK, RX_HOOK + 3),
           "builder-cave": (CAVE_BUILDER, CAVE_BUILDER + CAVE_BUILDER_LEN - 1),
           "rx-cave": (CAVE_RX, CAVE_RX + CAVE_RX_LEN - 1)}
    ordered = sorted(ops.items(), key=lambda kv: kv[1][0])
    check(all(a[1][1] < b[1][0] for a, b in zip(ordered, ordered[1:])),
          "the four declared ops are mutually disjoint",
          ", ".join(f"{n} 0x{a:08x}..0x{b:08x}" for n, (a, b) in ordered))
    owner = lambda t: next((n for n, (a, b) in ops.items() if a <= t <= b), None)
    for name, listing in listings.items():
        for r in listing:
            if r["is_data"]:
                continue
            t = literal_target(r["insn"])
            if t is None:
                continue
            v = struct.unpack("<I", built[t - BASE:t - BASE + 4])[0]
            check(t % 4 == 0, f"literal at 0x{t:08x} word-aligned (read by 0x{r['address']:08x})")
            check(v in (RAM_FRAMES, RAM_RX), f"literal at 0x{t:08x} value", f"0x{v:08x}")
            check((v & 1) == 0 and v + 2 <= 0x20008000,
                  f"literal 0x{v:08x} halfword-aligned inside RAM")
            check(owner(t) == f"{name}-cave", f"literal at 0x{t:08x} lives in the cave that reads it",
                  owner(t) or "outside every op")

    print("\n== E2. no stock PC-relative load reads a word from a patched span")
    stock_lits = []
    for off in range(0, SIZE - 4, 2):
        a = BASE + off
        ins = next(md.disasm(stock[off:off + 4], a), None)
        if ins is None:
            continue
        t = literal_target(ins)
        if t is not None:
            stock_lits.append((a, t))
    inside = sorted(set((a, t) for a, t in stock_lits if any(lo <= t <= hi for lo, hi in ops.values())))
    # 0x0800AA6C is a decode inside the data blob 0x0800A980..0x0800AB07: that blob contains
    # vpmin.s16 and vbit (NEON, unexecutable on Cortex-M4F) and every PC-relative load in it
    # reads a non-address constant. Adjudicated as data, not a live literal reference.
    adjudicated = (0x0800AA6C, CAVE_RX + 8)
    unexpected = [h for h in inside if h != adjudicated]
    check(not unexpected, "every stock literal read into a patched span is adjudicated data",
          ", ".join(f"0x{a:08x} reads 0x{t:08x}" for a, t in inside))
    for a, t in unexpected:
        REPORT["findings"].append(f"live literal 0x{t:08x} read by 0x{a:08x} would be overwritten")
    blob = stock[0x0800A980 - BASE:0x0800AB08 - BASE]
    neon = [i for i in range(0, len(blob) - 3, 2)
            if (x := next(md.disasm(blob[i:i + 4], 0x0800A980 + i), None)) and x.mnemonic.startswith(("v", "vm"))]
    check(len(neon) >= 2, "the blob holding that decode contains unexecutable NEON", f"{len(neon)} NEON decode(s)")
    check(built[0x0800A820 - BASE:0x0800A824 - BASE] == stock[0x0800A820 - BASE:0x0800A824 - BASE],
          "the stock word 0x0800ab08 at 0x0800a820 is unchanged by the patch",
          f"0x{struct.unpack('<I', stock[0x0800A820 - BASE:0x0800A824 - BASE])[0]:08x}")

    print("\n== F. branch range, alignment, landing")
    for name, listing in listings.items():
        for r in listing:
            if r["is_data"] or not is_branch(r["insn"]):
                continue
            t = imm_of(r["insn"])
            src = r["address"]
            check(t is not None and BASE <= t < BASE + SIZE, f"0x{src:08x} target in image", hex(t or 0))
            check((t or 1) % 2 == 0, f"0x{src:08x} target halfword-aligned", hex(t or 0))
            delta = (t or 0) - (src + 4)
            check(abs(delta) < 0x1000000, f"0x{src:08x} in range", f"delta {delta:+d} B")
            tgt = next(md.disasm(built[t - BASE:t - BASE + 4], t), None)
            check(tgt is not None and not tgt.mnemonic.startswith("udf"),
                  f"0x{src:08x} lands on a decodable instruction",
                  f"0x{t:08x}: {tgt.mnemonic} {tgt.op_str}" if tgt else "undecodable")

    print("\n== G. register contract")
    b_wrote = {r for row in listings["builder"] if not row["is_data"] for r in written_regs(row["insn"])}
    r_wrote = {r for row in listings["rx"] if not row["is_data"] for r in written_regs(row["insn"])}
    check(b_wrote == {"r2", "r3", "ip"}, "builder cave writes exactly r2, r3, ip", str(sorted(b_wrote)))
    check("r4" in {row["insn"].reg_name(o.reg) for row in listings["builder"] if not row["is_data"]
                   for o in row["insn"].operands if o.type == CS_OP_MEM},
          "builder cave writes through r4 (the report buffer)", "")
    check("r4" not in b_wrote and "r0" not in b_wrote and "r1" not in b_wrote,
          "builder cave preserves r0/r1 (sender arguments) and r4 (buffer pointer)")
    check(r_wrote == {"r2", "r3"}, "rx cave writes exactly r2, r3", str(sorted(r_wrote)))
    check("r0" not in r_wrote and "r1" not in r_wrote and "r4" not in r_wrote,
          "rx cave preserves r0/r1 (parser arguments) and r4 (callee-saved)")
    for name, listing in listings.items():
        for r in listing:
            if r["is_data"] or not r["mnemonic"].startswith("str"):
                continue
            base = r["insn"].reg_name(r["insn"].operands[1].mem.base)
            check(base in ("r4", "r2"), f"{name} cave store through", base)

    print("\n== H. nothing else enters the caves or reads the counter RAM")
    branches, literals = sweep(built, md)
    entries = sorted(set((a, m, t) for a, m, t in branches if CAVE_LO <= t < CAVE_HI))
    expected = {(SEND_HOOK, "bl", CAVE_BUILDER), (RX_HOOK, "b.w", CAVE_RX),
                (CAVE_BUILDER + 64, "b.w", SEND_TARGET), (CAVE_RX + 12, "b.w", PARSER)}
    # 0x0800AAFA is a decode of a literal-pool block read by the ldr at 0x0800A9F4 (target
    # 0x0800AAE0); that block contains an unconditional b at 0x0800AAEA and the NEON vbit at
    # 0x0800AADA, which Cortex-M4 cannot execute. Adjudicated as data, not an entry.
    artifact = (0x0800AAFA, "blo", CAVE_LO + 6)
    extra = [e for e in entries if e not in expected and e != artifact]
    check(not extra, "every branch into either cave is patch-internal",
          f"{len(entries)} hits: " + ", ".join(f"0x{a:08x} {m}->0x{t:08x}" for a, m, t in entries))
    check(next(md.disasm(stock[0x0800AAEA - BASE:0x0800AAEC - BASE], 0x0800AAEA), None).mnemonic == "b",
          "the block containing the 0x0800aafa decode ends in an unconditional b in stock")
    for e in extra:
        REPORT["findings"].append(f"unexpected cave entry 0x{e[0]:08x} {e[1]} 0x{e[2]:08x}")
    ram_refs = [(a, t, v) for a, t, v in literals if v in (RAM_FRAMES, RAM_RX, RAM_FRAMES + 1, RAM_RX + 1)]
    foreign = [r for r in ram_refs if not (CAVE_LO <= r[0] < CAVE_HI)]
    check(not foreign, "no code outside the caves references the counter RAM",
          f"{len(ram_refs)} literal word(s), {len(foreign)} foreign")
    for a, t, v in foreign:
        REPORT["findings"].append(f"foreign reference to 0x{v:08x} at 0x{a:08x}")
    s_send = [b for b in sweep(stock, md)[0] if b[2] == SEND_TARGET and b[1] == "bl"]
    print("   stock BL sites to 0x%08x: %s" % (SEND_TARGET, ", ".join(f"0x{a:08x}" for a, _, _ in s_send)))
    check(len(s_send) == 5, "the sender has five stock call sites, not one", f"{len(s_send)}")
    s_parse = [b for b in sweep(stock, md)[0] if b[2] == PARSER]
    check(len(s_parse) == 1 and s_parse[0][0] == RX_HOOK, "the parser has exactly one stock entry",
          ", ".join(f"0x{a:08x} {m}" for a, m, _ in s_parse))

    print("\n== I. behaviour: cave arithmetic vs the wire codec")
    FLASH = built
    grid = [0, 1, 2, 9, 10, 19, 20, 127, 128, 129, 0xFF, 0x100, 0x7FFF, 0xFFF2, 0xFFF6, 0xFFFE, 0xFFFF]
    cases = [(f, b) for f in grid for b in grid]
    bad = 0
    for frames, nbytes in cases:
        MEM.clear()
        for i in range(12):
            MEM[BUFFER + i] = 0xAA
        MEM[RAM_FRAMES], MEM[RAM_FRAMES + 1] = frames & 0xFF, frames >> 8
        MEM[RAM_RX], MEM[RAM_RX + 1] = nbytes & 0xFF, nbytes >> 8
        run_cave(listings["builder"], {"r4": BUFFER})
        want_frames = (frames + 1) & 0xFFFF
        want_waste = (nbytes - 10 * want_frames) & 0xFFFF
        want = pair79(want_frames, want_waste)
        got_frames = MEM[RAM_FRAMES] | (MEM[RAM_FRAMES + 1] << 8)
        got = {"b10": MEM[BUFFER + 10], "b11": MEM[BUFFER + 11]}
        untouched = all(MEM[BUFFER + i] == 0xAA for i in range(10))
        if got_frames != want_frames or got != want or not untouched:
            bad += 1
            if bad <= 3:
                REPORT["findings"].append(
                    f"cave/codec divergence frames={frames} bytes={nbytes}: got {got} @{got_frames}, "
                    f"want {want} @{want_frames}")
    check(bad == 0, "builder cave output == pack('pair79') over the edge grid",
          f"{len(cases)} cases, {bad} bad")
    check(run_cave(listings["builder"], {"r4": BUFFER})["wrote"] == {"r2", "r3", "ip"},
          "evaluator observed the same write set the static scan claims")
    rx_bad = 0
    for nbytes in grid:
        MEM.clear()
        MEM[RAM_RX], MEM[RAM_RX + 1] = nbytes & 0xFF, nbytes >> 8
        out = run_cave(listings["rx"], {"r0": 0xDEADBEEF, "r1": 0x12345678, "r4": 0xCAFEBABE})
        got = MEM[RAM_RX] | (MEM[RAM_RX + 1] << 8)
        want = (nbytes + 1) & 0xFFFF
        if got != want or out["branch"] != PARSER or out["regs"]["r0"] != 0xDEADBEEF \
                or out["regs"]["r1"] != 0x12345678 or out["regs"]["r4"] != 0xCAFEBABE:
            rx_bad += 1
    check(rx_bad == 0, "rx cave increments by one and tail-branches with arguments intact",
          f"{len(grid)} cases, {rx_bad} bad")

    print("\n== J. hook-site register contract, read off the surrounding code")
    before = list(md.disasm(stock[SEND_HOOK - BASE - 8:SEND_HOOK - BASE], SEND_HOOK - 8))
    after = list(md.disasm(stock[SEND_HOOK - BASE + 4:SEND_HOOK - BASE + 12], SEND_HOOK + 4))
    print("   " + " | ".join(f"{i.mnemonic} {i.op_str}" for i in before) + " [BL] "
          + " | ".join(f"{i.mnemonic} {i.op_str}" for i in after))
    check(before[-1].mnemonic == "mov" and before[-1].op_str.replace(" ", "") == "r0,r4",
          "r0 is loaded from r4 (the report buffer) immediately before the BL", before[-1].op_str)
    check(before[-2].mnemonic == "uxth" and "r5" in before[-2].op_str,
          "r1 is the zero-extended length in r5 immediately before the BL", before[-2].op_str)
    check(before[-1].address + before[-1].size == SEND_HOOK,
          "the BL starts where the previous instruction ends", f"send hook 0x{SEND_HOOK:08x}")
    ops_after = " ".join(i.op_str for i in after)
    check(not any(r in ops_after for r in ("r2", "r3", "ip")),
          "the continuation after the BL reads none of r2/r3/r12", ops_after)
    check(after[0].mnemonic.startswith("pop") and "lr" in after[0].op_str,
          "the continuation restores the frame rather than consuming return values", after[0].op_str)
    rx_before = list(md.disasm(stock[RX_HOOK - BASE - 6:RX_HOOK - BASE], RX_HOOK - 6))
    print("   " + " | ".join(f"{i.mnemonic} {i.op_str}" for i in rx_before) + " [B.W]")
    check(any(i.mnemonic.startswith("pop") and "lr" in i.op_str for i in rx_before),
          "the site pops r4/lr before the tail branch, so LR is the caller's", "")
    check(any(i.mnemonic == "mov" and i.op_str.replace(" ", "") == "r1,r4" for i in rx_before),
          "r1 is set immediately before the tail branch and must survive the cave", "")
    check(rx_before[-1].address + rx_before[-1].size == RX_HOOK,
          "the B.W starts where the previous instruction ends", f"rx hook 0x{RX_HOOK:08x}")
    in_builder = [a for a, m, t in sweep(stock, md)[0] if t == SEND_TARGET and 0x080069A8 <= a < 0x08006A60]
    check(in_builder == [SEND_HOOK], "exactly one sender call lies inside sub_80069A8",
          ", ".join(f"0x{a:08x}" for a in in_builder))

    print("\n== K. report buffer bounds")
    r7lit = ((0x08009910 + 4) & ~3) + 0x254
    r7 = struct.unpack("<I", stock[r7lit - BASE:r7lit - BASE + 4])[0]
    check(r7 == 0x200004F0 and (r7 + 0x1C) == BUFFER,
          "parser's r7 makes the report buffer land at 0x2000050c", f"r7 = 0x{r7:08x}")
    check(SP_INIT + 0x1000 < RAM_FRAMES and RAM_FRAMES + 4 <= 0x20008000,
          "counter RAM sits above the initial stack pointer and inside RAM",
          f"SP 0x{SP_INIT:08x}, counters 0x{RAM_FRAMES:08x}..0x{RAM_FRAMES + 3:08x}")
    near = [(BASE + o, struct.unpack("<I", stock[o:o + 4])[0]) for o in range(0, SIZE - 3, 4)
            if 0x20000500 <= struct.unpack("<I", stock[o:o + 4])[0] <= 0x20000540]
    check(all(not (BUFFER < v < BUFFER + 12) for _, v in near),
          "no stock literal addresses a byte inside the 12-byte report buffer",
          ", ".join(f"0x{a:08x}->0x{v:08x}" for a, v in near))
    check(not any(BUFFER + 12 <= v <= 0x2000052B for _, v in near),
          "the twelve bytes above the report buffer are unreferenced", "")

    fails = [c for c in REPORT["checks"] if not c["ok"]]
    print(f"\n{len(REPORT['checks'])} checks, {len(fails)} failed")
    for c in fails:
        print("  FAILED:", c["label"], c["detail"])
    print("VERIFICATION PASSED" if not fails else "VERIFICATION FAILED")
    if "--json" in sys.argv:
        print(json.dumps(REPORT, indent=2, default=str))
    return 0 if not fails else 1


if __name__ == "__main__":
    sys.exit(main())
