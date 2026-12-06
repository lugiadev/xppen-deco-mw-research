// origin: new — the parser contract every variant in this directory implements.
//
// The firmware's receive path is fixed and is not part of the trade space:
//   byte arrives -> ring push -> callback(ring, count) -> parser runs to completion
// A parser therefore sees bytes one at a time and may not block, allocate or wait. Anything it wants
// to remember between calls has to live in a small fixed block, exactly like the 0x30-byte context
// at 0x200004F0.
//
// `Emit` is what the callback hands the report builder `sub_80069A8`. A parser emits zero or one
// report per call; the stock one emits at most one because it returns after a flush.
//
// Accounting is the point of this file. Every variant reports the same counters so the comparison in
// the dossier is like-for-like:
//   bytesIn      bytes offered
//   framesGood   emitted reports whose fields match a frame that was actually on the wire
//   framesWrong  emitted reports that match no wire frame  (a phantom coordinate)
//   flushes      whole-buffer discards
//   dropped      bytes discarded individually
//   compares     byte comparisons performed (the honest "added work" unit)
//   latencyBytes wire bytes the parser must see before it will emit a frame

import type { Frame } from "./geometry.ts";
import { FRAME_LEN, GATE_A, GATE_B, reportKey } from "./geometry.ts";
import type { Report } from "./geometry.ts";
import type { Ring, RingStats } from "./ring.ts";

export interface Emit {
	report: Report;
	/** wire offset of the frame header this report came from, or -1 if the parser cannot say */
	at: number;
	/** true when the parser accepted the frame without any structural cross-check */
	unverified: boolean;
}

export interface Counters {
	bytesIn: number;
	emits: number;
	flushes: number;
	dropped: number;
	compares: number;
	/** peak buffered bytes the parser itself used */
	peakHeld: number;
	/** resync events the parser chose to take */
	resyncs: number;
	/** times the resync budget was exhausted and a full discard was taken */
	budgetExhausted: number;
	/** bytes the parser will not emit a frame without */
	latencyBytes: number;
	/** static bytes of state the parser needs beyond the ring */
	stateBytes: number;
}

export function emptyCounters(): Counters {
	return {
		bytesIn: 0,
		emits: 0,
		flushes: 0,
		dropped: 0,
		compares: 0,
		peakHeld: 0,
		resyncs: 0,
		budgetExhausted: 0,
		latencyBytes: 0,
		stateBytes: 0,
	};
}

export interface Parser {
	readonly name: string;
	readonly counters: Counters;
	/** the receive ring, exposed so the rig can report depth and memset cost */
	readonly ring: Ring;
	/** One byte in. Emits pushed to `out`. */
	push(b: number, out: Emit[]): void;
	reset(): void;
}

export type { RingStats };

export { GATE_A, GATE_B, FRAME_LEN };
export type { Frame, Report };
export { reportKey };
