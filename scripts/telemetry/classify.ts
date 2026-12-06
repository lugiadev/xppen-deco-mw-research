// origin: new — the host-side decoder and its verdicts.
//
// Every scheme is scored on the same question: given two consecutive reports the host received,
// which of the three loss classes happened in between?
//
//   PANEL   the panel emitted nothing for at least one slot
//   BRIDGE  the panel emitted, and the bytes died inside the MCU
//   HOST    the firmware built a report and the host never saw it
//
// A scheme that cannot decide a class returns `null` for it, and is scored on coverage and on
// accuracy among the intervals it did decide. Coverage is not a courtesy: a scheme that guesses
// would score better on accuracy and is worse in every way.

import { type Scheme, delta, MODULUS } from "./codec";
import type { Built } from "./sim";

export type Verdict = boolean | null;

export interface Prediction {
	panel: Verdict;
	bridge: Verdict;
	host: Verdict;
	ambiguous: boolean;
}

export interface Head {
	scheme: Scheme;
	seq?: number;
	waste?: number;
	flush?: number;
	tsUs?: number;
}

export function headOf(scheme: Scheme, r: Built): Head {
	switch (scheme) {
		case "seq8":
			return { scheme, seq: r.seq & 0xff };
		case "waste8":
			return { scheme, waste: r.waste & 0xff };
		case "flush8":
			return { scheme, flush: r.flush & 0xff };
		case "ts16":
			return { scheme, tsUs: r.tsUs & 0xffff };
		case "pair88":
			return { scheme, seq: r.seq & 0xff, waste: r.waste & 0xff };
		case "pair79":
			return { scheme, seq: r.seq & 0x7f, waste: r.waste & 0x1ff };
	}
}

export interface Truth {
	panel: boolean;
	bridge: boolean;
	host: boolean;
}

export function truthBetween(prev: Built, next: Built): Truth {
	const a = prev.truth;
	const b = next.truth;
	return {
		panel: b.panelSkipped - a.panelSkipped > 0,
		bridge: b.bytesDiscarded - a.bytesDiscarded > 0 || b.bytesLostOnWire - a.bytesLostOnWire > 0,
		host: b.reportsNotDelivered - a.reportsNotDelivered > 0,
	};
}

/**
 * Decode one interval.
 *
 * The sequence counter is the only witness that the firmware built a report at all. The waste
 * counter is the only witness that bytes arrived and were thrown away. Neither substitutes for
 * the other, and a scheme carrying one of them can only ever return `null` for the other's class.
 */
export function predict(prev: Head, next: Head, nominalGapUs: number, hostGapUs: number): Prediction {
	const m = MODULUS[next.scheme] ?? { seq: 0, waste: 0 };
	const dSeq = prev.seq !== undefined && next.seq !== undefined ? delta(prev.seq, next.seq, m.seq) : null;
	const dWaste = prev.waste !== undefined && next.waste !== undefined ? delta(prev.waste, next.waste, m.waste) : null;
	const dFlush = prev.flush !== undefined && next.flush !== undefined ? delta(prev.flush, next.flush, 256) : null;
	const dTs = prev.tsUs !== undefined && next.tsUs !== undefined ? delta(prev.tsUs, next.tsUs, 65536) : null;

	const built = dSeq ?? (dTs !== null ? 1 : null);
	const host: Verdict = built === null ? null : built > 1;
	const bridge: Verdict = dWaste !== null ? dWaste > 0 : dFlush !== null ? dFlush > 0 : null;

	let panel: Verdict = null;
	const longGap = hostGapUs > nominalGapUs * 1.5;
	if (longGap) {
		if (bridge === false) panel = true;
		else if (bridge === true) panel = false;
	} else if (bridge === false && built !== null) {
		panel = false;
	}

	const ambiguous = (m.seq > 0 && dSeq === null) || (m.waste > 0 && dWaste === null);
	return { panel, bridge, host, ambiguous };
}

export interface Score {
	scheme: Scheme;
	intervals: number;
	/** Fraction of intervals where all three classes were decided. */
	coverage: number;
	/** Of all intervals, the fraction where every decided class was right. */
	accuracy: number;
	decided: number;
	correct: number;
	tp: { panel: number; bridge: number; host: number };
	fn: { panel: number; bridge: number; host: number };
	fp: { panel: number; bridge: number; host: number };
	occurrences: { panel: number; bridge: number; host: number };
}

const CLASSES = ["panel", "bridge", "host"] as const;

export function score(scheme: Scheme, reports: Built[]): Score {
	const delivered = reports.filter((r) => r.delivered);
	const heads = delivered.map((r) => headOf(scheme, r));
	const s: Score = {
		scheme,
		intervals: Math.max(0, delivered.length - 1),
		coverage: 0,
		accuracy: 0,
		decided: 0,
		correct: 0,
		tp: { panel: 0, bridge: 0, host: 0 },
		fn: { panel: 0, bridge: 0, host: 0 },
		fp: { panel: 0, bridge: 0, host: 0 },
		occurrences: { panel: 0, bridge: 0, host: 0 },
	};
	for (let i = 1; i < delivered.length; i++) {
		const prev = delivered[i - 1]!;
		const next = delivered[i]!;
		const gap = next.arrivalUs - prev.arrivalUs;
		const pred = predict(heads[i - 1]!, heads[i]!, next.nominalGapUs, gap);
		const truth = truthBetween(prev, next);
		let allDecided = true;
		let allRight = true;
		for (const k of CLASSES) {
			if (truth[k]) s.occurrences[k]++;
			const p = pred[k];
			if (p === null) {
				allDecided = false;
				continue;
			}
			s.decided++;
			if (p === truth[k]) {
				s.correct++;
				if (p) s.tp[k]++;
				else if (truth[k]) s.fn[k]++;
			} else {
				allRight = false;
				if (p) s.fp[k]++;
				else s.fn[k]++;
			}
		}
		if (allDecided) s.coverage++;
		if (allRight && allDecided) s.accuracy++;
	}
	s.coverage /= Math.max(1, s.intervals);
	s.accuracy /= Math.max(1, s.intervals);
	return s;
}
