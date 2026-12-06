// origin: new — the measurement rig: one byte stream in, one accounting row out.
//
// A report is identified by its five wire-determined fields (kind, X, Y, P, tiltX, tiltY). Two
// consecutive frames can carry identical fields — p3 measured lag-1 repeats at 0.2–2.5 % — so a
// multiset match would over-credit a parser that emits the same report twice. The rig therefore
// compares the emitted sequence against the true sequence as an ordered alignment and returns three
// numbers that add up:
//
//   recovered  emits that carry a frame really on the wire, in order
//   lost       frames on the wire that no emit carried        = frames - recovered
//   phantom    emits that carry no such frame                 = emits - recovered
//
// `phantom` separates a parser that loses reports from one that invents them. A missing report is a
// stale coordinate for one period. A phantom report is a coordinate that was never there. For a
// pointing device the second is worse, and the stock parser produces them by construction: after a
// short frame it accepts the next frame's header as payload and emits the result.
//
// The aligner is a bounded two-cursor search. Damage in this study is local (a character loss costs
// at most two reports), so a lookahead of `look` positions on each side finds the resync in every
// stream the harness produces; the `unresolved` counter proves it rather than assuming it.

import type { Counters, Emit, Parser } from "./contract.ts";
import { reportKey } from "./geometry.ts";
import type { RingStats } from "./ring.ts";

export interface Run {
	name: string;
	frames: number;
	bytes: number;
	emits: number;
	recovered: number;
	lost: number;
	phantom: number;
	unresolved: number;
	/** emits per original frame index; -1 entries are emits that landed nowhere identifiable */
	emitsByFrame: Int32Array;
	counters: Counters;
	ring: RingStats;
}

export interface AlignResult {
	recovered: number;
	unresolved: number;
}

/** Ordered alignment of the emitted sequence against the true sequence. */
export function align(
	truth: readonly string[],
	emitted: readonly string[],
	look = 8,
): AlignResult {
	let i = 0;
	let j = 0;
	let recovered = 0;
	let unresolved = 0;
	while (i < truth.length && j < emitted.length) {
		if (truth[i] === emitted[j]) {
			recovered++;
			i++;
			j++;
			continue;
		}
		let best = Infinity;
		let bi = 0;
		let bj = 0;
		for (let a = 0; a <= look && i + a < truth.length; a++) {
			for (let b = 0; b <= look && j + b < emitted.length; b++) {
				if (truth[i + a] !== emitted[j + b]) continue;
				if (a + b < best) {
					best = a + b;
					bi = a;
					bj = b;
				}
			}
		}
		if (best === Infinity) {
			// neither sequence has a partner within the window: charge one report to each and move on
			unresolved++;
			i++;
			j++;
		} else {
			i += bi;
			j += bj;
		}
	}
	return { recovered, unresolved };
}

export interface RigOpts {
	look?: number;
	/**
	 * For each byte of the stream handed to the parser, the byte offset it had in the undamaged
	 * stream. Required to say which *frame slot* an emit landed in, which is the only thing the host
	 * can observe: a phantom report fills a slot, so it hides a loss from the host while corrupting it.
	 */
	origIndex?: Int32Array;
	/** clean bytes pushed after reset and before the measured stream; their emits are discarded */
	warmup?: Uint8Array;
}

/** Drive `p` over `bytes` and account the result against `truth`. */
export function drive(
	p: Parser,
	bytes: Uint8Array,
	truth: readonly string[],
	opts: RigOpts = {},
): Run {
	p.reset();
	const emitted: string[] = [];
	const out: Emit[] = [];
	const byFrame = new Int32Array(truth.length).fill(0);
	if (opts.warmup) {
		for (let i = 0; i < opts.warmup.length; i++) {
			out.length = 0;
			p.push(opts.warmup[i]!, out);
		}
	}
	for (let i = 0; i < bytes.length; i++) {
		out.length = 0;
		p.push(bytes[i]!, out);
		for (const e of out) {
			emitted.push(reportKey(e.report));
			if (opts.origIndex) {
				const orig = opts.origIndex[i] ?? -1;
				const f = orig >= 0 ? Math.floor(orig / 10) : -1;
				if (f >= 0 && f < truth.length) byFrame[f]!++;
			}
		}
	}
	const a = align(truth, emitted, opts.look ?? 8);
	return {
		name: p.name,
		frames: truth.length,
		bytes: bytes.length,
		emits: emitted.length,
		recovered: a.recovered,
		lost: truth.length - a.recovered,
		phantom: emitted.length - a.recovered,
		unresolved: a.unresolved,
		emitsByFrame: byFrame,
		counters: { ...p.counters },
		ring: { ...p.ring.stats },
	};
}

/** Emitted report keys only, for callers that need the sequence rather than a row. */
export function emitKeys(p: Parser, bytes: Uint8Array): string[] {
	p.reset();
	const out: Emit[] = [];
	const keys: string[] = [];
	for (let i = 0; i < bytes.length; i++) {
		out.length = 0;
		p.push(bytes[i]!, out);
		for (const e of out) keys.push(reportKey(e.report));
	}
	return keys;
}

/**
 * Per-slot occupancy of a damaged stream relative to the true frame indices.
 *
 * Returns, for each true frame, whether a report carrying it was emitted. That is the input to the
 * hazard curve: `P(next slot lost | n slots delivered since the last loss)` is the measured shape in
 * `XPD-RES-2026-12-06-p20-stall-gating` §0, and this is the shape a mechanism predicts.
 */
export function occupancy(truth: readonly string[], emitted: readonly string[], look = 8): boolean[] {
	const hit = new Array<boolean>(truth.length).fill(false);
	let i = 0;
	let j = 0;
	while (i < truth.length && j < emitted.length) {
		if (truth[i] === emitted[j]) {
			hit[i] = true;
			i++;
			j++;
			continue;
		}
		let best = Infinity;
		let bi = 0;
		let bj = 0;
		for (let a = 0; a <= look && i + a < truth.length; a++) {
			for (let b = 0; b <= look && j + b < emitted.length; b++) {
				if (truth[i + a] !== emitted[j + b]) continue;
				if (a + b < best) {
					best = a + b;
					bi = a;
					bj = b;
				}
			}
		}
		if (best === Infinity) {
			i++;
			j++;
		} else {
			i += bi;
			j += bj;
		}
	}
	return hit;
}

/** Hazard table: P(slot empty | n delivered since the last empty slot), for n = 0,1,2,3,4+. */
export function hazard(occ: readonly boolean[]): { n: number; slots: number; empty: number; p: number }[] {
	const buckets = new Map<number, { slots: number; empty: number }>();
	let run = 0;
	for (const hit of occ) {
		const n = Math.min(run, 4);
		const b = buckets.get(n) ?? { slots: 0, empty: 0 };
		b.slots++;
		if (!hit) b.empty++;
		buckets.set(n, b);
		run = hit ? run + 1 : 0;
	}
	return [...buckets.entries()]
		.sort((a, b) => a[0] - b[0])
		.map(([n, b]) => ({ n, slots: b.slots, empty: b.empty, p: b.slots ? b.empty / b.slots : 0 }));
}

/** Hole-length histogram: how many contiguous runs of `k` empty slots, and how many slots they cost. */
export function holes(occ: readonly boolean[]): Map<number, number> {
	const out = new Map<number, number>();
	let k = 0;
	for (const hit of occ) {
		if (!hit) {
			k++;
			continue;
		}
		if (k > 0) {
			out.set(k, (out.get(k) ?? 0) + 1);
			k = 0;
		}
	}
	if (k > 0) out.set(k, (out.get(k) ?? 0) + 1);
	return out;
}

export interface Observable {
	/** frames in which the host received no report at all */
	slotsMissing: number;
	/** run lengths of empty slots, i.e. what a gap count over the captured stream sees */
	holes: Map<number, number>;
}

/**
 * The loss as the host can see it. A phantom report occupies a slot, so it hides a loss from any
 * gap-counting instrument while corrupting the coordinate in it. This is why the dossier reports
 * both `lost` (frames whose data never arrived) and `slotsMissing` (slots the host saw as empty).
 */
export function observable(run: Run): Observable {
	const holes = new Map<number, number>();
	let slotsMissing = 0;
	let k = 0;
	for (let i = 0; i < run.emitsByFrame.length; i++) {
		if (run.emitsByFrame[i]! > 0) {
			if (k > 0) {
				holes.set(k, (holes.get(k) ?? 0) + 1);
				k = 0;
			}
			continue;
		}
		slotsMissing++;
		k++;
	}
	if (k > 0) holes.set(k, (holes.get(k) ?? 0) + 1);
	return { slotsMissing, holes };
}

export function holeTable(m: Map<number, number>): string {
	return [...m.entries()]
		.sort((a, b) => a[0] - b[0])
		.map(([k, v]) => `${k}:${v}`)
		.join(" ");
}
