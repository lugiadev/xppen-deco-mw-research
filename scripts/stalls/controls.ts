// origin: new
// Controls for the two readings that could otherwise be explained away: the post-hole hazard bump
// (is it just motion autocorrelation?) and the low-frequency spectral peaks (are they the pen, not
// the panel?). Read-only.
import type { Window } from "./core.ts";
import { occupancySeries, periodGrid } from "./periodic.ts";
import { median, powerAt, quantile } from "./stats.ts";

/** Instantaneous pen speed per report, mm/s, refusing any leg that spans a hole. */
export function speedSeries(w: Window): number[] {
	const out = new Array<number>(w.reps.length).fill(Number.NaN);
	for (let i = 1; i < w.reps.length - 1; i++) {
		const a = w.reps[i - 1]!, b = w.reps[i + 1]!;
		const dt = (b.tMs - a.tMs) / 1000;
		if (dt <= 0 || dt > 0.03) continue;
		out[i] = Math.hypot(b.x - a.x, b.y - a.y) / 200 / dt;
	}
	return out;
}

/** Last known speed carried onto the slot grid. */
export function speedBySlot(w: Window): Float64Array {
	const sp = speedSeries(w);
	const out = new Float64Array(w.slots).fill(Number.NaN);
	for (let i = 0; i < w.reps.length; i++) {
		const v = sp[i]!;
		if (Number.isFinite(v)) out[w.reps[i]!.slot] = v;
	}
	let carry = Number.NaN;
	for (let k = 0; k < out.length; k++) {
		if (Number.isFinite(out[k]!)) carry = out[k]!;
		else out[k] = carry;
	}
	return out;
}

export interface StratRow {
	speedBand: string;
	n: number;
	rateRun1: number;
	nRun1: number;
	rateRun3: number;
	nRun3: number;
}

/**
 * Hazard after a hole, split by the pen's speed at that moment. If the bump survives inside every
 * speed band it is a device state; if it lives only in the fast band it is the pen still moving.
 */
export function hazardStratified(w: Window): StratRow[] {
	const occ = occupancySeries(w);
	const spd = speedBySlot(w);
	const bands: number[] = [];
	const all = Array.from(spd).filter(Number.isFinite).sort((a, b) => a - b);
	bands.push(quantile(all, 33), quantile(all, 66));
	const bandOf = (v: number) => (v <= bands[0]! ? 0 : v <= bands[1]! ? 1 : 2);
	const names = ["slow third", "middle third", "fast third"];
	const acc = names.map(() => ({ n: 0, r1: 0, n1: 0, r3: 0, n3: 0 }));
	let run = 0;
	for (let k = 0; k < occ.length; k++) {
		const b = bandOf(spd[k]!);
		const a = acc[b]!;
		if (run === 1) {
			a.n1++;
			if (occ[k] === 0) a.r1++;
		}
		if (run >= 3) {
			a.n3++;
			if (occ[k] === 0) a.r3++;
		}
		a.n++;
		if (occ[k] === 0) run = 0;
		else run++;
	}
	return names.map((nm, i) => ({
		speedBand: nm,
		n: acc[i]!.n,
		rateRun1: acc[i]!.n1 ? acc[i]!.r1 / acc[i]!.n1 : Number.NaN,
		nRun1: acc[i]!.n1,
		rateRun3: acc[i]!.n3 ? acc[i]!.r3 / acc[i]!.n3 : Number.NaN,
		nRun3: acc[i]!.n3,
	}));
}

/** Slot-grid speed envelope: mean pen speed per slot, on the same clock as the occupancy series. */
export function speedEnvelope(w: Window): Float64Array {
	const spd = speedBySlot(w);
	const out = new Float64Array(w.slots).fill(Number.NaN);
	let acc = 0, n = 0;
	for (let k = 0; k < w.slots; k++) {
		const v = spd[k]!;
		if (Number.isFinite(v)) { acc += v; n++; }
		if (n && (k % 8 === 7 || k === w.slots - 1)) { out[k] = acc / n; acc = 0; n = 0; }
	}
	// forward-fill the 8-slot blocks
	const first = out.find((v) => Number.isFinite(v));
	let carry = first ?? 0;
	for (let k = 0; k < out.length; k++) {
		if (Number.isFinite(out[k]!)) carry = out[k]!;
		else out[k] = carry;
	}
	return out;
}

/**
 * Coherence between the hole pattern and the pen's own speed envelope. A hole spectrum that tracks
 * the motion spectrum is motion; a hole spectrum with peaks the motion does not have is not.
 */
export function spectrumCoherence(w: Window, grid: number[]): { periodMs: number; holePower: number; speedPower: number }[] {
	const occ = occupancySeries(w);
	const spd = speedEnvelope(w);
	return grid.map((g) => ({ periodMs: g * w.b, holePower: powerAt(occ, g), speedPower: powerAt(spd, g) }));
}

/** Rank correlation, used to compare two spectra without assuming linearity. */
export function rankCorr(a: number[], b: number[]): number {
	const rk = (v: number[]) => {
		const idx = v.map((x, i) => ({ x, i })).sort((p, q) => p.x - q.x);
		const r = new Array<number>(v.length);
		let i = 0;
		while (i < idx.length) {
			let j = i;
			while (j + 1 < idx.length && idx[j + 1]!.x === idx[i]!.x) j++;
			for (let k = i; k <= j; k++) r[idx[k]!.i] = (i + j) / 2 + 1;
			i = j + 1;
		}
		return r;
	};
	const ra = rk(a), rb = rk(b);
	const ma = ra.reduce((s, v) => s + v, 0) / ra.length;
	const mb = rb.reduce((s, v) => s + v, 0) / rb.length;
	let sab = 0, sa = 0, sb = 0;
	for (let i = 0; i < ra.length; i++) {
		sab += (ra[i]! - ma) * (rb[i]! - mb);
		sa += (ra[i]! - ma) ** 2;
		sb += (rb[i]! - mb) ** 2;
	}
	return sa > 0 && sb > 0 ? sab / Math.sqrt(sa * sb) : Number.NaN;
}

/** Per-second loss against per-second median speed. */
export function rateVsSpeedBySecond(w: Window): { second: number; missing: number; slots: number; medianSpeed: number; p90Speed: number }[] {
	const sp = speedSeries(w);
	const out: { second: number; missing: number; slots: number; medianSpeed: number; p90Speed: number }[] = [];
	const N = Math.ceil((w.reps[w.reps.length - 1]!.tMs - w.t0Ms) / 1000);
	for (let s = 0; s < N; s++) {
		let slots = 0, missing = 0;
		const lo = Math.ceil((s * 1000) / w.b), hi = Math.ceil(((s + 1) * 1000) / w.b);
		for (let k = lo; k < hi && k < w.slots; k++) {
			slots++;
			if (w.occupancy[k] === 0) missing++;
		}
		const v: number[] = [];
		for (let i = 0; i < w.reps.length; i++) {
			const sec = Math.floor((w.reps[i]!.tMs - w.t0Ms) / 1000);
			if (sec !== s) continue;
			if (Number.isFinite(sp[i]!)) v.push(sp[i]!);
		}
		out.push({ second: s, missing, slots, medianSpeed: median(v), p90Speed: quantile(v, 90) });
	}
	return out;
}

export const gridOf = (w: Window, n = 48) => periodGrid(2, 400, n);
