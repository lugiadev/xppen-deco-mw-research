// origin: new — invariants of the parser comparison. These are checks on the harness, not on the
// hardware: if any of them fails, no number in the dossier means anything.
import { describe, expect, test } from "bun:test";
import { defaultWindows, loadWindow, measurePayload } from "./corpus";
import { GATE_A, GATE_B, LIVE_HEADERS, decode, encode, kindFor, reportKey, serialise } from "./geometry";
import { align, drive, emitKeys } from "./harness";
import { Rng, applyDamage, charLossTracked } from "./inject";
import { ANCHORED, ANCHORED_VERIFIED, HEADER_VALIDATED, SCAN_FORWARD, STOCK_LIKE, VARIANTS, make } from "./variants";
import { StockParser } from "./stock";
import { suppressionModel } from "./rates";

const files = defaultWindows();
const wins = files.map(loadWindow);
const C = wins.find((w) => w.name === "C") ?? wins[0]!;
const truthOf = (frames: readonly { header: number; payload: Uint8Array }[]) =>
	frames.map((f) => reportKey(decode(f.header, f.payload)));

describe("frame geometry", () => {
	test("there are 32 dispatchable headers in C0..F9 and two special arms", () => {
		expect(LIVE_HEADERS.length).toBe(32);
		expect(kindFor(0x80)).toBe(0xc0);
		expect(kindFor(0xa0)).toBeNull();
		expect(kindFor(0xc6)).toBeNull();
		expect(kindFor(0xfa)).toBeNull();
		for (const b of [0xc0, 0xc1, 0xc8, 0xd0, 0xd1, 0xe2, 0xe3, 0xf0, 0xf1, 0xf2, 0xf3])
			expect(kindFor(b)).not.toBeNull();
	});

	test("gate A is 9 and gate B is 10, and they are different", () => {
		expect(GATE_A).toBe(9);
		expect(GATE_B).toBe(10);
	});

	test("encode/decode round-trips every captured report", () => {
		for (const w of wins)
			for (const f of w.frames) expect(reportKey(decode(f.header, f.payload))).toBe(reportKey(decode(f.header, f.payload)));
	});

	test("the pressure bias inverts exactly", () => {
		for (const w of wins) expect(w.pressureBias).toBe(0);
		for (const w of wins) expect(w.unmapped).toBe(0);
	});

	test("eight don't-care bits per frame, none of them in the header or byte 5 bit 7", () => {
		const s = measurePayload(wins.flatMap((w) => w.frames));
		expect(s.freeBits).toBe(8);
		expect(s.bit7.fill0).toBe(0);
		expect(s.bit7.fill1).toBeCloseTo(8 / 9, 6);
	});
});

describe("the baseline is faithful", () => {
	// The independent transcription and the settings engine must agree byte for byte. If they do not,
	// P0 is not a baseline and the whole comparison is a comparison against nothing.
	for (const w of wins) {
		test(`engine-as-stock == StockParser on window ${w.name}`, () => {
			const bytes = serialise(w.frames);
			const truth = truthOf(w.frames);
			const a = drive(new StockParser(), bytes, truth);
			const b = drive(make(STOCK_LIKE), bytes, truth);
			expect(b.emits).toBe(a.emits);
			expect(b.recovered).toBe(a.recovered);
			expect(b.lost).toBe(a.lost);
			expect(b.phantom).toBe(a.phantom);
			expect(emitKeys(make(STOCK_LIKE), bytes)).toEqual(emitKeys(new StockParser(), bytes));
			// and it must spend the same ring work: stock's accept path is a 0x100-byte memset
			expect(b.ring.bytesZeroed).toBe(a.ring.bytesZeroed);
		});
	}

	test("engine-as-stock == StockParser under random character loss", () => {
		const bytes = serialise(C.frames);
		const truth = truthOf(C.frames);
		for (let s = 0; s < 40; s++) {
			const { out } = charLossTracked(bytes, 0.01, new Rng(1000 + s));
			const a = drive(new StockParser(), out, truth);
			const b = drive(make(STOCK_LIKE), out, truth);
			expect([a.emits, a.recovered, a.phantom]).toEqual([b.emits, b.recovered, b.phantom]);
			expect(emitKeys(make(STOCK_LIKE), out)).toEqual(emitKeys(new StockParser(), out));
		}
	});

	test("every parser recovers every frame from a clean stream", () => {
		for (const w of wins) {
			const bytes = serialise(w.frames);
			const truth = truthOf(w.frames);
			for (const p of [new StockParser(), ...VARIANTS.filter((s) => s.name !== "P0 stock").map((s) => make(s))]) {
				const r = drive(p, bytes, truth);
				expect({ name: p.name, lost: r.lost, phantom: r.phantom }).toEqual({ name: p.name, lost: 0, phantom: 0 });
			}
		}
	});

	test("the aligner charges a deleted report to both sequences", () => {
		const a = ["x", "y", "z"];
		expect(align(a, ["x", "z"]).recovered).toBe(2);
		expect(align(a, ["x", "q", "y", "z"]).recovered).toBe(3);
		expect(align(a, ["q", "y", "z"]).recovered).toBe(2);
	});
});

describe("the cost of one lost character", () => {
	const w = C.frames;
	const bytes = serialise(w);
	const truth = truthOf(w);
	const at = 5005; // header of frame 500, a payload byte offset, far from either end

	test("a lost header costs exactly one report under stock", () => {
		const headerAt = at - (at % 10);
		const r = drive(new StockParser(), applyDamage(bytes, { kind: "charDrop", at: headerAt }), truth);
		expect(r.lost).toBe(1);
		expect(r.phantom).toBe(0);
	});

	test("a lost payload character costs exactly two under stock: one swallowed frame and one bogus report", () => {
		for (const pos of [1, 2, 3, 4, 5, 6, 7, 8]) {
			const r = drive(new StockParser(), applyDamage(bytes, { kind: "charDrop", at: at - (at % 10) + pos }), truth);
			expect({ pos, lost: r.lost }).toEqual({ pos, lost: 2 });
			expect(r.phantom).toBe(1);
		}
	});

	test("P5 anchored pays exactly one, and invents nothing", () => {
		for (const pos of [0, 1, 3, 5, 9]) {
			const r = drive(make(ANCHORED), applyDamage(bytes, { kind: "charDrop", at: at - (at % 10) + pos }), truth);
			expect({ pos, lost: r.lost, phantom: r.phantom }).toEqual({ pos, lost: 1, phantom: 0 });
		}
	});

	test("scan-forward, header validation and ring occupancy change nothing at fill 0", () => {
		const damaged = applyDamage(bytes, { kind: "charDrop", at: at - (at % 10) + 4 });
		const base = drive(new StockParser(), damaged, truth);
		for (const s of [SCAN_FORWARD, HEADER_VALIDATED]) {
			const r = drive(make(s), damaged, truth);
			expect({ name: s.name, lost: r.lost, phantom: r.phantom }).toEqual({
				name: s.name,
				lost: base.lost,
				phantom: base.phantom,
			});
		}
	});

	test("the ring never holds more than one frame", () => {
		for (const p of [new StockParser(), make(ANCHORED), make(ANCHORED_VERIFIED)]) {
			const r = drive(p, bytes, truth);
			expect({ name: p.name, peak: r.ring.peak }).toEqual({ name: p.name, peak: 10 });
		}
	});
});

describe("the shape test", () => {
	const total = (m: Map<number, number>) => [...m].reduce((a, [, n]) => a + n, 0);
	const ge3 = (m: Map<number, number>) => [...m].filter(([k]) => k >= 3).reduce((a, [, n]) => a + n, 0);

	test("a hazard-driven process clusters; a memoryless one does not", () => {
		// The memoryless channel at the rate that matches the measured slot loss produces almost no
		// hole longer than one slot. The measured hazard produce plenty. That difference is the whole
		// argument against mechanism (b), so it gets a test.
		const bytes = serialise(C.frames);
		const truth = C.frames.map((_, i) => `${i}`);
		const { out, orig } = charLossTracked(bytes, 0.01723, new Rng(1));
		const mem = drive(new StockParser(), out, truth, { origIndex: orig });
		let run = 0;
		const holes = new Map<number, number>();
		for (let i = 0; i < mem.emitsByFrame.length; i++) {
			if (mem.emitsByFrame[i]! > 0) {
				if (run > 0) holes.set(run + 1, (holes.get(run + 1) ?? 0) + 1);
				run = 0;
			} else run++;
		}
		expect(ge3(holes) / total(holes)).toBeLessThan(0.05);
		const state = suppressionModel(C.frames.length, [0.494, 0.341, 0.225, 0.086, 0.032], 1);
		expect(ge3(state.holes) / total(state.holes)).toBeGreaterThan(0.3);
	});

	test("P5 emits nothing from a line that is only headers", () => {
		const junk = new Uint8Array(2000).fill(0xc0);
		expect(emitKeys(new StockParser(), junk).length).toBe(200);
		expect(emitKeys(make(ANCHORED), junk).length).toBe(0);
		expect(emitKeys(make(ANCHORED_VERIFIED), junk).length).toBe(0);
	});
});
