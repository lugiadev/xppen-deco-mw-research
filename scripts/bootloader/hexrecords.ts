// origin: new — the record stream command 3 carries, encoded and parsed on the host.
//
// Command 3's payload after the command byte is a run of Intel-HEX-shaped records:
//   [len][addr_hi][addr_lo][type][data …][sum8]
// The device's walker is at 0x08002D36..0x08002D9E:
//   len   = payload[i]                    (0x08002D4C, LDRB)
//   type  = payload[i+3]                  (0x08002D56, LDRB into R12)
//   data  = payload[i+4 .. i+4+len)       (0x08002D5A, stored as the write pointer)
//   sum8  = byte sum of len+5 bytes must be 0 mod 256 (0x08002D6A..0x08002D7E)
// A record with a bad sum8 is skipped and the loop continues (0x08002D7E -> 0x08002D46): silence,
// never an error.
//
// Type handling, from the switch at 0x08002D80:
//   0  data            address = extBase + (addr_hi << 8 | addr_lo)
//   4  extended linear extBase = (d0 << 8 | d1) << 16      (0x08002DF2: standard Intel HEX type 04)
//   2  extended segment extBase = (d0 << 8 | d1) << 8       (0x08002E04: NOT the Intel << 4)
//   other               both extended words are zeroed, then the walk continues (0x08002E16)
//
// The write is performed 4 bytes at a time (0x08002DD0 per iteration, pointer and length advanced
// by 4 at 0x08002DDA..0x08002DEE), so a record whose length is not a multiple of 4 leaves a tail
// word assembled from stack bytes (0x08002DB6..0x08002DC2) — encode 4-byte multiples only.

export const RECORD = {
	data: 0,
	extSegment: 2,
	extLinear: 4,
} as const;

export interface HexRecord {
	type: number;
	/** The 16-bit address field, as it sits in the record. */
	offset: number;
	data: Uint8Array;
	/** Trailing byte, chosen so that the whole record sums to 0 mod 256. */
	checksum: number;
}

/** 8-bit sum, the same loop the device runs at 0x08002D6A and at 0x080025EC. */
export function sum8(bytes: Uint8Array, from = 0, to = bytes.length): number {
	let sum = 0;
	for (let i = from; i < to; i++) sum = (sum + bytes[i]) & 0xff;
	return sum;
}

export function encodeRecord(type: number, offset: number, data: Uint8Array): Uint8Array {
	if (data.length > 0xff) throw new Error("record data field is one byte");
	if (offset < 0 || offset > 0xffff) throw new Error("offset must fit 16 bits");
	const out = new Uint8Array(data.length + 5);
	out[0] = data.length;
	out[1] = (offset >> 8) & 0xff;
	out[2] = offset & 0xff;
	out[3] = type;
	out.set(data, 4);
	out[out.length - 1] = (0x100 - (sum8(out, 0, out.length - 1) & 0xff)) & 0xff;
	return out;
}

export interface EncodeOptions {
	/** Data bytes per type-0 record. Must be a multiple of 4. */
	chunk?: number;
}

export interface EncodedPart {
	bytes: Uint8Array;
	/** The flash address this record's data lands on; 0 for a base record. */
	address: number;
}

export interface EncodedStream {
	bytes: Uint8Array;
	/** One entry per record, in wire order. Frames are cut between these, never inside one: the
	 * walker at 0x08002D36 starts at payload[1] and treats whatever it finds there as a record
	 * header, and a record cannot span two frames. */
	parts: EncodedPart[];
	records: number;
}

/**
 * Encode a byte range as the record stream command 3 expects. `start` must be 4-aligned and every
 * record's data length a multiple of 4; both are requirements the device enforces by corrupting the
 * tail word rather than by refusing.
 */
export function encodeRange(start: number, bytes: Uint8Array, options: EncodeOptions = {}): EncodedStream {
	const chunk = options.chunk ?? 32;
	if (chunk % 4 !== 0 || chunk <= 0 || chunk > 0xff) throw new Error("chunk must be a positive multiple of 4, at most 255");
	if (start % 4 !== 0) throw new Error("start must be 4-aligned (the device stores words)");
	if (bytes.length % 4 !== 0) throw new Error("length must be a multiple of 4 (0x08002DB6 pads from the stack)");
	if (bytes.length === 0) return { bytes: new Uint8Array(0), parts: [], records: 0 };

	const parts: EncodedPart[] = [];
	let records = 0;
	let cursor = 0;
	let currentBase = -1;

	while (cursor < bytes.length) {
		const address = start + cursor;
		const base = address & 0xffff0000;
		if (base !== currentBase) {
			const seg = new Uint8Array([(base >>> 24) & 0xff, (base >>> 16) & 0xff]);
			parts.push({ bytes: encodeRecord(RECORD.extLinear, 0, seg), address: 0 });
			records++;
			currentBase = base;
		}
		const room = Math.min(chunk, bytes.length - cursor, 0x10000 - (address & 0xffff));
		const take = room - (room % 4) || 4;
		parts.push({ bytes: encodeRecord(RECORD.data, address & 0xffff, bytes.subarray(cursor, cursor + take)), address });
		records++;
		cursor += take;
	}

	const total = parts.reduce((n, p) => n + p.bytes.length, 0);
	const out = new Uint8Array(total);
	let at = 0;
	for (const p of parts) {
		out.set(p.bytes, at);
		at += p.bytes.length;
	}
	return { bytes: out, parts, records };
}

/** Walk a record stream the way the device does, including the "skip on bad sum" behaviour. */
export function parseRecords(stream: Uint8Array): { records: HexRecord[]; skipped: number; trailer: number } {
	const records: HexRecord[] = [];
	let at = 0;
	let skipped = 0;
	while (at + 5 <= stream.length) {
		const length = stream[at];
		const total = length + 5;
		if (at + total > stream.length) break;
		const slice = stream.subarray(at, at + total);
		if (sum8(slice) !== 0) {
			skipped++;
			at += total;
			continue;
		}
		records.push({
			type: slice[3],
			offset: (slice[1] << 8) | slice[2],
			data: slice.slice(4, 4 + length),
			checksum: slice[slice.length - 1],
		});
		at += total;
	}
	return { records, skipped, trailer: stream.length - at };
}

/** The effective base a type-2 or type-4 record installs, as the device computes it. */
export function extendedBase(type: number, data: Uint8Array): number {
	if (data.length < 2) return 0;
	const value = (data[0] << 8) | data[1];
	if (type === RECORD.extLinear) return (value << 16) >>> 0;
	if (type === RECORD.extSegment) return (value << 8) >>> 0;
	return 0;
}
