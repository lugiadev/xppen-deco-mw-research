// origin: new — offline validation of Build E. No device, no execution on silicon.
//
// Four claims, each checked separately:
//   1. the patch lands on the two sites it names and nowhere else, and shares no byte with Build A;
//   2. every branch in the cave, decoded by the simulator's own branch decoder, lands on the
//      address it is supposed to;
//   3. executed over every one of the 256 possible byte0 values, the cave's decision — discard,
//      gate B, or the 0xA0 arm — equals the live set `scripts/parser/geometry.ts` derives from the
//      58-case table, with 0x80 and 0xA0 in their own arms;
//   4. the cave leaves the registers the parser still needs (R0 = byte0, R4 = count, R5 = buffer,
//      R7 = context) exactly as it found them.
//
// What this is not: a report-level replay. The report outcome of this rule is measured in
// specs/results/2026-12-08-a2-parser-recovery §4 against 21 830 damaged positions; the claim here
// is that the firmware implements that rule and nothing else.

import { describe, expect, test } from "bun:test";
import { newRegs, RAM_BASE, RAM_SIZE, runCave } from "./thumbSim";
import { defaultWindows, loadWindow } from "../parser/corpus";
import { applyPatch, loadStock, validatePatch } from "../build/patch";
import { decode, isDispatchHeader, isLiveHeader, LIVE_HEADERS } from "../parser/geometry";
import { CAVE_HEADER, HOOK_PARSE_HEADER, headervalidate } from "./headervalidate";
import { diagnosticCounter } from "./diagnosticCounter";

const A0_ARM = 0x080099a6;
const GATE_B = 0x080099d8;
const FLUSH = 0x08009920;
const BUFFER = 0x20000100;
const CTX = 0x200004f0;

const cave = headervalidate.ops.find((o) => o.addr === CAVE_HEADER);
if (!cave) throw new Error("headervalidate has no cave op");
const caveEnd = CAVE_HEADER + cave.bytes.length;

const stock = loadStock();
const { image, changes } = applyPatch(stock, headervalidate);

const spanOf = (ops: { addr: number; bytes: number[] }[]): number[] =>
	ops.flatMap((op) => Array.from({ length: op.bytes.length }, (_, i) => op.addr + i));

const hookBytes = (): number[] => Array.from(image.slice(HOOK_PARSE_HEADER - 0x08000000, HOOK_PARSE_HEADER - 0x08000000 + 4));

/** Enter the cave as `sub_800990C` leaves it: R0 = state 0, R1 free, R4 = count, R5 = buffer, R7 = ctx. */
function enterCave(header: number, count = 9) {
	const ram = new Uint8Array(RAM_SIZE);
	ram[BUFFER - RAM_BASE] = header;
	const regs = newRegs();
	regs.r[0] = 0;
	regs.r[1] = -1 >>> 0; // dead at the hook; the cave is allowed to use it
	regs.r[4] = count;
	regs.r[5] = BUFFER;
	regs.r[7] = CTX;
	const r = runCave(image, CAVE_HEADER, caveEnd, regs, ram);
	return r;
}

describe("patch placement", () => {
	test("validates against the writable regions and claims no byte twice", () => {
		expect(() => validatePatch(headervalidate)).not.toThrow();
	});

	test("changes the hook and the cave, and nothing else", () => {
		const spans = [
			{ start: HOOK_PARSE_HEADER, end: HOOK_PARSE_HEADER + 3 },
			{ start: CAVE_HEADER, end: caveEnd - 1 },
		];
		const inSpan = (a: number): boolean => spans.some((s) => a >= s.start && a <= s.end);
		expect(changes.filter((c) => !inSpan(c.address))).toEqual([]);
		expect(changes.length).toBe(4 + cave.bytes.length);
	});

	test("shares no byte with the counters patch, hook sites or caves", () => {
		const mine = new Set(spanOf(headervalidate.ops));
		const theirs = spanOf(diagnosticCounter.ops);
		expect(theirs.filter((a) => mine.has(a))).toEqual([]);
		// All three caves share one 1 KiB page; the header cave opens above both of Build A's.
		expect(CAVE_HEADER).toBeGreaterThan(Math.max(...theirs));
		expect(CAVE_HEADER).toBe(0x0800f4a0);
	});

	test("every cave byte is inside the free-flash region and every hook byte inside the application", () => {
		expect(CAVE_HEADER).toBeGreaterThanOrEqual(0x0800ed40);
		expect(caveEnd - 1).toBeLessThan(0x0801c000);
		expect(CAVE_HEADER + 0x100 - 1).toBeLessThan(0x0800f800); // one 1 KiB page
		expect(HOOK_PARSE_HEADER).toBeGreaterThanOrEqual(0x08003800);
		expect(HOOK_PARSE_HEADER + 3).toBeLessThanOrEqual(0x0800ab07);
	});
});

describe("branch targets, decoded independently of the encoder", () => {
	// 4-byte Thumb-2 B.W/BL immediate, decoded from the built image rather than trusted from the
	// encoder that wrote it. The encoder and this decoder disagreeing is the failure mode that
	// matters: a branch into the middle of an instruction is a hang, not a wrong report.
	function decodeWide(at: number): number {
		const o = at - 0x08000000;
		const hw1 = image[o]! | (image[o + 1]! << 8);
		const hw2 = image[o + 2]! | (image[o + 3]! << 8);
		const s = (hw1 >> 10) & 1;
		const j1 = (hw2 >> 13) & 1;
		const j2 = (hw2 >> 11) & 1;
		const i1 = (j1 ^ s ^ 1) & 1;
		const i2 = (j2 ^ s ^ 1) & 1;
		const imm = (s << 24) | (i1 << 23) | (i2 << 22) | ((hw1 & 0x3ff) << 12) | ((hw2 & 0x7ff) << 1);
		const d = imm >= 0x1000000 ? imm - 0x2000000 : imm;
		return at + 4 + d;
	}

	test("the hook is a B.W to the cave", () => {
		const hw1 = hookBytes();
		expect(hw1[1]! & 0xf8).toBe(0xf0); // 11110 S imm10 (high byte of the first halfword)
		expect(hw1[3]! & 0xd0).toBe(0x90); // 10 J1 1 J2 imm11 — B.W, not BL
		expect(decodeWide(HOOK_PARSE_HEADER)).toBe(CAVE_HEADER);
	});

	test("the cave's three wide exits land on the discard, the 0xA0 arm and gate B", () => {
		const exits = [0, 1, 2].map((i) => decodeWide(caveEnd - 12 + i * 4));
		expect(exits).toEqual([A0_ARM, FLUSH, GATE_B]);
	});
});

describe("the decision rule, over every possible byte0", () => {
	test("the 32 table codes plus 0x80 are forwarded, 0xA0 takes its own arm, everything else is discarded", () => {
		const accepted: number[] = [];
		for (let b = 0; b < 256; b++) {
			const r = enterCave(b);
			expect(r.halt.reason).toBe("branch-out");
			const target = r.halt.target;
			if (b === 0xa0) {
				expect(target).toBe(A0_ARM);
				continue;
			}
			if (b === 0x80 || isDispatchHeader(b)) {
				accepted.push(b);
				expect(target).toBe(GATE_B);
				// R0 must still hold byte0: 0x080099DE does `SUB.W R2,R0,#0xC0`.
				expect(r.regs.r[0]).toBe(b);
			} else {
				expect(target).toBe(FLUSH);
			}
		}
		expect(accepted).toHaveLength(33);
		expect(accepted).toEqual([0x80, ...LIVE_HEADERS]);
	});

	test("the live set is the table's, header for header", () => {
		expect(LIVE_HEADERS).toHaveLength(32);
		for (const h of LIVE_HEADERS) {
			expect(isDispatchHeader(h)).toBe(true);
			expect(isLiveHeader(h)).toBe(true);
			// The parser can decode every header the cave forwards.
			expect(() => decode(h, new Uint8Array(9))).not.toThrow();
		}
	});

	test("data bytes, which never reach this site, would be discarded rather than forwarded", () => {
		for (let b = 0; b < 0x80; b += 0x11) {
			expect(enterCave(b).halt.target).toBe(FLUSH);
		}
	});
});

describe("register discipline", () => {
	test("count, buffer and context survive every path", () => {
		for (const b of [0xa0, 0x80, 0xc0, 0xc9, 0xe8, 0xf9, 0xc6, 0x81, 0xff]) {
			const r = enterCave(b, 10);
			expect(r.regs.r[4]).toBe(10);
			expect(r.regs.r[5]).toBe(BUFFER);
			expect(r.regs.r[7]).toBe(CTX);
		}
	});

	test("the cave reads byte0 from the buffer and writes nothing to RAM", () => {
		const r = enterCave(0xc1);
		const reads = r.trace.filter((s) => s.text.startsWith("LDRB"));
		expect(reads).toHaveLength(1);
		expect(r.trace.some((s) => s.text.startsWith("STR"))).toBe(false);
	});

	test("the cost of a decision, instruction by instruction", () => {
		// The 0,2,4 class leaves on the first CMP #8; the 8 class needs the second one. Both are
		// one cave entry per frame, not per byte: the cave is only reached with count >= 9.
		for (const live of [0xc0, 0xc1, 0xc5, 0xd0, 0xe4, 0xf5]) expect(enterCave(live).trace).toHaveLength(9);
		for (const live of [0xc8, 0xc9, 0xd8, 0xe9, 0xf8, 0xf9]) expect(enterCave(live).trace).toHaveLength(12);
		expect(enterCave(0x80).trace).toHaveLength(9);
		// a dead header pays the second compare before the discard
		for (const dead of [0xc6, 0xc7, 0xca, 0xff]) expect(enterCave(dead).trace).toHaveLength(11);
		for (const dead of [0x81, 0x9f, 0xa1, 0xbf]) expect(enterCave(dead).trace).toHaveLength(8);
	});
});

describe("the patched image is deterministic and the capture's own headers are forwarded", () => {
	test("applying the patch twice produces the same bytes", () => {
		expect(Array.from(applyPatch(stock, headervalidate).image)).toEqual(Array.from(image));
	});

	test("every header the four captured windows actually carry is one the cave forwards", () => {
		// The 9 677 captured reports are the panel's own frames. Reconstructing them gives the
		// headers that were on the wire; a header the cave discards would be a frame lost to the
		// patch on a clean link, which is the one outcome the patch may not produce.
		const files = defaultWindows();
		expect(files).toHaveLength(4);
		const seen = new Map<number, number>();
		let frames = 0;
		for (const file of files) {
			const w = loadWindow(file);
			expect(w.unmapped).toBe(0);
			for (const f of w.frames) {
				frames++;
				seen.set(f.header, (seen.get(f.header) ?? 0) + 1);
				expect(enterCave(f.header).halt.target).toBe(GATE_B);
			}
		}
		expect(frames).toBe(9677);
		expect([...seen.keys()].sort((a, b) => a - b)).toEqual([0x80, 0xc0, 0xc1]);
	});
});
