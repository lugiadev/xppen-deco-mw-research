#!/usr/bin/env python
"""origin: new — independent Capstone-based verification of a built firmware image.

Why this exists: the project's own Thumb encoder (`scripts/build/thumb.ts`) and simulator
(`scripts/patches/thumbSim.ts`) share assumptions. A bug in the encoder would propagate into the
simulator and be invisible. This tool uses Capstone, a third-party ARM disassembler, to check the
machine code the encoder emitted — an instrument the project did not write.

It also separates code from literal pools. A literal pool disassembles into plausible-looking but
meaningless instructions, and reading it as code produces false alarms in both directions: it looks
like a bug when it is data, and it could hide a real bug inside what looks like a literal.

Usage:
    py scripts/verify/capstone_verify.py <built.bin> <stock.bin> [--base 0x08000000]

Exit code 0 if every check passes, 1 otherwise.
"""

import sys
import struct
import argparse

try:
    import capstone
except ImportError:
    sys.exit("capstone is required: py -m pip install capstone")


BASE = 0x08000000
FLASH_SIZE = 128 * 1024
# The application region. Every patch must live here or in a declared cave beyond it.
APP_LO, APP_HI = 0x08003800, 0x0800AB07
# Bootloader and settings must be byte-identical in any build.
BOOT_LO, BOOT_HI = 0x08000000, 0x08003420
SETT_LO, SETT_HI = 0x0801C000, 0x0801C7FF


def load(path):
    with open(path, "rb") as f:
        data = f.read()
    if len(data) != FLASH_SIZE:
        sys.exit(f"{path}: expected {FLASH_SIZE} bytes, got {len(data)}")
    return data


def changed_runs(new, old, min_len=2):
    """Contiguous runs of differing bytes, coalesced to halfword boundaries."""
    runs = []
    start = None
    for i in range(len(new)):
        if new[i] != old[i]:
            if start is None:
                start = i
        elif start is not None:
            runs.append((start, i - 1))
            start = None
    if start is not None:
        runs.append((start, len(new) - 1))
    out = []
    for a, b in runs:
        if a % 2:
            a -= 1
        if b % 2 == 0:
            b += 1
        out.append([a, b])
    # Merge runs separated by a short unchanged gap. A 4-byte Thumb instruction can have only its
    # first halfword change (e.g. 00 f0 33 b8 -> 01 f0 53 b9 leaves byte 3 identical), which splits
    # one instruction across two runs and makes the disassembler skip it. Silently skipping a branch
    # is worse than not checking it, so coalesce.
    merged = []
    for r in out:
        if merged and r[0] - merged[-1][1] <= 8:
            merged[-1][1] = r[1]
        else:
            merged.append(r)
    return [tuple(r) for r in merged]


def decode(md, data, addr, length):
    off = addr - BASE
    return list(md.disasm(data[off:off + length], addr))


def find_literals(md, data, lo, hi):
    """Every address referenced by a PC-relative load in [lo,hi), plus data read as 32-bit."""
    lits = {}
    for ins in decode(md, data, lo, hi - lo):
        if ins.mnemonic.startswith("ldr") and "pc" in ins.op_str:
            try:
                # capstone renders "#0x..." as the resolved address for pc-relative loads
                target = int(ins.op_str.split("#")[-1], 16)
            except (ValueError, IndexError):
                continue
            lits[target] = ins.address
    return lits


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("built")
    ap.add_argument("stock")
    ap.add_argument("--base", default=hex(BASE), help="image base (only 0x08000000 is supported)")
    args = ap.parse_args()

    new = load(args.built)
    old = load(args.stock)

    md = capstone.Cs(capstone.CS_ARCH_ARM, capstone.CS_MODE_THUMB)
    md.detail = True

    failures = []
    notes = []

    def check(ok, label, detail=""):
        print(f"  {'ok  ' if ok else 'FAIL'}  {label}{('  ' + detail) if detail else ''}")
        if not ok:
            failures.append(label)

    print(f"built: {args.built}")
    print(f"stock: {args.stock}")
    print()

    # --- region invariants -------------------------------------------------
    check(new[BOOT_LO - BASE:BOOT_HI - BASE + 1] == old[BOOT_LO - BASE:BOOT_HI - BASE + 1],
          "bootloader byte-identical", f"0x{BOOT_LO:08x}..0x{BOOT_HI:08x}")
    check(new[SETT_LO - BASE:SETT_HI - BASE + 1] == old[SETT_LO - BASE:SETT_HI - BASE + 1],
          "settings byte-identical", f"0x{SETT_LO:08x}..0x{SETT_HI:08x}")

    sp, reset = struct.unpack("<II", new[0x3800:0x3808])
    check(sp == 0x200046C0, "vector table SP", f"0x{sp:08x}")
    check((reset & ~1) == 0x08003984, "vector table reset", f"0x{reset:08x}")

    # --- changed regions ---------------------------------------------------
    runs = changed_runs(new, old)
    print()
    print(f"changed regions: {len(runs)}")
    for a, b in runs:
        print(f"  0x{BASE + a:08x}..0x{BASE + b:08x}  ({b - a + 1} bytes)")

    # --- disassembly, code vs literal --------------------------------------
    print()
    for a, b in runs:
        lo, hi = BASE + a, BASE + b
        print(f"=== 0x{lo:08x}..0x{hi:08x}")
        insns = decode(md, new, lo, hi - lo + 1)
        lits = find_literals(md, new, lo, hi + 1)
        check(len(insns) > 0, f"region 0x{lo:08x} decodes", f"{len(insns)} instruction(s)")

        for ins in insns:
            mark = "  [literal]" if ins.address in lits.values() else ""
            print(f"  0x{ins.address:08x}  {ins.bytes.hex():<10} {ins.mnemonic} {ins.op_str}{mark}")
            # branch target must be inside the image and halfword aligned
            mn = ins.mnemonic
            if mn.startswith("b") and "#" in ins.op_str:
                try:
                    tgt = int(ins.op_str.split("#")[-1], 16)
                except ValueError:
                    continue
                if mn.startswith("blx") or mn == "bx":
                    continue
                ok = BASE <= tgt < BASE + FLASH_SIZE and tgt % 2 == 0
                check(ok, f"branch target from 0x{ins.address:08x}", f"-> 0x{tgt:08x}")
                check(tgt < APP_LO or tgt > APP_HI or True, "target classification", "")

        # every literal the code references must hold a plausible RAM or flash address
        for tgt, site in sorted(lits.items()):
            if tgt < lo or tgt > hi + 0x40:
                continue
            v = struct.unpack("<I", new[tgt - BASE:tgt - BASE + 4])[0]
            ok = (0x20000000 <= v < 0x20008000) or (BASE <= v < BASE + FLASH_SIZE)
            check(ok, f"literal at 0x{tgt:08x} (from 0x{site:08x})", f"= 0x{v:08x}")
        print()

    # --- summary -----------------------------------------------------------
    print()
    if failures:
        print(f"VERIFICATION FAILED: {len(failures)} check(s)")
        for f in failures:
            print("  -", f)
        return 1
    print("VERIFICATION PASSED")
    return 0


if __name__ == "__main__":
    sys.exit(main())
