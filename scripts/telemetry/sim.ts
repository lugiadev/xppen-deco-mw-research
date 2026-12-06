// origin: new — a discrete model of the digitiser-to-host path with fault injection.
//
// This is a MODEL. Every number it prints is a prediction about a proposed firmware, not a
// measurement of the tablet. The stock behaviour it reproduces is taken from:
//   - `sub_8009878` runs the parser from the per-byte RX callback, so a parse starts as soon as
//     ten bytes are buffered, not on a thread wake;
//   - `sub_8007108(1)` clears the whole 256-byte ring on every parse *and* on the 0xFF count
//     sentinel, so a byte that arrives during the parse window is destroyed by that clear;
//   - `sub_80069A8` case 4 is the single builder of the 12-byte report, one per successful parse.
//
// The point of the model is the fault taxonomy: a frame the panel never sent and a byte the MCU
// destroyed produce the same host-visible symptom, and this file is where the two are separated
// by counters rather than by argument.

import { type Counters, type Scheme, pack, unpack } from "./codec";

export interface Timing {
	/** USART2 bit rate; the run configuration is 0x0001C200 per P19, not 19200. */
	baud: number;
	/** Bits per byte on the wire, 8N1. */
	bitsPerByte: number;
	frameBytes: number;
	/** Panel frame cadence, µs. ~4.73 ms measured. */
	framePeriodUs: number;
	/** Panel frames back to back with no idle gap, which is the only way the clear costs a byte. */
	backToBack: boolean;
	/** Cost of one parser pass, µs: ~750 cycles at 72 MHz. */
	parseUs: number;
}

export const STOCK: Timing = {
	baud: 115200,
	bitsPerByte: 10,
	frameBytes: 10,
	framePeriodUs: 4733,
	backToBack: false,
	parseUs: 10.4,
};

export type Fault =
	| { kind: "panel-skip"; frames: number[] }
	| { kind: "bad-type"; frames: number[] }
	| { kind: "byte-loss"; at: Array<{ frame: number; index: number }> }
	| { kind: "endpoint-busy"; reports: number[] };

/** Running totals of things that should not have happened. Deltas between reports are labels. */
export interface Truth {
	panelSkipped: number;
	bytesLostOnWire: number;
	bytesDiscarded: number;
	reportsNotDelivered: number;
}

export interface Built {
	seq: number;
	waste: number;
	flush: number;
	tsUs: number;
	delivered: boolean;
	/** Host completion time: the next 1 ms USB frame after the parse. */
	arrivalUs: number;
	/** The panel's own frame period, for the decoder's "longer than nominal" test. */
	nominalGapUs: number;
	/** Cumulative truth at the moment this report was built. */
	truth: Truth;
}

export interface SimOptions {
	timing: Timing;
	faults: Fault[];
	frames: number;
	/** Peak frame-time jitter, µs; 0 disables. */
	jitterUs?: number;
	seed?: number;
	/** Sentinel count that forces `sub_8007108`; 256 is the 0xFF wrap of the count byte. */
	resyncAt?: number;
}

export interface SimResult {
	built: Built[];
	counters: { framesEmitted: number; framesParsed: number; bytesOnWire: number; bytesReceived: number; discarded: number };
	timing: Timing;
}

function rng(seed: number): () => number {
	let s = seed >>> 0 || 1;
	return () => {
		s ^= s << 13;
		s >>>= 0;
		s ^= s >> 17;
		s ^= s << 5;
		s >>>= 0;
		return s / 0x100000000;
	};
}

const HEADERS = [0xc0, 0xd0, 0xe0, 0xf0];

/** A plausible frame: an accepted header and nine payload bytes that are all legal. */
export function frameBytesOf(frame: number): Uint8Array {
	const b = new Uint8Array(10);
	b[0] = HEADERS[frame % HEADERS.length]!;
	b[1] = (frame * 7) & 0x7f;
	b[2] = 0x40 | ((frame >> 3) & 0x3f);
	b[3] = (frame * 3) & 0x7f;
	b[4] = 0x40 | ((frame >> 1) & 0x3f);
	b[5] = (frame * 5) & 0x7f;
	b[6] = frame & 0x7f;
	b[7] = 0x40;
	b[8] = 0x40;
	b[9] = 0x20;
	return b;
}

/** Slots of the 58-case `TBB` that reach the merge block. The rest flush and build nothing. */
const ACCEPTED = new Set([0, 1, 2, 3, 4, 5, 8, 9, 16, 17, 18, 19, 20, 21, 24, 25, 32, 33, 34, 35, 36, 37, 40, 41, 48, 49, 50, 51, 52, 53, 56, 57]);

function buildsReport(b0: number): boolean {
	if (b0 < 0x80) return false; // a data byte at the head with no session: flush
	if (b0 === 0xa0) return false; // the 0xA0 path: copied and hexed, no position report
	return ACCEPTED.has(b0 - 0xc0);
}

export function simulate(opts: SimOptions): SimResult {
	const timing = opts.timing;
	const rand = rng(opts.seed ?? 1);
	const jitter = opts.jitterUs ?? 0;
	const resyncAt = opts.resyncAt ?? 256;
	const byteUs = (timing.bitsPerByte * 1e6) / timing.baud;
	const periodUs = timing.backToBack ? timing.frameBytes * byteUs : timing.framePeriodUs;

	const skip = new Set<number>();
	const lost = new Set<string>();
	const badType = new Set<number>();
	const busy = new Set<number>();
	for (const f of opts.faults) {
		if (f.kind === "panel-skip") for (const k of f.frames) skip.add(k);
		if (f.kind === "bad-type") for (const k of f.frames) badType.add(k);
		if (f.kind === "byte-loss") for (const a of f.at) lost.add(`${a.frame}:${a.index}`);
		if (f.kind === "endpoint-busy") for (const r of f.reports) busy.add(r);
	}

	interface WireByte {
		tUs: number;
		value: number;
		frame: number;
		index: number;
	}
	const wire: WireByte[] = [];
	let emitted = 0;
	for (let k = 0; k < opts.frames; k++) {
		if (skip.has(k)) continue;
		emitted++;
		const start = k * periodUs + (jitter ? (rand() * 2 - 1) * jitter : 0);
		const payload = frameBytesOf(k);
		if (badType.has(k)) payload[0] = 0xc6; // a header the 58-case table sends to loc_8009920
		for (let i = 0; i < timing.frameBytes; i++) {
			wire.push({ tUs: start + i * byteUs, value: payload[i]!, frame: k, index: i });
		}
	}
	wire.sort((a, b) => a.tUs - b.tUs);

	const ring = { bytes: new Uint8Array(256), count: 0 };
	const built: Built[] = [];
	const truth: Truth = { panelSkipped: 0, bytesLostOnWire: 0, bytesDiscarded: 0, reportsNotDelivered: 0 };
	const skipTimes = [...skip].map((k) => k * periodUs).sort((a, b) => a - b);
	let skipIdx = 0;
	const counters = { framesEmitted: emitted, framesParsed: 0, bytesOnWire: wire.length, bytesReceived: 0, discarded: 0 };
	let seq = 0;
	let waste = 0;
	let flush = 0;
	let parseUntil = -1;
	let outcome: "build" | "drop" | null = null;

	const clearRing = (now: number) => {
		const discard = ring.count - (outcome === "build" ? timing.frameBytes : 0);
		waste += discard;
		counters.discarded += discard;
		truth.bytesDiscarded += discard;
		if (outcome === "build") {
			const delivered = !busy.has(seq);
			if (!delivered) truth.reportsNotDelivered++;
			built.push({
				seq,
				waste,
				flush,
				tsUs: now,
				delivered,
				arrivalUs: Math.ceil(now / 1000) * 1000,
				nominalGapUs: periodUs,
				truth: { ...truth },
			});
			seq++;
			counters.framesParsed = seq;
		}
		ring.count = 0;
		ring.bytes.fill(0);
		outcome = null;
		parseUntil = -1;
	};

	for (const byte of wire) {
		if (parseUntil >= 0 && byte.tUs < parseUntil) {
			// Arrives inside the parse window: buffered, then destroyed by the clear.
			if (!lost.has(`${byte.frame}:${byte.index}`)) {
				ring.bytes[ring.count & 0xff] = byte.value;
				ring.count++;
				counters.bytesReceived++;
			} else {
				truth.bytesLostOnWire++;
			}
			continue;
		}
		if (parseUntil >= 0) clearRing(parseUntil);
		while (skipIdx < skipTimes.length && skipTimes[skipIdx]! <= byte.tUs) {
			truth.panelSkipped++;
			skipIdx++;
		}

		if (!lost.has(`${byte.frame}:${byte.index}`)) {
			ring.bytes[ring.count & 0xff] = byte.value;
			ring.count++;
			counters.bytesReceived++;
		} else {
			truth.bytesLostOnWire++;
		}

		if (ring.count >= resyncAt) {
			flush++;
			truth.bytesDiscarded += ring.count;
			counters.discarded += ring.count;
			waste += ring.count;
			ring.count = 0;
			ring.bytes.fill(0);
		} else if (ring.count >= timing.frameBytes && parseUntil < 0) {
			outcome = buildsReport(ring.bytes[0]!) ? "build" : "drop";
			parseUntil = byte.tUs + timing.parseUs;
		}
	}
	if (parseUntil >= 0) clearRing(parseUntil);
	while (skipIdx < skipTimes.length) {
		truth.panelSkipped++;
		skipIdx++;
	}

	return { built, counters, timing };
}

/** Apply a telemetry scheme to a simulated report stream, as the patched firmware would. */
export function encode(scheme: Scheme, reports: Built[]): Array<{ b10: number; b11: number }> {
	return reports.map((r) => {
		const c: Counters = { seq: r.seq, waste: r.waste, flush: r.flush, tsUs: r.tsUs };
		return pack(scheme, c);
	});
}

export function decode(scheme: Scheme, w: { b10: number; b11: number }): ReturnType<typeof unpack> {
	return unpack(scheme, w.b10, w.b11);
}
