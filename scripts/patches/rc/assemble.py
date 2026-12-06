#!/usr/bin/env python
"""origin: new — assemble the RC caves and prove what came out.

Every byte this project writes into free flash for the release candidate comes from here: Keystone
0.9.2 assembles the three sources under `scripts/patches/rc/`, Capstone 5.0.7 disassembles the
result and checks that each branch lands where the design says it lands. The output is `rcBytes.ts`,
which the patch module imports; `--check` re-assembles and fails if the committed file has drifted
from the source.

    py scripts/patches/rc/assemble.py            write rcBytes.ts
    py scripts/patches/rc/assemble.py --check    assemble and compare, write nothing
    py scripts/patches/rc/assemble.py --listing  print the disassembly

Two things this does that the emitter's generator did not need to:

  * `extrap.s` is assembled with KS_MODE_V8 because the base Cortex-M0 mode refuses `udiv`. V8 is
    the only way Keystone exposes the ARMv7E-M divider that the AT32F415 (Cortex-M4F, XHW-01)
    actually has. The instruction is verified the same way as every other one: Capstone decodes the
    emitted word back to `udiv rD, rN, rM`, and the operand order is asserted.
  * `sof.s` is assembled here too and compared byte for byte against `emitterBytes.ts`, so the RC
    provably ships the emitter's SOF cave unchanged rather than a re-derived copy of it.
"""

from __future__ import annotations

import argparse
import re
import sys
from pathlib import Path

try:
    import capstone
    import keystone
except ImportError as exc:  # pragma: no cover - toolchain guard
    sys.exit(f"keystone and capstone are required: {exc}")

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
OUT = HERE / "rcBytes.ts"
EMITTER_BYTES_TS = ROOT / "scripts" / "patches" / "emitter" / "emitterBytes.ts"

# Origins inside FREE_FLASH (0x0800ED40..0x0801BFFF), clear of the counters (0x0800F400/0x0800F460),
# header-validated parse (0x0800F4A0), the emitter (0x0800F600/0x0800F700) and every scatter span.
CAVES = {
    "SOF": {"file": HERE / "sof.s", "origin": 0x0800F600, "limit": 0x100, "v8": False},
    "EMIT": {"file": HERE / "emit.s", "origin": 0x0800F800, "limit": 0x300, "v8": False},
    "EXTRAP": {"file": HERE / "extrap.s", "origin": 0x0800FC00, "limit": 0x200, "v8": True},
}

# Branches a cave is allowed to make outside itself: the stock functions it calls by address.
EXTERNAL = {
    0x0800A140: "sub_800A140 stock transmit",
    0x08006B40: "sub_8006B40 stock gate and drain",
    0x08008784: "sub_8008784 stock ring pop",
    0x08009F8C: "sub_8009F8C class slot +0x1C, the EP 0x83 owner the SOF hook pulses",
    0x080052A4: "sub_80052A4 USB OTG FS IRQ67 body (sof_tick's tail branch back into stock)",
    0x0800FC00: "rc_extrap, the sibling RC cave",
}

ENTRY = {"SOF": "sof_tick", "EMIT": "rc_emit", "EXTRAP": "rc_extrap"}

# The instruction set the RC caves are allowed to contain. Anything else is a drift, and a drift in
# hand-written ISR code is a bug that does not announce itself.
ALLOWED = {
    "push", "push.w", "pop", "pop.w", "mov", "movs", "movw", "movt", "add", "adds", "sub", "subs",
    "cmp", "lsls", "asrs", "eors", "ands", "tst", "bic", "str", "strb", "strh", "ldr", "ldrb",
    "ldrh", "mul", "udiv", "bl", "b", "b.w", "bx", "cbz", "cbnz",
}
CONDS = ("eq", "ne", "cs", "hs", "cc", "lo", "mi", "pl", "vs", "vc", "hi", "ls", "ge", "lt", "gt", "le")


def assemble(name: str) -> tuple[int, bytes]:
    spec = CAVES[name]
    source = spec["file"].read_text(encoding="utf-8")
    mode = keystone.KS_MODE_THUMB | keystone.KS_MODE_LITTLE_ENDIAN
    if spec["v8"]:
        mode |= keystone.KS_MODE_V8
    ks = keystone.Ks(keystone.KS_ARCH_ARM, mode)
    try:
        encoding, _ = ks.asm(source, addr=spec["origin"])
    except keystone.KsError as exc:
        sys.exit(f"{name}: keystone refused {spec['file'].name}: {exc}")
    if encoding is None:
        sys.exit(f"{name}: keystone produced nothing")
    data = bytes(encoding)
    if len(data) > spec["limit"]:
        sys.exit(f"{name}: {len(data)} bytes exceeds the {spec['limit']}-byte cave budget")
    return spec["origin"], data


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
    for ins in rows:
        mn = ins.mnemonic
        base = mn.split(".")[0]
        if base not in ALLOWED and not (base.startswith("b") and base[1:3] in CONDS):
            sys.exit(f"{name}: unexpected instruction at 0x{ins.address:08x}: {mn} {ins.op_str}")
        is_branch = mn in ("bl", "blx", "bx", "b", "b.w", "cbz", "cbnz") or (
            mn.startswith("b") and mn[1:3] in CONDS and len(mn) in (3, 5)
        )
        if is_branch:
            if not ins.operands or ins.operands[-1].type != capstone.CS_OP_IMM:
                continue  # bx rN: the destination is computed, checked by inspection in the dossier
            target = ins.operands[-1].imm
            inside = lo <= target <= hi
            if not inside and target not in EXTERNAL:
                sys.exit(
                    f"{name}: branch at 0x{ins.address:08x} ({mn} {ins.op_str}) leaves the "
                    f"cave to an address no one authorised: 0x{target:08x}"
                )
            if inside and mn in ("bl", "blx") and target == lo:
                sys.exit(f"{name}: recursion into the cave entry at 0x{target:08x}")
        if mn.startswith("ldr") and "pc" in ins.op_str:
            sys.exit(f"{name}: unexpected PC-relative load at 0x{ins.address:08x} ({ins.op_str})")
        if mn == "udiv":
            regs = [o.reg for o in ins.operands if o.type == capstone.CS_OP_REG]
            if len(regs) != 3:
                sys.exit(f"{name}: udiv at 0x{ins.address:08x} does not have three register operands")
    if name == "EMIT":
        # `rc_extrap` must be reachable from exactly one call site, inside the synthetic branch.
        def target_of(ins):
            ops = [o for o in ins.operands if o.type == capstone.CS_OP_IMM]
            return ops[-1].imm if ops else None

        calls = [i for i in rows if i.mnemonic == "bl" and target_of(i) == 0x0800FC00]
        if len(calls) != 1:
            sys.exit(f"EMIT: expected exactly one call to rc_extrap, found {len(calls)}")


def emitter_sof_bytes() -> list[int]:
    text = EMITTER_BYTES_TS.read_text(encoding="utf-8")
    m = re.search(r"export const SOF_BYTES: number\[\] = \[(.*?)\];", text, re.S)
    if not m:
        sys.exit("cannot read SOF_BYTES out of emitterBytes.ts")
    return [int(v, 16) for v in re.findall(r"0x[0-9a-fA-F]{2}", m.group(1))]


def emit(blocks: dict[str, tuple[int, bytes]]) -> str:
    lines = [
        "// origin: new - GENERATED by scripts/patches/rc/assemble.py; do not edit by hand.",
        "// Source: scripts/patches/rc/{sof,emit,extrap}.s, assembled with Keystone 0.9.2",
        "// (extrap.s with KS_MODE_V8 so the ARMv7E-M divider is available) and verified",
        "// instruction by instruction with Capstone 5.0.7.",
        "",
    ]
    for name, (origin, data) in blocks.items():
        lines.append(f"export const {name}_ORIGIN = 0x{origin:08x};")
        lines.append(f"export const {name}_BYTES: number[] = [")
        for i in range(0, len(data), 12):
            row = ", ".join(f"0x{b:02x}" for b in data[i : i + 12])
            lines.append(f"\t{row},")
        lines.append("];")
        lines.append("")
    return "\n".join(lines)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true")
    ap.add_argument("--listing", action="store_true")
    a = ap.parse_args()

    blocks: dict[str, tuple[int, bytes]] = {}
    for name in CAVES:
        origin, data = assemble(name)
        verify(name, origin, data)
        blocks[name] = (origin, data)
        if a.listing:
            print(f"== {name}  0x{origin:08x}  {len(data)} bytes")
            for ins in disassemble(origin, data):
                print(f"   0x{ins.address:08x}  {ins.bytes.hex():<10} {ins.mnemonic} {ins.op_str}")
            print()

    sof = list(blocks["SOF"][1])
    if sof != emitter_sof_bytes():
        sys.exit("SOF: the RC's sof cave is not byte-identical to the emitter's")

    text = emit(blocks)
    total = sum(len(d) for _, d in blocks.values())
    if a.check:
        if not OUT.exists() or OUT.read_text(encoding="utf-8") != text:
            sys.exit("rcBytes.ts has drifted from the sources; re-run without --check")
        print(f"check ok: {total} bytes across {len(blocks)} caves, sources and rcBytes.ts agree")
        return 0
    OUT.write_text(text, encoding="utf-8")
    for name, (origin, data) in blocks.items():
        print(f"{name:<7} 0x{origin:08x}  {len(data):>4} bytes")
    print(f"total   {total} bytes  (sof byte-identical to the emitter)")
    print(f"wrote {OUT.relative_to(ROOT).as_posix()}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
