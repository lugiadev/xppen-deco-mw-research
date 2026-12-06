// origin: new
// Summaries of an emitted stream. One place so the real tables and the synthetic tables describe a
// stream with the same arithmetic — a difference between them must be a difference in the stream,
// never a difference in the reporter.
import { dist, type Dist } from "./metrics";
import type { OutReport } from "./causal";

const span = (r: OutReport[]): number => (r.length > 1 ? r.at(-1)!.arriveMs - r[0]!.arriveMs : 0);

export const ratePerSec = (r: OutReport[]): number => {
	const s = span(r);
	return s > 0 ? ((r.length - 1) / s) * 1000 : 0;
};

/** Reports per second whose position differs from the one before. The honest "distinct" rate. */
export const distinctRate = (r: OutReport[]): number => {
	const s = span(r);
	if (s <= 0) return 0;
	let n = 0;
	for (let i = 0; i < r.length; i++) {
		const p = r[i - 1];
		if (!p || p.x !== r[i]!.x || p.y !== r[i]!.y) n++;
	}
	return (n / s) * 1000;
};

/** Inter-report interval of what the host receives. */
export const inter = (r: OutReport[]): Dist => dist(r.slice(1).map((e, i) => e.arriveMs - r[i]!.arriveMs));

/** `arrival − the instant the value describes`. A hold's is its staleness. */
export const lag = (r: OutReport[]): Dist => dist(r.map((e) => e.lagMs));

/** `arrival − newest real report`. A property of the input; it must not move between modes. */
export const fresh = (r: OutReport[]): Dist => dist(r.map((e) => e.freshnessMs));

export const branchMix = (r: OutReport[]): string => {
	const m: Record<string, number> = { hold: 0, linear: 0, extrap: 0 };
	for (const e of r) m[e.branch] = (m[e.branch] ?? 0) + 1;
	const n = r.length || 1;
	const pc = (x: number): string => `${((x / n) * 100).toFixed(0)} %`;
	return `${pc(m.hold!)} / ${pc(m.linear!)} / ${pc(m.extrap!)}`;
};

/** Interval between consecutive reports that carried a different position. */
export const newInter = (r: OutReport[]): Dist => {
	const t: number[] = [];
	let last = r[0]?.arriveMs ?? 0;
	for (let i = 1; i < r.length; i++) {
		const e = r[i]!;
		const p = r[i - 1]!;
		if (p.x === e.x && p.y === e.y) continue;
		t.push(e.arriveMs - last);
		last = e.arriveMs;
	}
	return dist(t);
};
