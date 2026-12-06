// origin: new
// Metrics. Every number names the instrument that produced it in the dossier. Positions arrive in
// wire counts and leave in millimetres.
//
// The unit of work is a *probe*: one withheld real report, with the sample train around it cut down
// to the handful of neighbours any of the estimators can legally read. That keeps a leave-k-out
// sweep linear instead of quadratic and keeps every estimator honest about how much data it used.
import { MM_PER_COUNT } from "./consts";
import { ALGORITHMS, DEFAULT_BOUNDS, type AlgoName, type Bounds } from "./algos";
import type { Sample, Series } from "./series";

export interface Dist {
	n: number;
	mean: number;
	p50: number;
	p95: number;
	p99: number;
	max: number;
}

export function dist(values: number[]): Dist {
	if (!values.length) return { n: 0, mean: 0, p50: 0, p95: 0, p99: 0, max: 0 };
	const s = [...values].sort((a, b) => a - b);
	const pick = (f: number): number => s[Math.min(s.length - 1, Math.max(0, Math.ceil(f * s.length) - 1))]!;
	return {
		n: s.length,
		mean: s.reduce((a, b) => a + b, 0) / s.length,
		p50: pick(0.5),
		p95: pick(0.95),
		p99: pick(0.99),
		max: s.at(-1)!,
	};
}

/** Index of the last sample with tMs <= tq, or -1. */
export function indexAt(times: number[], tq: number): number {
	let lo = 0;
	let hi = times.length - 1;
	let best = -1;
	while (lo <= hi) {
		const mid = (lo + hi) >> 1;
		if (times[mid]! <= tq) {
			best = mid;
			lo = mid + 1;
		} else hi = mid - 1;
	}
	return best;
}

/**
 * Interpolation is the only reason a value cannot be emitted the instant it is asked for: it needs
 * the report that brackets it. That is a property of the method, not the implementation, and it is
 * the primary disqualifier this study exists to price.
 */
export const NEEDS_BRACKET: Record<AlgoName, boolean> = {
	hold: false,
	linear: true,
	catmullRom: true,
	hermite: true,
	extrapLinear: false,
	extrapQuad: false,
	adaptive: false,
	hybrid: true,
	stallChord: false,
};

export interface Probe {
	/** sample train trimmed to the neighbours an estimator may read */
	train: Sample[];
	/** index in `train` of the last kept report before the withheld one */
	ctxIdx: number;
	/** query instant, ms */
	tq: number;
	/** the withheld real measurement, wire counts */
	target: Sample;
	/** pen speed across the withheld run, mm/s */
	speedMmS: number;
	/** true when the withheld run brackets a direction reversal */
	reversal: boolean;
	/** index of the first withheld report in the source series */
	srcIdx: number;
	/** duration of the withheld run, ms */
	gapMs: number;
}

const LOOKBACK = 4;
const LOOKAHEAD = 3;

/**
 * Build one probe per leave-k-out position. `heldOutMeanMm` is what the estimator has to beat: the
 * straight-line distance from the last kept report to the withheld one, which is the error a host
 * commits when it simply holds.
 */
export function probes(s: Series, k: number): Probe[] {
	const p = s.samples;
	const out: Probe[] = [];
	for (let i = 1; i + k < p.length; i++) {
		const target = p[i]!;
		const prev = p[i - 1]!;
		const after = p[i + k]!;
		const back = p.slice(Math.max(0, i - LOOKBACK), i);
		const fwd = p.slice(i + k, Math.min(p.length, i + k + LOOKAHEAD));
		const train = [...back, ...fwd];
		const gapMs = after.tMs - prev.tMs;
		const speed = gapMs > 0 ? (Math.hypot(after.x - prev.x, after.y - prev.y) * MM_PER_COUNT * 1000) / gapMs : 0;
		let reversal = false;
		const vinx = (target.x - prev.x);
		const viny = (target.y - prev.y);
		const voutx = (after.x - target.x);
		const vouty = (after.y - target.y);
		const n1 = Math.hypot(vinx, viny);
		const n2 = Math.hypot(voutx, vouty);
		if (n1 > 0 && n2 > 0) reversal = (vinx * voutx + viny * vouty) / (n1 * n2) < -0.3;
		out.push({
			train,
			ctxIdx: back.length - 1,
			tq: target.tMs,
			target,
			speedMmS: speed,
			reversal,
			srcIdx: i,
			gapMs,
		});
	}
	return out;
}

export interface ProbeScore {
	algo: AlgoName;
	n: number;
	errMm: Dist;
	/** mean signed error projected onto the direction of travel, mm. Negative = behind reality. */
	biasMm: number;
}

/** Reconstruction error, in millimetres, of one estimator over a prepared probe set. */
export function scoreProbes(pr: Probe[], algo: AlgoName, bounds: Bounds = DEFAULT_BOUNDS): Dist {
	const errs: number[] = [];
	for (const q of pr) {
		const est = ALGORITHMS[algo]({ s: q.train, i: q.ctxIdx, tq: q.tq }, bounds);
		if (!est || q.ctxIdx < 0) continue;
		errs.push(Math.hypot(est.x - q.target.x, est.y - q.target.y) * MM_PER_COUNT);
	}
	return dist(errs);
}

export function biasOver(pr: Probe[], algo: AlgoName, bounds: Bounds = DEFAULT_BOUNDS): number {
	const b: number[] = [];
	for (const q of pr) {
		if (q.ctxIdx < 1) continue;
		const est = ALGORITHMS[algo]({ s: q.train, i: q.ctxIdx, tq: q.tq }, bounds);
		if (!est) continue;
		const prev = q.train[q.ctxIdx - 1]!;
		const last = q.train[q.ctxIdx]!;
		const ux = last.x - prev.x;
		const uy = last.y - prev.y;
		const un = Math.hypot(ux, uy);
		if (un === 0) continue;
		b.push(((est.x - q.target.x) * ux + (est.y - q.target.y) * uy) / un * MM_PER_COUNT);
	}
	return b.length ? b.reduce((x, y) => x + y, 0) / b.length : 0;
}

export interface OvershootStats {
	n: number;
	/** along-track excess past the true reversal point, mm. Positive = overshoot. */
	excessMm: Dist;
	fracOver01: number;
	fracOver05: number;
}

/**
 * Overshoot at a direction change, measured rather than asserted. For every withheld report that
 * brackets a reversal, project the estimate onto the incoming heading: a positive projection means
 * the estimator ended up further along the old heading than the pen ever went.
 */
export function overshoot(pr: Probe[], algo: AlgoName, bounds: Bounds = DEFAULT_BOUNDS): OvershootStats {
	const excess: number[] = [];
	for (const q of pr) {
		if (!q.reversal || q.ctxIdx < 1) continue;
		const est = ALGORITHMS[algo]({ s: q.train, i: q.ctxIdx, tq: q.tq }, bounds);
		if (!est) continue;
		const prev = q.train[q.ctxIdx - 1]!;
		const last = q.train[q.ctxIdx]!;
		const ux = last.x - prev.x;
		const uy = last.y - prev.y;
		const un = Math.hypot(ux, uy);
		if (un === 0) continue;
		excess.push((((est.x - q.target.x) * ux + (est.y - q.target.y) * uy) / un) * MM_PER_COUNT);
	}
	const over = (lim: number) => (excess.length ? excess.filter((v) => v > lim).length / excess.length : 0);
	return { n: excess.length, excessMm: dist(excess), fracOver01: over(0.1), fracOver05: over(0.5) };
}
