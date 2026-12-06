// origin: new — invariants for the telemetry codec and the fault taxonomy.
//
//   bun test scripts/telemetry

import { describe, expect, test } from "bun:test";
import { type Counters, MODULUS, delta, horizon, pack, unpack } from "./codec";
import { episodes, scoreEpisodes } from "./classify";
import { STOCK, simulate } from "./sim";

const SAMPLE: Counters = { seq: 0x0123, waste: 0x01ab, flush: 7, tsUs: 0xbeef };

describe("codec", () => {
	test("every scheme round-trips the counters it carries", () => {
		for (const scheme of Object.keys(MODULUS) as Array<keyof typeof MODULUS>) {
			const { b10, b11 } = pack(scheme, SAMPLE);
			const out = unpack(scheme, b10, b11);
			if (MODULUS[scheme]!.seq) expect(out.seq).toBe(SAMPLE.seq % MODULUS[scheme]!.seq);
			if (scheme === "waste8" || scheme === "pair88" || scheme === "pair79") {
				expect(out.waste).toBe(SAMPLE.waste % MODULUS[scheme]!.waste);
			}
			if (scheme === "flush8") expect(out.flush).toBe(SAMPLE.flush);
			if (scheme === "ts16") expect(out.tsUs).toBe(SAMPLE.tsUs);
		}
	});

	test("packed bytes stay inside a byte each", () => {
		const { b10, b11 } = pack("pair88", { seq: 0xff, waste: 0xff, flush: 0, tsUs: 0 });
		expect(b10).toBe(0xff);
		expect(b11).toBe(0xff);
	});

	test("wrapping delta is not a plain subtraction", () => {
		expect(delta(255, 1, 256)).toBe(2);
		expect(delta(3, 1, 256)).toBe(254);
		expect(delta(127, 1, 128)).toBe(2);
	});

	test("the sequence horizon scales with rate and the waste horizon does not", () => {
		const a = horizon("pair88", 211.3, 10);
		const b = horizon("pair88", 1000, 10);
		expect(a.seqMs).toBeCloseTo(1211.5, 1);
		expect(b.seqMs).toBeCloseTo(256, 0);
		expect(a.wasteFrames).toBe(b.wasteFrames);
	});
});

describe("fault taxonomy", () => {
	const frames = 1200;

	test("a clean run builds one report per frame and wastes nothing", () => {
		const r = simulate({ timing: STOCK, faults: [], frames, seed: 1 });
		expect(r.counters.framesParsed).toBe(r.counters.framesEmitted);
		expect(r.counters.discarded).toBe(0);
	});

	test("a frame the panel never sent is decoded as PANEL, not BRIDGE", () => {
		const r = simulate({ timing: STOCK, faults: [{ kind: "panel-skip", frames: [400] }], frames, seed: 2 });
		const eps = episodes("pair88", r.built);
		expect(eps.length).toBe(1);
		expect(eps[0]!.truth.panel).toBe(true);
		expect(eps[0]!.truth.bridge).toBe(false);
		expect(eps[0]!.predicted.panel).toBe(true);
		expect(eps[0]!.predicted.bridge).toBe(false);
		expect(eps[0]!.dWaste).toBe(0);
	});

	test("a frame the parser rejected is decoded as BRIDGE, not PANEL", () => {
		const r = simulate({ timing: STOCK, faults: [{ kind: "bad-type", frames: [400] }], frames, seed: 2 });
		const eps = episodes("pair88", r.built);
		expect(eps.length).toBe(1);
		expect(eps[0]!.truth.bridge).toBe(true);
		expect(eps[0]!.predicted.bridge).toBe(true);
		expect(eps[0]!.predicted.panel).toBe(false);
		expect(eps[0]!.dWaste).toBe(10);
	});

	test("a report built and not delivered is decoded as HOST, which waste alone cannot see", () => {
		const r = simulate({ timing: STOCK, faults: [{ kind: "endpoint-busy", reports: [300] }], frames, seed: 2 });
		const pair = scoreEpisodes("pair88", r.built);
		const wasteOnly = scoreEpisodes("waste8", r.built);
		expect(pair.byKind.H?.caught).toBe(1);
		expect(wasteOnly.byKind.H?.caught ?? 0).toBe(0);
	});

	test("the same seed produces the same stream", () => {
		const a = simulate({ timing: STOCK, faults: [], frames: 200, seed: 9, jitterUs: 200 });
		const b = simulate({ timing: STOCK, faults: [], frames: 200, seed: 9, jitterUs: 200 });
		expect(a.built.map((r) => r.tsUs)).toEqual(b.built.map((r) => r.tsUs));
	});
});
