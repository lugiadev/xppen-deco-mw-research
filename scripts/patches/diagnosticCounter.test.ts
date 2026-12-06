// origin: new — offline validation of Build A. No device, no execution on silicon.
//
// Three claims are checked here, each separately:
//   1. the patch lands exactly where it says and nowhere else;
//   2. the cave bytes are the instructions claimed, and executing them publishes pair79 for the
//      counters they are computing;
//   3. replayed against the four captured streams, every report the builder produces carries a
//      decodable sequence that advances by one per report, and the coordinate fields the host
//      actually uses are unchanged.
//
// Claim 2 and 3 are a simulation of instruction semantics, not silicon.

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parsePcapUsbpcap } from "../bench/parseUsbpcap";
import { applyPatch, loadStock, sha256, validatePatch } from "../build/patch";
import { delta, pack, unpack } from "../telemetry/codec";
import {
	CAVE_BUILDER,
	CAVE_RX,
	RAM_FRAMES,
	RAM_RX_BYTES,
	buildBuilderCave,
	buildRxCave,
	diagnosticCounter,
} from "./diagnosticCounter";
import { RAM_BASE, RAM_SIZE, newRegs, runCave } from "./thumbSim";

const BUFFER = 0x2000050c;
const SUB_SENDER = 0x08006934;
const SUB_PARSER = 0x0800990c;

const builderCave = buildBuilderCave();
const rxCave = buildRxCave();
const builderLimit = builderCave.address + builderCave.bytes.length;
const rxLimit = rxCave.address + rxCave.bytes.length;

const stock = loadStock();
const { image, changes } = applyPatch(stock, diagnosticCounter);

const ram = (): Uint8Array => new Uint8Array(RAM_SIZE);
const read16 = (m: Uint8Array, addr: number): number => m[addr - RAM_BASE]! | (m[addr - RAM_BASE + 1]! << 8);
const write16 = (m: Uint8Array, addr: number, v: number): void => {
	m[addr - RAM_BASE] = v & 0xff;
	m[addr - RAM_BASE + 1] = (v >> 8) & 0xff;
};

/** One received byte: the receive cave runs, the parser is entered, nothing else modeled. */
function byteIn(m: Uint8Array, regs: ReturnType<typeof newRegs>): void {
	const r = runCave(image, rxCave.address, rxLimit, regs, m);
	expect(r.halt.reason).toBe("branch-out");
	expect(r.halt.target).toBe(SUB_PARSER);
}

/** One parsed 10-byte panel frame: ten bytes in, then the builder publishes and calls the sender. */
function frameIn(m: Uint8Array, regs: ReturnType<typeof newRegs>, payload: Uint8Array): { b10: number; b11: number } {
	for (let i = 0; i < 10; i++) byteIn(m, regs);
	m.set(payload.subarray(0, 12), BUFFER - RAM_BASE);
	regs.r[4] = BUFFER;
	const r = runCave(image, builderCave.address, builderLimit, regs, m);
	expect(r.halt.reason).toBe("branch-out");
	expect(r.halt.target).toBe(SUB_SENDER);
	return { b10: m[BUFFER - RAM_BASE + 10]!, b11: m[BUFFER - RAM_BASE + 11]! };
}

describe("patch placement", () => {
	test("validates against the writable regions and claims no byte twice", () => {
		expect(() => validatePatch(diagnosticCounter)).not.toThrow();
	});

	test("changes the two hook sites and the two caves, and nothing else", () => {
		const spans = [
			{ start: 0x08006a54, end: 0x08006a57 },
			{ start: 0x080098a2, end: 0x080098a5 },
			{ start: builderCave.address, end: builderLimit - 1 },
			{ start: rxCave.address, end: rxLimit - 1 },
		];
		const inSpan = (a: number): boolean => spans.some((s) => a >= s.start && a <= s.end);
		expect(changes.filter((c) => !inSpan(c.address))).toEqual([]);
		// The send hook replaces BL with BL: every byte differs. The parse hook replaces
		// `00 f0 33 b8` with `01 f0 53 b9`, and the second byte was already 0xF0.
		expect(changes.filter((c) => c.address >= 0x08006a54 && c.address <= 0x08006a57).length).toBe(4);
		expect(changes.filter((c) => c.address >= 0x080098a2 && c.address <= 0x080098a5).length).toBe(3);
		// The caves sit on 0xFF, so every byte of both differs from stock too.
		expect(changes.filter((c) => c.address >= builderCave.address && c.address < builderLimit).length).toBe(
			builderLimit - builderCave.address,
		);
		expect(changes.filter((c) => c.address >= rxCave.address && c.address < rxLimit).length).toBe(
			rxLimit - rxCave.address,
		);
		expect(changes.length).toBe(4 + 3 + (builderLimit - builderCave.address) + (rxLimit - rxCave.address));
	});

	test("the two hooks are inside the application, the caves inside the free-flash gap", () => {
		expect(builderCave.address).toBe(CAVE_BUILDER);
		expect(rxCave.address).toBe(CAVE_RX);
		expect(builderLimit).toBeLessThanOrEqual(rxCave.address);
		expect(rxLimit).toBeLessThanOrEqual(0x0801c000);
	});
});

describe("simulated instructions", () => {
	test("builder cave executes the intended series", () => {
		const m = ram();
		const regs = newRegs();
		regs.r[4] = BUFFER;
		const r = runCave(image, builderCave.address, builderLimit, regs, m);
		expect(r.trace.map((s) => s.text)).toEqual([
			`LDR.W R2,=0x${RAM_RX_BYTES.toString(16)}`,
			"LDRH R3,[R2,#0]",
			`LDR.W R2,=0x${RAM_FRAMES.toString(16)}`,
			"LDRH.W R12,[R2]",
			"ADD.W R12,R12,#1",
			"STRH.W R12,[R2]",
			"ADD.W R2,R12,#0",
			"LSLS R2,R2,#3",
			"ADD R2,R12",
			"ADD R2,R12",
			"SUBS R3,R3,R2",
			"AND.W R12,R12,#0x7f",
			"LSRS R2,R3,#8",
			"AND.W R2,R2,#0x1",
			"LSLS R2,R2,#7",
			"ORR.W R12,R12,R2",
			"STRB.W R12,[R4,#10]",
			"STRB R3,[R4,#11]",
			`B.W 0x${SUB_SENDER.toString(16)}`,
		]);
	});

	test("receive cave executes the intended series", () => {
		const m = ram();
		const r = runCave(image, rxCave.address, rxLimit, newRegs(), m);
		expect(r.trace.map((s) => s.text)).toEqual([
			`LDR.W R2,=0x${RAM_RX_BYTES.toString(16)}`,
			"LDRH R3,[R2,#0]",
			"ADD.W R3,R3,#1",
			"STRH R3,[R2,#0]",
			`B.W 0x${SUB_PARSER.toString(16)}`,
		]);
	});
});

describe("cave arithmetic matches the pair79 codec", () => {
	test("agrees with pack() across a sweep of counters", () => {
		const m = ram();
		const regs = newRegs();
		const payload = new Uint8Array(12);
		let injected = 0;
		for (let frames = 0; frames < 300; frames++) {
			// Every seventh report is preceded by one byte the parser will discard. waste is a
			// cumulative count, so the expectation accumulates too.
			if (frames % 7 === 0) {
				byteIn(m, regs);
				injected++;
			}
			const got = frameIn(m, regs, payload);
			const want = pack("pair79", { seq: frames + 1, waste: injected, flush: 0, tsUs: 0 });
			expect(got).toEqual(want);
			const back = unpack("pair79", got.b10, got.b11);
			expect(back.seq).toBe((frames + 1) & 0x7f);
		}
	});

	test("only buffer bytes 10 and 11 are written", () => {
		const m = ram();
		const regs = newRegs();
		const payload = new Uint8Array(12).fill(0xa5);
		frameIn(m, regs, payload);
		const out = Array.from(m.subarray(BUFFER - RAM_BASE, BUFFER - RAM_BASE + 12));
		expect(out.slice(0, 10)).toEqual(Array.from(payload.subarray(0, 10)));
		expect(out.slice(10)).not.toEqual([0xa5, 0xa5]);
	});

	test("frames and bytes wrap as 16-bit counters", () => {
		const m = ram();
		const regs = newRegs();
		write16(m, RAM_FRAMES, 0xffff);
		write16(m, RAM_RX_BYTES, 0xffff);
		const got = frameIn(m, regs, new Uint8Array(12));
		expect(read16(m, RAM_FRAMES)).toBe(0x0000);
		expect(read16(m, RAM_RX_BYTES)).toBe(0x0009);
		// waste = 0x0009 - 10*0x0000 = 9 (mod 2^16)
		expect(unpack("pair79", got.b10, got.b11)).toEqual({ seq: 0, waste: 9 });
	});
});

describe("replay against the four captured streams", () => {
	const files = [
		"p1-20261206T020502Z-usbpcap-winA.pcap",
		"p1-20261206T020502Z-usbpcap-winB.pcap",
		"p1-20261206T020502Z-usbpcap-winC.pcap",
		"p1-20261206T020502Z-usbpcap-winD.pcap",
	];

	test("bytes 10 and 11 are zero in every captured 12-byte report (the premise)", () => {
		let reports = 0;
		let nonZero = 0;
		for (const f of files) {
			const buf = new Uint8Array(readFileSync(join("artifacts/captures", f)));
			for (const ev of parsePcapUsbpcap(buf, { endpoint: 0x83 })) {
				if (ev.raw.length !== 12 || ev.raw[0] !== 0x02) continue;
				reports++;
				if (ev.raw[10] !== 0 || ev.raw[11] !== 0) nonZero++;
			}
		}
		expect(reports).toBe(9677);
		expect(nonZero).toBe(0);
	});

	test("every pen report decodes to a sequence that advances by one", () => {
		let replayed = 0;
		for (const f of files) {
			const buf = new Uint8Array(readFileSync(join("artifacts/captures", f)));
			const events = parsePcapUsbpcap(buf, { endpoint: 0x83 });
			const m = ram();
			const regs = newRegs();
			let prevSeq: number | null = null;
			let prevWaste = 0;
			const before = replayed;
			for (const ev of events) {
				const raw = ev.raw;
				if (raw.length !== 12 || raw[0] !== 0x02) continue;
				// Only the reports the stock builder produces: type 2 with the 0x10 tag bit clear.
				if (raw[1]! !== 0xc0 && (raw[1]! & 0x10) !== 0) continue;
				const got = frameIn(m, regs, raw);
				const back = unpack("pair79", got.b10, got.b11);
				expect(back.seq).toBeDefined();
				expect(back.waste).toBeDefined();
				if (prevSeq !== null) {
					expect(delta(prevSeq, back.seq!, 128)).toBe(1);
					expect(delta(prevWaste, back.waste!, 512)).toBe(0);
				}
				prevSeq = back.seq!;
				prevWaste = back.waste!;
				replayed++;
			}
			expect(replayed - before).toBeGreaterThan(2000);
		}
		// All 9,677 reports on the wire, out-of-range 0xC0 included: every one is built by sub_80069A8.
		expect(replayed).toBe(9677);
	});

	test("a dropped report moves the sequence by two and leaves waste alone", () => {
		const m = ram();
		const regs = newRegs();
		const payload = new Uint8Array(12);
		const first = frameIn(m, regs, payload);
		frameIn(m, regs, payload); // built, never delivered
		const third = frameIn(m, regs, payload);
		const a = unpack("pair79", first.b10, first.b11);
		const c = unpack("pair79", third.b10, third.b11);
		expect(delta(a.seq!, c.seq!, 128)).toBe(2);
		expect(delta(a.waste!, c.waste!, 512)).toBe(0);
	});

	test("ten discarded bytes move waste by ten and leave the sequence alone", () => {
		const m = ram();
		const regs = newRegs();
		const payload = new Uint8Array(12);
		const first = frameIn(m, regs, payload);
		for (let i = 0; i < 10; i++) byteIn(m, regs); // a whole frame arrives and is discarded
		const second = frameIn(m, regs, payload);
		const a = unpack("pair79", first.b10, first.b11);
		const b = unpack("pair79", second.b10, second.b11);
		expect(delta(a.seq!, b.seq!, 128)).toBe(1);
		expect(delta(a.waste!, b.waste!, 512)).toBe(10);
	});
});

test("the patched image is deterministic", () => {
	const again = applyPatch(loadStock(), diagnosticCounter);
	expect(sha256(again.image)).toBe(sha256(image));
	expect(sha256(image)).not.toBe(sha256(stock));
});
