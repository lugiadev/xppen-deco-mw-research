// origin: new
// Periodicity, phase-alignment and serial-dependence tests for the EP 0x83 stall train.
// Everything works on the reconstructed slot grid (one nominal period per slot), so a test cannot
// be confused by the 1 ms completion grid.
import type { Stall, Window } from "./core.ts";
import { chi2P, mean, median, powerAt, quantile, rayleigh, sd } from "./stats.ts";

/** Binary slot occupancy: 1 if a report landed in that slot, 0 if the slot is empty. */
export function occupancySeries(w: Window): Float64Array {
	const x = new Float64Array(w.slots);
	for (const r of w.reps) x[r.slot] = 1;
	return x;
}

export interface SpectrumPeak {
	periodMs: number;
	periodSlots: number;
	power: number;
	nullP: number;
}

/** Log-spaced period grid in slots, from minSlots to maxSlots. */
export function periodGrid(minSlots: number, maxSlots: number, n: number): number[] {
	const out: number[] = [];
	const lo = Math.log(minSlots), hi = Math.log(maxSlots);
	for (let i = 0; i < n; i++) out.push(Math.exp(lo + ((hi - lo) * i) / (n - 1)));
	return out;
}

/**
 * Spectrum of the occupancy series with a shuffled-gap null. The null keeps the exact multiset of
 * hole lengths and total loss but destroys their timing, so a peak that survives is timing
 * structure and not the trivial sparseness of the series.
 */
export function spectrumVsShuffle(w: Window, grid: number[], draws = 200, seed = 20261206): SpectrumPeak[] {
	const obs = occupancySeries(w);
	const b = w.b;
	const lens = w.stalls.map((s) => s.missing);
	const nSlots = w.slots;
	let rng = seed >>> 0;
	const rand = () => {
		rng = (rng * 1664525 + 1013904223) >>> 0;
		return rng / 4294967296;
	};
	// null power per grid point, storing only the count of draws at or above the observed value
	const exceed = new Array<number>(grid.length).fill(0);
	const nullPowers = Array.from({ length: grid.length }, () => new Float64Array(draws));
	const work = new Float64Array(nSlots);
	const hole = new Uint8Array(nSlots);
	for (let d = 0; d < draws; d++) {
		work.fill(1);
		hole.fill(0);
		// punch the same hole multiset at random non-overlapping positions: same total loss, same
		// run-length distribution, no timing structure.
		for (const L of lens) {
			if (L <= 0) continue;
			for (let attempt = 0; attempt < 64; attempt++) {
				const pos = Math.floor(rand() * (nSlots - L));
				let free = true;
				for (let q = pos; q < pos + L; q++) if (hole[q]) { free = false; break; }
				if (!free) continue;
				hole.fill(1, pos, pos + L);
				work.fill(0, pos, pos + L);
				break;
			}
		}
		for (let g = 0; g < grid.length; g++) nullPowers[g]![d] = powerAt(work, grid[g]!);
	}
	const nullMax = new Float64Array(draws);
	for (let d = 0; d < draws; d++) {
		let mx = 0;
		for (let g = 0; g < grid.length; g++) mx = Math.max(mx, nullPowers[g]![d]!);
		nullMax[d] = mx;
	}
	const peaks: SpectrumPeak[] = [];
	for (let g = 0; g < grid.length; g++) {
		const p = powerAt(obs, grid[g]!);
		const col = nullPowers[g]!;
		let c = 0;
		for (let d = 0; d < draws; d++) if (col[d]! >= p) c++;
		exceed[g] = c;
		peaks.push({ periodSlots: grid[g]!, periodMs: grid[g]! * b, power: p, nullP: (c + 1) / (draws + 1) });
	}
	// correction for having looked at the whole grid: compare the observed maximum with the
	// distribution of each shuffle's own maximum.
	const obsMax = peaks.reduce((a, b) => Math.max(a, b.power), 0);
	lastNullMaxP = (Array.from(nullMax).filter((v) => v >= obsMax).length + 1) / (draws + 1);
	return peaks;
}

/** Set by the most recent spectrumVsShuffle call: p-value of the highest peak on the grid. */
export let lastNullMaxP = Number.NaN;

/** Phase of a slot-grid time point relative to a candidate period, in turns [0,1). */
export function phasesAt(onsetMs: number[], periodMs: number): number[] {
	return onsetMs.map((t) => (((t % periodMs) + periodMs) % periodMs) / periodMs);
}

export interface InterStall {
	intervals: number[];
	/** interval in slots as well as ms: a count-based gate shows here, not on a clock */
	intervalsSlots: number[];
	cv: number;
	minMs: number;
	p50Ms: number;
	meanMs: number;
	maxMs: number;
	/** lag-1 autocorrelation of the interval series */
	ac1: number;
	/** fraction of intervals below one mean interval (Hurst-style burstiness marker) */
	shortFrac: number;
}

export function interStall(w: Window): InterStall {
	const st = [...w.stalls].sort((a, b) => a.onsetMs - b.onsetMs);
	const iv = st.slice(1).map((s, i) => s.onsetMs - st[i]!.onsetMs);
	const ivs = st.slice(1).map((s, i) => s.onsetSlot - st[i]!.onsetSlot);
	const m = mean(iv), s = sd(iv);
	let ac1 = Number.NaN;
	if (iv.length > 3) {
		const x = iv.slice(0, -1), y = iv.slice(1);
		const mx = mean(x), my = mean(y);
		let sab = 0, sa = 0, sb = 0;
		for (let i = 0; i < x.length; i++) {
			sab += (x[i]! - mx) * (y[i]! - my);
			sa += (x[i]! - mx) ** 2;
			sb += (y[i]! - my) ** 2;
		}
		ac1 = sa > 0 && sb > 0 ? sab / Math.sqrt(sa * sb) : Number.NaN;
	}
	return {
		intervals: iv,
		intervalsSlots: ivs,
		cv: m > 0 ? s / m : Number.NaN,
		minMs: iv.length ? Math.min(...iv) : Number.NaN,
		p50Ms: median(iv),
		meanMs: m,
		maxMs: iv.length ? Math.max(...iv) : Number.NaN,
		ac1,
		shortFrac: iv.length ? iv.filter((v) => v < m).length / iv.length : Number.NaN,
	};
}

/**
 * Serial dependence of the arrival process: for a Poisson process P(next slot empty | this slot
 * empty) equals the base rate. Anything above it is burstiness (holes clump), anything below is
 * regularisation (a refractory period).
 */
export function conditionalEmpty(w: Window): { base: number; givenEmpty: number; givenOne: number; n: number } {
	const occ = occupancySeries(w);
	let empty = 0;
	let eToE = 0;
	let oToE = 0;
	for (let k = 1; k < occ.length; k++) {
		if (occ[k]! === 0) {
			empty++;
			if (occ[k - 1]! === 0) eToE++;
			else oToE++;
		}
	}
	const base = empty / occ.length;
	return {
		base,
		givenEmpty: empty > 0 ? eToE / Math.max(1, empty) : Number.NaN,
		givenOne: occ.length - empty > 0 ? oToE / (occ.length - empty) : Number.NaN,
		n: occ.length,
	};
}

/** Chi-square of stall onsets over slot ordinal mod N. A count-based gate shows as a spike. */
export function modTest(w: Window, N: number): { N: number; chi2: number; p: number; worst: number } {
	const c = new Array<number>(N).fill(0);
	for (const s of w.stalls) c[s.onsetSlot % N]!++;
	const n = w.stalls.length;
	if (n < 20) return { N, chi2: Number.NaN, p: Number.NaN, worst: Number.NaN };
	const exp = n / N;
	let chi2 = 0;
	for (const v of c) chi2 += (v - exp) ** 2 / exp;
	return { N, chi2, p: chi2P(chi2, N - 1), worst: Math.max(...c) / exp };
}

/** Number of slots a given ms period spans, in the window's own fitted clock. */
export const slotsFor = (w: Window, periodMs: number): number => periodMs / w.b;

/** Inter-stall intervals expressed in fitted-clock slots, rounded, as a histogram of the top values. */
export function slotIntervalHistogram(iv: InterStall, maxBucket = 40): Map<number, number> {
	const h = new Map<number, number>();
	for (const v of iv.intervalsSlots) {
		const k = Math.min(maxBucket, Math.round(v));
		h.set(k, (h.get(k) ?? 0) + 1);
	}
	return h;
}

/** Residual of each stall's closing report against a perfect slot grid: t_after - (t_before + k*b). */
export function gridResidual(w: Window): number[] {
	return w.stalls.map((s: Stall) => {
		const a = w.reps[s.before]!;
		const c = w.reps[s.after]!;
		return c.tMs - (a.tMs + s.k * w.b);
	});
}

/** Split-half stall counts, to see whether loss is stationary over the capture. */
export function halves(w: Window): { first: number; second: number; firstSlots: number; secondSlots: number } {
	const midMs = w.t0Ms + (w.slots * w.b) / 2;
	let first = 0;
	for (const s of w.stalls) if (s.onsetMs < midMs) first++;
	return { first, second: w.stalls.length - first, firstSlots: Math.floor(w.slots / 2), secondSlots: Math.ceil(w.slots / 2) };
}

/** Stall onsets per quarter, for a coarse drift check. */
export function quarters(w: Window): number[] {
	const out = [0, 0, 0, 0];
	const span = w.slots * w.b;
	for (const s of w.stalls) {
		const q = Math.min(3, Math.floor(((s.onsetMs - w.t0Ms) / span) * 4));
		out[q]!++;
	}
	return out;
}

/** Summary line for a phase test. */
export function phaseReport(onsetMs: number[], periodMs: number): { periodMs: number; R: number; p: number; n: number } {
	const ph = phasesAt(onsetMs, periodMs);
	const r = rayleigh(ph.map((u) => u * 2 * Math.PI));
	return { periodMs, R: r.R, p: r.p, n: r.n };
}

/** Quantile digest for an interval series. */
export function digest(a: number[]): string {
	if (!a.length) return "—";
	return `${quantile(a, 0).toFixed(1)}/${quantile(a, 25).toFixed(1)}/${median(a).toFixed(1)}/${quantile(a, 75).toFixed(1)}/${quantile(a, 100).toFixed(1)}`;
}

/**
 * Run structure of consecutive hole events. A device that switched to a slower period would sit in
 * that period for a run of samples; a device that skips slots produces isolated holes. Sorting each
 * gap into a run of adjacent gaps (next gap opening the very next slot) measures which one this is.
 */
export function runLengths(w: Window): { runs: number[]; isolated: number; maxRun: number; byK: Map<number, number> } {
	const st = [...w.stalls].sort((a, b) => a.onsetSlot - b.onsetSlot);
	const runs: number[] = [];
	const byK = new Map<number, number>();
	let cur = 0;
	for (let i = 0; i < st.length; i++) {
		const s = st[i]!;
		byK.set(s.k, (byK.get(s.k) ?? 0) + 1);
		const next = st[i + 1];
		cur++;
		// adjacent: the next hole opens on the very slot after this hole's closing report, i.e. one
		// delivered report separates them. A device that had switched to a longer period would chain
		// these; a device that skips slots leaves single holes.
		if (!next || next.onsetSlot !== s.onsetSlot + s.k) {
			runs.push(cur);
			cur = 0;
		}
	}
	return { runs, isolated: runs.filter((r) => r === 1).length, maxRun: runs.length ? Math.max(...runs) : 0, byK };
}

/** Cumulative drift of the slot grid against absolute time: a slow clock shows as a slope. */
export function driftFit(w: Window): { slope: number; intercept: number; residualMax: number } {
	const xs: number[] = [];
	const ys: number[] = [];
	for (const r of w.reps) {
		xs.push(r.slot);
		ys.push(r.tMs - w.t0Ms);
	}
	const n = xs.length;
	const mx = xs.reduce((a, b) => a + b, 0) / n;
	const my = ys.reduce((a, b) => a + b, 0) / n;
	let sxy = 0, sxx = 0;
	for (let i = 0; i < n; i++) {
		sxy += (xs[i]! - mx) * (ys[i]! - my);
		sxx += (xs[i]! - mx) ** 2;
	}
	const slope = sxy / sxx;
	let rm = 0;
	for (let i = 0; i < n; i++) rm = Math.max(rm, Math.abs(ys[i]! - (my + slope * (xs[i]! - mx))));
	return { slope, intercept: my - slope * mx, residualMax: rm };
}
