#!/usr/bin/env python3
"""IDA Pro 9.x headless analysis of the Deco MW application image.

Loads a working copy of a stock dump as a raw ARM binary at 0x08000000, seeds the
Cortex-M vector table as functions, and writes a listing plus a function table.

Usage (from the repo root, on a COPY — never the archive):

    idat.exe -A -c -parm -b0x08000000 \
        -S"scripts/fw/idaAnalyze.py" -L".scratch/fw/work/ida.log" \
        ".scratch/fw/work/dump2.bin"

Outputs into .scratch/fw/work/:
    listing.txt     disassembly of the application region
    funcs.tsv       address, name, size for every recovered function
    strings.tsv     string table

Read-only with respect to the image. IDA writes its own .i64 database beside the input.
"""

import idc
import ida_auto
import ida_bytes
import ida_funcs
import ida_nalt
import ida_segment
import idautils

BASE = 0x08000000
LEN = 131072
APP_START = 0x08003800
CODE_START = 0x08003970
CODE_END = 0x0800AB07

FRONT = 92  # Cortex-M4 core vectors + 76 external IRQs


def out_dir():
    """IDA was handed a path; write beside the input file."""
    p = ida_nalt.get_input_file_path().replace("\\", "/")
    return p.rsplit("/", 1)[0] + "/"


def in_image(v):
    return BASE <= v < BASE + LEN


def seed_vectors():
    """Every live vector becomes a function, so flow analysis reaches all handlers."""
    n = 0
    for i in range(FRONT):
        v = idc.get_wide_dword(APP_START + i * 4)
        if not in_image(v):
            continue
        ea = v & ~1
        idc.create_insn(ea)
        ida_funcs.add_func(ea)
        n += 1
    return n


def sweep_unclaimed():
    """Catch function entries no vector points at (thread bodies, callbacks)."""
    n = 0
    for ea in range(CODE_START, CODE_END - 4, 2):
        if ida_funcs.get_func(ea):
            continue
        if not ida_bytes.is_unknown(ida_bytes.get_flags(ea)):
            continue
        idc.create_insn(ea)
        n += 1
    return n


def write_listing(path):
    with open(path, "w", encoding="utf-8") as fh:
        ea = CODE_START
        while ea < CODE_END:
            f = ida_funcs.get_func(ea)
            if f and f.start_ea == ea:
                fh.write("\n; ---- %s ----\n" % idc.get_func_name(ea))
            fh.write("%08x  %s\n" % (ea, idc.GetDisasm(ea)))
            nxt = idc.next_head(ea, CODE_END)
            if nxt <= ea:
                nxt = ea + 2
            ea = nxt


def write_funcs(path):
    rows = []
    for ea in idautils.Functions():
        f = ida_funcs.get_func(ea)
        rows.append((ea, idc.get_func_name(ea), f.end_ea - ea))
    rows.sort()
    with open(path, "w", encoding="utf-8") as fh:
        for ea, nm, sz in rows:
            fh.write("%08x\t%s\t%d\n" % (ea, nm, sz))
    return len(rows)


def write_strings(path):
    n = 0
    with open(path, "w", encoding="utf-8") as fh:
        for s in idautils.Strings():
            fh.write("%08x\t%d\t%r\n" % (s.ea, s.length, str(s)))
            n += 1
    return n


def main():
    d = out_dir()

    # Cortex-M is Thumb throughout; the segment default must say so or every
    # literal pool entry gets decoded as ARM and the listing is noise.
    if ida_segment.getseg(BASE):
        idc.set_default_sreg_value(BASE, "T", 1)

    seeded = seed_vectors()
    ida_auto.auto_wait()
    swept = sweep_unclaimed()
    ida_auto.auto_wait()

    write_listing(d + "listing.txt")
    funcs = write_funcs(d + "funcs.tsv")
    strings = write_strings(d + "strings.tsv")

    print("seeded vectors: %d" % seeded)
    print("swept entries:  %d" % swept)
    print("functions:      %d" % funcs)
    print("strings:        %d" % strings)
    print("done")
    idc.qexit(0)


main()
