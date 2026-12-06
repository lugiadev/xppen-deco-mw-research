// origin: new — the rate, hazard and hole-shape experiments.
//
// The distinction this file exists to keep straight:
//
//   data loss     frames whose content never reached the host      (`lost` in the rig)
//   slot loss     frames in which the host received no report      (what a gap counter sees)
//
// The stock parser converts one lost character into one *empty slot* and one *bogus report*: the
// damaged frame's slot is filled by a report built from a shifted payload, and the following frame
// is swallowed whole. A gap counter therefore under-counts the damage by roughly a factor of two,
// and any comparison against a measured gap rate has to be made on the slot metric, not the data
// metric. `XPD-RES-2026-12-06-p20-stall-gating` measures slots.

import { serialise } from "./geometry.ts";
import type { Frame } from "./geometry.ts";
import { drive, hazard, holeTable, observable, type Run } from "./harness.ts";
import { Rng, charLossBursty, charLossTracked } from "./inject.ts";
import { StockParser } from "./stock.ts";
import { VARIANTS, make } from "./variants.ts";
import { refill, truthKeys, type Fill } from "./experiments.ts";

export type Factory = { name: string; make: () => import("./contract.ts").Parser };

export function factories(only?: readonly string[]): Factory[] {
	const all: Factory[] = VARIANTS.map((s) => ({ name: s.name, make: () => make(s) }));
	return only ? all.filter((f) => only.includes(f.name)) : all;
}

export interface Sample {
	name: string;
	pChar: number;
	dropped: number;
	dataLostPct: number;
	slotMissingPct: number;
	phantom: number;
	/** p20's convention: a hole of `k` slots has `k − 1` empty spans, so run length + 1 */
	holes: Map<number, number>;
	hazardTable: { n: number; slots: number; empty: number; p: number }[];
}

function slotOccupancy(run: Run): boolean[] {
	const out = new Array<boolean>(run.emitsByFrame.length).fill(false);
	for (let i = 0; i < run.emitsByFrame.length; i++) out[i] = run.emitsByFrame[i]! > 0;
	return out;
}

/** One damaged stream, every parser. `seed` fixes the damage so the comparison is paired. */
export function sample(
	frames: readonly Frame[],
	fill: Fill,
	pChar: number,
	seed: number,
	only?: readonly string[],
): Sample[] {
	const w = refill(frames, fill);
	const bytes = serialise(w);
	const truth = truthKeys(w);
	const { out, orig, dropped } = charLossTracked(bytes, pChar, new Rng(seed));
	const rows: Sample[] = [];
	for (const f of factories(only)) {
		const run = drive(f.make(), out, truth, { origIndex: orig });
		const occ = slotOccupancy(run);
		const obs = observable(run);
		// p20 measures the interval across a hole in slot units: an empty run of length r is k = r+1.
		const holes = new Map<number, number>();
		for (const [r, n] of obs.holes) holes.set(r + 1, (holes.get(r + 1) ?? 0) + n);
		rows.push({
			name: f.name,
			pChar,
			dropped,
			dataLostPct: (run.lost / truth.length) * 100,
			slotMissingPct: (obs.slotsMissing / truth.length) * 100,
			phantom: run.phantom,
			holes,
			hazardTable: hazard(occ),
		});
	}
	return rows;
}

/** Average of repeated fresh-seed trials. */
export function sampleMean(
	frames: readonly Frame[],
	fill: Fill,
	pChar: number,
	seeds: number,
	only?: readonly string[],
): Sample[] {
	const acc = new Map<string, Sample>();
	for (let s = 0; s < seeds; s++) {
		for (const r of sample(frames, fill, pChar, 0x2000 + s * 104729, only)) {
			const a = acc.get(r.name);
			if (!a) {
				acc.set(r.name, { ...r, holes: new Map(r.holes) });
				continue;
			}
			a.dropped += r.dropped;
			a.dataLostPct += r.dataLostPct;
			a.slotMissingPct += r.slotMissingPct;
			a.phantom += r.phantom;
			for (const [k, n] of r.holes) a.holes.set(k, (a.holes.get(k) ?? 0) + n);
		}
	}
	return [...acc.values()].map((a) => ({
		...a,
		dropped: a.dropped / seeds,
		dataLostPct: a.dataLostPct / seeds,
		slotMissingPct: a.slotMissingPct / seeds,
		phantom: a.phantom / seeds,
		holes: new Map([...a.holes].map(([k, n]) => [k, n / seeds])),
	}));
}

/** p(char lost) such that the stock parser's *slot* loss matches a measured figure. */
export function solveSlotRate(
	frames: readonly Frame[],
	fill: Fill,
	targetPct: number,
	seeds = 4,
): number {
	let lo = 1e-6;
	let hi = 0.2;
	for (let i = 0; i < 26; i++) {
		const mid = (lo + hi) / 2;
		const r = sampleMean(frames, fill, mid, seeds, ["P0 stock"])[0]!;
		if (r.slotMissingPct < targetPct) lo = mid;
		else hi = mid;
	}
	return (lo + hi) / 2;
}

/** p(char lost) such that the stock parser's *data* loss matches a figure. */
export function solveDataRate(
	frames: readonly Frame[],
	fill: Fill,
	targetPct: number,
	seeds = 4,
): number {
	let lo = 1e-6;
	let hi = 0.2;
	for (let i = 0; i < 26; i++) {
		const mid = (lo + hi) / 2;
		const r = sampleMean(frames, fill, mid, seeds, ["P0 stock"])[0]!;
		if (r.dataLostPct < targetPct) lo = mid;
		else hi = mid;
	}
	return (lo + hi) / 2;
}

export function holeRow(m: Map<number, number>): string {
	const cells: string[] = [];
	for (const k of [2, 3, 4, 5, 6, 7, 8, 9]) cells.push((m.get(k) ?? 0).toFixed(0));
	const big = [...m].filter(([k]) => k > 9).reduce((a, [, n]) => a + n, 0);
	const slots = [...m].reduce((a, [k, n]) => a + (k - 1) * n, 0);
	return `${cells.join(" | ")} | ${big.toFixed(0)} | ${slots.toFixed(0)}`;
}

export { hazard, holeTable };

/**
 * What the measured hazard shape requires.
 *
 * The measured curve decays 0.494 -> 0.032 over three slots, so the failure probability is a
 * function of the *time since the last failure*, not of the frame. A channel error is memoryless and
 * cannot produce that. A burst model can: a failing acquisition makes the next few frames likelier to
 * fail too, with the probability decaying back to baseline over the recovery window. This samples
 * that alternative so the dossier can show it is expressible, and that it is not what a lost
 * character looks like on its own.
 */
export function burstSample(
	frames: readonly Frame[],
	fill: Fill,
	cfg: { base: number; burstRate: number; burstP: number; window: number; decay: number },
	seed: number,
	only?: readonly string[],
): Sample[] {
	const w = refill(frames, fill);
	const bytes = serialise(w);
	const truth = truthKeys(w);
	const { out, orig } = charLossBursty(bytes, cfg, new Rng(seed));
	const rows: Sample[] = [];
	for (const f of factories(only)) {
		const run = drive(f.make(), out, truth, { origIndex: orig });
		const occ = slotOccupancy(run);
		const obs = observable(run);
		const holes = new Map<number, number>();
		for (const [r, n] of obs.holes) holes.set(r + 1, (holes.get(r + 1) ?? 0) + n);
		rows.push({
			name: f.name,
			pChar: cfg.base,
			dropped: 0,
			dataLostPct: (run.lost / truth.length) * 100,
			slotMissingPct: (obs.slotsMissing / truth.length) * 100,
			phantom: run.phantom,
			holes,
			hazardTable: hazard(occ),
		});
	}
	return rows;
}

/**
 * A loss process driven by the *measured* hazard rather than by a channel.
 *
 * This is mechanism (a) stated as a model: the panel's emission is suppressed, and whether it is
 * suppressed on the next frame depends on how long it has been since the last suppression. Feeding
 * the measured P(empty|n) curve back in tests whether the two measurements in
 * `XPD-RES-2026-12-06-p20-stall-gating` — the hazard table and the hole-length histogram — are one
 * process or two. It is parser-independent by construction: a frame either reaches the wire or it
 * does not.
 */
export function suppressionModel(
	frames: number,
	hazardP: readonly number[],
	seed: number,
): { occupancy: boolean[]; holes: Map<number, number> } {
	const rng = new Rng(seed);
	const occupancy: boolean[] = [];
	const holes = new Map<number, number>();
	let n = 0;
	let run = 0;
	for (let i = 0; i < frames; i++) {
		const p = hazardP[Math.min(n, hazardP.length - 1)]!;
		const empty = rng.bernoulli(p);
		occupancy.push(!empty);
		if (empty) {
			run++;
			n = 0;
		} else {
			if (run > 0) {
				holes.set(run + 1, (holes.get(run + 1) ?? 0) + 1);
				run = 0;
			}
			n++;
		}
	}
	if (run > 0) holes.set(run + 1, (holes.get(run + 1) ?? 0) + 1);
	return { occupancy, holes };
}

/** Bytes a parser's ring zeroes on a damaged stream, keyed by parser name. */
export function ringUnderDamage(
	frames: readonly Frame[],
	pChar: number,
): Map<string, number> {
	const w = refill(frames, 0x00);
	const bytes = serialise(w);
	const truth = truthKeys(w);
	const { out } = charLossTracked(bytes, pChar, new Rng(0x51ed));
	const m = new Map<string, number>();
	for (const f of factories()) m.set(f.name, drive(f.make(), out, truth).ring.bytesZeroed);
	return m;
}
