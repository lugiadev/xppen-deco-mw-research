// origin: new — Track A: decoupled, SOF-clocked USB report emission for the IT850B application.
//
// THE DEFECT THIS REPLACES. Stock emits one report per digitiser frame. `sub_8009F8C` (class slot
// +0x1C, reached from the USB OTG FS interrupt) calls `sub_8006B40`, which first asks `sub_8006B70`
// whether both pending-report rings are empty and, if they are, queues nothing at all. The host polls
// EP 0x83 once per 1 ms frame (bInterval 1) and gets a report only on the ~211 frames per second the
// panel produces one, so 79 % of the host's frames carry no data and the newest sample the host can
// possibly hold is up to one panel interval old (measured: gap p50 4.991 ms, 2,534 reports in
// 12.010 s = 210.91 Hz, window A).
//
// WHAT THIS PATCH DOES. Three changes, no fourth.
//
//   1. A 12-byte cache of the last complete report, in RAM at 0x200046EC, stamped with the SOF tick
//      it arrived on. The rings are still popped in stock's order and into stock's buffer, so every
//      byte put on the wire is a report the panel actually produced.
//   2. Emission on the host's own clock. GINTMSK is programmed to 0x803C3818 by `sub_800635C`; bit 3
//      (SOFM) is set, `sub_80052A4` has a SOF branch at 0x080054FE that clears the bit at 0x0800550E,
//      and this patch hooks that branch to count frames and to pulse the class slot. 1 ms SOF is the
//      host's timebase, so the divider has no drift term to compensate.
//   3. A selector at 0x200046E0: 0 = native passthrough (stock gate, stock timing), 1 = 250 Hz,
//      2 = 500 Hz, 3 = 1000 Hz. Mode 0 executes stock's own `sub_8006B40` and returns its result.
//
// WHY THE HOOKS SIT AT 0x080050EA AND AT 0x08009FA0. 0x080050EA is the IRQ67 body's own branch into
// `sub_80052A4`; replacing it with `BL sof_tick` puts the clock at the top of the interrupt and lets
// the cave return by branching to the handler, so the SOF branch, the registered callback and the
// write that clears SOF all stay stock bytes. 0x08009FA0 is the only call to `sub_8006B40` in the
// image, so one 4-byte branch captures the whole emit path.
//
// Byte provenance: every cave byte comes from `sof.s` and `emitter.s` through Keystone 0.9.2 in
// scripts/patches/emitter/assemble.py, and is disassembled and branch-checked with Capstone 5.0.7 by
// the same script. `emitterBytes.ts` is generated; `assemble.py --check` fails if it drifts.

import { bl } from "../../build/thumb";
import type { Patch } from "../../build/patch";
import { EMITTER_BYTES, EMITTER_ORIGIN, SOF_BYTES, SOF_ORIGIN } from "./emitterBytes";

/** IRQ67 vector body: `ldr r0,=0x20000628` then `b.w sub_80052A4`. The branch is the hook. */
const HOOK_SOF = 0x080050ea;
/** `sub_8009F8C`: `BL sub_8006B40`, the one-report-per-frame gate. */
const HOOK_EMIT = 0x08009fa0;

export const emitter: Patch = {
	id: "emitter",
	title:
		"emitter — Track A: cached report re-emission on the 1 ms SOF grid, 4/2/1 divider selected by a RAM word",
	description:
		"Two free-flash caves plus two branch sites. `sof_tick` (0x0800F600) counts USB SOF frames at " +
		"1 kHz and pulses the EP 0x83 class slot; `emitter` (0x0800F700) caches the last complete 12-byte " +
		"report at 0x200046EC, stamps it with the SOF tick, and re-presents it on a 4/2/1 tick divider " +
		"while it is younger than 64 ticks, after which the cached report is emitted with byte 1 bit 0 " +
		"cleared (the hover class) instead. Selector 0x200046E0: 0 native | 1 250 Hz | 2 500 Hz | " +
		"3 1000 Hz. Bytes 0..11 of every emitted report are stock's own: the rings are popped into " +
		"0x200015D4 in stock's order and sent through stock's `sub_800A140`.",
	ops: [
		{
			addr: HOOK_SOF,
			bytes: bl(HOOK_SOF, SOF_ORIGIN),
			note: "IRQ67 entry: B.W sub_80052A4 becomes BL sof_tick, which ticks on a pending SOF and then enters the handler",
		},
		{
			addr: SOF_ORIGIN,
			bytes: SOF_BYTES,
			note: "sof_tick: magic-guard the state block, tick on every SOF, arm EP 0x83 when idle, then call the stock callback",
		},
		{
			addr: EMITTER_ORIGIN,
			bytes: EMITTER_BYTES,
			note: "emitter: stock gate in mode 0; cache, divider, stale bound and stock transmit in modes 1..3",
		},
		{
			addr: HOOK_EMIT,
			bytes: bl(HOOK_EMIT, EMITTER_ORIGIN),
			note: "sub_8009F8C: BL sub_8006B40 becomes BL emitter, the only call site of the gate in the image",
		},
	],
};

/** Kept for the test that reads the generated module: the cave origins the patch writes to. */
export const EMITTER_CAVES = { sof: SOF_ORIGIN, emitter: EMITTER_ORIGIN } as const;
