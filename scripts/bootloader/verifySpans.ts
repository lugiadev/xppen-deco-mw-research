// origin: new — span-by-span write verification using the only instrument the bootloader has.
//
// The bootloader does not verify its own writes. `cmd 3` walks the records, loop-exits at
// 0x08002E3A, and answers {03} for a written record and a skipped one alike; the result of the
// program call is never read (CL-111). So "the device said {03}" is not evidence a byte landed.
//
// `cmd 4` is the exception. It reads the length with `LDRH.W` at 0x08002E1E and returns a CRC the
// device actually computed over flash. That makes it an oracle: the host can ask the device what a
// span contains and compare it against what the image says should be there.
//
// Two constraints are load-bearing:
//
//   1. The length field is 16-bit. 0x20000 truncates to 0x0000 and CRC-of-nothing is 0x0000, which
//      is exactly the {04,00,00} the vendor tool recorded for a whole-image read (CL-14, CL-116
//      row 8). Every span here is therefore capped at 0xFFFF, and 4 KiB in practice so a single
//      failing span names four KiB rather than sixty-four.
//   2. CRC equality is not byte equality. It is 16 bits; a collision is possible. It is still the
//      strongest statement this device can make about its own flash, and it is the difference
//      between a write that has been checked and one that has not.

import { crc16 } from "./protocol";
import { PAGE_SIZE } from "./flash";

/** Largest span the 16-bit length field can carry. Above this the request lies about its length. */
export const MAX_SPAN = 0xffff;
/** Practical span. One 4 KiB span is the same size as one erase page, so a failure localises. */
export const DEFAULT_SPAN = PAGE_SIZE * 4;

export interface Span {
	address: number;
	length: number;
	expected: number;
}

export interface SpanResult extends Span {
	observed: number;
	ok: boolean;
}

/** Split [base, base+size) into spans and precompute the CRC each one must return. */
export function planSpans(image: Uint8Array, base: number, size: number, span = DEFAULT_SPAN): Span[] {
	if (span <= 0 || span > MAX_SPAN) throw new Error(`span ${span} outside 1..${MAX_SPAN}`);
	if (base + size > 0x100000000) throw new Error("range does not fit the address space");
	const out: Span[] = [];
	for (let off = 0; off < size; off += span) {
		const length = Math.min(span, size - off);
		// the length field is 16-bit: refuse rather than truncate silently
		if (length > MAX_SPAN) throw new Error(`span length ${length} does not fit the 16-bit length field`);
		out.push({ address: base + off, length, expected: crc16(image.subarray(off, off + length)) });
	}
	return out;
}

/**
 * The one capability this needs: ask the device for a span's CRC, or null when it said nothing.
 * `Session` in transport.ts already provides it, so verification adds no new wire code.
 */
export interface SpanIo {
	rangeCrc(address: number, length: number): number | null;
}

/**
 * Ask the device for each span's CRC and compare it against the image.
 *
 * Silence on a span is a failure, not a skip: the device answers a CRC or it does not answer, and
 * "did not answer" has never meant "the bytes are fine".
 *
 * `retries` re-asks on silence. It does not re-ask on a mismatch — a wrong CRC is an answer.
 */
export function verifySpans(io: SpanIo, spans: Span[], retries = 2): SpanResult[] {
	return spans.map((s) => {
		let observed: number | null = null;
		for (let attempt = 0; attempt <= retries && observed === null; attempt++) {
			observed = io.rangeCrc(s.address, s.length);
		}
		return { ...s, observed: observed ?? -1, ok: observed !== null && observed === s.expected };
	});
}

export interface VerifySummary {
	ok: boolean;
	spans: number;
	failed: number;
	/** First span that disagreed, for a message that names a page instead of a range. */
	firstFailure: SpanResult | null;
}

export function summarise(results: SpanResult[]): VerifySummary {
	const bad = results.filter((r) => !r.ok);
	return { ok: bad.length === 0, spans: results.length, failed: bad.length, firstFailure: bad[0] ?? null };
}

/** Human-readable, one line, and it never says "verified" when a span was not. */
export function describe(summary: VerifySummary): string {
	if (summary.ok) return `${summary.spans} span(s) match — device flash equals the image, per cmd 4`;
	const f = summary.firstFailure!;
	const seen = f.observed < 0 ? "no reply" : `0x${(f.observed & 0xffff).toString(16).padStart(4, "0")}`;
	return `${summary.failed}/${summary.spans} span(s) disagree; first 0x${f.address.toString(16)} len 0x${f.length.toString(16)} expected 0x${f.expected.toString(16).padStart(4, "0")} got ${seen}`;
}
