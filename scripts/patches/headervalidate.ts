// origin: new — Build E of Experimental Firmware v0.1: header-validated acceptance in the USART2
// digitiser parser `sub_800990C`.
//
// THE DEFECT. Stock decides "this is a frame" in two stages. `LDRSB.W R1,[R5]` at 0x08009914 tests
// bit 7 only; the 58-case table at 0x080099F0 is not consulted until after gate B (`cmp r4,#10`,
// 0x080099D8), when the parser has already paid for ten buffered bytes. A payload byte with bit 7
// set is therefore indistinguishable from a header for as long as it takes to reach the table, and
// the whole-buffer discard behind 0x08009920 takes the ten bytes with it. Measured on window C at
// the loud fill: 15.1315 reports lost per lost character, 1.3849 of them invented (§4 of
// specs/results/2026-12-08-a2-parser-recovery).
//
// THE CHANGE, AND NOTHING BEYOND IT. The table is consulted at gate A instead: a byte at offset 0
// with bit 7 set that the table cannot resolve is discarded before the ten-byte window closes. The
// rejection path is stock's own — `movs r0,#1 ; b.w sub_8007108` at 0x08009920, count to zero and
// 0x100 bytes to zero. No new buffer, no new state, no new behaviour on accept.
//
// THE DECISION RULE. The table resolves exactly 32 headers in 0xC0..0xF9 (C0..C5, C8, C9 and the
// same low-nibble pattern in the D, E and F rows); 0x80 is the out-of-range arm at 0x08009A50 (kind
// 0xC0, R1 = 1); 0xA0 has its own arm at 0x080099A0 and is not a table entry. So, for a byte0 with
// bit 7 already set:
//
//   byte0 == 0xA0                      -> the 0xA0 arm, untouched
//   byte0 == 0x80                      -> accept, stock's default arm resolves it
//   byte0 & 0xC0 == 0xC0 && (byte0 & 0x0E) in {0,2,4,8} -> accept
//   anything else                      -> stock discard
//
// `byte0 & 0x0E` is the low nibble with bit 0 dropped, so {0,1,2,3,4,5} read as {0,2,4} and {8,9}
// reads as 8; 6, 7 and A..F read as 6, 10, 12 and 14 and are refused. The upper bound is implicit:
// 0xFA..0xFF all carry a refused pattern.
//
// WHY THE HOOK SITS AT 0x080099A0. Reaching that address means state == 0 (0x0800992E `cbz r0`),
// count >= 9 (gate A at 0x0800992C) and bit 7 set (0x0800991C), which is exactly the set of bytes
// the study's P2 setting validates. The two instructions there — `LDRB R0,[R5]` and `CMP R0,#0xA0`
// — are reproduced first in the cave, so the 0xA0 arm, the handshake path and the data-byte flush
// keep stock's control flow byte for byte.

import { Asm } from "../build/asm";
import type { Patch } from "../build/patch";
import { COND, andImm, b, bW, bcond, cmpImm, ldrbImm } from "../build/thumb";

/** `sub_800990C` — the parser the hook lives in. */
export const SUB_PARSER = 0x0800990c;
/** `LDRB R0,[R5] ; CMP R0,#0xA0` — replaced by a B.W to the cave. */
export const HOOK_PARSE_HEADER = 0x080099a0;
/** The 0xA0 arm's body: `MOVS R0,#1 ; ADD.W R4,R7,#8 ; ...`. */
const A0_ARM_BODY = 0x080099a6;
/** Gate B and the 58-case dispatch. */
const GATE_B = 0x080099d8;
/** `MOVS R0,#1 ; POP.W {R3-R7,LR} ; B.W sub_8007108` — stock's only discard. */
const FLUSH = 0x08009920;

/** First byte after Build A's two caves (`0x0800AB08..0x0800AB4B`, `0x0800AB4C..0x0800AB5F`). */
export const CAVE_HEADER = 0x0800ab60;
const CAVE_LIMIT = 0x100;

/**
 * Where each label must land, in bytes from the cave origin. Every instruction in the cave is a
 * fixed size, so the layout is known before the bytes are; the assertions below turn a drift into a
 * build error instead of a branch into the middle of an instruction.
 */
const OFF = { entry: 0, low: 24, a0: 30, flush: 34, cont: 38, end: 42 } as const;
const at = (k: keyof typeof OFF): number => CAVE_HEADER + OFF[k];

export function buildHeaderCave(): { address: number; bytes: number[]; labels: Record<string, number> } {
	const a = new Asm(CAVE_HEADER, CAVE_LIMIT);

	a.label("entry");
	a.emitInstr(() => ldrbImm(0, 5, 0)); //                       LDRB R0,[R5]          byte0, zero-extended
	a.emitInstr(() => cmpImm(0, 0xa0)); //                       CMP R0,#0xA0
	a.emitInstr((here) => bcond(here, at("a0"), COND.eq)); //    BEQ a0                the 0xA0 arm keeps its path
	a.emitInstr(() => cmpImm(0, 0xc0)); //                       CMP R0,#0xC0
	a.emitInstr((here) => bcond(here, at("low"), COND.cc)); //   BCC low               0x80..0xBF: only 0x80 is live
	a.emitInstr(() => andImm(2, 0, 0x0e)); //                    AND.W R2,R0,#0x0E     low nibble, bit 0 dropped
	a.emitInstr(() => cmpImm(2, 6)); //                          CMP R2,#6
	a.emitInstr((here) => bcond(here, at("cont"), COND.cc)); //  BCC cont              0, 2, 4: C0..C5, C8, C9
	a.emitInstr(() => cmpImm(2, 8)); //                          CMP R2,#8
	a.emitInstr((here) => bcond(here, at("flush"), COND.ne)); // BNE flush             A..F: 0xCA..0xFF is dead
	a.emitInstr((here) => b(here, at("cont"))); //               B cont                R2 == 8: 0xC8, 0xC9
	a.label("low");
	a.emitInstr(() => cmpImm(0, 0x80)); //                       CMP R0,#0x80
	a.emitInstr((here) => bcond(here, at("flush"), COND.ne)); // BNE flush             0x81..0xBF: no kind resolves
	a.emitInstr((here) => b(here, at("cont"))); //               B cont
	a.label("a0");
	a.emitInstr((here) => bW(here, A0_ARM_BODY)); //             B.W 0x080099A6        the 0xA0 arm, stock bytes
	a.label("flush");
	a.emitInstr((here) => bW(here, FLUSH)); //                   B.W 0x08009920        stock discard: count 0, 0x100 to 0
	a.label("cont");
	a.emitInstr((here) => bW(here, GATE_B)); //                  B.W 0x080099D8        R0 = byte0, gate B and the table

	const done = a.finish();
	for (const name of ["entry", "low", "a0", "flush", "cont"] as const) {
		if (done.labels[name] !== at(name)) {
			throw new Error(`header cave layout drifted: ${name} at 0x${(done.labels[name] ?? 0).toString(16)}`);
		}
	}
	// `finish()` pads the body to a 4-byte boundary for a literal pool this cave does not use;
	// the pad is part of the op so every byte the patch owns is declared.
	const padded = (OFF.end + 3) & ~3;
	if (done.bytes.length !== padded) throw new Error(`header cave is ${done.bytes.length} bytes, expected ${padded}`);
	return { address: done.origin, bytes: done.bytes.slice(0, OFF.end), labels: done.labels };
}

const cave = buildHeaderCave();

export const headervalidate: Patch = {
	id: "headervalidate",
	title: "headervalidate — Build E: the 58-case table consulted at gate A, so a dead header is discarded before ten bytes are spent",
	description:
		"One free-flash cave plus a branch from the parse site. `LDRB R0,[R5] ; CMP R0,#0xA0` at " +
		"0x080099A0 becomes a B.W to a 42-byte cave that reproduces both instructions, tests byte0 " +
		"against the live header set (0x80, 0xA0, and the 32 table codes in 0xC0..0xF9) and either " +
		"falls through to gate B at 0x080099D8 or takes stock's own discard at 0x08009920. The 0xA0 " +
		"arm, the handshake path and every accepted frame are unchanged; no buffer, no state, no " +
		"descriptor and no packet length is touched.",
	ops: [
		{
			addr: HOOK_PARSE_HEADER,
			bytes: bW(HOOK_PARSE_HEADER, cave.address),
			note: "LDRB R0,[R5] ; CMP R0,#0xA0 -> B.W cave: validate byte0 against the live set before gate B",
		},
		{
			addr: cave.address,
			bytes: cave.bytes,
			note: "header cave: reproduce the 0xA0 test, validate the live set, branch to 0x080099D8, 0x080099A6 or 0x08009920",
		},
	],
};
