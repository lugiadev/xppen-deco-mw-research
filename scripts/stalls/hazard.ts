// origin: new
// Hazard and precursor tests: is a hole more likely after a run of good slots, after a short
// (early-delivered) interval, or after any other observable state the stream itself carries.
import type { Window } from "./core.ts";
import { median, quantile } from "./stats.ts";

export interface HazardRow {
	run: number;
	slots: number;
	holes: number;
	rate: number;
}

/**
 * Discrete-time hazard P(hole | n consecutive slots delivered). A memoryless process gives a flat
 * profile; a lock or AGC that degrades with time since a good sample gives a rising one; a
 * refractory recovery gives a falling one.
 */
export function hazardByRun(w: Window, maxRun = 20): HazardRow[] {
	const occ = new Int32Array(w.slots);
	for (const r of w.reps) occ[r.slot] = 1;
	const rows: HazardRow[] = [];
	const slots = new Array(maxRun + 1).fill(0);
	const holes = new Array(maxRun + 1).fill(0);
	let run = 0;
	for (let k = 0; k < w.slots; k++) {
		const b = Math.min(maxRun, run);
		slots[b]++;
		if (occ[k] === 0) {
			holes[b]++;
			run = 0;
		} else run++;
	}
	for (let i = 0; i <= maxRun; i++) rows.push({ run: i, slots: slots[i]!, holes: holes[i]!, rate: slots[i] ? holes[i]! / slots[i]! : Number.NaN });
	return rows;
}

/** Interval classes by delivered length; a short interval is a report that arrived early. */
export interface PrecursorRow {
	prevClass: string;
	intervals: number;
	nextIsHole: number;
	rate: number;
}

export function precursorByPrevInterval(w: Window): PrecursorRow[] {
	const cls = (dt: number): string => (dt <= 3.2 ? "short ≤3.2 ms" : dt <= 6.4 ? "normal 3.2–6.4 ms" : "hole");
	const agg = new Map<string, { n: number; h: number }>();
	for (let i = 2; i < w.reps.length; i++) {
		const dtPrev = (w.reps[i - 1]!.tUs - w.reps[i - 2]!.tUs) / 1000;
		const dtNext = (w.reps[i]!.tUs - w.reps[i - 1]!.tUs) / 1000;
		const k = cls(dtPrev);
		const e = agg.get(k) ?? { n: 0, h: 0 };
		e.n++;
		if (k !== "hole" && Math.round(dtNext / w.b) >= 2) e.h++;
		agg.set(k, e);
	}
	return [...agg.entries()]
		.filter(([k]) => k !== "hole")
		.map(([k, v]) => ({ prevClass: k, intervals: v.n, nextIsHole: v.h, rate: v.n ? v.h / v.n : Number.NaN }))
		.sort((a, b) => a.prevClass.localeCompare(b.prevClass));
}

/**
 * Sub-millisecond part of the completion timestamp. The pcap clock and the USB frame clock beat
 * against each other; a step in this series at a hole boundary would mean the device re-locked to a
 * different timebase when it came back.
 */
export function frameOffset(w: Window): { before: number[]; after: number[]; series: number[] } {
	const series = w.reps.map((r) => r.tUs % 1000);
	return {
		before: w.stalls.map((s) => series[s.before]!),
		after: w.stalls.map((s) => series[s.after]!),
		series,
	};
}

/** Binned summary of a per-report series by second, for drift shape without a list of numbers. */
export function perSecond(w: Window, f: (i: number) => number): { second: number; median: number; p10: number; p90: number; n: number }[] {
	const buckets = new Map<number, number[]>();
	for (let i = 0; i < w.reps.length; i++) {
		const s = Math.floor((w.reps[i]!.tMs - w.t0Ms) / 1000);
		const v = f(i);
		if (!Number.isFinite(v)) continue;
		(buckets.get(s) ?? buckets.set(s, []).get(s)!).push(v);
	}
	return [...buckets.entries()]
		.sort((a, b) => a[0] - b[0])
		.map(([second, v]) => ({ second, median: median(v), p10: quantile(v, 10), p90: quantile(v, 90), n: v.length }));
}
