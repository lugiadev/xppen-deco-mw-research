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

/**
 * An episode is a maximal run of adjacent intervals in which something went wrong. This is the
 * unit an operator actually reads: "between 4.2 s and 4.3 s the stream stalled — why?".
 *
 * Episode-level scoring is not a convenience. A lost byte delays one parse by a whole frame
 * period, so the *first* interval of that event is byte-for-byte identical to a panel skip; the
 * counters separate the two only once the following intervals are included.
 */
export interface Episode {
	from: number;
	to: number;
	received: number;
	dSeq: number;
	dWaste: number;
	slots: number;
	truth: Truth;
	predicted: { panel: Verdict; bridge: Verdict; host: Verdict };
}

export function episodes(scheme: Scheme, reports: Built[]): Episode[] {
	const delivered = reports.filter((r) => r.delivered);
	if (delivered.length < 2) return [];
	const m = MODULUS[scheme] ?? { seq: 0, waste: 0 };
	const out: Episode[] = [];
	let open: Episode | null = null;
	for (let i = 1; i < delivered.length; i++) {
		const prev = delivered[i - 1]!;
		const next = delivered[i]!;
		const truth = truthBetween(prev, next);
		const any = truth.panel || truth.bridge || truth.host;
		if (!any) {
			if (open) out.push(open);
			open = null;
			continue;
		}
		if (!open) {
			open = {
				from: prev.arrivalUs,
				to: next.arrivalUs,
				received: 1,
				dSeq: 0,
				dWaste: 0,
				slots: 0,
				truth: { panel: false, bridge: false, host: false },
				predicted: { panel: null, bridge: null, host: null },
			};
			open.dSeq = ((next.seq - prev.seq) % (m.seq || 1) + (m.seq || 1)) % (m.seq || 1);
			open.dWaste = ((next.waste - prev.waste) % (m.waste || 1) + (m.waste || 1)) % (m.waste || 1);
		} else {
			open.dSeq = (open.dSeq + (next.seq - prev.seq)) % (m.seq || 1);
			open.dWaste = (open.dWaste + (next.waste - prev.waste)) % (m.waste || 1);
		}
		open.to = next.arrivalUs;
		open.received++;
		open.truth.panel ||= truth.panel;
		open.truth.bridge ||= truth.bridge;
		open.truth.host ||= truth.host;
	}
	if (open) out.push(open);

	for (const e of out) {
		const nominal = delivered[0]!.nominalGapUs;
		e.slots = Math.max(1, Math.round((e.to - e.from) / nominal));
		const canSeq = m.seq > 0;
		const canWaste = m.waste > 0;
		// Reports built minus reports received: anything above that was built and never delivered.
		e.predicted.host = canSeq ? e.dSeq > e.received : null;
		e.predicted.bridge = canWaste ? e.dWaste > 0 : null;
		if (canWaste && canSeq) {
			const silent = e.dWaste === 0 && e.dSeq <= e.slots;
			e.predicted.panel = e.slots > 1 && silent;
		} else if (canWaste) {
			e.predicted.panel = e.dWaste === 0 && e.slots > 1;
		}
	}
	return out;
}

export interface EpisodeScore {
	scheme: Scheme;
	episodes: number;
	exact: number;
	byKind: Record<string, { n: number; caught: number; wrong: number }>;
}

export function scoreEpisodes(scheme: Scheme, reports: Built[]): EpisodeScore {
	const eps = episodes(scheme, reports);
	const s: EpisodeScore = { scheme, episodes: eps.length, exact: 0, byKind: {} };
	for (const e of eps) {
		const kind = `${e.truth.panel ? "P" : ""}${e.truth.bridge ? "B" : ""}${e.truth.host ? "H" : ""}` || "none";
		const bucket = (s.byKind[kind] ??= { n: 0, caught: 0, wrong: 0 });
		bucket.n++;
		const ok =
			(e.predicted.panel === null || e.predicted.panel === e.truth.panel) &&
			(e.predicted.bridge === null || e.predicted.bridge === e.truth.bridge) &&
			(e.predicted.host === null || e.predicted.host === e.truth.host);
		if (ok) {
			bucket.caught++;
			s.exact++;
		} else {
			bucket.wrong++;
		}
	}
	return s;
}
