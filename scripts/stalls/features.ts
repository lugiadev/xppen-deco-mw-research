// origin: new
// Feature tests: what does the pen look like in the 200-500 ms before a stall, does that beat a
// chance baseline, and do stall positions cluster in the panel plane. Every test reports the null.
import { type Feature, FEATURE_KEYS, type Frame, type Stall, type Window, featuresAt } from "./core.ts";
import { auc, aucPermP, chi2P, median, quantile } from "./stats.ts";

export interface Sample {
	w: string;
	/** index into the window's report vector of the last report before the sample point */
	idx: number;
	tMs: number;
	f: Feature;
	x: number;
	y: number;
	tag: number;
}

/** Report indices far enough from any stall that the lookback window cannot contain one. */
function isClean(w: Window, idx: number, spanMs: number): boolean {
	const t = w.reps[idx]!.tMs;
	for (const s of w.stalls) {
		const a = w.reps[s.before]!.tMs;
		const c = w.reps[s.after]!.tMs;
		// reject if the lookback [t-span, t] touches the stall's own hole or its closing report
		if (t + spanMs >= a && t - spanMs <= c) return false;
	}
	return true;
}

/**
 * Stall samples: the last report before each hole, with features over the preceding `spanMs`.
 * Baseline samples: every clean report in the same window, same feature definition.
 */
export function collect(
	w: Window,
	spanMs: number,
	frame: Frame,
): { pos: Sample[]; neg: Sample[] } {
	const pos: Sample[] = [];
	const neg: Sample[] = [];
	for (const s of w.stalls) {
		const f = featuresAt(w.reps, s.before, spanMs, frame, w.b);
		if (!f) continue;
		const r = w.reps[s.before]!;
		pos.push({ w: w.name, idx: s.before, tMs: r.tMs, f, x: r.x, y: r.y, tag: r.tag });
	}
	for (let i = 0; i < w.reps.length; i++) {
		if (!isClean(w, i, spanMs)) continue;
		const f = featuresAt(w.reps, i, spanMs, frame, w.b);
		if (!f) continue;
		const r = w.reps[i]!;
		neg.push({ w: w.name, idx: i, tMs: r.tMs, f, x: r.x, y: r.y, tag: r.tag });
	}
	return { pos, neg };
}

export interface AucRow {
	feature: string;
	posMedian: number;
	negMedian: number;
	auc: number;
	p: number;
}

export function aucTable(pos: Sample[], neg: Sample[], draws = 1500): AucRow[] {
	const rows: AucRow[] = [];
	for (const k of FEATURE_KEYS) {
		const P = pos.map((s) => s.f[k] as number);
		const N = neg.map((s) => s.f[k] as number);
		rows.push({
			feature: String(k),
			posMedian: median(P),
			negMedian: median(N),
			auc: auc(P, N),
			p: aucPermP(P, N, draws),
		});
	}
	return rows.sort((a, b) => Math.abs(b.auc - 0.5) - Math.abs(a.auc - 0.5) || a.feature.localeCompare(b.feature));
}

/**
 * Paired control: the same pen state one lookback earlier. Removes slow drift and any within-window
 * trend, and is the test that a simple "moving fast stalls more" story has to survive.
 */
export interface PairedRow {
	feature: string;
	up: number;
	down: number;
	medianDelta: number;
	p: number;
}

export function pairedBeforeAfter(w: Window, spanMs: number, frame: Frame): PairedRow[] {
	const rows: PairedRow[] = [];
	const pairs: { pre: Feature; ctl: Feature }[] = [];
	for (const s of w.stalls) {
		const pre = featuresAt(w.reps, s.before, spanMs, frame, w.b);
		const tCtl = w.reps[s.before]!.tMs - spanMs;
		// index of the first report at or after tCtl - spanMs, then take the report just before tCtl
		let j = s.before;
		while (j > 0 && w.reps[j]!.tMs > tCtl) j--;
		if (j < 5) continue;
		const ctl = featuresAt(w.reps, j, spanMs, frame, w.b);
		if (!pre || !ctl) continue;
		pairs.push({ pre, ctl });
	}
	for (const k of FEATURE_KEYS) {
		let up = 0, down = 0;
		const deltas: number[] = [];
		for (const p of pairs) {
			const a = p.pre[k] as number, b = p.ctl[k] as number;
			if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
			deltas.push(a - b);
			if (a > b) up++;
			else if (a < b) down++;
		}
		const n = up + down;
		// two-sided sign test, normal approximation
		const z = n > 0 ? (Math.abs(up - n / 2) - 0.5) / Math.sqrt(n / 4) : Number.NaN;
		const p = n > 0 ? 2 * (1 - normCdf(z)) : Number.NaN;
		rows.push({ feature: String(k), up, down, medianDelta: median(deltas), p });
	}
	return rows.sort((a, b) => a.p - b.p);
}

function normCdf(z: number): number {
	// Abramowitz-Stegun 7.1.26
	const t = 1 / (1 + 0.2316419 * Math.abs(z));
	const d = 0.3989423 * Math.exp((-z * z) / 2);
	const p = 1 - d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
	return z >= 0 ? p : 1 - p;
}

/** Fraction of samples at or above each decile of the pooled feature, stall vs baseline. */
export function decileProfile(pos: Sample[], neg: Sample[], k: keyof Feature): { decile: number; posRate: number; negRate: number }[] {
	const all = [...pos.map((s) => s.f[k] as number), ...neg.map((s) => s.f[k] as number)].filter(Number.isFinite);
	const edges: number[] = [];
	for (let d = 1; d < 10; d++) edges.push(quantile(all, d * 10));
	const bucket = (v: number) => {
		let i = 0;
		while (i < edges.length && v > edges[i]!) i++;
		return i;
	};
	const pc = new Array(10).fill(0), nc = new Array(10).fill(0);
	for (const s of pos) if (Number.isFinite(s.f[k] as number)) pc[bucket(s.f[k] as number)]!++;
	for (const s of neg) if (Number.isFinite(s.f[k] as number)) nc[bucket(s.f[k] as number)]!++;
	return pc.map((c, i) => ({ decile: i + 1, posRate: c / Math.max(1, pos.length), negRate: nc[i]! / Math.max(1, neg.length) }));
}

export interface GridCell {
	x0: number; x1: number; y0: number; y1: number;
	pos: number; neg: number;
	/** stall onsets per baseline sample, normalised so 1.0 is the window's own average */
	ratio: number;
}

/**
 * Spatial rate image: stall onsets per unit of pen presence. The denominator is the baseline sample
 * density, so cells the pen simply visits more often do not masquerade as hotspots.
 */
export function spatialGrid(pos: Sample[], neg: Sample[], frame: Frame, nx = 8, ny = 5): { cells: GridCell[]; chi2: number; df: number; p: number } {
	const w = (frame.hiX - frame.loX) / nx;
	const h = (frame.hiY - frame.loY) / ny;
	const P = new Array(nx * ny).fill(0);
	const N = new Array(nx * ny).fill(0);
	const cell = (x: number, y: number) => {
		const ix = Math.min(nx - 1, Math.max(0, Math.floor((x - frame.loX) / w)));
		const iy = Math.min(ny - 1, Math.max(0, Math.floor((y - frame.loY) / h)));
		return iy * nx + ix;
	};
	for (const s of pos) P[cell(s.x, s.y)]!++;
	for (const s of neg) N[cell(s.x, s.y)]!++;
	const totalP = pos.length, totalN = neg.length;
	let chi2 = 0;
	let used = 0;
	const cells: GridCell[] = [];
	for (let iy = 0; iy < ny; iy++)
		for (let ix = 0; ix < nx; ix++) {
			const i = iy * nx + ix;
			const exp = totalN > 0 ? (P[i]! + N[i]!) * (totalP / (totalP + totalN)) : 0;
			if (exp >= 5) {
				chi2 += (P[i]! - exp) ** 2 / exp;
				used++;
			}
			cells.push({
				x0: frame.loX + ix * w, x1: frame.loX + (ix + 1) * w,
				y0: frame.loY + iy * h, y1: frame.loY + (iy + 1) * h,
				pos: P[i]!, neg: N[i]!,
				ratio: N[i]! > 0 ? P[i]! / N[i]! / Math.max(1e-9, totalP / totalN) : Number.NaN,
			});
		}
	return { cells, chi2, df: used - 1, p: chi2P(chi2, used - 1) };
}

export interface AdvanceResult {
	n: number;
	/** step across the hole divided by the median step of the 6 nearest normal neighbours */
	ratio: number[];
	medianK: number;
	medianRatio: number;
	fracNearOne: number;
	fracNearFull: number;
}

/**
 * Post-stall coordinate advance (p3 §7 replicated and extended to every window). A ratio near 1/k
 * means the coordinate moved one sample period regardless of elapsed time; near 1 means it moved the
 * whole distance.
 */
export function advance(reps: Window["reps"], stalls: Stall[]): AdvanceResult {
	const ratios: number[] = [];
	const ks: number[] = [];
	for (const s of stalls) {
		const a = reps[s.before]!;
		const c = reps[s.after]!;
		if (!a || !c) continue;
		const step = Math.hypot(c.x - a.x, c.y - a.y);
		// neighbours: the six intervals ending before the hole and the six starting after it
		const nb: number[] = [];
		for (let k = 6; k >= 1; k--) {
			const i = s.before - k;
			if (i < 1) continue;
			const p = reps[i - 1]!, q = reps[i]!;
			const dt = (q.tMs - p.tMs) / 1000;
			if (dt <= 0 || dt > 7) continue;
			nb.push(Math.hypot(q.x - p.x, q.y - p.y));
		}
		for (let k = 0; k < 6; k++) {
			const i = s.after + k;
			if (i + 1 >= reps.length) continue;
			const p = reps[i]!, q = reps[i + 1]!;
			const dt = (q.tMs - p.tMs) / 1000;
			if (dt <= 0 || dt > 7) continue;
			nb.push(Math.hypot(q.x - p.x, q.y - p.y));
		}
		const m = median(nb);
		if (!(m > 2)) continue; // stationary neighbourhood: the ratio carries no information
		ratios.push(step / m);
		ks.push(s.k);
	}
	const near = (r: number, t: number) => Math.abs(r - t) <= 0.35 * Math.max(1, t);
	const medianK = median(ks);
	return {
		n: ratios.length,
		ratio: ratios,
		medianK,
		medianRatio: median(ratios),
		fracNearOne: ratios.length ? ratios.filter((r) => near(r, 1)).length / ratios.length : 0,
		fracNearFull: ratios.length ? ratios.filter((r) => near(r, medianK)).length / ratios.length : 0,
	};
}

/**
 * Full-population labelling: every report that opens an interval carries a label of whether that
 * interval is a hole. No sample is excluded for sitting near another stall, so the baseline is the
 * whole window rather than the sparse stretches between stalls. Contamination is symmetric but not
 * equal — clusters put more holes inside a positive's lookback — so this is reported alongside the
 * clean-subset test rather than instead of it.
 */
export function allIntervals(w: Window, spanMs: number, frame: Frame): { pos: Sample[]; neg: Sample[] } {
	const isGap = new Set<number>();
	for (const s of w.stalls) isGap.add(s.before);
	const pos: Sample[] = [];
	const neg: Sample[] = [];
	for (let i = 0; i < w.reps.length - 1; i++) {
		const f = featuresAt(w.reps, i, spanMs, frame, w.b);
		if (!f) continue;
		const r = w.reps[i]!;
		const s: Sample = { w: w.name, idx: i, tMs: r.tMs, f, x: r.x, y: r.y, tag: r.tag };
		if (isGap.has(i)) pos.push(s);
		else neg.push(s);
	}
	return { pos, neg };
}

/**
 * Spatial test with a time-matched null. Each draw relocates every stall onset to a random baseline
 * sample within ±250 ms of the real onset, then recomputes the grid statistic. The question it asks
 * is "given when it happened, is the place unusual?" — which is what separates a genuine hotspot from
 * a hand that merely moved through that part of the panel at the same moment it was moving fast.
 */
export function spatialTimeMatched(pos: Sample[], neg: Sample[], frame: Frame, draws = 400, radiusMs = 250): { chi2: number; nullMedian: number; nullP: number; n: number } {
	const stat = (set: Sample[]) => {
		const g = spatialGrid(set, neg, frame, 8, 5);
		return Number.isFinite(g.chi2) ? g.chi2 : 0;
	};
	const obs = stat(pos);
	const byTime = [...neg].sort((a, b) => a.tMs - b.tMs);
	const times = byTime.map((s) => s.tMs);
	let rng = 777;
	const rand = () => {
		rng = (rng * 1664525 + 1013904223) >>> 0;
		return rng / 4294967296;
	};
	const lowerBound = (t: number) => {
		let lo = 0, hi = times.length;
		while (lo < hi) {
			const mid = (lo + hi) >> 1;
			if (times[mid]! < t) lo = mid + 1;
			else hi = mid;
		}
		return lo;
	};
	const nulls: number[] = [];
	for (let d = 0; d < draws; d++) {
		const draw: Sample[] = [];
		for (const p of pos) {
			const lo = lowerBound(p.tMs - radiusMs);
			const hi = lowerBound(p.tMs + radiusMs);
			const m = hi - lo;
			draw.push(m > 0 ? byTime[lo + Math.floor(rand() * m)]! : byTime[Math.floor(rand() * byTime.length)]!);
		}
		nulls.push(stat(draw));
	}
	nulls.sort((a, b) => a - b);
	return { chi2: obs, nullMedian: nulls[nulls.length >> 1] ?? Number.NaN, nullP: (nulls.filter((v) => v >= obs).length + 1) / (draws + 1), n: pos.length };
}
