// origin: new
// A causal, streaming resampler. Reports arrive on the device's own 4.716 ms slot clock; this
// object is asked for one value per USB frame and must answer with what it has *now*, never with
// what it will have later. Four modes, one frame model, one information budget.
//
// The frame model: EP 0x83 polls once per millisecond (bInterval = 1), a report accepted at frame
// `f` completes at `f + wireDelayMs`, and a value can only be built from reports whose arrival
// time is <= `f`. Every mode pays the same wire delay, so it cancels between modes but not against
// zero — it is printed in every latency column rather than hidden.
//
// The information budget: the input carries one independent sample per 4.716 ms. Nothing below
// raises that. `freshnessMs` is the age of the newest real report behind a value, it is identical
// for every mode at the same frame, and printing it next to every other number is what keeps this
// instrument honest.
import { MM_PER_COUNT, NOMINAL_PERIOD_MS, USB_FRAME_MS } from "./consts";
import type { Sample } from "./series";

export type Mode = "hold" | "bracket" | "extrap" | "hybrid";
/** Which branch actually produced a value. Distinct from `Mode`: hybrid runs all three. */
export type Branch = "hold" | "linear" | "extrap";
export type Provenance = "REAL" | "SYNTHETIC";

export interface Bounds {
	/** longest forward extrapolation allowed, ms */
	horizonMs: number;
	/** longest predicted distance allowed, mm. This is the only overshoot suppression there is. */
	horizonMm: number;
	/** the last inter-report interval must be <= this many nominal periods, else hold */
	gapFactor: number;
	/** predicted |v| above this is clamped, mm/s */
	speedCapMmS: number;
	/** below this |v| the estimate is a hold; quantisation noise is not motion, mm/s */
	speedFloorMmS: number;
	/** 1 = velocity only, 2 = velocity plus a clamped acceleration term */
	order: 1 | 2;
	/** second order is dropped above this |a|, mm/s^2 */
	accelCapMmS2: number;
}

/**
 * Chosen by the sweep in `bumps.ts` §4, not by taste. 4 mm is the knee: it is the largest bound
 * that keeps worst-case reversal overshoot below the p95 lag a hold commits at speed, and every
 * millimetre past it buys under 0.01 mm of accuracy.
 */
export const BOUNDS: Bounds = {
	horizonMs: NOMINAL_PERIOD_MS,
	horizonMm: 4,
	gapFactor: 1.6,
	speedCapMmS: 3000,
	speedFloorMmS: 8,
	order: 1,
	accelCapMmS2: 30_000,
};

export interface OutReport {
	/** USB frame the report left on, ms since the first arrival */
	frameMs: number;
	/** instant the host has it, ms */
	arriveMs: number;
	/** instant the value claims to describe, ms */
	tClaimMs: number;
	/** timestamp of the newest real report behind the value, ms */
	tNewestMs: number;
	/** timestamp of the report the value was built from, ms */
	tSourceMs: number;
	/** arriveMs - tNewestMs. Identical across modes. This is the freshness age. */
	freshnessMs: number;
	/** arriveMs - tClaimMs. What the value costs in wall clock. A hold's is its staleness. */
	lagMs: number;
	/** wire counts, 5080 LPI space */
	x: number;
	y: number;
	mode: Mode;
	branch: Branch;
	provenance: Provenance;
}

export interface RunOpts {
	mode: Mode;
	rateHz: number;
	provenance: Provenance;
	/** serve the grid instant this many ms behind the frame. 0 is the live case. */
	holdBackMs?: number;
	periodMs?: number;
	bounds?: Bounds;
	wireDelayMs?: number;
}

const idxAt = (t: number[], q: number): number => {
	let lo = 0;
	let hi = t.length - 1;
	let best = -1;
	while (lo <= hi) {
		const mid = (lo + hi) >> 1;
		if (t[mid]! <= q) {
			best = mid;
			lo = mid + 1;
		} else hi = mid - 1;
	}
	return best;
};

interface Velocity {
	/** mm/s */
	vx: number;
	vy: number;
	/** the interval it was measured over, ms */
	dt: number;
}

const velocity = (p: Sample[], i: number): Velocity | null => {
	if (i < 1) return null;
	const dt = p[i]!.tMs - p[i - 1]!.tMs;
	if (dt <= 0) return null;
	return {
		vx: ((p[i]!.x - p[i - 1]!.x) * MM_PER_COUNT * 1000) / dt,
		vy: ((p[i]!.y - p[i - 1]!.y) * MM_PER_COUNT * 1000) / dt,
		dt,
	};
};

/**
 * Bounded causal extrapolation from the newest report at or before `tq`.
 *
 * Three gates, and no fourth. There is no direction gate: the turn cosine measured on a real
 * reversal reads 1.000 at the last sample before the turning point and only flips to -1.000 one
 * slot later, so a gate keyed on it fires strictly after the overshoot it was supposed to prevent.
 * Suppression is instead a hard distance bound, which is the only thing that can act on a sample
 * that has not arrived: it converts unbounded overshoot into `<= horizonMm` overshoot by
 * construction, without needing to know the pen turned.
 */
export function boundedExtrap(p: Sample[], i: number, tq: number, b: Bounds): { x: number; y: number; branch: Branch } {
	const last = p[i]!;
	const hold = { x: last.x, y: last.y, branch: "hold" as const };
	if (i < 1) return hold;
	const v = velocity(p, i);
	if (!v) return hold;
	// 1. a velocity measured across a stall is not a velocity, it is the average of a pause and a
	//    jerk. Never extrapolate off one.
	if (v.dt > b.gapFactor * NOMINAL_PERIOD_MS) return hold;
	const speed = Math.hypot(v.vx, v.vy);
	if (speed < b.speedFloorMmS) return hold;

	let tau = tq - last.tMs;
	if (tau <= 0) return hold;
	// 2. never reach past the next report's slot: beyond one period the pen may have stopped.
	if (tau > b.horizonMs) tau = b.horizonMs;

	const capped = Math.min(speed, b.speedCapMmS);
	// 3. the distance bound. This is the overshoot suppression; see the header of Bounds.
	const reachMm = (capped * tau) / 1000;
	if (reachMm > b.horizonMm) tau = (b.horizonMm / capped) * 1000;

	const ux = (v.vx / speed) * capped * (tau / 1000);
	const uy = (v.vy / speed) * capped * (tau / 1000);
	let dx = ux / MM_PER_COUNT;
	let dy = uy / MM_PER_COUNT;

	if (b.order === 2 && i >= 2) {
		const prev = velocity(p, i - 1);
		if (prev && prev.dt <= b.gapFactor * NOMINAL_PERIOD_MS && v.dt > 0) {
			let ax = (v.vx - prev.vx) / (v.dt / 1000);
			let ay = (v.vy - prev.vy) / (v.dt / 1000);
			const am = Math.hypot(ax, ay);
			if (am > b.accelCapMmS2) {
				ax = (ax * b.accelCapMmS2) / am;
				ay = (ay * b.accelCapMmS2) / am;
			}
			dx += (0.5 * ax * (tau / 1000) ** 2) / MM_PER_COUNT;
			dy += (0.5 * ay * (tau / 1000) ** 2) / MM_PER_COUNT;
		}
	}
	// the acceleration term can push past the bound the velocity term respected; clamp again
	const reach = Math.hypot(dx, dy) * MM_PER_COUNT;
	if (reach > b.horizonMm) {
		dx = (dx * b.horizonMm) / reach;
		dy = (dy * b.horizonMm) / reach;
	}
	return { x: last.x + dx, y: last.y + dy, branch: "extrap" };
}

/**
 * Run one sample train through the resampler at one cadence.
 *
 * Keep-last discipline: at each frame the newest due grid instant is served and any older due
 * instants are dropped. A FIFO would grow without bound — at a 1000 Hz target production and
 * drain are both one per millisecond, so the queue depth never decays.
 */
export function runResampler(samples: Sample[], opts: RunOpts): OutReport[] {
	const b = opts.bounds ?? BOUNDS;
	const delay = opts.wireDelayMs ?? 1;
	const back = opts.holdBackMs ?? 0;
	const T = 1000 / opts.rateHz;
	if (!samples.length) return [];
	const times = samples.map((s) => s.tMs);
	const t0 = times[0]!;
	const end = times.at(-1)!;
	const out: OutReport[] = [];
	let served = Math.floor((t0 - 1e-9) / T); // last grid index served
	for (let f = Math.ceil(t0); f <= Math.ceil(end); f += USB_FRAME_MS) {
		const cursor = idxAt(times, f);
		if (cursor < 0) continue;
		const gi = Math.floor((f - back) / T);
		if (gi <= served) continue;
		// every grid instant between `served` and `gi` is superseded, not queued
		served = gi;
		const g = gi * T;
		const upToG = idxAt(times, g);
		const newest = samples[cursor]!;
		let x = newest.x;
		let y = newest.y;
		let branch: Branch = "hold";
		let tClaim = newest.tMs;
		let tSource = newest.tMs;

		if (opts.mode === "bracket" || opts.mode === "hybrid") {
			// a bracket exists only if the closing report has already landed
			if (upToG >= 0 && cursor > upToG) {
				const a = samples[upToG]!;
				const c = samples[upToG + 1]!;
				const span = c.tMs - a.tMs;
				const u = span > 0 ? Math.min(1, Math.max(0, (g - a.tMs) / span)) : 0;
				x = a.x + (c.x - a.x) * u;
				y = a.y + (c.y - a.y) * u;
				branch = "linear";
				tClaim = g;
				tSource = a.tMs;
			}
		}
		if ((opts.mode === "extrap" || opts.mode === "hybrid") && branch === "hold") {
			if (upToG >= 0) {
				const e = boundedExtrap(samples, upToG, g, b);
				if (e.branch === "extrap") {
					x = e.x;
					y = e.y;
					branch = "extrap";
					tClaim = g;
					tSource = samples[upToG]!.tMs;
				}
			}
		}
		const arriveMs = f + delay;
		out.push({
			frameMs: f,
			arriveMs,
			tClaimMs: tClaim,
			tNewestMs: newest.tMs,
			tSourceMs: tSource,
			freshnessMs: arriveMs - newest.tMs,
			lagMs: arriveMs - tClaim,
			x,
			y,
			mode: opts.mode,
			branch,
			provenance: opts.provenance,
		});
	}
	return out;
}

/** Linear interpolation across the bracket that contains `tq`, or a hold when there is none. */
export function linearAt(p: Sample[], i: number, tq: number): { x: number; y: number; branch: Branch } {
	const a = p[i];
	const c = p[i + 1];
	if (!a || !c || c.tMs <= a.tMs) return { x: a?.x ?? 0, y: a?.y ?? 0, branch: "hold" };
	const u = Math.min(1, Math.max(0, (tq - a.tMs) / (c.tMs - a.tMs)));
	return { x: a.x + (c.x - a.x) * u, y: a.y + (c.y - a.y) * u, branch: "linear" };
}

/** The report the host is displaying at wall instant `w`, or null before the first one. */
export function displayedAt(emitted: OutReport[], w: number): OutReport | null {
	let lo = 0;
	let hi = emitted.length - 1;
	let best: OutReport | null = null;
	while (lo <= hi) {
		const mid = (lo + hi) >> 1;
		if (emitted[mid]!.arriveMs <= w) {
			best = emitted[mid]!;
			lo = mid + 1;
		} else hi = mid - 1;
	}
	return best;
}
