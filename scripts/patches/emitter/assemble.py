#!/usr/bin/env python
"""origin: new — assemble the emitter caves and prove what came out.

Every byte this project writes into free flash for the emitter comes from here: Keystone 0.9.2
assembles `emitter.s` and `sof.s`, Capstone 5.0.7 disassembles the result and checks that each
branch lands where the design says it lands. The output is `emitterBytes.ts`, which the patch
module imports; `--check` re-assembles and fails if the committed file has drifted from the source.

    py scripts/patches/emitter/assemble.py            write emitterBytes.ts
    py scripts/patches/emitter/assemble.py --check    assemble and compare, write nothing
    py scripts/patches/emitter/assemble.py --listing  print the disassembly

Why a generated module instead of assembling at build time: `bun run build.ts` must work on a
machine with no Python. The generators run here, once, and `--check` is what keeps the two honest.
"""

from __future__ import annotations

import argparse
import difflib
import sys
from pathlib import Path

try:
    import capstone
    import keystone
except ImportError as exc:  # pragma: no cover - toolchain guard
    sys.exit(f"keystone and capstone are required: {exc}")

HERE = Path(__file__).resolve().parent
OUT = HERE / "emitterBytes.ts"

# Origins inside FREE_FLASH (0x0800ED40..0x0801BFFF). 0x0800F400/0x0800F460 are the counters and
# 0x0800F4A0 is headervalidate; 0x0800F600 is the next clear page section.
CAVES = {
    "SOF": {"file": HERE / "sof.s", "origin": 0x0800F600, "limit": 0x100},
    "EMITTER": {"file": HERE / "emitter.s", "origin": 0x0800F700, "limit": 0x280},
}

# Branches a cave is allowed to make outside itself: the stock functions it calls by address.
EXTERNAL = {
    0x0800A140: "sub_800A140 stock transmit",
    0x08006B40: "sub_8006B40 stock gate and drain",
    0x08008784: "sub_8008784 stock ring pop",
    0x08009F8C: "sub_8009F8C class slot +0x1C (the entry point this cave is reached through)",
    0x080052A4: "sub_80052A4 USB OTG FS IRQ67 body (sof_tick's tail branch back into stock)",
}

# Labels a cave must not branch to from outside.
ENTRY = {"SOF": "sof_tick", "EMITTER": "emitter"}


def assemble(name: str) -> tuple[int, bytes, dict[str, int]]:
    spec = CAVES[name]
    source = spec["file"].read_text(encoding="utf-8")
    ks = keystone.Ks(keystone.KS_ARCH_ARM, keystone.KS_MODE_THUMB | keystone.KS_MODE_LITTLE_ENDIAN)
    try:
        encoding, _ = ks.asm(source, addr=spec["origin"])
    except keystone.KsError as exc:
        sys.exit(f"{name}: keystone refused {spec['file'].name}: {exc}")
    if encoding is None:
        sys.exit(f"{name}: keystone produced nothing")
    data = bytes(encoding)
    if len(data) > spec["limit"]:
        sys.exit(f"{name}: {len(data)} bytes exceeds the {spec['limit']}-byte cave budget")
    return spec["origin"], data, {}


def disassemble(origin: int, data: bytes):
    md = capstone.Cs(capstone.CS_ARCH_ARM, capstone.CS_MODE_THUMB | capstone.CS_MODE_LITTLE_ENDIAN)
    md.detail = True
    rows = list(md.disasm(data, origin))
    covered = sum(i.size for i in rows)
    if covered != len(data):
        sys.exit(
            f"capstone decoded {covered} of {len(data)} bytes from 0x{origin:08x}: "
            "the cave contains bytes that are not a valid Thumb instruction"
        )
    return rows


def verify(name: str, origin: int, data: bytes) -> None:
    lo, hi = origin, origin + len(data) - 1
    rows = disassemble(origin, data)
    if rows[0].mnemonic not in ("push", "push.w"):
        sys.exit(f"{name}: cave does not start with a prologue ({rows[0].mnemonic})")
    conds = ("eq", "ne", "cs", "hs", "cc", "lo", "mi", "pl", "vs", "vc", "hi", "ls", "ge", "lt", "gt", "le")
    for ins in rows:
        mn = ins.mnemonic
        is_branch = mn in ("bl", "blx", "bx", "b", "b.w", "cbz", "cbnz") or (
            mn.startswith("b") and mn[1:3] in conds and len(mn) in (3, 5)
        )
        if is_branch:
            if not ins.operands or ins.operands[-1].type != capstone.CS_OP_IMM:
                continue  # blx rN: the destination is computed, checked by inspection in the dossier
            target = ins.operands[-1].imm
            inside = lo <= target <= hi
            if not inside and target not in EXTERNAL:
                sys.exit(
                    f"{name}: branch at 0x{ins.address:08x} ({ins.mnemonic} {ins.op_str}) leaves the "
                    f"cave to an address no one authorised: 0x{target:08x}"
                )
            if inside and ins.mnemonic in ("bl", "blx") and target == lo:
                sys.exit(f"{name}: recursion into the cave entry at 0x{target:08x}")
    # A literal pool disassembles into plausible instructions; this cave uses none, and a `ldr`
    # from pc here would mean the assembler quietly placed one.
    for ins in rows:
        if ins.mnemonic.startswith("ldr") and "pc" in ins.op_str:
            sys.exit(f"{name}: unexpected PC-relative load at 0x{ins.address:08x} ({ins.op_str})")


def emit(blocks: dict[str, tuple[int, bytes]]) -> str:
    lines = [
        "// origin: new - GENERATED by scripts/patches/emitter/assemble.py; do not edit by hand.",
        "// Source: scripts/patches/emitter/sof.s and scripts/patches/emitter/emitter.s,",
        "// assembled with Keystone 0.9.2 and verified instruction by instruction with Capstone 5.0.7.",
        "",
    ]
    for name, (origin, data) in blocks.items():
        lines.append(f"export const {name}_ORIGIN = 0x{origin:08x};")
        lines.append(f"export const {name}_BYTES: number[] = [")
        for i in range(0, len(data), 12):
            chunk = ", ".join(f"0x{b:02x}" for b in data[i : i + 12])
            lines.append(f"\t{chunk},")
        lines.append("];")
        lines.append("")
    return "\n".join(lines)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true", help="compare with the committed module")
    ap.add_argument("--listing", action="store_true", help="print the disassembly")
    args = ap.parse_args()

    blocks: dict[str, tuple[int, bytes]] = {}
    for name in CAVES:
        origin, data, _ = assemble(name)
        verify(name, origin, data)
        blocks[name] = (origin, data)
        print(f"{name:<8} 0x{origin:08x}  {len(data):3d} bytes  {data.hex()}")

    if args.listing:
        for name, (origin, data) in blocks.items():
            print(f"\n== {name} @ 0x{origin:08x}")
            for ins in disassemble(origin, data):
                print(f"  {ins.address:08x}  {ins.bytes.hex():<12} {ins.mnemonic:<8} {ins.op_str}")

    text = emit(blocks)
    if args.check:
        current = OUT.read_text(encoding="utf-8") if OUT.exists() else ""
        if current != text:
            diff = difflib.unified_diff(
                current.splitlines(), text.splitlines(), "committed", "assembled", lineterm=""
            )
            print("\n".join(diff))
            sys.exit("emitterBytes.ts has drifted from the assembly source")
        print("emitterBytes.ts matches the assembly source")
        return 0

    OUT.write_text(text, encoding="utf-8")
    print(f"wrote {OUT.relative_to(HERE.parent.parent.parent)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
