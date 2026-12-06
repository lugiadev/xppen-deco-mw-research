// origin: new
// Discrete-event engine. One producer grid, one consumer grid, an architecture in between.
//
// The engine never invents an emission it cannot justify: every delivery is an actual sample
// that was actually in the bank, and every delivery is tagged with the provenance of the
// sample time. A cadence produced by re-sending the same sample is counted as a duplicate,
// never as a new sample (R10).

import { type Arch, type Cost, FRAME_US, cost, detectUs, driftSlips } from "./arch";
import type { Stimulus } from "./trace";

export interface Delivery {
	tUs: number;
	capturedUs: number;
	real: boolean;
	payloadIdx: number;
	ageUs: number;
}

export interface Stats {
	p50: number;
	p95: number;
	p99: number;
	max: number;
	mean: number;
}

export interface Result {
	arch: string;
	stimulus: string;
	cadence: "REAL" | "SYNTHETIC";
	seconds: number;
	polls: number;
	emitted: number;
	emittedReal: number;
	emittedNotReal: number;
	duplicates: number;
	/** a delivery whose sample was already older than one frame period when it left */
	staleDeliveries: number;
	lost: number;
	queueMax: number;
	zeroPolls: number;
	multiPolls: number;
	age: Stats;
	held: Stats;
	cost: Cost;
	slips: number;
	/** raw delivery ages, µs — kept so callers can pool windows honestly */
	ageUsList: number[];
	/** raw held-sample ages at each host frame, µs */
	heldUsList: number[];
}

export function pct(xs: number[], p: number): number {
	if (!xs.length) return Number.NaN;
	const s = [...xs].sort((a, b) => a - b);
	const k = (s.length - 1) * p;
	const lo = Math.floor(k);
	const hi = Math.ceil(k);
	if (lo === hi) return s[lo]!;
	return s[lo]! + (s[hi]! - s[lo]!) * (k - lo);
}

export function stats(xs: number[]): Stats {
	if (!xs.length) return { p50: Number.NaN, p95: Number.NaN, p99: Number.NaN, max: Number.NaN, mean: Number.NaN };
	let sum = 0;
	for (const x of xs) sum += x;
	return {
		p50: pct(xs, 0.5),
		p95: pct(xs, 0.95),
		p99: pct(xs, 0.99),
		max: Math.max(...xs),
		mean: sum / xs.length,
	};
}

export interface RunOpts {
	/** host IN tokens per second. Stock is 1000 (bInterval 1). */
	consumerHz?: number;
	/** MCU emitter clock error, ppm, only used by emitClock "mcu" */
	ppm?: number;
}

interface Slot {
	availableUs: number;
	capturedUs: number;
	real: boolean;
	idx: number;
}

export function run(arch: Arch, stim: Stimulus, opts: RunOpts = {}): Result {
	const consumerHz = opts.consumerHz ?? 1000;
	const pollUs = 1e6 / consumerHz;
	const detect = arch.detectUs || detectUs(arch.rx);
	const src = stim.tUs;
	const end = (src[src.length - 1] ?? 0) + detect + 4 * FRAME_US;
	const polls = Math.ceil(end / pollUs);

	const bank: Slot[] = [];
	const deliveries: Delivery[] = [];
	const seen = new Set<number>();
	let duplicates = 0;
	let staleDeliveries = 0;
	let lost = 0;
	let queueMax = 0;
	let zeroPolls = 0;
	let multiPolls = 0;

	let i = 0;
	let lastSlot: Slot | undefined;
	for (let p = 0; p < polls; p++) {
		const tp = p * pollUs;
		// everything that became available before this host frame lands in the bank first
		while (i < src.length && src[i]! + detect <= tp) {
			const slot: Slot = {
				availableUs: src[i]! + detect,
				capturedUs: src[i]!,
				real: stim.real[i] ?? false,
				idx: i,
			};
			if (bank.length < arch.depth) {
				bank.push(slot);
			} else if (arch.overflow === "drop-oldest") {
				bank.shift();
				bank.push(slot);
				lost += 1;
			} else {
				lost += 1;
			}
			queueMax = Math.max(queueMax, bank.length);
			i += 1;
		}
		if (!bank.length) {
			zeroPolls += 1;
			if (!arch.hold || !lastSlot) continue;
			// duplicate cadence: byte-identical re-send of the held sample. No new information.
			duplicates += 1;
			deliveries.push({
				tUs: tp,
				capturedUs: lastSlot.capturedUs,
				real: lastSlot.real,
				payloadIdx: lastSlot.idx,
				ageUs: Math.max(0, tp - lastSlot.capturedUs),
			});
			continue;
		}
		let took = 0;
		while (bank.length && took < arch.drain) {
			const slot = bank.shift()!;
			const age = tp - slot.capturedUs;
			if (age > FRAME_US) staleDeliveries += 1;
			if (seen.has(slot.idx)) duplicates += 1;
			seen.add(slot.idx);
			lastSlot = slot;
			deliveries.push({
				tUs: tp,
				capturedUs: slot.capturedUs,
				real: slot.real,
				payloadIdx: slot.idx,
				ageUs: Math.max(0, age),
			});
			took += 1;
		}
		if (took > 1) multiPolls += 1;
	}

	// Held-sample age: at every host frame, how old is the newest sample the host holds?
	const held: number[] = [];
	let d = 0;
	let last: Delivery | undefined;
	for (let p = 0; p < polls; p++) {
		const tp = p * pollUs;
		while (d < deliveries.length && deliveries[d]!.tUs <= tp) last = deliveries[d++];
		if (last) held.push(tp - last.capturedUs);
	}

	const seconds = end / 1e6;
	const c = cost(arch, deliveries.length, seconds, polls, deliveries.length - duplicates);
	const realCount = deliveries.filter((x) => x.real).length;
	const ppm = opts.ppm ?? 0;
	return {
		arch: arch.id,
		stimulus: stim.id,
		cadence: stim.cadence,
		seconds,
		polls,
		emitted: deliveries.length,
		emittedReal: realCount,
		emittedNotReal: deliveries.length - realCount,
		duplicates,
		staleDeliveries,
		lost,
		queueMax,
		zeroPolls,
		multiPolls,
		age: stats(deliveries.map((x) => x.ageUs)),
		held: stats(held),
		cost: c,
		slips: arch.emitClock === "mcu" ? driftSlips(ppm, seconds) : 0,
		ageUsList: deliveries.map((x) => x.ageUs),
		heldUsList: held,
	};
}
