// origin: new — wire encoding for the two free report bytes (indices 10 and 11).
//
// The report descriptor for MI_02 (`0x2000004C`) already declares Report Count 0x0B = 11
// one-byte input fields after the ID, so the wire packet is 12 bytes and every host already
// receives both of these bytes. The firmware builds them as a literal zero (`STRB R3,[R4,#0xA]`
// with R3 = 0 at 0x080069C8) and never writes index 11 at all; 9677 of 9677 captured reports
// carry 0x00 in both.
//
// A scheme is a mapping from firmware counters to those two bytes. Nothing here touches the
// report descriptor, the endpoint size or the packet length.

/** The counters a scheme may publish. Every field is a plain unsigned integer. */
export interface Counters {
	/** Reports built, monotonically increasing. Wraps at the scheme's seq width. */
	seq: number;
	/** Bytes received and then discarded without producing a report. */
	waste: number;
	/** Ring clears caused by the 0xFF count sentinel (`sub_8007108`), a subset of waste. */
	flush: number;
	/** Device-clock timestamp, microseconds. */
	tsUs: number;
}

export type Scheme = "seq8" | "waste8" | "flush8" | "ts16" | "pair88" | "pair79";

export interface Packed {
	b10: number;
	b11: number;
}

const u8 = (v: number): number => v & 0xff;

/**
 * Pack counters into report bytes 10 and 11.
 *
 * `pair79` is the recommended layout: 7 bits of report sequence in `b10[6:0]`, and 9 bits of
 * wasted-byte count split as `b10[7]` (high bit) and `b11` (low eight). Both halves of the
 * wasted-byte count move together, so a torn read across two reports is detectable.
 */
export function pack(scheme: Scheme, c: Counters): Packed {
	switch (scheme) {
		case "seq8":
			return { b10: u8(c.seq), b11: 0 };
		case "waste8":
			return { b10: u8(c.waste), b11: 0 };
		case "flush8":
			return { b10: u8(c.flush), b11: 0 };
		case "ts16":
			return { b10: u8(c.tsUs), b11: u8(c.tsUs >> 8) };
		case "pair88":
			return { b10: u8(c.seq), b11: u8(c.waste) };
		case "pair79":
			return { b10: (c.seq & 0x7f) | ((c.waste >> 8) & 1) << 7, b11: u8(c.waste) };
	}
}

export interface Unpacked {
	seq?: number;
	waste?: number;
	flush?: number;
	tsUs?: number;
}

export function unpack(scheme: Scheme, b10: number, b11: number): Unpacked {
	switch (scheme) {
		case "seq8":
			return { seq: b10 };
		case "waste8":
			return { waste: b10 };
		case "flush8":
			return { flush: b10 };
		case "ts16":
			return { tsUs: b10 | (b11 << 8) };
		case "pair88":
			return { seq: b10, waste: b11 };
		case "pair79":
			return { seq: b10 & 0x7f, waste: ((b10 >> 7) & 1) << 8 | b11 };
	}
}

/** Delta of a wrapping counter, in the counter's own modulus. */
export function delta(prev: number, next: number, mod: number): number {
	return ((next - prev) % mod + mod) % mod;
}

export const MODULUS: Record<string, { seq: number; waste: number }> = {
	seq8: { seq: 256, waste: 0 },
	waste8: { seq: 0, waste: 256 },
	flush8: { seq: 0, waste: 0 },
	ts16: { seq: 0, waste: 0 },
	pair88: { seq: 256, waste: 256 },
	pair79: { seq: 128, waste: 512 },
};

export interface Horizon {
	scheme: Scheme;
	/** Milliseconds until the sequence counter repeats. */
	seqMs: number | null;
	/** Bytes of waste per report interval that make the waste counter repeat. */
	wasteFrames: number | null;
	/** Milliseconds until the 16-bit microsecond timestamp repeats. */
	tsMs: number | null;
}

/**
 * Wrap horizons. The sequence horizon scales with the report rate; the waste horizon does not —
 * waste only grows when the firmware throws bytes away, so 9 bits cover a whole report interval
 * of continuous discarding.
 */
export function horizon(scheme: Scheme, reportsPerSecond: number, frameBytes: number): Horizon {
	const m = MODULUS[scheme]!;
	const seqMs = m.seq ? (m.seq / reportsPerSecond) * 1000 : null;
	const wasteFrames = m.waste ? m.waste / frameBytes : null;
	return { scheme, seqMs, wasteFrames, tsMs: scheme === "ts16" ? 65536 / 1000 : null };
}
