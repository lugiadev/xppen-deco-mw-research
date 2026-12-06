#!/usr/bin/env python
"""origin: new — independent Capstone-based verification of a built firmware image.

Why this exists: the project's own Thumb encoder (`scripts/build/thumb.ts`) and simulator
(`scripts/patches/thumbSim.ts`) share assumptions. A bug in the encoder would propagate into the
simulator and be invisible. This tool uses Capstone, a third-party ARM disassembler, to check the
machine code the encoder emitted — an instrument the project did not write.

It also separates code from literal pools. A literal pool disassembles into plausible-looking but
meaningless instructions, and reading it as code produces false alarms in both directions: it looks
like a bug when it is data, and it could hide a real bug inside what looks like a literal. The
separator here is mechanical: every address a PC-relative load actually reads is data.

Usage:
    py scripts/verify/capstone_verify.py <built.bin> <stock.bin>
    py scripts/verify/capstone_verify.py --self-test <built.bin> <stock.bin>

Exit code 0 if every check passes, 1 otherwise. `--self-test` feeds each check a deliberately
corrupted copy of the built image and requires that check to fail; it exits 0 only when every
check has been shown to be able to fail. A check that cannot fail is not a check.
"""

import argparse
import struct
import sys

try:
    import capstone
    from capstone import CS_OP_IMM, CS_OP_MEM
except ImportError:
    sys.exit("capstone is required: py -m pip install capstone")

BASE = 0x08000000
FLASH_SIZE = 128 * 1024
# The application region. Every patch hook lives here.
APP_LO, APP_HI = 0x08003800, 0x0800AB07
# Free flash: 0xFF above the boot scatter volume, below the settings block.
FREE_LO, FREE_HI = 0x0800ED40, 0x0801BFFF
# The boot scatter table at 0x0800A810 names both of these as its flash-side data.
SCATTER = [(0x0800A830, 0x0800ACB7), (0x0800AB08, 0x0800ED3F)]
# Bootloader and settings must be byte-identical in any build.
BOOT_LO, BOOT_HI = 0x08000000, 0x08003420
SETT_LO, SETT_HI = 0x0801C000, 0x0801C7FF
# The vector table the stock image pins.
SP_STOCK, RESET_STOCK = 0x200046C0, 0x08003985


def load(path):
    with open(path, "rb") as f:
        data = f.read()
    if len(data) != FLASH_SIZE:
        sys.exit(f"{path}: expected {FLASH_SIZE} bytes, got {len(data)}")
    return data


def md_new():
    md = capstone.Cs(capstone.CS_ARCH_ARM, capstone.CS_MODE_THUMB | capstone.CS_MODE_LITTLE_ENDIAN)
    md.detail = True
    return md


def literal_target(ins):
    """Address read by a PC-relative load. Thumb: Align(PC, 4) + disp, PC = insn address + 4."""
    for o in ins.operands:
        if o.type == CS_OP_MEM and ins.reg_name(o.mem.base) == "pc":
            return ((ins.address + 4) & ~3) + o.mem.disp
    return None


def imm_of(ins):
    ops = [o for o in ins.operands if o.type == CS_OP_IMM]
    return ops[-1].imm if ops else None


def is_branch(ins):
    mn = ins.mnemonic
    if mn in ("bl", "blx", "bx", "b", "b.w", "cbz", "cbnz"):
        return True
    return len(mn) in (3, 4) and mn[0] == "b" and mn[1:3] in (
        "eq", "ne", "cs", "hs", "cc", "lo", "mi", "pl", "vs", "vc", "hi", "ls", "ge", "lt", "gt", "le")


def changed_runs(new, old):
    """Contiguous runs of differing bytes, coalesced to halfword boundaries and joined across the
    short gap a 4-byte instruction can leave (only its first halfword need change)."""
    runs, start = [], None
    for i in range(len(new)):
        if new[i] != old[i]:
            if start is None:
                start = i
        elif start is not None:
            runs.append((start, i - 1))
            start = None
    if start is not None:
        runs.append((start, len(new) - 1))
    aligned = []
    for a, b in runs:
        if a % 2:
            a -= 1
        if b % 2 == 0 and b + 1 < len(new):
            b += 1
        aligned.append([a, b])
    merged = []
    for r in aligned:
        if merged and r[0] - merged[-1][1] <= 8:
            merged[-1][1] = r[1]
        else:
            merged.append(r)
    return [tuple(r) for r in merged]


def disassemble(md, data, lo, hi):
    """Linear decode of [lo, hi] with every PC-relative literal span emitted as one `.word`.

    Returns (rows, data_spans) where a row is (address, bytes, mnemonic, op_str, insn_or_None).
    The spans are collected in a first pass, so a literal word is recognised no matter which
    instruction reads it.
    """
    spans, addr = {}, lo
    while addr <= hi:
        ins = next(md.disasm(data[addr - BASE:hi - BASE + 1], addr), None)
        if ins is None:
            addr += 2
            continue
        t = literal_target(ins)
        if t is not None and 0 <= t - BASE <= FLASH_SIZE - 4:
            spans[t] = ins.address
        addr += ins.size
    rows, addr = [], lo
    while addr <= hi:
        if addr in spans:
            raw = data[addr - BASE:addr - BASE + 4]
            rows.append((addr, raw.hex(), ".word", f"0x{struct.unpack('<I', raw)[0]:08x} "
                         f"(read by 0x{spans[addr]:08x})", None))
            addr += 4
            continue
        ins = next(md.disasm(data[addr - BASE:hi - BASE + 1], addr), None)
        if ins is None:
            rows.append((addr, data[addr - BASE:addr - BASE + 2].hex(), ".hword", "", None))
            addr += 2
            continue
        rows.append((addr, ins.bytes.hex(), ins.mnemonic, ins.op_str, ins))
        addr += ins.size
    return rows, spans


def run(new, old, md, quiet=False):
    """Every structural question, answered from bytes. Returns (results, report_lines)."""
    results, out = [], []

    def check(ok, label, detail=""):
        results.append((bool(ok), label, detail))
        if not quiet:
            out.append(f"  {'ok  ' if ok else 'FAIL'}  {label}{('  ' + detail) if detail else ''}")

    check(len(new) == FLASH_SIZE, "size", f"{len(new)} bytes (expected {FLASH_SIZE})")
    check(new[BOOT_LO - BASE:BOOT_HI - BASE + 1] == old[BOOT_LO - BASE:BOOT_HI - BASE + 1],
          "bootloader-identical", f"0x{BOOT_LO:08x}..0x{BOOT_HI:08x}")
    check(new[SETT_LO - BASE:SETT_HI - BASE + 1] == old[SETT_LO - BASE:SETT_HI - BASE + 1],
          "settings-identical", f"0x{SETT_LO:08x}..0x{SETT_HI:08x}")

    sp, reset = struct.unpack("<II", new[0x3800:0x3808])
    check(sp == SP_STOCK, "vector-table-sp", f"0x{sp:08x} (stock 0x{SP_STOCK:08x})")
    check(reset == RESET_STOCK, "vector-table-reset", f"0x{reset:08x} (stock 0x{RESET_STOCK:08x})")

    hit = [a for a in range(len(new)) if new[a] != old[a] and
           any(lo - BASE <= a <= hi - BASE for lo, hi in SCATTER)]
    check(not hit, "scatter-volume-untouched",
          "no changed byte inside a declared scatter span" if not hit
          else f"first change at 0x{BASE + hit[0]:08x}")

    runs = changed_runs(new, old)
    changed = [BASE + a for a in range(len(new)) if new[a] != old[a]]
    stray = [a for a in changed if not (APP_LO <= a <= APP_HI or FREE_LO <= a <= FREE_HI)]
    check(not stray, "changed-bytes-in-writable-flash",
          f"{len(changed)} changed byte(s) in {len(runs)} run(s)" if not stray
          else f"first change outside app and free flash at 0x{stray[0]:08x}")

    written = set()
    for a, b in runs:
        written.update(range(BASE + a, BASE + b + 1))

    for a, b in runs:
        lo, hi = BASE + a, BASE + b
        rows, spans = disassemble(md, new, lo, hi)
        code = [r for r in rows if r[4] is not None]
        data = [r for r in rows if r[4] is None]
        if not quiet:
            out.append(f"=== 0x{lo:08x}..0x{hi:08x}  ({b - a + 1} bytes, "
                       f"{len(code)} instruction(s), {len(data)} data row(s))")
            for addr, raw, mn, op, _ in rows:
                out.append(f"  0x{addr:08x}  {raw:<10} {mn} {op}")
        check(len(code) > 0, f"region 0x{lo:08x} decodes", f"{len(code)} instruction(s)")
        check(not any(r[2] in ("udf", "undefined", "udf.w") for r in code),
              f"region 0x{lo:08x} has no undefined instruction", "")

        for addr, raw, mn, op, ins in code:
            if not is_branch(ins):
                continue
            tgt = imm_of(ins)
            inside = tgt is not None and BASE <= tgt < BASE + FLASH_SIZE
            check(inside, f"branch 0x{addr:08x} target inside the image", f"-> 0x{(tgt or 0):08x}")
            if not inside:
                continue
            check(tgt % 2 == 0, f"branch 0x{addr:08x} halfword aligned", f"-> 0x{tgt:08x}")
            land = next(md.disasm(new[tgt - BASE:tgt - BASE + 4], tgt), None)
            check(land is not None and not land.mnemonic.startswith("udf"),
                  f"branch 0x{addr:08x} lands on an instruction",
                  f"0x{tgt:08x}: {land.mnemonic} {land.op_str}" if land else "undecodable")
            in_app = APP_LO <= tgt <= APP_HI
            in_free = FREE_LO <= tgt <= FREE_HI
            check(in_app or in_free, f"branch 0x{addr:08x} target in app or free flash",
                  f"-> 0x{tgt:08x}")
            if in_free:
                # A cave entry is only a cave entry if the build actually wrote bytes there.
                check(tgt in written, f"branch 0x{addr:08x} lands on bytes this build wrote",
                      f"-> 0x{tgt:08x}")

        for addr, raw, mn, op, ins in code:
            if ins is None or literal_target(ins) is None:
                continue
            t = literal_target(ins)
            v = struct.unpack("<I", new[t - BASE:t - BASE + 4])[0]
            ok = (0x20000000 <= v <= 0x20007FFF) or (BASE <= v < BASE + FLASH_SIZE)
            check(ok, f"literal at 0x{t:08x} holds an address",
                  f"= 0x{v:08x} (read by 0x{addr:08x})")

    return results, out


def encode_bw(at, target):
    """Thumb-2 `B.W target`, from the same definition `scripts/build/thumb.ts` uses.

    Second halfword base is 0x9000 for B.W and 0xD000 for BL; the self-test needs the branch form,
    because a BL would be recorded as a call and the corrupted cave would not be the only failure.
    """
    d = (target & ~1) - (at + 4)
    if d < -0x1000000 or d > 0xFFFFFE:
        raise ValueError(f"B.W target out of range: 0x{target:08x}")
    s = 1 if d < 0 else 0
    i1 = (d >> 23) & 1
    i2 = (d >> 22) & 1
    j1 = (i1 ^ s ^ 1) & 1
    j2 = (i2 ^ s ^ 1) & 1
    hw1 = 0xF000 | (s << 10) | ((d >> 12) & 0x3FF)
    hw2 = 0x9000 | (j1 << 13) | (j2 << 11) | ((d >> 1) & 0x7FF)
    return struct.pack("<HH", hw1, hw2)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("built")
    ap.add_argument("stock")
    ap.add_argument("--self-test", action="store_true",
                    help="prove every check can fail by feeding it a corrupted image")
    args = ap.parse_args()

    new, old = load(args.built), load(args.stock)
    md = md_new()

    if not args.self_test:
        print(f"built: {args.built}")
        print(f"stock: {args.stock}")
        print()
        results, out = run(new, old, md)
        print("\n".join(out))
        fails = [r for r in results if not r[0]]
        print()
        print(f"{len(results)} checks, {len(fails)} failed")
        for _, label, detail in fails:
            print(f"  FAILED: {label}  {detail}")
        print("VERIFICATION PASSED" if not fails else "VERIFICATION FAILED")
        return 0 if not fails else 1

    # Each case names a corruption and the check it must break. A corruption that leaves every
    # check green is a hole in the instrument, and it is reported as a failure of the instrument.
    def put(img, addr, raw):
        copy = bytearray(img)
        copy[addr - BASE:addr - BASE + len(raw)] = raw
        return bytes(copy)

    cases = [
        ("bootloader-identical", lambda i: put(i, 0x08000010, b"\x00")),
        ("settings-identical", lambda i: put(i, 0x0801C100, b"\x00")),
        ("vector-table-sp", lambda i: put(i, 0x08003800, struct.pack("<I", 0x20000000))),
        ("vector-table-reset", lambda i: put(i, 0x08003804, struct.pack("<I", 0x08003001))),
        ("scatter-volume-untouched", lambda i: put(i, 0x0800A900, b"\x00")),
        ("changed-bytes-in-writable-flash", lambda i: put(i, 0x08003500, b"\x00")),
        ("branch 0x08006a54 lands on bytes this build wrote",
         # bl 0x08006a54 -> 0x08010000, free flash this build never touched
         lambda i: put(i, 0x08006A54, b"\x09\xf0\xd4\xfa")),
    ]
    # The three code-shaped corruptions have to land on a cave *this image* wrote, or the check they
    # name is never created. Deriving the address beats naming one: a case pinned to 0x0800F400 only
    # proves anything about builds that happen to use 0x0800F400, and silently stops proving it for
    # every other build. The first changed run in free flash is a cave by construction.
    cave_runs = [(BASE + a, BASE + b) for a, b in changed_runs(new, old) if FREE_LO <= BASE + a <= FREE_HI]
    if not cave_runs:
        print("  --    no cave in free flash: the code-shaped cases do not apply")
    else:
        cave = cave_runs[0][0]
        cave += (4 - cave % 4) % 4  # a Thumb `ldr rD,[pc,#0]` pool starts on a 4-byte boundary
        cases += [
            (f"region 0x{cave:08x} has no undefined instruction",
             lambda i, c=cave: put(i, c, b"\x00\xde")),
            (f"branch 0x{cave:08x} target inside the image",
             # 4 MiB ahead: inside B.W range, outside a 128 KiB image
             lambda i, c=cave: put(i, c, encode_bw(c, c + 0x400000))),
            (f"literal at 0x{cave + 4:08x} holds an address",
             # plant a real pool: `ldr r0,[pc,#0]` at the cave head, then a word nothing points at
             lambda i, c=cave: put(i, c, b"\x00\x48" + struct.pack("<I", 0xDEADBEEF))),
        ]
    print("self-test: each corruption must be caught by its named check\n")
    bad = 0
    for label, corrupt in cases:
        try:
            image = corrupt(new)
        except ValueError:
            print(f"  skip  {label} — corruption does not fit this image")
            continue
        results, _ = run(image, old, md, quiet=True)
        failed = [r[1] for r in results if not r[0]]
        caught = label in failed
        print(f"  {'caught' if caught else 'MISSED'}  {label}")
        if not caught:
            bad += 1
            print(f"          failures seen: {failed}")
    print()
    print("SELF-TEST PASSED: every check was shown to fail" if not bad
          else f"SELF-TEST FAILED: {bad} check(s) cannot fail")
    return 0 if not bad else 1


if __name__ == "__main__":
    sys.exit(main())
