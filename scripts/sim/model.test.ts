// origin: new — invariants of the model. These are checks on the simulator, not on the hardware.
import { describe, expect, test } from "bun:test";
import { simulate } from "./model";
import { DEFAULT_PARAMS, withParams } from "./params";
import { DROPPED_TYPES, parse } from "./parser";
import { RingBuffer } from "./ring";

const rateOf = (p: Parameters<typeof simulate>[0]): number => {
	const r = simulate(p);
	const c = r.completions;
	return ((c.length - 1) * 1e6) / (c.at(-1)! - c[0]!);
};

describe("parser transcription", () => {
	const ring = (bytes: number[]): RingBuffer => {
		const r = new RingBuffer(256);
		for (const b of bytes) r.push(b);
		return r;
	};

	test("a header byte needs the dispatch gate before it acts", () => {
		expect(parse(ring([0xc0, 1, 2, 3, 4, 5, 6, 7, 8]), 9, 9, 10)).toEqual({ kind: "wait" });
		expect(parse(ring([0xc0, 1, 2, 3, 4, 5, 6, 7, 8, 9]), 10, 9, 10)).toMatchObject({ kind: "report", reportClass: "A0" });
	});

	test("a data byte with no session flag flushes the ring whole", () => {
		expect(parse(ring([0x40, 1, 2, 3, 4, 5, 6, 7, 8, 9]), 10, 9, 10)).toEqual({ kind: "flushed", reason: "noSession" });
	});

	test("the 0xA0 path acts on 9 bytes and yields nothing", () => {
		expect(parse(ring([0xa0, 1, 2, 3, 4, 5, 6, 7, 8, 9]), 9, 9, 10)).toEqual({ kind: "flushed", reason: "a0" });
	});

	test("26 of the 58 dispatch slots drop", () => {
		expect(DROPPED_TYPES).toBe(26);
		expect(parse(ring([0xc6, 1, 2, 3, 4, 5, 6, 7, 8, 9]), 10, 9, 10)).toEqual({ kind: "flushed", reason: "droppedType" });
		expect(parse(ring([0x80, 1, 2, 3, 4, 5, 6, 7, 8, 9]), 10, 9, 10)).toMatchObject({ kind: "report", reportClass: "C0" });
	});
});

describe("ring", () => {
	test("the count wraps at the resync sentinel and clears", () => {
		const r = new RingBuffer(256);
		let resync = 0;
		for (let i = 0; i < 0xff; i++) if (r.push(0xc0).resync) resync++;
		expect(resync).toBe(1);
		expect(r.available).toBe(0);
	});
});

describe("pipeline", () => {
	test("19200 with 10-byte frames caps at 192 frames/s", () => {
		expect(rateOf(withParams(DEFAULT_PARAMS, { sourceRateHz: 1000, runSeconds: 6 }))).toBeCloseTo(192, 0);
	});

	test("a 9-byte frame cannot feed a 10-byte gate: the rate falls by half", () => {
		expect(rateOf(withParams(DEFAULT_PARAMS, { frameBytes: 9, runSeconds: 6 }))).toBeCloseTo(103, 0);
	});

	test("below the line cap nothing is lost", () => {
		const r = simulate(withParams(DEFAULT_PARAMS, { sourceRateHz: 100, runSeconds: 6 }));
		expect(r.counters.framesOffered).toBe(600);
		expect(r.counters.framesParsed).toBe(600);
		expect(r.counters.framing + r.counters.ringResync + r.counters.noSession + r.counters.droppedType).toBe(0);
	});

	test("the endpoint is a hard 1000 reports/s whatever the line can carry", () => {
		expect(rateOf(withParams(DEFAULT_PARAMS, { baud: 460800, sourceRateHz: 2000, runSeconds: 6 }))).toBeCloseTo(1000, 0);
	});

	test("firmware-side scheduling latency is not a factor at any of these rates", () => {
		const fast = simulate(withParams(DEFAULT_PARAMS, { serviceUs: 2.2, runSeconds: 6 }));
		const slow = simulate(withParams(DEFAULT_PARAMS, { serviceUs: 500, runSeconds: 6 }));
		expect(slow.counters.reportsCompleted).toBe(fast.counters.reportsCompleted);
	});
});
