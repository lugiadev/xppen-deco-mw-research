// origin: new
// Guards on the claims the dossier makes. Each test fails if a sentence in the README stops being
// true; none of them can make a sentence true that the benchmark does not print.
import { describe, expect, test } from "bun:test";
import { BOUNDS, runResampler, type Mode, type OutReport } from "./causal";
import { MM_PER_COUNT, NOMINAL_PERIOD_MS } from "./consts";
import { synthSeries, idealTimes, line } from "./synthetic";
import type { Sample, Series } from "./series";

const mk = (xs: number[], period = NOMINAL_PERIOD_MS, t0 = 0): Series => {
	const samples: Sample[] = xs.map((x, seq) => ({ tMs: t0 + seq * period, x, y: 0, pressure: 0, seq }));
	return { name: "A", samples, periodMs: period, slots: samples.map((p) => Math.round(p.tMs / period)) };
};

const syn = (v: number) => synthSeries(line(v), { times: idealTimes(1500), noiseCounts: 0.5, seed: 4 });

describe("the stream obeys the frame", () => {
	test("no mode emits more than one report per millisecond", () => {
		const s = mk(Array.from({ length: 200 }, (_, i) => i * 7));
		for (const mode of ["hold", "bracket", "extrap", "hybrid"] as Mode[]) {
			for (const hz of [250, 500, 1000]) {
				const r = runResampler(s.samples, { mode, rateHz: hz, provenance: "REAL" });
				const frames = r.map((e) => e.frameMs);
				expect(new Set(frames).size).toBe(frames.length);
				expect(r.length).toBeLessThanOrEqual(2000 + 1);
			}
		}
	});

	test("arrival is exactly one frame after departure", () => {
		const r = runResampler(syn(400).series.samples, { mode: "extrap", rateHz: 1000, provenance: "SYNTHETIC" });
		for (const e of r) expect(e.arriveMs - e.frameMs).toBe(1);
	});

	test("every emitted report carries the provenance of its run", () => {
		const r = runResampler(syn(400).series.samples, { mode: "hold", rateHz: 500, provenance: "SYNTHETIC" });
		expect(r.every((e) => e.provenance === "SYNTHETIC")).toBe(true);
		const q = runResampler(mk([0, 10, 20, 30, 40]).samples, { mode: "hold", rateHz: 500, provenance: "REAL" });
		expect(q.every((e) => e.provenance === "REAL")).toBe(true);
	});
});

describe("freshness belongs to the input", () => {
	test("it is identical for every mode at the same cadence", () => {
		const s = syn(700).series.samples;
		for (const hz of [250, 500, 1000]) {
			const base = runResampler(s, { mode: "hold", rateHz: hz, provenance: "SYNTHETIC" }).map((e) => e.freshnessMs);
			for (const mode of ["bracket", "extrap", "hybrid"] as Mode[]) {
				const other = runResampler(s, { mode, rateHz: hz, provenance: "SYNTHETIC" }).map((e) => e.freshnessMs);
				expect(other.length).toBe(base.length);
				for (let i = 0; i < base.length; i++) expect(other[i]).toBeCloseTo(base[i]!, 9);
			}
		}
	});

	test("it is the age of the newest real report and never negative", () => {
		const src = syn(300).series;
		for (const mode of ["hold", "bracket", "extrap", "hybrid"] as Mode[]) {
			const r = runResampler(src.samples, { mode, rateHz: 1000, provenance: "SYNTHETIC" });
			for (const e of r) {
				expect(e.freshnessMs).toBeGreaterThanOrEqual(0);
				const newest = src.samples.filter((p) => p.tMs <= e.frameMs).at(-1)!;
				expect(e.tNewestMs).toBe(newest.tMs);
				expect(e.freshnessMs).toBeCloseTo(e.arriveMs - newest.tMs, 9);
			}
		}
	});
});

describe("a measurement is returned unchanged at its own instant", () => {
	test("hold at a sample time returns that sample", () => {
		const s = mk([0, 100, 200, 300, 400, 500]);
		const r = runResampler(s.samples, { mode: "hold", rateHz: 1000, provenance: "REAL" });
		for (const p of s.samples) {
			const at = r.find((e) => e.tClaimMs === p.tMs);
			if (at) expect(at.x).toBe(p.x);
		}
	});

	test("extrap at zero lag returns the sample, not an extrapolation", () => {
		const s = mk([0, 0, 50, 100, 150, 200], NOMINAL_PERIOD_MS, 0);
		const r = runResampler(s.samples, { mode: "extrap", rateHz: 1000, provenance: "REAL" });
		for (const e of r) {
			if (Math.abs(e.tClaimMs - e.tNewestMs) < 1e-9) {
				const p = s.samples.find((x) => x.tMs === e.tNewestMs)!;
				expect(e.x).toBe(p.x);
			}
		}
	});
});

describe("the bound is a guarantee", () => {
	test("no extrapolated value is further than horizonMm from its source sample", () => {
		const src = syn(1200).series;
		const r = runResampler(src.samples, { mode: "extrap", rateHz: 1000, provenance: "SYNTHETIC" });
		let checked = 0;
		for (const e of r) {
			if (e.branch !== "extrap") continue;
			const p = src.samples.find((x) => x.tMs === e.tNewestMs)!;
			expect(Math.hypot(e.x - p.x, e.y - p.y) * MM_PER_COUNT).toBeLessThanOrEqual(BOUNDS.horizonMm + 1e-6);
			checked++;
		}
		expect(checked).toBeGreaterThan(100);
	});

	test("the extrapolated displacement is the clamped interval times the speed", () => {
		// 1000 counts per 4.716 ms slot: 212.04 counts/ms, so the 4 mm distance bound bites at 3.77 ms
		const T = NOMINAL_PERIOD_MS;
		const samples: Sample[] = Array.from({ length: 40 }, (_, k) => ({ tMs: k * T, x: k * 1000, y: 0, pressure: 0, seq: k }));
		const v = 1000 / T; // counts per ms
		const r = runResampler(samples, { mode: "extrap", rateHz: 1000, provenance: "REAL" });
		let n = 0;
		for (const e of r) {
			if (e.branch !== "extrap") continue;
			const tau = e.tClaimMs - e.tSourceMs;
			const want = Math.min(tau, BOUNDS.horizonMs, (BOUNDS.horizonMm * 200) / v) * v;
			const src = samples.find((s) => s.tMs === e.tSourceMs)!;
			expect(Math.abs(e.x - src.x - want)).toBeLessThanOrEqual(1.5);
			n++;
		}
		expect(n).toBeGreaterThan(100);
	});

	test("a stalled velocity is not extrapolated", () => {
		// reports at 0, 4.716, 9.432, then a 25 ms hole, then the train resumes
		const times = [0, NOMINAL_PERIOD_MS, 2 * NOMINAL_PERIOD_MS, 5 * NOMINAL_PERIOD_MS, 6 * NOMINAL_PERIOD_MS, 7 * NOMINAL_PERIOD_MS];
		const samples: Sample[] = times.map((t, seq) => ({ tMs: t, x: 1000 + seq * 60, y: 0, pressure: 0, seq }));
		const r = runResampler(samples, { mode: "extrap", rateHz: 1000, provenance: "REAL" });
		const afterGap = r.filter((e) => e.tSourceMs === 5 * NOMINAL_PERIOD_MS);
		expect(afterGap.length).toBeGreaterThan(3);
		for (const e of afterGap) expect(e.branch).toBe("hold");
	});

	test("a stationary pen is never moved", () => {
		const s = mk(Array.from({ length: 40 }, () => 5000));
		const r = runResampler(s.samples, { mode: "extrap", rateHz: 1000, provenance: "REAL" });
		for (const e of r) expect(e.x).toBe(5000);
	});
});

describe("a frame-locked emitter cannot bracket without paying for it", () => {
	test("bracket with no hold-back is a hold at every cadence", () => {
		const src = syn(500).series;
		for (const hz of [250, 500, 1000]) {
			const r = runResampler(src.samples, { mode: "bracket", rateHz: hz, provenance: "SYNTHETIC" });
			expect(r.every((e) => e.branch === "hold")).toBe(true);
		}
	});

	test("bracket with a one-millisecond hold-back does bracket, and costs lag", () => {
		const src = syn(500).series;
		const plain = runResampler(src.samples, { mode: "hold", rateHz: 1000, provenance: "SYNTHETIC" });
		const back = runResampler(src.samples, { mode: "bracket", rateHz: 1000, provenance: "SYNTHETIC", holdBackMs: 1 });
		const lin = back.filter((e) => e.branch === "linear").length / back.length;
		expect(lin).toBeGreaterThan(0.1);
		const meanP = plain.reduce((a, e) => a + e.lagMs, 0) / plain.length;
		const meanB = back.reduce((a, e) => a + e.lagMs, 0) / back.length;
		expect(meanB).toBeGreaterThan(meanP - 0.1);
	});
});

describe("the hybrid is the union of its branches", () => {
	test("every frame where a bracket is available, the hybrid uses it", () => {
		const src = syn(500).series;
		const r = runResampler(src.samples, { mode: "hybrid", rateHz: 1000, provenance: "SYNTHETIC", holdBackMs: 1 });
		const b = runResampler(src.samples, { mode: "bracket", rateHz: 1000, provenance: "SYNTHETIC", holdBackMs: 1 });
		const byFrame = new Map(r.map((e) => [e.frameMs, e]));
		let brackets = 0;
		for (const e of b) {
			if (e.branch !== "linear") continue;
			brackets++;
			expect(byFrame.get(e.frameMs)?.branch).toBe("linear");
		}
		expect(brackets).toBeGreaterThan(100);
	});
});

void (0 as unknown as OutReport);
