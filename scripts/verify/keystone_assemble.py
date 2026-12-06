#!/usr/bin/env python
"""origin: new — assemble ARM Thumb patch code with Keystone and verify it with Capstone.

Resolves the toolchain limitation properly: the project no longer hand-encodes bytes. Patch code is
written as assembly source and assembled by Keystone (a third-party ARM assembler), then disassembled
by Capstone to prove the encoding lands where the source said it would.

Keystone is validated against the stock image: assembling the stock instruction at its stock address
must reproduce the stock bytes exactly.

Usage:
    py scripts/verify/keystone_assemble.py --selftest
    py scripts/verify/keystone_assemble.py <source.s> <base-address-hex>
"""

import sys
import argparse

try:
    import capstone
    import keystone
except ImportError as e:
    sys.exit(f"needs capstone and keystone: py -m pip install capstone keystone-engine ({e})")


def make():
    ks = keystone.Ks(keystone.KS_ARCH_ARM, keystone.KS_MODE_THUMB)
    cs = capstone.Cs(capstone.CS_ARCH_ARM, capstone.CS_MODE_THUMB)
    return ks, cs


def assemble(ks, source, base):
    enc, count = ks.asm(source, base)
    if enc is None:
        raise SystemExit(f"keystone failed on:\n{source}")
    return bytes(enc), count


def selftest():
    """Prove Keystone reproduces known-good stock bytes before trusting it."""
    ks, cs = make()
    cases = [
        # (address, source, expected stock bytes from artifacts/blobs/deco-mw/ic902-main-f6e8eb565043.bin)
        (0x08006A54, "bl #0x08006934", "fff76eff"),
        (0x080098A2, "b.w #0x0800990C", "00f033b8"),
        (0x08003984, "ldr r0, [pc, #4]", "0148"),
    ]
    ok = 0
    for addr, src, expect in cases:
        got = assemble(ks, src, addr)[0].hex()
        good = got == expect
        print(f"  {'ok  ' if good else 'FAIL'}  0x{addr:08x}  {src:<22} -> {got}  (stock {expect})")
        ok += good
    if ok != len(cases):
        sys.exit("SELFTEST FAILED: keystone does not reproduce stock bytes")
    print(f"selftest: {ok}/{len(cases)} stock instructions reproduced by Keystone")
    return 0


def build(path, base_hex):
    ks, cs = make()
    base = int(base_hex, 16)
    source = open(path, encoding="utf-8").read()
    raw, count = assemble(ks, source, base)
    print(f"{path}: {count} statement(s), {len(raw)} bytes at 0x{base:08x}\n")
    for ins in cs.disasm(raw, base):
        print(f"  0x{ins.address:08x}  {ins.bytes.hex():<10} {ins.mnemonic} {ins.op_str}")
    out = path.rsplit(".", 1)[0] + ".bin"
    open(out, "wb").write(raw)
    print(f"\nwrote {out} ({len(raw)} bytes)")
    return 0


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("source", nargs="?")
    ap.add_argument("base", nargs="?", default="0x0800f600")
    ap.add_argument("--selftest", action="store_true")
    a = ap.parse_args()
    sys.exit(selftest() if a.selftest or not a.source else build(a.source, a.base))
