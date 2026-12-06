// origin: new
// Position estimators, in wire counts (5080 LPI space). Pure functions of a sample train and a
// query time: no I/O, no clock, no state. Each returns the number of real reports it consulted
// (`used`), which is what the information-rate audit charges against.
//
// Every estimator here redistributes information in time. None of them creates a sample.
import { MM_PER_COUNT } from "./consts";
import type { Sample } from "./series";

export interface Vec {
	x: number;
	y: number;
}

export interface Ctx {
	s: Sample[];
	/** index of the last real sample with tMs <= tq */
	i: number;
	/** query time, ms */
	tq: number;
}

export interface Estimate extends Vec {
	/** real reports consulted: 1 for hold, 2 for linear, 4 for a cubic */
	used: number;
}

export type Estimator = (c: Ctx, b: Bounds) => Estimate | null;

export interface Bounds {
	/** longest forward extrapolation allowed, ms */
	horizonMs: number;
	/** longest predicted distance allowed, mm */
	horizonMm: number;
	/** above this recent speed, taper prediction to zero, mm/s */
	speedCapMmS: number;
	/** above this |a|, drop from second order to first order, mm/s^2 */
	accelCapMmS2: number;
	/** turn cosine below which prediction is disabled entirely (1 = straight, -1 = reversal) */
	turnCos: number;
}

export const DEFAULT_BOUNDS: Bounds = {
	horizonMs: 4.716,
	horizonMm: 3,
	speedCapMmS: 2000,
	accelCapMmS2: 30_000,
	turnCos: 0.2,
};

const last = (c: Ctx): Sample => c.s[c.i]!;
const ms = (a: Sample, b: Sample): number => b.tMs - a.tMs;

function velocityMmS(a: Sample, b: Sample): Vec | null {
	const dt = ms(a, b);
	if (dt <= 0) return null;
	return { x: ((b.x - a.x) * MM_PER_COUNT * 1000) / dt, y: ((b.y - a.y) * MM_PER_COUNT * 1000) / dt };
}

function clampMag(v: Vec, max: number): Vec {
	const n = Math.hypot(v.x, v.y);
	if (n <= max || n === 0) return v;
	return { x: (v.x * max) / n, y: (v.y * max) / n };
}

function clampDistance(v: Vec, maxMm: number): Vec {
	const d = Math.hypot(v.x, v.y) * MM_PER_COUNT;
	if (d <= maxMm || d === 0) return v;
	return { x: (v.x * maxMm) / d, y: (v.y * maxMm) / d };
}

/** Cos between the step into `i` and the step into `i-1`. Causal: needs nothing after `i`. */
export function recentTurnCos(c: Ctx): number {
	const s = c.s;
	const i = c.i;
	if (i < 2) return 1;
	const v1 = velocityMmS(s[i - 2]!, s[i - 1]!);
	const v2 = velocityMmS(s[i - 1]!, s[i]!);
	if (!v1 || !v2) return 1;
	const n1 = Math.hypot(v1.x, v1.y);
	const n2 = Math.hypot(v2.x, v2.y);
	if (n1 === 0 || n2 === 0) return 1;
	return (v1.x * v2.x + v1.y * v2.y) / (n1 * n2);
}

// ─── causal family: reads only samples with t <= tq ────────────────────────────────────────────

export const hold: Estimator = (c) => {
	const p = last(c);
	return { x: p.x, y: p.y, used: 1 };
};

function extrapolate(order: 1 | 2, gated: boolean): Estimator {
	return (c, b) => {
		const s = c.s;
		const i = c.i;
		if (i < 2) return { x: s[i]!.x, y: s[i]!.y, used: 1 };
		const v = velocityMmS(s[i - 1]!, s[i]!);
		if (!v) return { x: s[i]!.x, y: s[i]!.y, used: 1 };
		let tau = c.tq - s[i]!.tMs;
		if (tau < 0) tau = 0;
		if (gated && recentTurnCos(c) < b.turnCos) return { x: s[i]!.x, y: s[i]!.y, used: 1 };
		// taper the horizon: prediction is worth less the further out it reaches
		if (tau > b.horizonMs) tau = b.horizonMs;
		let vv = clampMag(v, b.speedCapMmS);
		let dx = (vv.x * tau) / 1000 / MM_PER_COUNT;
		let dy = (vv.y * tau) / 1000 / MM_PER_COUNT;
		if (order === 2 && i >= 3) {
			const v0 = velocityMmS(s[i - 2]!, s[i - 1]!);
			if (v0) {
				const dt = ms(s[i - 1]!, s[i]!) / 1000;
				let ax = dt > 0 ? (v.x - v0.x) / dt : 0;
				let ay = dt > 0 ? (v.y - v0.y) / dt : 0;
				const am = Math.hypot(ax, ay);
				if (am > b.accelCapMmS2) {
					ax = (ax * b.accelCapMmS2) / am;
					ay = (ay * b.accelCapMmS2) / am;
				}
				dx += (0.5 * ax * (tau / 1000) ** 2) / MM_PER_COUNT;
				dy += (0.5 * ay * (tau / 1000) ** 2) / MM_PER_COUNT;
			}
		}
		const dv = clampDistance({ x: dx, y: dy }, b.horizonMm);
		return { x: s[i]!.x + dv.x, y: s[i]!.y + dv.y, used: order === 2 ? 3 : 2 };
	};
}

export const extrapLinear = extrapolate(1, false);
export const extrapQuad = extrapolate(2, false);
/** R4: velocity/acceleration gated, disabled on direction change. */
export const adaptive = extrapolate(2, true);

// ─── bracketed family: needs the first real sample after tq ────────────────────────────────────

export const hasBracket = (c: Ctx): boolean => c.i + 1 < c.s.length;

export const linear: Estimator = (c) => {
	const s = c.s;
	const i = c.i;
	const a = s[i]!;
	const p = s[i + 1];
	if (!p) return { x: a.x, y: a.y, used: 1 };
	const dt = ms(a, p);
	const u = dt > 0 ? (c.tq - a.tMs) / dt : 0;
	return { x: a.x + (p.x - a.x) * u, y: a.y + (p.y - a.y) * u, used: 2 };
};

export const catmullRom: Estimator = (c) => {
	const s = c.s;
	const i = c.i;
	const p1 = s[i]!;
	const p2 = s[i + 1];
	if (!p2) return { x: p1.x, y: p1.y, used: 1 };
	const p0 = s[i - 1] ?? p1;
	const p3 = s[i + 2] ?? p2;
	const dt = ms(p1, p2);
	const u = dt > 0 ? Math.min(1, Math.max(0, (c.tq - p1.tMs) / dt)) : 0;
	const cr = (a: number, bb: number, cc: number, d: number): number =>
		0.5 *
		(2 * bb + (-a + cc) * u + (2 * a - 5 * bb + 4 * cc - d) * u * u + (-a + 3 * bb - 3 * cc + d) * u ** 3);
	return { x: cr(p0.x, p1.x, p2.x, p3.x), y: cr(p0.y, p1.y, p2.y, p3.y), used: i >= 1 && i + 2 < s.length ? 4 : 3 };
};

export const hermite: Estimator = (c) => {
	const s = c.s;
	const i = c.i;
	const p1 = s[i]!;
	const p2 = s[i + 1];
	if (!p2) return { x: p1.x, y: p1.y, used: 1 };
	const p0 = s[i - 1] ?? p1;
	const p3 = s[i + 2] ?? p2;
	const span = ms(p1, p2);
	const u = span > 0 ? Math.min(1, Math.max(0, (c.tq - p1.tMs) / span)) : 0;
	// tangents are measured one-sided slopes, rescaled to the bracket span
	const d01 = ms(p0, p1) || span;
	const d12 = ms(p2, p3) || span;
	const m1x = ((p1.x - p0.x) / d01) * span;
	const m1y = ((p1.y - p0.y) / d01) * span;
	const m2x = ((p3.x - p2.x) / d12) * span;
	const m2y = ((p3.y - p2.y) / d12) * span;
	const h00 = 2 * u ** 3 - 3 * u ** 2 + 1;
	const h10 = u ** 3 - 2 * u ** 2 + u;
	const h01 = -2 * u ** 3 + 3 * u ** 2;
	const h11 = u ** 3 - u ** 2;
	return {
		x: h00 * p1.x + h10 * m1x + h01 * p2.x + h11 * m2x,
		y: h00 * p1.y + h10 * m1y + h01 * p2.y + h11 * m2y,
		used: 4,
	};
};

/** R5: interpolate when a bracket exists, otherwise bounded extrapolation, otherwise hold. */
export const hybrid: Estimator = (c, b) => {
	if (hasBracket(c)) return linear(c, b);
	const e = extrapolate(2, true)(c, b);
	const p = last(c);
	const dv = { x: e!.x - p.x, y: e!.y - p.y };
	const far = Math.hypot(dv.x, dv.y) * MM_PER_COUNT > b.horizonMm;
	const stale = c.tq - p.tMs > b.horizonMs;
	if (far || stale) return { x: p.x, y: p.y, used: 1 };
	return e;
};

// ─── R6: missing-slot compensation ─────────────────────────────────────────────────────────────

/**
 * Reconstructs the whole missing slots of a stall on the chord between the two real reports that
 * bracket it. This is the only variant that produces a value at a slot boundary *inside* a stall,
 * and the reason is worth stating plainly: it needs the closing bracket, so its latency is the
 * stall length, 8–119 ms on window C. It is a post-hoc fill, not an input path.
 */
export const stallChord: Estimator = (c, b) => {
	if (hasBracket(c)) return linear(c, b);
	return hold(c, b);
};

export const ALGORITHMS = {
	hold,
	linear,
	catmullRom,
	hermite,
	extrapLinear,
	extrapQuad,
	adaptive,
	hybrid,
	stallChord,
} as const;

export type AlgoName = keyof typeof ALGORITHMS;
