// origin: new — the experiments, each returning rows so the driver only formats.
//
// Every experiment is a function of (captured stream, seed, fill) only. Nothing calls a clock, reads
// the device or writes outside stdout; a rerun reproduces the dossier's numbers bit for bit.

import type { Frame } from "./geometry.ts";
import { decode, reportKey, serialise, withFill } from "./geometry.ts";
import { align, drive, emitKeys, hazard, holes, occupancy, type Run } from "./harness.ts";
import { Rng, applyDamage, charLoss, charLossBursty } from "./inject.ts";
import { StockParser } from "./stock.ts";
import { VARIANTS, make } from "./variants.ts";

export type Fill = 0x00 | 0xff;

export function parsers(): { name: string; make: () => import("./contract.ts").Parser }[] {
	return [
		{ name: "P0 stock", make: () => new StockParser() },
		...VARIANTS.filter((s) => s.name !== "P0 stock").map((s) => ({
			name: s.name,
			make: () => make(s),
		})),
	];
}

export function truthKeys(frames: readonly Frame[]): string[] {
	return frames.map((f) => reportKey(decode(f.header, f.payload)));
}

/** Re-fill every don't-care bit in a window. Frame geometry and headers are untouched. */
export function refill(frames: readonly Frame[], fill: Fill): Frame[] {
	return frames.map((f) => withFill(f.header, f.payload, fill));
}

// ---------------------------------------------------------------------------------------------
// 1. clean baseline — the parser must lose nothing when nothing is wrong with the wire
// ---------------------------------------------------------------------------------------------

export function cleanBaseline(frames: readonly Frame[]): Run[] {
	const bytes = serialise(frames);
	const truth = truthKeys(frames);
	return parsers().map((p) => drive(p.make(), bytes, truth));
}

// ---------------------------------------------------------------------------------------------
// 2. single-character loss, exhaustive over every byte position in a window
// ---------------------------------------------------------------------------------------------

export interface DropRow {
	parser: string;
	/** drops performed */
	drops: number;
	/** reports lost, summed over every drop */
	lost: number;
	phantom: number;
	/** drops that cost exactly 0 / 1 / 2 / 3+ reports */
	cost: number[];
	/** the same split by where the byte came from */
	headerDrop: { n: number; lost: number; phantom: number };
	payloadDrop: { n: number; lost: number; phantom: number };
	/** the worst single drop seen */
	worst: number;
}

const SLICE = 8; // frames of context on each side of a drop

export function singleDropSweep(frames: readonly Frame[], fill: Fill): DropRow[] {
	const w = refill(frames, fill);
	const truthAll = truthKeys(w);
	const rows = parsers().map((p) => ({
		parser: p.name,
		make: p.make,
		drops: 0,
		lost: 0,
		phantom: 0,
		cost: [0, 0, 0, 0],
		headerDrop: { n: 0, lost: 0, phantom: 0 },
		payloadDrop: { n: 0, lost: 0, phantom: 0 },
		worst: 0,
	}));

	for (let k = 0; k < w.length; k++) {
		const from = Math.max(0, k - SLICE);
		const to = Math.min(w.length, k + SLICE + 1);
		const slice = w.slice(from, to);
		const base = serialise(slice);
		const truth = truthAll.slice(from, to);
		for (let pos = 0; pos < 10; pos++) {
			const at = (k - from) * 10 + pos;
			if (at >= base.length) continue;
			const damaged = applyDamage(base, { kind: "charDrop", at });
			for (const r of rows) {
				const run = drive(r.make(), damaged, truth);
				r.drops++;
				r.lost += run.lost;
				r.phantom += run.phantom;
				const bucket = Math.min(run.lost, 3);
				r.cost[bucket]!++;
				if (run.lost > r.worst) r.worst = run.lost;
				const side = pos === 0 ? r.headerDrop : r.payloadDrop;
				side.n++;
				side.lost += run.lost;
				side.phantom += run.phantom;
			}
		}
	}
	return rows.map((r) => ({
		parser: r.parser,
		drops: r.drops,
		lost: r.lost,
		phantom: r.phantom,
		cost: r.cost,
		headerDrop: r.headerDrop,
		payloadDrop: r.payloadDrop,
		worst: r.worst,
	}));
}

// ---------------------------------------------------------------------------------------------
// 3. memoryless character loss at a chosen rate
// ---------------------------------------------------------------------------------------------

export interface RateRow {
	parser: string;
	pChar: number;
	seeds: number;
	lostMean: number;
	lostPct: number;
	phantomMean: number;
}

export function rateSweep(
	frames: readonly Frame[],
	fill: Fill,
	pChar: number,
	seeds = 8,
): RateRow[] {
	const w = refill(frames, fill);
	const bytes = serialise(w);
	const truth = truthKeys(w);
	const acc = parsers().map((p) => ({ parser: p.name, make: p.make, lost: 0, phantom: 0 }));
	for (let s = 0; s < seeds; s++) {
		const damaged = charLoss(bytes, pChar, new Rng(0x5150 + s * 7919));
		for (const a of acc) {
			const run = drive(a.make(), damaged, truth);
			a.lost += run.lost;
			a.phantom += run.phantom;
		}
	}
	return acc.map((a) => ({
		parser: a.parser,
		pChar,
		seeds,
		lostMean: a.lost / seeds,
		lostPct: (a.lost / seeds / truth.length) * 100,
		phantomMean: a.phantom / seeds,
	}));
}

/** Find p_char such that stock loses `target` of the slots, by bisection on the simulator. */
export function solveRate(
	frames: readonly Frame[],
	fill: Fill,
	targetPct: number,
	seeds = 6,
): number {
	let lo = 1e-5;
	let hi = 0.2;
	for (let i = 0; i < 22; i++) {
		const mid = (lo + hi) / 2;
		const rows = rateSweep(frames, fill, mid, seeds);
		const stock = rows[0]!;
		if (stock.lostPct < targetPct) lo = mid;
		else hi = mid;
	}
	return (lo + hi) / 2;
}

// ---------------------------------------------------------------------------------------------
// 4. the hazard curve a mechanism predicts, versus the one measured
// ---------------------------------------------------------------------------------------------

export interface HazardRow {
	parser: string;
	table: { n: number; slots: number; empty: number; p: number }[];
	holeHist: Map<number, number>;
	lostPct: number;
}

export function hazardAt(
	frames: readonly Frame[],
	fill: Fill,
	pChar: number,
	seed: number,
): HazardRow[] {
	const w = refill(frames, fill);
	const bytes = serialise(w);
	const truth = truthKeys(w);
	const damaged = charLoss(bytes, pChar, new Rng(seed));
	return parsers().map((p) => {
		const parser = p.make();
		const keys = emitKeys(parser, damaged);
		const occ = occupancy(truth, keys);
		const lost = occ.filter((x) => !x).length;
		return {
			parser: p.name,
			table: hazard(occ),
			holeHist: holes(occ),
			lostPct: (lost / truth.length) * 100,
		};
	});
}

/** Bursty loss: a cluster of failures that decays, i.e. a *state* rather than a channel. */
export function burstHazard(
	frames: readonly Frame[],
	fill: Fill,
	cfg: { base: number; burstRate: number; burstP: number; window: number; decay: number },
	seed: number,
): HazardRow[] {
	const w = refill(frames, fill);
	const bytes = serialise(w);
	const truth = truthKeys(w);
	const { out } = charLossBursty(
		bytes,
		cfg.base,
		cfg.burstRate,
		cfg.burstP,
		cfg.window,
		cfg.decay,
		new Rng(seed),
	);
	return parsers().map((p) => {
		const parser = p.make();
		const keys = emitKeys(parser, out);
		const occ = occupancy(truth, keys);
		const lost = occ.filter((x) => !x).length;
		return {
			parser: p.name,
			table: hazard(occ),
			holeHist: holes(occ),
			lostPct: (lost / truth.length) * 100,
		};
	});
}

// ---------------------------------------------------------------------------------------------
// 5. mechanism (a): the frame is not all there
// ---------------------------------------------------------------------------------------------

export interface MechARow {
	parser: string;
	kind: "frameDrop" | "truncate(keep=5)" | "corrupt";
	events: number;
	lost: number;
	phantom: number;
	lostPerEvent: number;
}

export function mechanismA(frames: readonly Frame[], fill: Fill): MechARow[] {
	const w = refill(frames, fill);
	const truthAll = truthKeys(w);
	const out: MechARow[] = [];
	const cases: { kind: "frameDrop" | "truncate" | "corrupt"; label: MechARow["kind"] }[] = [
		{ kind: "frameDrop", label: "frameDrop" },
		{ kind: "truncate", label: "truncate(keep=5)" },
		{ kind: "corrupt", label: "corrupt" },
	];
	for (const c of cases) {
		const acc = parsers().map((p) => ({ parser: p.name, make: p.make, lost: 0, phantom: 0, n: 0 }));
		for (let k = 0; k < w.length; k++) {
			const from = Math.max(0, k - SLICE);
			const to = Math.min(w.length, k + SLICE + 1);
			const base = serialise(w.slice(from, to));
			const truth = truthAll.slice(from, to);
			const at = (k - from) * 10;
			if (at >= base.length) continue;
			const damaged = applyDamage(base, { kind: c.kind, at, keep: 5 });
			for (const a of acc) {
				const run = drive(a.make(), damaged, truth);
				a.n++;
				a.lost += run.lost;
				a.phantom += run.phantom;
			}
		}
		for (const a of acc)
			out.push({
				parser: a.parser,
				kind: c.label,
				events: a.n,
				lost: a.lost,
				phantom: a.phantom,
				lostPerEvent: a.lost / a.n,
			});
	}
	return out;
}

// ---------------------------------------------------------------------------------------------
// 6. genuinely corrupt input: what does each parser do when the line is not the panel
// ---------------------------------------------------------------------------------------------

export interface CorruptRow {
	parser: string;
	input: string;
	bytes: number;
	emits: number;
	phantomRatio: number;
	memsetBytes: number;
	peakDepth: number;
}

export function adversarial(frames: readonly Frame[], fill: Fill): CorruptRow[] {
	const n = 20000;
	const inputs: { label: string; bytes: Uint8Array }[] = [];
	const rng = new Rng(0xdeadbeef);
	const rand = new Uint8Array(n);
	for (let i = 0; i < n; i++) rand[i] = Math.floor(rng.next() * 256);
	inputs.push({ label: "uniform random bytes", bytes: rand });
	const allC0 = new Uint8Array(n).fill(0xc0);
	inputs.push({ label: "0xC0 repeated", bytes: allC0 });
	const liveOnly = new Uint8Array(n);
	for (let i = 0; i < n; i++) liveOnly[i] = 0xc0 | (i % 2);
	inputs.push({ label: "0xC0/0xC1 alternating", bytes: liveOnly });
	const stuck = new Uint8Array(n).fill(0x00);
	inputs.push({ label: "line idle (0x00)", bytes: stuck });
	if (fill === 0x00 || frames.length) {
		const burst = serialise(refill(frames, 0xff));
		inputs.push({ label: "corpus at fill=1, undamaged", bytes: burst });
	}
	const out: CorruptRow[] = [];
	for (const inp of inputs) {
		for (const p of parsers()) {
			const parser = p.make();
			const rows = drive(parser, inp.bytes, []);
			out.push({
				parser: p.name,
				input: inp.label,
				bytes: inp.bytes.length,
				emits: rows.emits,
				phantomRatio: rows.emits / (inp.bytes.length / 10),
				memsetBytes: rows.ring.bytesZeroed,
				peakDepth: rows.ring.peak,
			});
		}
	}
	return out;
}

// ---------------------------------------------------------------------------------------------
// 7. burst occupancy: the ring briefly holds more than one frame
// ---------------------------------------------------------------------------------------------

/** Re-time the stream so that `framesPerBurst` frames arrive back to back, then a long idle. */
export function burstOccupancy(frames: readonly Frame[], fill: Fill, perBurst: number): Run[] {
	const w = refill(frames, fill);
	const truth = truthKeys(w);
	// A burst is just the stream with the idle removed, which it already is: bytes are contiguous.
	// What changes under a burst is that the *callback* runs with more bytes buffered, so this
	// experiment feeds the parser several bytes per ISR invocation instead of one.
	const bytes = serialise(w);
	return parsers().map((p) => {
		const parser = p.make();
		parser.reset();
		const emitted: string[] = [];
		const out: import("./contract.ts").Emit[] = [];
		for (let i = 0; i < bytes.length; i += perBurst) {
			for (let j = i; j < Math.min(i + perBurst, bytes.length); j++) {
				out.length = 0;
				parser.push(bytes[j]!, out);
				for (const e of out) emitted.push(reportKey(e.report));
			}
		}
		const from = align(truth, emitted);
		return {
			name: parser.name,
			frames: truth.length,
			bytes: bytes.length,
			emits: emitted.length,
			recovered: from.recovered,
			lost: truth.length - from.recovered,
			phantom: emitted.length - from.recovered,
			unresolved: from.unresolved,
			counters: { ...parser.counters },
			ring: { ...parser.ring.stats },
		};
	});
}
