// origin: new — one instrument, applied identically to every architecture and every input.
//
// Six quantities that are routinely merged into "rate" are kept apart on purpose:
//   frame rate          — complete digitiser frames per second (input property)
//   emission rate       — reports that left EP 0x83 (output property)
//   distinct payloads   — reports whose 10 stock-format bytes differ from their predecessor
//   sample age          — at emission, how old the newest underlying sample is
//   declared age        — at emission, how old the instant the payload asserts it describes is
//   positional error    — distance from truth, at the wire instant and at the declared instant
// A synthetic report can raise the emission rate and the distinct-payload count while adding zero
// information. The sample-age column is the one that cannot be faked.

import { UNITS_PER_MM } from "./types";
import { mean, quantile, stdev } from "../sim/stats";
import type { Emit } from "./types";
import type { Truth } from "./truth";

export interface Stats {
	n: number;
	mean: number;
	p50: number;
	p95: number;
	p99: number;
	max: number;
}

export function stats(xs: number[]): Stats {
	if (!xs.length) return { n: 0, mean: Number.NaN, p50: Number.NaN, p95: Number.NaN, p99: Number.NaN, max: Number.NaN };
	const s = [...xs].sort((a, b) => a - b);
	return { n: s.length, mean: mean(s), p50: quantile(s, 0.5), p95: quantile(s, 0.95), p99: quantile(s, 0.99), max: s.at(-1)! };
}

const key12 = (b: Uint8Array): string => Array.from(b, (v) => v.toString(16).padStart(2, "0")).join("");
/** Bytes 0..9: the stock-format payload with the two free bytes excluded. */
const key10 = (b: Uint8Array): string => Array.from(b.subarray(0, 10), (v) => v.toString(16).padStart(2, "0")).join("");

import { encode } from "./capture";

export interface Metrics {
	/** Seconds of stream simulated, including the drain tail. */
	spanS: number;
	frames: number;
	emits: number;
	emitPerSec: number;
	distinct12PerSec: number;
	distinct10PerSec: number;
	/** Shared +1 ms wire delay included; identical for every architecture. */
	sampleAgeMs: Stats;
	declaredAgeMs: Stats;
	/** Fraction of emits whose declared instant is after the newest sample available. */
	extrapolatedFrac: number;
	interEmitMs: Stats;
	maxGapMs: number;
	declined: number;
	/** Report bytes that were built by arithmetic rather than copied from a frame. */
	syntheticFrac: number;
	/** Longest emission gap that the source itself does not explain. Negative means none. */
	excessGapMs: number;
	posErrInstantMm: Stats | null;
	posErrDeclaredMm: Stats | null;
	overshootMm: Stats | null;
	/** Per-axis signed error at the declared instant: positive means the estimate leads truth. */
	biasMm: { x: number; y: number } | null;
	stable: boolean;
}

export function measure(
	emitsAll: Emit[],
	fromUs: number,
	toUs: number,
	frames: number,
	declined: number,
	truth?: Truth,
	lastSampleUs?: number,
	srcMaxGapMs?: number,
): Metrics {
	// The drain tail exists so the endpoint pipeline empties. It is not part of the stream: after the
	// last frame every architecture would be describing a pen that stopped existing. Those emissions
	// are dropped here rather than counted as latency, which would flatter stock and punish every
	// architecture that keeps reporting.
	const cutoff = lastSampleUs === undefined ? Infinity : lastSampleUs + 2000;
	const emits = emitsAll.filter((e) => e.wireUs <= cutoff);
	const spanS = (toUs - fromUs) / 1e6;
	const sampleAge = emits.map((e) => (e.wireUs - e.srcUs) / 1000);
	const declaredAge = emits.map((e) => (e.wireUs - e.claimUs) / 1000);
	const gaps: number[] = [];
	for (let i = 1; i < emits.length; i++) gaps.push((emits[i]!.wireUs - emits[i - 1]!.wireUs) / 1000);

	const set12 = new Set<string>();
	const set10 = new Set<string>();
	for (const e of emits) {
		const b = encode(e.report);
		set12.add(key12(b));
		set10.add(key10(b));
	}

	const extrapolated = emits.filter((e) => e.claimUs > e.srcUs).length;

	let posErrInstantMm: Stats | null = null;
	let posErrDeclaredMm: Stats | null = null;
	let overshootMm: Stats | null = null;
	let biasMm: { x: number; y: number } | null = null;

	if (truth) {
		// An out-of-range report asserts that no contact exists. It carries the last coordinates only
		// so a receiver that ignores the type byte does not teleport; scoring those coordinates as a
		// position would be scoring a claim the report does not make.
		const posEmits = emits.filter((e) => e.report.type !== 0xc0);
		const inst: number[] = [];
		const decl: number[] = [];
		const ex: number[] = [];
		const ey: number[] = [];
		for (const e of posEmits) {
			const t = truth.pos(e.wireUs);
			const d = truth.pos(e.claimUs);
			const exi = (e.report.x - t.x) / UNITS_PER_MM;
			const eyi = (e.report.y - t.y) / UNITS_PER_MM;
			const exd = (e.report.x - d.x) / UNITS_PER_MM;
			const eyd = (e.report.y - d.y) / UNITS_PER_MM;
			inst.push(Math.hypot(exi, eyi));
			decl.push(Math.hypot(exd, eyd));
			ex.push(exd);
			ey.push(eyd);
		}
		posErrInstantMm = stats(inst);
		posErrDeclaredMm = stats(decl);
		biasMm = { x: mean(ex), y: mean(ey) };

		// Overshoot: how far past a turning point the emitted path travels, projected along the
		// direction of travel into the apex, inside a ±8 ms window around it.
		const over: number[] = [];
		for (const a of truth.apexes) {
			let worst = 0;
			for (const e of posEmits) {
				if (e.wireUs < a.tUs - 8000 || e.wireUs > a.tUs + 8000) continue;
				const proj = ((e.report.x - a.x) * a.dx + (e.report.y - a.y) * a.dy) / UNITS_PER_MM;
				if (proj > worst) worst = proj;
			}
			over.push(worst);
		}
		overshootMm = over.length ? stats(over) : null;
	}

	const maxGap = gaps.length ? Math.max(...gaps) : 0;
	const p50 = stats(gaps).p50;
	return {
		spanS,
		frames,
		emits: emits.length,
		emitPerSec: emits.length / spanS,
		distinct12PerSec: set12.size / spanS,
		distinct10PerSec: set10.size / spanS,
		sampleAgeMs: stats(sampleAge),
		declaredAgeMs: stats(declaredAge),
		extrapolatedFrac: emits.length ? extrapolated / emits.length : 0,
		interEmitMs: stats(gaps),
		maxGapMs: maxGap,
		declined,
		syntheticFrac: emits.length ? emits.filter((e) => e.origin === "synthetic").length / emits.length : 0,
		excessGapMs: maxGap - (srcMaxGapMs ?? 0),
		posErrInstantMm,
		posErrDeclaredMm,
		overshootMm,
		biasMm,
		stable: Number.isFinite(p50) && maxGap <= Math.max(2.5, (srcMaxGapMs ?? 0) + 2.5, p50 * 2.5) && p50 > 0,
	};
}

/** Spread of the individual metrics, for the "does it hold across all four windows" question. */
export function spread(xs: number[]): { mean: number; sd: number; min: number; max: number } {
	return { mean: mean(xs), sd: stdev(xs), min: Math.min(...xs), max: Math.max(...xs) };
}
