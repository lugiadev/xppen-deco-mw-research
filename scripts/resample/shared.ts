// origin: new
// The parts of the resampler benchmark both feedstocks share: the mode list, the cadences, and the
// one probe scorer. Kept out of `bench.ts` so the synthetic half can import it without a cycle.
import { MM_PER_COUNT } from "./consts";
import { BOUNDS, boundedExtrap, linearAt, type Mode } from "./causal";
import type { Probe } from "./metrics";
import { dist, type Dist } from "./metrics";

export const CAD = [250, 500, 1000] as const;
export const MODES: Mode[] = ["hold", "bracket", "extrap", "hybrid"];

/**
 * A mode plus the hold-back it is served with.
 *
 * `bracket @0` is the brief's "linear when bracketed, hold when not" with no deliberate delay, and
 * on a frame-locked emitter it degenerates to a hold: the instant it is asked to describe and the
 * instant it is allowed to send are the same millisecond, so the closing report can never have
 * arrived. The `@1ms` and `@P` rows are the same mode bought with latency, which is the only way
 * a bracket becomes available at all.
 */
export const VARIANTS: { id: string; mode: Mode; back: number }[] = [
	{ id: "hold", mode: "hold", back: 0 },
	{ id: "bracket @0", mode: "bracket", back: 0 },
	{ id: "bracket @1ms", mode: "bracket", back: 1 },
	{ id: "bracket @P", mode: "bracket", back: 4.716 },
	{ id: "extrap", mode: "extrap", back: 0 },
	{ id: "hybrid @0", mode: "hybrid", back: 0 },
	{ id: "hybrid @1ms", mode: "hybrid", back: 1 },
];

/** The same kernels the stream runs, asked at a withheld instant. */
export function scoreProbes(set: Probe[], mode: Mode): Dist {
	const e: number[] = [];
	for (const q of set) {
		if (q.ctxIdx < 0) continue;
		let v: { x: number; y: number };
		if (mode === "hold") v = { x: q.train[q.ctxIdx]!.x, y: q.train[q.ctxIdx]!.y };
		else if (mode === "bracket") v = linearAt(q.train, q.ctxIdx, q.tq);
		else if (mode === "extrap") v = boundedExtrap(q.train, q.ctxIdx, q.tq, BOUNDS);
		else {
			const l = linearAt(q.train, q.ctxIdx, q.tq);
			v = l.branch === "linear" ? l : boundedExtrap(q.train, q.ctxIdx, q.tq, BOUNDS);
		}
		e.push(Math.hypot(v.x - q.target.x, v.y - q.target.y) * MM_PER_COUNT);
	}
	return dist(e);
}
