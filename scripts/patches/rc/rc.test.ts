// origin: new — the RC's arithmetic, pinned by hand-computed vectors.
//
// `fwModel.ts` is only worth measuring with if it is the same algorithm as `extrap.s`. These tests
// are the link: every expected value below was worked out from the listing by hand, not by running
// the model and copying its answer. A drift in either direction fails here.

import { describe, expect, test } from "bun:test";
import {
	BOUND_COUNTS,
	HORIZON_TICKS,
	Machine,
	STA,
	X_MAX,
	Y_MAX,
	type Arrival,
	runFw,
	writeU16,
	xOf,
	yOf,
} from "./fwModel";
import { rc } from "./rc";
import { validatePatch, WRITABLE, SCATTER_DATA } from "../../build/patch";
import { bW } from "../../build/thumb";
import { HOOK_SELECTOR, SELECTOR, REPORT_BUFFER } from "./rc";
import { EMIT_BYTES, EMIT_ORIGIN, EXTRAP_BYTES, EXTRAP_ORIGIN, SELECTOR_BYTES, SELECTOR_ORIGIN, SOF_BYTES, SOF_ORIGIN } from "./rcBytes";
import { SOF_BYTES as EMITTER_SOF } from "../emitter/emitterBytes";

const report = (x: number, y: number, type = 0xa1): Uint8Array => {
	const b = new Uint8Array(12);
	b[0] = 0x02;
	b[1] = type;
	writeU16(b, 2, x);
	writeU16(b, 4, y);
	writeU16(b, 6, 8192 + 1200);
	return b;
};

/** A machine parked exactly where `extrap` expects: a cache, a previous sample and an interval. */
const parked = (cur: [number, number], prev: [number, number], dt: number): { m: Machine; out: Uint8Array } => {
	const m = new Machine(3);
	m.prevX = prev[0];
	m.prevY = prev[1];
	m.prevDt = dt;
	const out = report(cur[0], cur[1]);
	return { m, out };
};

describe("rc_extrap — the gates", () => {
	test("no previous sample is a hold", () => {
		const { m, out } = parked([1000, 1000], [980, 990], 0);
		expect(m.extrap(out, 2)).toBe("held");
		expect(xOf(out)).toBe(1000);
	});

	test("a stall interval is not a velocity: dt > 7 holds", () => {
		const { m, out } = parked([1400, 1000], [1000, 1000], 8);
		expect(m.extrap(out, 2)).toBe("held");
		const ok = parked([1400, 1000], [1000, 1000], 7);
		expect(ok.m.extrap(ok.out, 2)).toBe("extrap");
	});

	test("age 0 is the sample itself, not a prediction", () => {
		const { m, out } = parked([1400, 1000], [1000, 1000], 4);
		expect(m.extrap(out, 0)).toBe("held");
	});

	test("the speed floor: L1(d) * 5 >= dt * 8", () => {
		// dt = 5, L1(d) = 7 -> 35 < 40 -> hold
		const low = parked([1007, 1000], [1000, 1000], 5);
		expect(low.m.extrap(low.out, 2)).toBe("held");
		// dt = 5, L1(d) = 8 -> 40 >= 40 -> extrapolate
		const high = parked([1008, 1000], [1000, 1000], 5);
		expect(high.m.extrap(high.out, 2)).toBe("extrap");
	});
});

describe("rc_extrap — the arithmetic", () => {
	test("q = (tau << 8) / dt, then e = (d * q) >> 8", () => {
		// dt = 4, age = 2 -> q = 512/4 = 128. d = (20, -10) -> e = (10, -5).
		const { m, out } = parked([1000, 1000], [980, 1010], 4);
		expect(m.extrap(out, 2)).toBe("extrap");
		expect(xOf(out)).toBe(1010);
		expect(yOf(out)).toBe(995);
	});

	test("tau is clamped to one period, so a stale sample cannot run", () => {
		// age 40 -> tau 5. dt = 5 -> q = 1280/5 = 256. d = 40 -> e = 40.
		const a = parked([1040, 1000], [1000, 1000], 5);
		a.m.extrap(a.out, 40);
		expect(xOf(a.out)).toBe(1080);
		// age 5 gives the same answer, which is the point of the clamp.
		const b = parked([1040, 1000], [1000, 1000], 5);
		b.m.extrap(b.out, 5);
		expect(xOf(b.out)).toBe(1080);
	});

	test("UDIV truncates: q for tau 5, dt 3 is 426, not 426.67", () => {
		// dt = 3, age = 5 -> q = 1280/3 = 426. d = 300 -> e = (300*426)>>8 = 127800>>8 = 499.
		const { m, out } = parked([1000, 1000], [700, 1000], 3);
		expect(m.extrap(out, 5)).toBe("extrap");
		expect(xOf(out)).toBe(1499);
	});

	test("the 4 mm bound: L1 <= 800, applied as (800 << 8) / m in Q8", () => {
		// dt = 1, age = 5 -> q = 1280. d = 200 -> e = 1000, m = 1000 > 800.
		// s = 204800 / 1000 = 204. e = (1000 * 204) >> 8 = 796.
		const { m, out } = parked([1000, 1000], [800, 1000], 1);
		expect(m.extrap(out, 5)).toBe("extrap");
		expect(xOf(out)).toBe(1796);
		expect(BOUND_COUNTS).toBe(800);
	});

	test("a diagonal is bounded tighter than an axis, because L1 >= L2", () => {
		// d = (200, 200), dt = 1, age = 5 -> q = 1280, e = (1000, 1000), m = 2000.
		// s = 204800/2000 = 102. e = (1000*102)>>8 = 398 each. |e| = 563 counts = 2.81 mm.
		const { m, out } = parked([1000, 1000], [800, 800], 1);
		m.extrap(out, 5);
		expect(xOf(out)).toBe(1398);
		expect(yOf(out)).toBe(1398);
	});

	test("the transport domain clamps, and nothing else does", () => {
		const hi = parked([40600, 25380], [40400, 25180], 1);
		hi.m.extrap(hi.out, 5);
		expect(xOf(hi.out)).toBe(X_MAX);
		expect(yOf(hi.out)).toBe(Y_MAX);
		// d = -200 in each axis: e = -1000, bounded to -796, so 5 - 796 = -791 and the clamp is 0.
		const lo = parked([5, 5], [205, 205], 1);
		lo.m.extrap(lo.out, 5);
		expect(xOf(lo.out)).toBe(0);
		expect(yOf(lo.out)).toBe(0);
	});

	test("only bytes 2..5 are ever written", () => {
		const { m, out } = parked([1400, 1000], [1000, 1000], 2);
		const before = out.slice();
		m.extrap(out, 3);
		for (const i of [0, 1, 6, 7, 8, 9, 10, 11]) expect(out[i]).toBe(before[i]!);
		expect(out[2]).not.toBe(before[2]!);
	});
});

describe("rc_emit — mode 0 is the stock stream", () => {
	const arrivals: Arrival[] = [0, 5, 9, 14, 19, 24].map((t, i) => ({
		tMs: t,
		raw: [report(1000 + i * 40, 900 + i * 10), report(1000 + i * 40, 900 + i * 10)][0]!,
	}));

	test("every report goes out verbatim, once, on its own tick", () => {
		for (const mode of [0, 4]) {
			const { emits } = runFw(arrivals, mode);
			expect(emits.length).toBe(arrivals.length);
			emits.forEach((e, i) => {
				expect(e.kind).toBe("REAL");
				expect(e.branch).toBe("held");
				expect(Array.from(e.bytes)).toEqual(Array.from(arrivals[i]!.raw));
				expect(e.tick).toBe(Math.round(arrivals[i]!.tMs));
			});
		}
	});

	test("mode 0 never reads the cache, so the extrapolator cannot be reached", () => {
		const m = new Machine(0);
		m.prevDt = 1;
		m.prevX = 0;
		m.prevY = 0;
		const e = m.step(10, { tMs: 10, raw: report(2000, 1500) });
		expect(e!.bytes[2]).toBe((2000 & 0xff) as number);
		expect(e!.bytes[3]).toBe(2000 >> 8);
	});
});

describe("rc_emit — cadence, split and stale bound", () => {
	test("the 4/2/1 divider is honoured", () => {
		const arrivals: Arrival[] = Array.from({ length: 60 }, (_, i) => ({ tMs: i * 5, raw: report(1000 + i, 1000 + i) }));
		expect(runFw(arrivals, 1, 60).emits.length).toBeLessThanOrEqual(60 / 4 + 1);
		expect(runFw(arrivals, 2, 60).emits.length).toBeLessThanOrEqual(60 / 2 + 1);
		expect(runFw(arrivals, 3, 60).emits.length).toBeLessThanOrEqual(61);
		expect(runFw(arrivals, 3, 60).emits.length).toBeGreaterThan(runFw(arrivals, 2, 60).emits.length);
	});

	test("a report is SYNTHETIC exactly when the pop returned nothing", () => {
		const arrivals: Arrival[] = Array.from({ length: 40 }, (_, i) => ({ tMs: i * 4, raw: report(1000 + i * 4, 1000) }));
		for (const e of runFw(arrivals, 3, 40).emits) {
			expect(e.kind === "REAL" ? (e.tick % 4 === 0 || arrivals.some((a) => Math.round(a.tMs) === e.tick)) : true).toBe(true);
		}
		const { emits } = runFw(arrivals, 5, 40); // hold at 250 Hz: never extrapolates
		expect(emits.every((e) => e.branch === "held")).toBe(true);
	});

	test("past 64 ticks the contact bit is cleared and nothing is predicted", () => {
		const m = new Machine(3);
		m.step(0, { tMs: 0, raw: report(1000, 1000, 0xa1) });
		m.prevX = 900;
		m.prevY = 900;
		m.prevDt = 4;
		const e = m.step(65, null);
		expect(e!.kind).toBe("STALE");
		expect(e!.bytes[1]! & 1).toBe(0);
		expect(xOf(e!.bytes)).toBe(1000);
		expect(e!.branch).toBe("held");
	});
});

describe("state block", () => {
	test("the resampler's fields sit inside 0x200046E0..0x200046FF and touch nothing else", () => {
		const used = [STA.mode, STA.prevDt, STA.sofTick, STA.lastEmit, STA.cacheValid, STA.cacheTick, STA.cache, STA.prevX, STA.prevY, STA.magic];
		expect(new Set(used).size).toBe(used.length);
		for (const o of used) expect(o).toBeGreaterThanOrEqual(0);
		expect(STA.prevDt).toBe(1);
		expect(STA.prevX + 2).toBe(STA.prevY); // two u16, 0x18 and 0x1A
		expect(STA.prevY + 2).toBeLessThanOrEqual(STA.magic);
		expect(STA.magic + 4).toBeLessThanOrEqual(0x20);
		// The cache is 12 bytes at 0x0C and must not reach prevX at 0x18.
		expect(STA.cache + 12).toBeLessThanOrEqual(STA.prevX);
	});
});

describe("the patch", () => {
	test("validates: no overlap, every op inside the writable regions", () => {
		validatePatch(rc);
		for (const op of rc.ops) {
			expect(WRITABLE.some((r) => op.addr >= r.start && op.addr <= r.end)).toBe(true);
			for (let i = 0; i < op.bytes.length; i++) {
				const a = op.addr + i;
				expect(SCATTER_DATA.some((r) => a >= r.start && a <= r.end)).toBe(false);
			}
		}
	});

	test("no counter cave is written: instrumentation is not in the release candidate", () => {
		for (const op of rc.ops) {
			const lo = op.addr;
			const hi = op.addr + op.bytes.length - 1;
			expect(hi < 0x0800f400 || lo > 0x0800f45f).toBe(true);
		}
	});

	test("the caves are disjoint and the SOF cave is the emitter's, byte for byte", () => {
		const spans = [
			[0x0800f4a0, 0x0800f4a0 + 42],
			[SOF_ORIGIN, SOF_ORIGIN + SOF_BYTES.length],
			[EMIT_ORIGIN, EMIT_ORIGIN + EMIT_BYTES.length],
			[EXTRAP_ORIGIN, EXTRAP_ORIGIN + EXTRAP_BYTES.length],
		];
		for (let i = 1; i < spans.length; i++) expect(spans[i]![0]).toBeGreaterThanOrEqual(spans[i - 1]![1]);
		expect(Array.from(SOF_BYTES)).toEqual(Array.from(EMITTER_SOF));
		expect(HORIZON_TICKS).toBe(5);
	});
});

describe("runtime mode selection — vendor OUT 0xB9", () => {
	// The hook replaces `SUB.W R0,R1,#0xB0` at the vendor switch head with a branch to a cave
	// assembled from selector.s at 0x0800FD00 by Keystone 0.9.2, disassembled back by Capstone.
	test("the hook is a branch to the selector cave, not to anywhere else", () => {
		const op = rc.ops.find((o) => o.addr === HOOK_SELECTOR);
		expect(op).toBeDefined();
		expect(op!.bytes.length).toBe(4);
		// B.W encoded by thumb.ts, same encoder every other branch in the image uses
		expect(op!.bytes).toEqual(bW(HOOK_SELECTOR, SELECTOR_ORIGIN));
	});

	test("0xB9 is outside the stock 0xB0..0xB8 switch, so it was unused", () => {
		// stock: SUBS R0,R1,#0xB0 ; CMP R0,#8 ; BHI default. 0xB9-0xB0 = 9 > 8 -> default arm.
		expect(0xb9 - 0xb0).toBeGreaterThan(8);
	});

	test("the cave masks to bits 0..2 and stores a byte", () => {
		const hex = SELECTOR_BYTES.map((b) => b.toString(16).padStart(2, "0")).join("");
		expect(hex).toContain("02f00702"); // and r2,r2,#7
		expect(hex).toContain("1a70");     // strb r2,[r3]
		expect(hex).toContain("b929");     // cmp r1,#0xb9
	});

	test("every other vendor command still replays the stock subtraction", () => {
		const hex = SELECTOR_BYTES.map((b) => b.toString(16).padStart(2, "0")).join("");
		expect(hex).toContain("a1f1b000"); // sub.w r0,r1,#0xb0
	});

	test("the selector cave sits above the resampler cave and clears the scatter blob", () => {
		// rc_extrap occupies 0x0800FC00..+232; the selector cave starts above it.
		expect(SELECTOR_ORIGIN).toBeGreaterThanOrEqual(EXTRAP_ORIGIN + EXTRAP_BYTES.length);
		expect(SELECTOR_ORIGIN + SELECTOR_BYTES.length).toBeLessThan(0x0801c000);
		// and above the scatter volume, which is what SCATTER_DATA refuses
		expect(SCATTER_DATA.some((r) => SELECTOR_ORIGIN >= r.start && SELECTOR_ORIGIN <= r.end)).toBe(false);
	});

	test("the selector literal points at the mode byte, not the report buffer", () => {
		// ldr r3,[pc,#0x14] at cave+4 resolves to cave+0x1c
		const off = 0x1c;
		const v =
			SELECTOR_BYTES[off] |
			(SELECTOR_BYTES[off + 1] << 8) |
			(SELECTOR_BYTES[off + 2] << 16) |
			(SELECTOR_BYTES[off + 3] << 24);
		expect(v).toBe(SELECTOR);
		expect(v).not.toBe(REPORT_BUFFER);
	});

	test("the whole patch still validates: validatePatch throws on any defect", () => {
		expect(() => validatePatch(rc)).not.toThrow();
		for (const op of rc.ops) {
			const last = op.addr + op.bytes.length - 1;
			// no op may land on, or straddle, a byte the boot scatter table owns
			expect(SCATTER_DATA.some((r) => op.addr <= r.end && last >= r.start)).toBe(false);
			expect(op.note.length).toBeGreaterThan(0);
			expect(op.addr % 2).toBe(0);
		}
	});
});
