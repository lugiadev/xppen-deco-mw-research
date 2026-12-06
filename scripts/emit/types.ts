// origin: new — the vocabulary shared by the simulators, the metrics and the reference firmware.
//
// Two clocks appear in this model and they are never interchangeable:
//   tUs       — the instant a complete digitiser frame is available to the parser.
//   slotUs    — a 1 ms USB frame boundary, the only instant the endpoint can be armed.
// The report the host finally holds left the wire one frame after its decision slot. That +1 ms
// is shared by every architecture, including stock, so it cancels in a comparison and does not
// cancel in an absolute age. It is stated wherever a number is quoted.

import type { Report } from "./capture";

/** A complete 10-byte digitiser frame, decoded. */
export interface Sample {
	/** Microseconds. When the last byte of the frame finished arriving. */
	tUs: number;
	/** Raw absolute coordinates, 200 units/mm. */
	x: number;
	y: number;
	pressure: number;
	tiltX: number;
	tiltY: number;
	/** Report class after the dispatch table: 0xa0 hover, 0xa1 tip, 0xc0 out-of-range. */
	type: number;
}

/** One report the emitter decided to send. */
export interface Emit {
	/** Decision slot, microseconds, a multiple of 1000. */
	slotUs: number;
	/** When the report is on the wire: `slotUs + 1000`. */
	wireUs: number;
	report: Report;
	/** The instant the payload asserts it describes. */
	claimUs: number;
	/** Timestamp of the newest sample the payload was built from. */
	srcUs: number;
	/** REAL = a verbatim captured sample. SYNTHETIC = built by arithmetic from samples. */
	origin: Origin;
}

export type Origin = "real" | "synthetic";

/**
 * The contract every architecture implements. The reference C in `reference/emit.c` has exactly
 * this shape, and `parity.test.ts` proves the two agree byte for byte.
 */
export interface Emitter {
	readonly id: string;
	/** Persistent state, bytes. Counted from the C struct. */
	readonly ramBytes: number;
	/** A complete frame landed. Runs in the RX ISR context, so it must be short. */
	onSample(s: Sample): void;
	/** The endpoint is free. Returns the report to arm, or null to leave it unarmed. */
	onOpportunity(slotUs: number): Emit | null;
}

export const SLOT_US = 1000;
export const UNITS_PER_MM = 200;
/** One frame of a 212 Hz digitiser. Used as the staleness reference, never as a rate claim. */
export const NOMINAL_GAP_US = 4716;

export function clamp(v: number, lo: number, hi: number): number {
	return v < lo ? lo : v > hi ? hi : v;
}

/** Truncating (a*b)/d, both languages. C truncates toward zero; so does this. */
export function mulDiv(a: number, b: number, d: number): number {
	if (d === 0) return 0;
	return Math.trunc((a * b) / d);
}

export function outOfRange(tUs: number, claimUs: number, srcUs: number): Emit {
	return {
		slotUs: tUs,
		wireUs: tUs + SLOT_US,
		report: { type: 0xc0, x: 0, y: 0, pressure: 0, tiltX: 0, tiltY: 0, aux: 0 },
		claimUs,
		srcUs,
		origin: "synthetic",
	};
}
