// origin: new
// Controlled test trajectories with exact ground truth. This is the only part of the study where
// the true pen path is known at every instant, and it is a MODEL: every number it produces is
// labelled synthetic in the dossier. It exists to price latency against accuracy, which real
// captures cannot do because a capture only knows where the pen was when it reported.
import { MM_PER_COUNT, NOMINAL_PERIOD_MS, WIRE_COUNTS_PER_MM } from "./consts";
import type { Sample, Series } from "./series";
import type { Vec } from "./algos";

export interface Traj {
	id: string;
	label: string;
	durMs: number;
	x: (tMs: number) => number;
	y: (tMs: number) => number;
	/** characteristic speed for the label, mm/s */
	vRef: number;
}

const smooth = (u: number): number => u * u * (3 - 2 * u);

/** Constant speed along `headingDeg`, starting at (x0,y0) mm. */
export function line(v: number, headingDeg = 18, x0 = 20, y0 = 20): Traj {
	const th = (headingDeg * Math.PI) / 180;
	return {
		id: `line${Math.round(v)}`,
		label: `line ${Math.round(v)} mm/s`,
		durMs: 2000,
		vRef: v,
		x: (t) => x0 + ((v * Math.cos(th) * t) / 1000),
		y: (t) => y0 + ((v * Math.sin(th) * t) / 1000),
	};
}

/** Accelerate from rest at `a` mm/s^2, capped at `vmax`. */
export function accelerate(a: number, vmax = 900): Traj {
	return {
		id: `accel${Math.round(a)}`,
		label: `accel ${Math.round(a)} mm/s^2 to ${vmax}`,
		durMs: 1200,
		vRef: vmax / 2,
		x: (t) => {
			const tRamp = (vmax / a) * 1000;
			const s = t <= tRamp ? (0.5 * a * (t / 1000) ** 2) : 0.5 * a * (tRamp / 1000) ** 2 + vmax * ((t - tRamp) / 1000);
			return 15 + s;
		},
		y: (t) => 60 + ((vmax * 0.2 * t) / 2000),
	};
}

/** Constant-speed circle: constant |a| = v^2/r with a rotating direction. */
export function circle(v: number, r = 25): Traj {
	const w = v / r; // rad/s
	return {
		id: `circle${Math.round(v)}`,
		label: `circle r=${r} mm at ${Math.round(v)} mm/s`,
		durMs: 2500,
		vRef: v,
		x: (t) => 100 + r * Math.cos((w * t) / 1000),
		y: (t) => 60 + r * Math.sin((w * t) / 1000),
	};
}

/**
 * Hard back-and-forth: a triangle wave. The corners are smoothstep, which is the gentlest reversal
 * a hand produces; `sharpenReversal` below is the one that hurts.
 */
export function reversal(v: number, span = 40): Traj {
	const half = (span / v) * 1000; // ms to cross span at speed v
	return {
		id: `reversal${Math.round(v)}`,
		label: `reversal ${Math.round(v)} mm/s (smooth corner)`,
		durMs: Math.max(600, half * 4),
		vRef: v,
		x: (t) => {
			const cycle = Math.floor(t / half);
			const u = (t % half) / half;
			return 20 + span * (cycle % 2 === 0 ? smooth(u) : 1 - smooth(u));
		},
		y: () => 60,
	};
}

/**
 * Trapezoidal velocity with a corner of `cornerMs`, integrated numerically. This is the stress case
 * for a predictor: |a| = 2v / cornerMs, so 1000 mm/s across 4 ms is 500 000 mm/s², which is roughly
 * what a flick looks like. A smoothstep corner hides exactly the failure a predictor has to survive.
 */
/**
 * Trapezoidal velocity with a corner of `cornerMs`, integrated numerically over exactly one period
 * and closed at the seam. This is the stress case for a predictor: |a| = 2v / cornerMs, so 1000 mm/s
 * across a 4 ms corner is 500 000 mm/s², roughly what a flick looks like. A smoothstep corner hides
 * exactly the failure a predictor has to survive.
 */
/**
 * Trapezoidal velocity with a corner of `cornerMs`, shaped so the seam closes by construction: the
 * velocity is exactly antisymmetric about the period midpoint, so its integral over the period is
 * exactly zero and the position is periodic. This is the stress case for a predictor — |a| = 2v /
 * cornerMs, so 1000 mm/s across a 4 ms corner is 500 000 mm/s², roughly what a flick looks like. A
 * smoothstep corner hides the failure a predictor has to survive.
 */
export function sharpReversal(v: number, span = 40, cornerMs = 4): Traj {
	const half = (span / v) * 1000;
	const period = half * 2;
	const stepMs = 0.05;
	const n = Math.round(period / stepMs);
	const c = Math.max(1, Math.round(cornerMs / stepMs)); // samples spent crossing zero velocity
	// velocity as a function of the index distance from the seam, in [0, n/2]
	const vel = (d: number): number => (d < c / 2 ? (-v * (c / 2 - d)) / (c / 2) : d < n / 2 - c / 2 ? v : (v * (n / 2 - d)) / (c / 2));
	const pos = new Float64Array(n);
	pos[0] = 0;
	for (let k = 1; k < n; k++) {
		const d = k < n / 2 ? k : n - k; // mirror: antisymmetry makes the far half the negative
		const s = k < n / 2 ? 1 : -1;
		pos[k] = pos[k - 1]! + (s * vel(d) * stepMs) / 1000;
	}
	// close the seam exactly: remove any residual drift as a linear ramp
	const drift = pos[n - 1]! + (vel(1) * stepMs) / 1000;
	for (let k = 0; k < n; k++) pos[k] = pos[k]! - (drift * k) / n;
	const minP = Math.min(...pos);
	const maxP = Math.max(...pos);
	const scale = span / (maxP - minP);
	const at = (t: number): number => {
		const idx = (((t % period) + period) % period) / stepMs;
		const lo = Math.floor(idx) % n;
		const hi = (lo + 1) % n;
		const frac = idx - Math.floor(idx);
		return 30 + (pos[lo]! * (1 - frac) + pos[hi]! * frac - minP) * scale;
	};
	return {
		id: `sharp${Math.round(v)}`,
		label: `reversal ${Math.round(v)} mm/s (${cornerMs} ms corner)`,
		durMs: period * 4,
		vRef: v,
		x: at,
		y: () => 60,
	};
}

/** Constant-speed circle: constant |a| = v^2/r with a rotating direction. */
export function circle(v: number, r = 25): Traj {
	const w = v / r; // rad/s
	return {
		id: `circle${Math.round(v)}`,
		label: `circle r=${r} mm at ${Math.round(v)} mm/s`,
		durMs: 2500,
		vRef: v,
		x: (t) => 100 + r * Math.cos((w * t) / 1000),
		y: (t) => 60 + r * Math.sin((w * t) / 1000),
	};
}

/**
 * Hard back-and-forth: a triangle wave. The corners are smoothstep, which is the gentlest reversal
 * a hand produces; `sharpenReversal` below is the one that hurts.
 */
export function reversal(v: number, span = 40): Traj {
	const half = (span / v) * 1000; // ms to cross span at speed v
	return {
		id: `reversal${Math.round(v)}`,
		label: `reversal ${Math.round(v)} mm/s (smooth corner)`,
		durMs: Math.max(600, half * 4),
		vRef: v,
		x: (t) => {
			const cycle = Math.floor(t / half);
			const u = (t % half) / half;
			return 20 + span * (cycle % 2 === 0 ? smooth(u) : 1 - smooth(u));
		},
		y: () => 60,
	};
}

/**
 * Trapezoidal velocity with a corner of `cornerMs`, integrated numerically. This is the stress case
 * for a predictor: |a| = 2v / cornerMs, so 1000 mm/s across 4 ms is 500 000 mm/s², which is roughly
 * what a flick looks like. A smoothstep corner hides exactly the failure a predictor has to survive.
 */
/**
 * Trapezoidal velocity with a corner of `cornerMs`, integrated numerically over exactly one period
 * and closed at the seam. This is the stress case for a predictor: |a| = 2v / cornerMs, so 1000 mm/s
 * across a 4 ms corner is 500 000 mm/s², roughly what a flick looks like. A smoothstep corner hides
 * exactly the failure a predictor has to survive.
 */
export function sharpReversal(v: number, span = 40, cornerMs = 4): Traj {
	const half = (span / v) * 1000;
	const period = half * 2;
	const stepMs = 0.05;
	const n = Math.round(period / stepMs);
	const w = Math.max(1, Math.round(cornerMs / stepMs));
	// square wave: +v over the first half of the period, -v over the second
	const raw = new Float64Array(n);
	for (let k = 0; k < n; k++) raw[k] = k < n / 2 ? v : -v;
	// centred box filter: a trapezoid whose corners straddle t = 0 and t = period/2
	const sm = new Float64Array(n);
	const h = Math.floor(w / 2);
	for (let k = 0; k < n; k++) {
		let acc = 0;
		for (let j = -h; j <= h; j++) acc += raw[(((k + j) % n) + n) % n]!;
		sm[k] = acc / (2 * h + 1);
	}
	// integrate, closing the loop: the filter is symmetric so the mean velocity is zero
	const pos = new Float64Array(n);
	const cum = new Float64Array(n + 1);
	for (let k = 0; k < n; k++) cum[k + 1] = cum[k]! + (sm[k]! * stepMs) / 1000;
	const total = cum[n]!;
	for (let k = 0; k < n; k++) pos[k] = cum[k]! - (total * k) / n;
	const minP = Math.min(...pos);
	const maxP = Math.max(...pos);
	const scale = span / (maxP - minP);
	const at = (t: number): number => {
		const idx = (((t % period) + period) % period) / stepMs;
		const lo = Math.floor(idx) % n;
		const hi = (lo + 1) % n;
		const frac = idx - Math.floor(idx);
		return 30 + (pos[lo]! * (1 - frac) + pos[hi]! * frac - minP) * scale;
	};
	return {
		id: `sharp${Math.round(v)}`,
		label: `reversal ${Math.round(v)} mm/s (${cornerMs} ms corner)`,
		durMs: period * 4,
		vRef: v,
		x: at,
		y: () => 60,
	};
}

/** Constant-speed circle: constant |a| = v^2/r with a rotating direction. */
export function circle(v: number, r = 25): Traj {
	const w = v / r; // rad/s
	return {
		id: `circle${Math.round(v)}`,
		label: `circle r=${r} mm at ${Math.round(v)} mm/s`,
		durMs: 2500,
		vRef: v,
		x: (t) => 100 + r * Math.cos((w * t) / 1000),
		y: (t) => 60 + r * Math.sin((w * t) / 1000),
	};
}

/**
 * Hard back-and-forth: a triangle wave. The corners are smoothstep, which is the gentlest reversal
 * a hand produces; `sharpenReversal` below is the one that hurts.
 */
export function reversal(v: number, span = 40): Traj {
	const half = (span / v) * 1000; // ms to cross span at speed v
	return {
		id: `reversal${Math.round(v)}`,
		label: `reversal ${Math.round(v)} mm/s (smooth corner)`,
		durMs: Math.max(600, half * 4),
		vRef: v,
		x: (t) => {
			const cycle = Math.floor(t / half);
			const u = (t % half) / half;
			return 20 + span * (cycle % 2 === 0 ? smooth(u) : 1 - smooth(u));
		},
		y: () => 60,
	};
}

/**
 * Trapezoidal velocity with a corner of `cornerMs`, integrated numerically. This is the stress case
 * for a predictor: |a| = 2v / cornerMs, so 1000 mm/s across 4 ms is 500 000 mm/s², which is roughly
 * what a flick looks like. A smoothstep corner hides exactly the failure a predictor has to survive.
 */
export function sharpReversal(v: number, span = 40, cornerMs = 4): Traj {
	const half = (span / v) * 1000;
	const period = half * 2;
	const stepMs = 0.05;
	const n = Math.round(period / stepMs);
	const w = Math.max(1, Math.round(cornerMs / stepMs));
	// raw velocity: a square wave with period `period`
	const raw = new Float64Array(n);
	for (let k = 0; k < n; k++) raw[k] = k * stepMs < half ? v : -v;
	// box filter over cornerMs -> trapezoid with |a| = 2v / cornerMs, wrapping at the seam
	const sm = new Float64Array(n);
	for (let k = 0; k < n; k++) {
		let acc = 0;
		for (let j = 0; j < w; j++) acc += raw[(k - j + n) % n]!;
		sm[k] = acc / w;
	}
	// integrate, then remove the residual drift so the seam is continuous
	const pos = new Float64Array(n);
	let p = 0;
	for (let k = 0; k < n; k++) {
		pos[k] = p;
		p += (sm[k]! * stepMs) / 1000;
	}
	const drift = p;
	for (let k = 0; k < n; k++) pos[k] = pos[k]! - (drift * k) / n;
	const minP = Math.min(...pos);
	const maxP = Math.max(...pos);
	const scale = span / (maxP - minP);
	const at = (t: number): number => {
		const idx = (((t % period) + period) % period) / stepMs;
		const lo = Math.floor(idx) % n;
		const hi = (lo + 1) % n;
		const frac = idx - Math.floor(idx);
		return 30 + ((pos[lo]! * (1 - frac) + pos[hi]! * frac) - minP) * scale;
	};
	return {
		id: `sharp${Math.round(v)}`,
		label: `reversal ${Math.round(v)} mm/s (${cornerMs} ms corner)`,
		durMs: period * 4,
		vRef: v,
		x: at,
		y: () => 60,
	};
}

export function circle(v: number, r = 25): Traj {
	const w = v / r; // rad/s
	return {
		id: `circle${Math.round(v)}`,
		label: `circle r=${r} mm at ${Math.round(v)} mm/s`,
		durMs: 2500,
		vRef: v,
		x: (t) => 100 + r * Math.cos((w * t) / 1000),
		y: (t) => 60 + r * Math.sin((w * t) / 1000),
	};
}

/**
 * Hard back-and-forth: a triangle wave. The corners are smoothstep, which is the gentlest reversal
 * a hand produces; `sharpenReversal` below is the one that hurts.
 */
export function reversal(v: number, span = 40): Traj {
	const half = (span / v) * 1000; // ms to cross span at speed v
	return {
		id: `reversal${Math.round(v)}`,
		label: `reversal ${Math.round(v)} mm/s (smooth corner)`,
		durMs: Math.max(600, half * 4),
		vRef: v,
		x: (t) => {
			const cycle = Math.floor(t / half);
			const u = (t % half) / half;
			return 20 + span * (cycle % 2 === 0 ? smooth(u) : 1 - smooth(u));
		},
		y: () => 60,
	};
}

/**
 * Trapezoidal velocity with a corner of `cornerMs`, integrated numerically. This is the stress case
 * for a predictor: |a| = 2v / cornerMs, so 1000 mm/s across 4 ms is 500 000 mm/s², which is roughly
 * what a flick looks like. A smoothstep corner hides exactly the failure a predictor has to survive.
 */
export function sharpReversal(v: number, span = 40, cornerMs = 4): Traj {
	const half = (span / v) * 1000;
	const period = half * 2;
	const stepMs = 0.05;
	const n = Math.ceil((period * 2) / stepMs) + 1;
	const vel = new Float64Array(n);
	const pos = new Float64Array(n);
	for (let k = 0; k < n; k++) {
		const t = k * stepMs;
		const phase = (t % period) / period;
		vel[k] = phase < 0.5 ? v : -v;
	}
	// box-filter the velocity over cornerMs: a trapezoid with |a| = 2v / cornerMs
	const w = Math.max(1, Math.round(cornerMs / stepMs));
	const sm = new Float64Array(n);
	let acc = 0;
	for (let k = 0; k < n; k++) {
		acc += vel[k]!;
		if (k >= w) acc -= vel[k - w]!;
		sm[k] = acc / Math.min(k + 1, w);
	}
	let p = 0;
	for (let k = 0; k < n; k++) {
		pos[k] = p;
		p += (sm[k]! * stepMs) / 1000;
	}
	// centre the sweep so it stays on the tablet
	const minP = Math.min(...pos);
	const maxP = Math.max(...pos);
	const scale = span / (maxP - minP);
	const at = (t: number): number => {
		const idx = ((t % (period * 2)) + period * 2) % (period * 2) / stepMs;
		const lo = Math.floor(idx);
		const hi = Math.min(n - 1, lo + 1);
		const u = idx - lo;
		const val = pos[lo]! * (1 - u) + pos[hi]! * u;
		return 30 + (val - minP) * scale;
	};
	return {
		id: `sharp${Math.round(v)}`,
		label: `reversal ${Math.round(v)} mm/s (${cornerMs} ms corner)`,
		durMs: period * 2,
		vRef: v,
		x: at,
		y: () => 60,
	};
}

/** Step-and-hold: the shape window D shows. */
export function stepHold(stepMm = 18, dwellMs = 120, rampMs = 10): Traj {
	return {
		id: "stepHold",
		label: `step ${stepMm} mm / ${dwellMs} ms`,
		durMs: 1800,
		vRef: (stepMm / rampMs) * 1000,
		x: (t) => {
			const n = Math.floor(t / dwellMs);
			const u = (t - n * dwellMs) / dwellMs;
			const r = Math.min(1, u / (rampMs / dwellMs));
			return 20 + stepMm * (n + smooth(r));
		},
		y: (t) => 55 + 12 * Math.sin(t / 300),
	};
}

export const TRAJECTORIES: Traj[] = [
	{ id: "still", label: "stationary", durMs: 2000, vRef: 0, x: () => 100, y: () => 60 },
	line(60),
	line(200),
	line(400),
	line(750),
	line(1100),
	accelerate(4000),
	accelerate(12000),
	circle(150),
	circle(320),
	circle(600),
	reversal(300),
	reversal(650),
	sharpReversal(400),
	sharpReversal(700),
	sharpReversal(1000),
	stepHold(),
];

export interface SynthOpts {
	/** timestamps of the sample instants, ms. Pass real window intervals to inherit real timing. */
	times: number[];
	/** extra uniform sensor noise, in wire counts, peak. Quantisation to integer counts is always on. */
	noiseCounts?: number;
	seed?: number;
}

export function mulberry32(seed: number): () => number {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

export interface SynthSeries {
	series: Series;
	/** exact ground truth, mm */
	truth: (tMs: number) => Vec;
	traj: Traj;
}

export function synthSeries(traj: Traj, opts: SynthOpts): SynthSeries {
	const rnd = mulberry32(opts.seed ?? 0x5eed);
	const noise = opts.noiseCounts ?? 0;
	const samples: Sample[] = opts.times.map((t, seq) => {
		const nx = noise ? (rnd() * 2 - 1) * noise : 0;
		const ny = noise ? (rnd() * 2 - 1) * noise : 0;
		return {
			tMs: t,
			x: Math.round(traj.x(t) * WIRE_COUNTS_PER_MM + nx),
			y: Math.round(traj.y(t) * WIRE_COUNTS_PER_MM + ny),
			pressure: 0,
			seq,
		};
	});
	const periodMs = samples.length > 1 ? NOMINAL_PERIOD_MS : NOMINAL_PERIOD_MS;
	return {
		series: {
			name: "B",
			samples,
			periodMs,
			slots: samples.map((p) => Math.round(p.tMs / periodMs)),
		},
		// the trajectory functions are already in millimetres; no scale crosses here
		truth: (tMs: number): Vec => ({ x: traj.x(tMs), y: traj.y(tMs) }),
		traj,
	};
}

/** Regular sample times at a nominal cadence, dithered like the device does (±1 slot of spread). */
export function idealTimes(durMs: number, rateHz = 1000 / NOMINAL_PERIOD_MS, seed = 7): number[] {
	const rnd = mulberry32(seed);
	const T = 1000 / rateHz;
	const out: number[] = [];
	for (let k = 0; k * T <= durMs; k++) out.push(k * T + (rnd() - 0.5) * 0.9);
	return out;
}
