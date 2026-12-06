// origin: new
// Frame-level emission model. The firmware can stage at most one record per USB frame
// (EP 0x83, bInterval 1, one record per poll — P4 §5), so "emit 1000 Hz" is not a free choice:
// it is the entire drain budget. This simulates a keep-last emitter on the 1 ms frame grid and
// reports what the host actually receives.
//
// The latency column is `emission frame - the instant the value describes`. For a hold that is the
// age of the newest real report (0 .. one period). For a predictor it is zero by construction,
// because a predictor claims to describe *now*. That asymmetry is the whole study, and it is why
// error and latency have to be read as a pair rather than scored separately.
import { USB_FRAME_MS } from "./consts";
import { ALGORITHMS, DEFAULT_BOUNDS, type AlgoName, type Bounds } from "./algos";
import type { Series } from "./series";

export interface Emitted {
	/** wall-clock frame time the report left the device, ms */
	tMs: number;
	/** the instant the value is an estimate of, ms */
	tNominal: number;
	/** age of the newest real report the value was built from, ms */
	infoAgeMs: number;
	x: number;
	y: number;
}

export interface Dist {
	n: number;
	mean: number;
	p50: number;
	p95: number;
	p99: number;
	max: number;
}

export interface EmitterResult {
	algo: AlgoName;
	cadenceHz: number;
	emitted: Emitted[];
	/** emission frame minus the instant the value describes */
	latencyMs: Dist;
	/** age of the newest real report behind each emitted value */
	infoAgeMs: Dist;
	/** inter-report interval of what the host receives */
	intervalMs: Dist;
	emittedPerSec: number;
	/** emitted reports whose position differs from the previous one */
	distinctPositionsPerSec: number;
	/** grid instants that never got a frame */
	droppedFraction: number;
}

export function dist(values: number[]): Dist {
	const s = [...values].sort((a, b) => a - b);
	const q = (f: number) => (s.length ? s[Math.min(s.length - 1, Math.max(0, Math.ceil(f * s.length) - 1))]! : 0);
	return {
		n: s.length,
		mean: s.length ? s.reduce((a, b) => a + b, 0) / s.length : 0,
		p50: q(0.5),
		p95: q(0.95),
		p99: q(0.99),
		max: s.at(-1) ?? 0,
	};
}

const BRACKETED: ReadonlySet<AlgoName> = new Set<AlgoName>(["linear", "catmullRom", "hermite", "hybrid"]);

/**
 * stallChord reads the closing report of the gap it fills, so its fill is retrodictive by
 * construction: the values only become computable when the stall ends. On the wire it can only
 * behave as a hold. Its accuracy is measured in the probe tables; its emission is a hold's.
 */
const EMISSIVE: Record<AlgoName, AlgoName> = {
	hold: "hold",
	linear: "linear",
	catmullRom: "catmullRom",
	hermite: "hermite",
	extrapLinear: "extrapLinear",
	extrapQuad: "extrapQuad",
	adaptive: "adaptive",
	hybrid: "hybrid",
	stallChord: "hold",
};

/**
 * Keep-last emission. Each USB frame the emitter releases the newest value it can compute and
 * drops anything older that never got a frame. That is the only discipline that does not grow a
 * backlog: at a 1000 Hz target, production is one grid value per millisecond and the drain is one
 * per millisecond, so a FIFO queue's depth never decays and its latency grows without bound.
 */
export function emit(s: Series, algoName: AlgoName, cadenceHz: number, bounds: Bounds = DEFAULT_BOUNDS): EmitterResult {
	const algo = EMISSIVE[algoName];
	const T = 1000 / cadenceHz;
	const times = s.samples.map((p) => p.tMs);
	const end = times.at(-1)!;
	const bracketed = BRACKETED.has(algo);
	const grid: number[] = [];
	for (let g = 0; g <= end + 1e-9; g += T) grid.push(Math.round(g * 1e6) / 1e6);

	const emitted: Emitted[] = [];
	let dropped = 0;
	let next = 0;
	let bracketPtr = 0; // first arrival index with t > g; monotone as g grows
	for (let f = 0; f <= end; f += USB_FRAME_MS) {
		let newest = -1;
		for (let k = next; k < grid.length && grid[k]! <= f + 1e-9; k++) {
			const g = grid[k]!;
			while (bracketPtr < times.length && times[bracketPtr]! <= g) bracketPtr++;
			const closesAt = bracketPtr < times.length ? times[bracketPtr]! : Infinity;
			if (bracketed && closesAt > f + 1e-9) break; // the closing report has not landed yet
			newest = k;
		}
		if (newest < 0) continue;
		dropped += newest - next;
		const g = grid[newest]!;
		next = newest + 1;

		// newest real report at or before the query instant
		let lo = 0;
		let hi = times.length - 1;
		let arr = -1;
		while (lo <= hi) {
			const mid = (lo + hi) >> 1;
			if (times[mid]! <= g) {
				arr = mid;
				lo = mid + 1;
			} else hi = mid - 1;
		}
		if (arr < 0) continue;
		const est = ALGORITHMS[algo]({ s: s.samples, i: arr, tq: g }, bounds);
		if (!est) continue;
		// holds describe a past instant; predictors claim to describe now
		const tNominal = algo === "hold" ? times[arr]! : g;
		emitted.push({ tMs: f, tNominal, infoAgeMs: f - times[arr]!, x: est.x, y: est.y });
	}
	const spanned = emitted.length > 1 ? emitted.at(-1)!.tMs - emitted[0]!.tMs : 0;
	let distinct = 0;
	for (let k = 0; k < emitted.length; k++) {
		const prev = emitted[k - 1];
		if (!prev || prev.x !== emitted[k]!.x || prev.y !== emitted[k]!.y) distinct++;
	}
	return {
		algo: algoName,
		cadenceHz,
		emitted,
		latencyMs: dist(emitted.map((e) => e.tMs - e.tNominal)),
		infoAgeMs: dist(emitted.map((e) => e.infoAgeMs)),
		intervalMs: dist(emitted.slice(1).map((e, k) => e.tMs - emitted[k]!.tMs)),
		emittedPerSec: spanned > 0 ? ((emitted.length - 1) / spanned) * 1000 : 0,
		distinctPositionsPerSec: spanned > 0 ? (distinct / spanned) * 1000 : 0,
		droppedFraction: next ? dropped / next : 0,
	};
}

/** The emission the host is displaying at wall time w. */
export function displayedAt(emitted: Emitted[], w: number): Emitted | null {
	let lo = 0;
	let hi = emitted.length - 1;
	let best: Emitted | null = null;
	while (lo <= hi) {
		const mid = (lo + hi) >> 1;
		if (emitted[mid]!.tMs <= w) {
			best = emitted[mid]!;
			lo = mid + 1;
		} else hi = mid - 1;
	}
	return best;
}
