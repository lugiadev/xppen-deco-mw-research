// origin: new
// Guards on the parts of the instrument that a wrong answer would silently ruin: that a withheld
// report really is absent from the train the estimator sees, that the estimators pass through real
// samples, and that the emitter cannot exceed one report per USB frame.
import { describe, expect, test } from "bun:test";
import { DEFAULT_BOUNDS, hold, linear, catmullRom } from "./algos";
import { emit, displayedAt } from "./emitter";
import { probes } from "./metrics";
import { idealTimes, synthSeries, line } from "./synthetic";
import { NOMINAL_PERIOD_MS } from "./consts";
import type { Sample, Series } from "./series";

const mk = (xs: number[], period = NOMINAL_PERIOD_MS): Series => {
	const samples: Sample[] = xs.map((x, seq) => ({ tMs: seq * period, x, y: 0, pressure: 0, seq }));
	return { name: "A", samples, periodMs: period, slots: samples.map((p) => Math.round(p.tMs / period)) };
};

describe("estimators", () => {
	test("hold returns the last report at or before the query", () => {
		const s = mk([0, 100, 200, 300]);
		expect(hold({ s: s.samples, i: 1, tq: 150 }, DEFAULT_BOUNDS)!.x).toBe(100);
	});

	test("linear is exact on a constant-velocity train", () => {
		const s = mk([0, 100, 200, 300]);
		// halfway between reports 1 and 2 the straight line is 150, exactly
		const tq = (s.samples[1]!.tMs + s.samples[2]!.tMs) / 2;
		expect(linear({ s: s.samples, i: 1, tq }, DEFAULT_BOUNDS)!.x).toBeCloseTo(150, 10);
	});

	test("every estimator passes through a real sample when queried at its own time", () => {
		const s = mk([0, 137, 211, 400, 501]);
		for (const i of [1, 2, 3]) {
			const tq = s.samples[i]!.tMs;
			expect(hold({ s: s.samples, i, tq }, DEFAULT_BOUNDS)!.x).toBe(s.samples[i]!.x);
			expect(linear({ s: s.samples, i, tq }, DEFAULT_BOUNDS)!.x).toBeCloseTo(s.samples[i]!.x, 9);
			expect(catmullRom({ s: s.samples, i, tq }, DEFAULT_BOUNDS)!.x).toBeCloseTo(s.samples[i]!.x, 9);
		}
	});
});

describe("probes", () => {
	test("the withheld report is absent from the train a probe exposes", () => {
		const s = mk([0, 100, 200, 300, 400, 500]);
		for (const q of probes(s, 1)) {
			const withheld = s.samples[q.srcIdx]!;
			expect(q.train.includes(withheld)).toBe(false);
			expect(q.train[q.ctxIdx]!.tMs).toBeLessThan(q.tq);
			// every sample the train exposes is a real one from somewhere else
			for (const p of q.train) expect(s.samples.includes(p)).toBe(true);
		}
	});

	test("k slots withheld leaves the withheld run out and the closing bracket in", () => {
		const s = mk([0, 100, 200, 300, 400, 500, 600]);
		const q = probes(s, 3).find((x) => x.srcIdx === 2)!;
		expect(q.train.some((p) => p.seq >= 2 && p.seq <= 4)).toBe(false);
		expect(q.target.seq).toBe(2);
	});
});

describe("emitter", () => {
	test("never emits more than one report per USB frame", () => {
		const syn = synthSeries(line(400), { times: idealTimes(400), noiseCounts: 0.5, seed: 3 });
		for (const cad of [250, 500, 1000]) {
			const r = emit(syn.series, "extrapQuad", cad);
			const frames = r.emitted.map((e) => Math.round(e.tMs));
			expect(new Set(frames).size).toBe(frames.length);
			expect(r.emittedPerSec).toBeLessThanOrEqual(1000.5);
		}
	});

	test("a bracketed stream cannot exceed the information rate", () => {
		const syn = synthSeries(line(400), { times: idealTimes(600), noiseCounts: 0.5, seed: 5 });
		const info = (syn.series.samples.length - 1) / (syn.series.samples.at(-1)!.tMs / 1000);
		const r = emit(syn.series, "linear", 1000);
		expect(r.emittedPerSec).toBeLessThanOrEqual(info + 2);
		expect(r.droppedFraction).toBeGreaterThan(0.5);
	});

	test("displayedAt returns the last emission at or before the instant asked for", () => {
		const syn = synthSeries(line(200), { times: idealTimes(200), noiseCounts: 0.5, seed: 7 });
		const r = emit(syn.series, "hold", 1000);
		expect(displayedAt(r.emitted, -1)).toBeNull();
		const mid = r.emitted[Math.floor(r.emitted.length / 2)]!;
		expect(displayedAt(r.emitted, mid.tMs)!.tMs).toBe(mid.tMs);
	});
});
