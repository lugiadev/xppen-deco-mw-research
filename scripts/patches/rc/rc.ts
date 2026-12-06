// RETIRED & UNSAFE (commit 7dcaae3, CL-120): DO NOT FLASH. Contains a fatal USB IRQ67 pointer
// dereference in sof.s (0x0800F634) and stack-balance defects in emit.s. Preserved for postmortem
// and offline analysis only.
//
// origin: new — Track A RC: the performance release candidate, one image, three features.
//
// WHAT IS IN THE IMAGE. Three independently testable changes and nothing else:
//
//   1. `sof_tick` (cave 0x0800F600) — the emitter's SOF clock, carried forward byte for byte. It
//      counts USB 1 ms frames from 0x080050EA, magic-guards the state block and, in modes 1..7,
//      pulses the EP 0x83 class slot so the endpoint can be armed from the frame clock instead of
//      from the digitiser's own 4.716 ms slot.
//   2. `rc_emit` (cave 0x0800F800) — the emitter with a REAL/SYNTHETIC split. A report built from a
//      sample that landed on this tick goes out as bytes 0..11 of the panel's own frame. A report
//      that re-presents an older sample calls `rc_extrap` first.
//   3. `rc_extrap` (cave 0x0800FC00) — bounded causal extrapolation: advance X and Y by
//      `d * min(age,5) / dt`, capped to a 4 mm L1 ball, behind a 7-tick gap gate and an 8 mm/s floor.
//   4. the header-validated parse site — Build E's cave at 0x0800F4A0, imported from
//      `../headervalidate` rather than re-derived, so exactly one definition of it exists.
//
// WHAT IS NOT IN THE IMAGE. The diagnostic counters. Instrumentation is not a performance feature,
// so the release candidate ships no counter and no RAM word that exists only to be measured.
//
// MODE 0 IS STOCK. `rc_emit` branches to `sub_8006B40` — stock's own gate and drain — and returns
// its result. The extrapolator is not reachable from that branch: the only call to 0x0800FC00 sits
// inside the synthetic arm of `cadence`, and `cadence` is entered only when (selector & 7) != 0.
// `sof_tick` does not pulse the class slot in mode 0. The mode-0 stream is therefore the stock
// stream, byte for byte and frame for frame.
//
// SELECTOR 0x200046E0. Bits 0..1 pick the cadence, bit 2 disables extrapolation, bits 3..7 unread:
//   0 native | 1 250 Hz | 2 500 Hz | 3 1000 Hz          cadence, extrapolating
//   4 native | 5 250 Hz | 6 500 Hz | 7 1000 Hz          the same cadences, extrapolation off
// Bit 2 is an in-image A/B control, not a fifth mode: modes 5..7 reproduce the shipped emitter's
// output at the same cadence, so a hold run and an extrapolate run differ by one RAM byte.
//
// Byte provenance: `sof.s`, `emit.s` and `extrap.s` under `scripts/patches/rc/`, assembled by
// Keystone 0.9.2 and disassembled instruction by instruction by Capstone 5.0.7 in
// `scripts/patches/rc/assemble.py`. `rcBytes.ts` is generated; `assemble.py --check` fails on drift.

import { bl, bW } from "../../build/thumb";
import type { ByteOp, Patch } from "../../build/patch";
import { headervalidate } from "../headervalidate";
import { EMIT_BYTES, EMIT_ORIGIN, EXTRAP_BYTES, EXTRAP_ORIGIN, SELECTOR_BYTES, SELECTOR_ORIGIN, SOF_BYTES, SOF_ORIGIN } from "./rcBytes";

/** IRQ67 vector body: `ldr r0,=0x20000628` then `b.w sub_80052A4`. The branch is the hook. */
export const HOOK_SOF = 0x080050ea;
/** `sub_8009F8C`: `BL sub_8006B40`, the one-report-per-frame gate. */
export const HOOK_EMIT = 0x08009fa0;
/** `sub_800A29C`: `SUB.W R0,R1,#0xB0`, the vendor-command switch head. 0xB9 is outside its 9 cases. */
export const HOOK_SELECTOR = 0x0800a2e0;

/** State block. Bits 0..2 of +0x00 select; +0x01, +0x18 and +0x1A belong to the resampler. */
export const SELECTOR = 0x200046e0;
export const REPORT_BUFFER = 0x200015d4;

const ops: ByteOp[] = [
	{
		addr: SOF_ORIGIN,
		bytes: SOF_BYTES,
		note: "sof_tick: magic-guard the state block, tick on every SOF, arm EP 0x83 when idle, then call the stock callback",
	},
	{
		addr: EMIT_ORIGIN,
		bytes: EMIT_BYTES,
		note: "rc_emit: stock gate in mode 0; cache, divider, REAL/SYNTHETIC split, stale bound and stock transmit in modes 1..7",
	},
	{
		addr: EXTRAP_ORIGIN,
		bytes: EXTRAP_BYTES,
		note: "rc_extrap: bounded causal extrapolation of X and Y, capped to a 4 mm L1 ball, or hold",
	},
	{
		addr: HOOK_SOF,
		bytes: bW(HOOK_SOF, SOF_ORIGIN),
		note: "IRQ67 entry: B.W sub_80052A4 becomes BL sof_tick, which ticks on a pending SOF and then enters the handler",
	},
	{
		addr: HOOK_EMIT,
		bytes: bl(HOOK_EMIT, EMIT_ORIGIN),
		note: "sub_8009F8C: BL sub_8006B40 becomes BL rc_emit, the only call site of the gate in the image",
	},
	{
		addr: SELECTOR_ORIGIN,
		bytes: SELECTOR_BYTES,
		note: "selector cave: vendor OUT command 0xB9 writes bits 0..2 of the mode byte at 0x200046E0, else continues the stock 0xB0..0xB8 switch",
	},
	{
		addr: HOOK_SELECTOR,
		bytes: bW(HOOK_SELECTOR, SELECTOR_ORIGIN),
		note: "vendor switch head: SUB.W R0,R1,#0xB0 becomes B.W selector cave, which claims 0xB9 and otherwise replays the stock subtraction",
	},
	...headervalidate.ops,
];

/** Cave origins and sizes this patch writes, for the tests that read the generated module. */
export const RC_CAVES = {
	header: 0x0800f4a0,
	sof: SOF_ORIGIN,
	emit: EMIT_ORIGIN,
	extrap: EXTRAP_ORIGIN,
} as const;

export const rc: Patch = {
	id: "rc",
	title:
		"rc — performance release candidate: SOF-clocked emitter, bounded causal resampler, header-validated parse",
	description:
		"Three caves and three branch sites, plus Build E's. `sof_tick` (0x0800F600) counts USB SOF " +
		"frames at 1 kHz and pulses the EP 0x83 class slot; `rc_emit` (0x0800F800) caches the last " +
		"complete 12-byte report at 0x200046EC, stamps it with the SOF tick and re-presents it on a " +
		"4/2/1 divider, sending a fresh sample verbatim and an aged one through `rc_extrap` " +
		"(0x0800FC00). `rc_extrap` advances X and Y by `(now - prev) * min(age,5) / dt` behind a " +
		"7-tick gap gate and an 8 mm/s floor, caps the offset to a 4 mm L1 ball, writes only bytes " +
		"2..5 and clamps to the 203.2 x 127.0 mm transport domain. After 64 ticks with no sample the " +
		"cached report is emitted with byte 1 bit 0 cleared and is never extrapolated. Selector " +
		"0x200046E0: bits 0..1 pick the cadence — 0 native (stock gate, stock bytes, no " +
		"extrapolation) | 1 250 Hz | 2 500 Hz | 3 1000 Hz — and bit 2 set disables extrapolation at " +
		"the same cadence (4 native, 5 250, 6 500, 7 1000). The " +
		"header-validated parse site at 0x080099A0 is imported from the `headervalidate` patch unchanged.",
	ops,
};
