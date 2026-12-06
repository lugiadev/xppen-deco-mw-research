#!/usr/bin/env python3
"""Full-image IDA dump: one listing row per decoded instruction, over the whole image.

`scripts/fw/idaAnalyze.py` writes a listing only for CODE_START..CODE_END
(0x08003970..0x0800AB07), which silently drops the boot region below 0x08003970 and any
code IDA never claimed as a function. Two investigations stalled on that: "sub_X has no
caller in the listing" is not the same statement as "sub_X has no caller in the image",
and a store in the dropped region cannot be seen at all.

This writes the same row format but walks the whole image, so the output feeds
`scripts/fw/memAccess.ts` and `scripts/fw/callGraph.ts` unchanged. Header rows mark both
function starts and the starts of uncovered gaps, so a register tracker resets its model
at every boundary and a store in unrecovered code is still reported.

It also emits IDA's own cross-reference view for a set of RAM addresses. That is an
independent instrument: the hand-rolled literal scanner and IDA's xref database should
agree, and where they disagree the disagreement is the finding.

Usage (run on a COPY, never the archive):

    "E:/IDA/IDA 9.1 Pro/idat.exe" -A -c -parm -b0x08000000 \
        -S"scripts/fw/idaFull.py" -L".scratch/fw/work/ida-full.log" \
        ".scratch/fw/work/app.bin"

Outputs beside the input:  listing-full.txt, xrefs.tsv, gaps.txt
"""

import ida_auto
import ida_bytes
import ida_funcs
import ida_nalt
import idautils
import idc

BASE = 0x08000000
LEN = 131072
END = BASE + LEN

# The image carries two Cortex-M vector tables. Seeding only one leaves the other region
# with no analysis roots, which is how a real caller can look absent.
VECTOR_TABLES = [0x08000000, 0x08003800]
FRONT = 92  # Cortex-M4 core vectors + 76 external IRQs

# RAM windows whose writers are under investigation.
WATCH = [
    (0x200001C0, 0x20000200, "driver-struct"),
    (0x200015E4, 0x20001610, "exint-table"),
    (0x20001500, 0x20001640, "exint-neighbourhood"),
    (0x20000000, 0x20000040, "vector-scratch"),
]

NL = chr(10)


def out_dir():
    p = ida_nalt.get_input_file_path().replace("\\", "/")
    return p.rsplit("/", 1)[0] + "/"


def in_image(v):
    return BASE <= v < END


def seed_vectors():
    n = 0
    for tbl in VECTOR_TABLES:
        for i in range(FRONT):
            v = idc.get_wide_dword(tbl + i * 4)
            if not in_image(v):
                continue
            ea = v & ~1
            idc.create_insn(ea)
            ida_funcs.add_func(ea)
            n += 1
    return n


def sweep_unclaimed():
    """Every address IDA has not classified becomes an instruction, so unrecovered code
    still shows up in the listing instead of vanishing into a gap."""
    n = 0
    for ea in range(BASE, END - 4, 2):
        if ida_funcs.get_func(ea):
            continue
        if not ida_bytes.is_unknown(ida_bytes.get_flags(ea)):
            continue
        if idc.create_insn(ea):
            n += 1
    return n


def covered_ranges():
    out = []
    for ea in idautils.Functions():
        f = ida_funcs.get_func(ea)
        if f:
            out.append((f.start_ea, f.end_ea))
    return out


def gap_set(covered):
    covered = sorted(covered)
    gaps = []
    cur = BASE
    for st, en in covered:
        if st > cur:
            gaps.append((cur, st))
        cur = max(cur, en)
    if cur < END:
        gaps.append((cur, END))
    return gaps


def write_listing(path, covered):
    n_fn = n_ins = 0
    starts = {}
    for ea in sorted(idautils.Functions()):
        starts[ea] = idc.get_func_name(ea)
    for gs, _ge in gap_set(covered):
        starts[gs] = "gap_%08X" % gs
    out = []
    ea = BASE
    while ea < END:
        nm = starts.get(ea)
        if nm is not None:
            if not nm.startswith("gap_"):
                n_fn += 1
            out.append(NL + "; ---- " + nm + " ----")
        if ida_bytes.is_code(ida_bytes.get_flags(ea)):
            out.append("%08x  %s" % (ea, idc.GetDisasm(ea)))
            n_ins += 1
        nxt = idc.next_head(ea, END)
        if nxt <= ea:
            nxt = ea + 2
        ea = nxt
    with open(path, "w", encoding="utf-8") as fh:
        fh.write(NL.join(out) + NL)
    return n_fn, n_ins


def write_gaps(path, covered):
    """Ranges no function covers, so a reader knows the blank spots on the map."""
    rows = []
    for st, en in gap_set(covered):
        kind = "code-sized" if 16 <= en - st <= 0x400 else "data-or-pool"
        rows.append("%08x %08x %6d %s" % (st, en, en - st, kind))
    with open(path, "w", encoding="utf-8") as fh:
        fh.write(NL.join(rows) + NL)
    return len(rows)


def write_xrefs(path):
    rows = []
    for lo, hi, label in WATCH:
        for a in range(lo, hi, 4):
            for r in idautils.XrefsTo(a, 0):
                fn = ida_funcs.get_func(r.frm)
                rows.append((a, label, r.frm, idc.get_func_name(fn.start_ea) if fn else "-", r.type))
    rows.sort()
    out = ["# target\twindow\tfrom\tfunction\txtype"]
    for a, label, frm, fn, t in rows:
        out.append("%08x\t%s\t%08x\t%s\t%d" % (a, label, frm, fn, t))
    with open(path, "w", encoding="utf-8") as fh:
        fh.write(NL.join(out) + NL)
    return len(rows)


def main():
    d = out_dir()
    idc.set_default_sreg_value(BASE, "T", 1)
    seeded = seed_vectors()
    ida_auto.auto_wait()
    swept = sweep_unclaimed()
    ida_auto.auto_wait()
    print("seeded: %d  swept-raw: %d" % (seeded, swept))
    covered = covered_ranges()
    n_fn, n_ins = write_listing(d + "listing-full.txt", covered)
    gaps = write_gaps(d + "gaps.txt", covered)
    nx = write_xrefs(d + "xrefs.tsv")
    print("functions: %d" % n_fn)
    print("instructions: %d" % n_ins)
    print("uncovered ranges: %d" % gaps)
    print("ram xref rows: %d" % nx)
    print("done")
    idc.qexit(0)


main()
