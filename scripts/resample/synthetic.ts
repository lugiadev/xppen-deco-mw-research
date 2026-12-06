// origin: new
// Controlled test trajectories with exact ground truth. This is the only part of the study where
// the true pen path is known at every instant, and it is a MODEL: every number it produces is
// labelled synthetic in the dossier. It exists to price latency against accuracy, which real
// captures cannot do, because a capture only knows where the pen was when it reported.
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
		x: (t) => x0 + (v * Math.cos(th) * t) / 1000,
		y: (t) => y0 + (v * Math.sin(th) * t) / 1000,
	};
}

/** Accelerate from rest at `a` mm/s², capped at `vmax`. */
export function accelerate(a: number, vmax = 900): Traj {
	const tRamp = (vmax / a) * 1000;
	return {
		id: `accel${Math.round(a)}`,
		label: `accel ${Math.round(a)} mm/s2 to ${vmax}`,
		durMs: 1200,
		vRef: vmax / 2,
		x: (t) => {
			const s =
				t <= tRamp ? 0.5 * a * (t / 1000) ** 2 : 0.5 * a * (tRamp / 1000) ** 2 + vmax * ((t - tRamp) / 1000);
			return 15 + s;
		},
		y: (t) => 60 + (vmax * 0.2 * t) / 2000,
	};
}

/** Constant-speed circle: constant |a| = v²/r with a rotating direction. */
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

/** A back-and-forth sweep with smoothstep corners: the gentlest reversal a hand produces. */
export function reversal(v: number, span = 40): Traj {
	const half = (span / v) * 1000;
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
 * One reversal, exactly. The pen travels at -v, decelerates linearly to zero and back up to +v over
 * `cornerMs`, then continues. Closed form, so there is no table, no seam and no periodic assumption.
 * |a| = 2v / cornerMs: at 1000 mm/s across a 4 ms corner that is 500 000 mm/s², roughly what a flick
 * looks like. The turning point is exact and printed on the label.
 */
export function oneReversal(v: number, cornerMs = 4, x0 = 60): Traj {
	const t1 = 600;
	const accel = (2 * v) / (cornerMs / 1000);
	return {
		id: `one${Math.round(v)}`,
		label: `reversal ${Math.round(v)} mm/s (${cornerMs} ms corner, ${Math.round(accel / 1000)}k mm/s2)`,
		durMs: 1200,
		vRef: v,
		x: (t) => {
			if (t < t1) return x0 - (v * (t - t1)) / 1000;
			if (t < t1 + cornerMs) {
				const tau = t - t1;
				return x0 + (-v * tau + (v * tau * tau) / cornerMs) / 1000;
			}
			return x0 + (v * (t - t1 - cornerMs)) / 1000;
		},
		y: () => 60,
	};
}

/** Exact turning point of `oneReversal`, mm. */
export const oneReversalStar = (v: number, cornerMs = 4, x0 = 60): number => x0 - (v * cornerMs) / 4000;

/** The turning instant of `oneReversal`, ms. */
export const oneReversalTurnMs = (cornerMs = 4): number => 600 + cornerMs / 2;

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
	oneReversal(400),
	oneReversal(700),
	oneReversal(1000),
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
	return {
		series: {
			name: "B",
			samples,
			periodMs: NOMINAL_PERIOD_MS,
			slots: samples.map((p) => Math.round(p.tMs / NOMINAL_PERIOD_MS)),
		},
		// the trajectory functions are already in millimetres; no scale crosses here
		truth: (tMs: number): Vec => ({ x: traj.x(tMs), y: traj.y(tMs) }),
		traj,
	};
}

/** Regular sample times at a nominal cadence, dithered the way the device's slot clock is. */
export function idealTimes(durMs: number, rateHz = 1000 / NOMINAL_PERIOD_MS, seed = 7): number[] {
	const rnd = mulberry32(seed);
	const T = 1000 / rateHz;
	const out: number[] = [];
	for (let k = 0; k * T <= durMs; k++) out.push(k * T + (rnd() - 0.5) * 0.9);
	return out;
}

void MM_PER_COUNT;
