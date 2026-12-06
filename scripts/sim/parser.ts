// origin: new — a transcription of `sub_800990C`, the USART2 frame parser.
//
// Shape, from the listing:
//
//   LDRSB buf[0]                     ; the first byte is read SIGNED
//   if (buf[0] >= 0 && ctx[0] == 0)  { flush; return; }        ; data with no session
//   if (count < 9) return;                                     ; gate A
//   if (ctx[0] != 0) { ...handshake, needs 13...; flush; }      ; not modelled: steady state only
//   if (buf[0] == 0xA0) { copy 10, hex 3, flush; return; }      ; the 0xA0 path, acts on 9
//   if (count < 10) return;                                    ; the dispatch gate
//   58-case TBB over buf[0]-0xC0, 26 of which fall to the drop path
//
// The model runs the steady state the firmware is in all session long: `ctx[0] == 0` after the
// handshake clears it. The handshake itself is a one-shot at pen-open and does not affect cadence.
//
// Reported classes are the values the merge block stores into `ctx[7]`; several digitiser type
// bytes collapse onto one class, which is the parser's own behaviour, not a simplification here.

import type { RingBuffer } from "./ring";

export type Outcome =
	| { kind: "wait" }
	| { kind: "flushed"; reason: "noSession" | "droppedType" | "a0" }
	| { kind: "report"; reportClass: string; typeByte: number };

/**
 * The 58-case dispatch, indexed by `buf[0] - 0xC0`. `null` is the common `loc_8009920` target —
 * flush and return, nothing written. Values are the report class stored into `ctx[7]`.
 */
const DISPATCH: (string | null)[] = [
	"A0", "A1", "A2", "A3", "A4", "A5", null, null, // C0..C7
	"A6", "A7", null, null, null, null, null, null, // C8..CF
	"E0", "E1", "E0", "E1", "E0", "E1", null, null, // D0..D7
	"E0", "E1", null, null, null, null, null, null, // D8..DF
	"A0", "A1", "22", "23", "A2", "A3", null, null, // E0..E7
	"A4", "A5", null, null, null, null, null, null, // E8..EF
	"A8", "A9", "60", "61", "60", "61", null, null, // F0..F7
	"60", "61", // F8, F9
];

export const DROPPED_TYPES = DISPATCH.filter((x) => x === null).length;

/**
 * Run one parse attempt over the buffered bytes. Faithful to the instruction order in `sub_800990C`,
 * including that a flush happens on every path that consumes a frame and on the drop paths.
 */
export function parse(ring: RingBuffer, count: number, gateABytes: number, gateBytes: number): Outcome {
	const b0 = ring.at(0);

	// LDRSB: bit 7 clear means a data byte rather than a header.
	if (b0 < 0x80) return { kind: "flushed", reason: "noSession" };
	if (count < gateABytes) return { kind: "wait" };

	if (b0 === 0xa0) return { kind: "flushed", reason: "a0" };

	if (count < gateBytes) return { kind: "wait" };

	const slot = b0 - 0xc0;
	const cls = slot >= 0 && slot < DISPATCH.length ? DISPATCH[slot] : b0 === 0x80 ? "C0" : null;
	if (cls === null || cls === undefined) return { kind: "flushed", reason: "droppedType" };
	return { kind: "report", reportClass: cls, typeByte: b0 };
}
