// origin: new — Build A of Experimental Firmware v0.1: publish two firmware counters in the two
// 12-byte MI_02 report bytes the stock builder leaves at zero.
//
// The stock report builder `sub_80069A8` (R4 = buffer 0x2000050C) folds the tilt-valid staging
// byte at buffer+0x0A into buffer+7 bits 5..7 and zeroes it (`STRB R3,[R4,#0xA]`, R3 = 0, at
// 0x080069C8), never writes buffer+0x0B, and then calls the sender `sub_8006934` from a single
// site at 0x08006A54. The hook is that call: the cave runs first, writes the counters, and
// tail-branches to the sender with R0/R1/R4/R5 untouched.
//
// The byte-side counter is taken one level lower, at the single tail call from the USART2
// receive callback `sub_8009878` into the parser `sub_800990C` (0x080098A2). That path runs once
// per received byte; the `count == 0xFF` early-out above it is unreachable because the ISR caps
// the ring counter at 0xFE.
//
// Nothing here touches the report descriptor, the endpoint size or the packet length.

import { Asm } from "../build/asm";
import type { Patch } from "../build/patch";
import {
	addReg,
	addW,
	andImm,
	bl,
	bW,
	ldrhImm,
	lslsImm,
	lsrsImm,
	orrReg,
	strbImm,
	strhImm,
	subsReg,
} from "../build/thumb";

/**
 * Cave placement. See specs/results/2026-12-08-rc-cave-ownership/README.md for the proof.
 *
 * 0x0800F400 is the first 1 KiB-aligned address above the boot scatter volume. The scatter table
 * at 0x0800A810 names two flash spans — the 721-byte compressed stream at 0x0800A830 and the
 * filler src field 0x0800AB08 of the zero-fill segment — and this address is above both, 1,729
 * bytes above the far end of the wider declared span. Across the 52,928-byte 0xFF run
 * 0x0800ED40..0x0801BFFF the stock image holds seven 32-bit words that fall in range and no
 * 16-bit word at all; every one of the seven is an instruction encoding or compressed byte, not
 * a pointer, and no branch, table branch or movw/movt pair reaches the span.
 *
 * The previous address, 0x0800AB08, is the `src` field of scatter entry 1 — a byte the vendor's
 * own segment table names. Both caves now sit in one 1 KiB page that nothing in the image names.
 */
export const CAVE_BUILDER = 0x0800f400;
/** Second cave, inside the same 1 KiB page, 0x1C bytes after the builder cave's literal pool. */
export const CAVE_RX = 0x0800f460;

/**
 * Counter RAM, top of the 14,656-byte free region above the application's initial MSP.
 * The application vector table sets SP = 0x200046C0 and the stack descends, so the top of RAM is
 * the furthest point from every stack in the image. Nothing zero-fills it, so the first report
 * after boot carries an arbitrary offset — the host decodes deltas, not absolutes.
 */
export const RAM_FRAMES = 0x20007ff0;
export const RAM_RX_BYTES = 0x20007ff2;

const HOOK_SEND_CALL = 0x08006a54;
const HOOK_PARSE_TAIL = 0x080098a2;
const SUB_SENDER = 0x08006934;
const SUB_PARSER = 0x0800990c;

const CAVE_LIMIT = 0x400;

/**
 * Builder-side cave. Published layout is `pair79` (scripts/telemetry/codec.ts):
 *   b10[6:0] = frames built (mod 128), b10[7] = waste bit 8, b11 = waste bits 7:0
 * where waste = (USART2 bytes received) - 10 x (frames built), mod 2^16.
 *
 * Registers used: R2, R3, R12 only. R0 (buffer), R1 (length), R4 (buffer), R5 (length) are the
 * live arguments to the sender and are not touched, so no stack save is needed.
 */
export function buildBuilderCave(): { address: number; bytes: number[] } {
	const a = new Asm(CAVE_BUILDER, CAVE_LIMIT);
	a.ldrConst(2, RAM_RX_BYTES); //             LDR.W R2,=rxBytes
	a.emitInstr(() => ldrhImm(3, 2, 0)); //     LDRH.W R3,[R2]        R3 = bytes
	a.ldrConst(2, RAM_FRAMES); //               LDR.W R2,=frames
	a.emitInstr(() => ldrhImm(12, 2, 0)); //    LDRH.W R12,[R2]       R12 = frames
	a.emitInstr(() => addW(12, 12, 1)); //      ADD.W R12,R12,#1      R12 = frames + 1
	a.emitInstr(() => strhImm(12, 2, 0)); //    STRH.W R12,[R2]       frames = frames + 1
	a.emitInstr(() => addW(2, 12, 0)); //       ADD.W R2,R12,#0       R2 = frames + 1
	a.emitInstr(() => lslsImm(2, 2, 3)); //     LSLS R2,R2,#3         R2 = 8 * (frames + 1)
	a.emitInstr(() => addReg(2, 12)); //        ADD R2,R12            R2 = 9 * (frames + 1)
	a.emitInstr(() => addReg(2, 12)); //        ADD R2,R12            R2 = 10 * (frames + 1)
	a.emitInstr(() => subsReg(3, 3, 2)); //     SUBS R3,R3,R2         R3 = waste (mod 2^16)
	a.emitInstr(() => andImm(12, 12, 0x7f)); // AND.W R12,R12,#0x7F    R12 = frames & 0x7F
	a.emitInstr(() => lsrsImm(2, 3, 8)); //     LSRS R2,R3,#8         R2 = waste >> 8
	a.emitInstr(() => andImm(2, 2, 1)); //      AND.W R2,R2,#1        R2 = waste bit 8
	a.emitInstr(() => lslsImm(2, 2, 7)); //     LSLS R2,R2,#7         R2 = bit 8 into position
	a.emitInstr(() => orrReg(12, 12, 2)); //    ORR.W R12,R12,R2      R12 = report byte 10
	a.emitInstr(() => strbImm(12, 4, 0x0a)); // STRB.W R12,[R4,#0x0A]  buffer[10] = b10
	a.emitInstr(() => strbImm(3, 4, 0x0b)); //  STRB R3,[R4,#0x0B]     buffer[11] = waste & 0xFF
	a.emitInstr((at) => bW(at, SUB_SENDER)); // B.W sub_8006934        tail call, LR untouched
	const done = a.finish();
	return { address: done.origin, bytes: done.bytes };
}

/** Receive-side cave: one increment of the USART2 byte counter, then the original tail call. */
export function buildRxCave(): { address: number; bytes: number[] } {
	const a = new Asm(CAVE_RX, CAVE_LIMIT);
	a.ldrConst(2, RAM_RX_BYTES); //           LDR.W R2,=rxBytes
	a.emitInstr(() => ldrhImm(3, 2, 0)); //   LDRH R3,[R2]
	a.emitInstr(() => addW(3, 3, 1)); //      ADD.W R3,R3,#1
	a.emitInstr(() => strhImm(3, 2, 0)); //   STRH R3,[R2]
	a.emitInstr((at) => bW(at, SUB_PARSER)); // B.W sub_800990C     tail call, LR untouched
	const done = a.finish();
	return { address: done.origin, bytes: done.bytes };
}

const builderCave = buildBuilderCave();
const rxCave = buildRxCave();

if (builderCave.address + builderCave.bytes.length > rxCave.address) {
	throw new Error("builder cave overruns the receive cave");
}

export const diagnosticCounter: Patch = {
	id: "counters",
	title: "counters — Build A: 7-bit report sequence plus 9-bit discarded-byte count in report bytes 10-11",
	description:
		"Two 16-bit RAM counters and two free-flash caves. Every parsed panel frame increments the " +
		"frame counter; every USART2 byte increments the byte counter. At the single sender call the " +
		"difference is packed pair79 into report bytes 10 and 11, which stock writes as zero. " +
		"Descriptor, endpoint size and packet length are unchanged.",
	ops: [
		{
			addr: HOOK_SEND_CALL,
			bytes: bl(HOOK_SEND_CALL, builderCave.address),
			note: "BL sub_8006934 -> BL cave: publish counters before the sender sees the buffer",
		},
		{
			addr: HOOK_PARSE_TAIL,
			bytes: bW(HOOK_PARSE_TAIL, rxCave.address),
			note: "B.W sub_800990C -> B.W cave: count every USART2 byte before the parser runs",
		},
		{
			addr: builderCave.address,
			bytes: builderCave.bytes,
			note: "builder cave: increment frames, compute waste, pack pair79, store buffer[10..11]",
		},
		{
			addr: rxCave.address,
			bytes: rxCave.bytes,
			note: "receive cave: increment the USART2 byte counter, then tail-call the parser",
		},
	],
};
