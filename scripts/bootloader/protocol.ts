// origin: new — host-side implementation of the AT32F415 HID bootloader frame protocol.
//
// Every constant and every branch here is taken from the bootloader image
// (artifacts/blobs/deco-mw/ic902-main-f6e8eb565043.bin, base 0x08000000). Addresses in comments are
// the firmware address the behaviour was decoded from.
//
// Frame on the wire (both directions):  SOF | escaped(payload ‖ crc16_le(payload)) | EOF
//   SOF  = 0x01  (decoder 0x08002C4A: outside a frame it zeroes the accumulator index)
//   EOF  = 0x04  (decoder 0x08002C70: ends the frame, triggers the CRC compare at 0x08002CB0)
//   ESC  = 0x10  (decoder 0x08002C5E; encoder escape set {0x01,0x04,0x10} at 0x080031E4/0x080031EC)
//   CRC  = CRC-16/XMODEM, poly 0x1021 init 0, nibble table at 0x0800324A, computed over the payload
//          only, appended little-endian at 0x080031B6/0x080031C8.

export const SOF = 0x01;
export const EOF = 0x04;
export const ESC = 0x10;

/** One HID report, both directions (enumeration: In=64 / Out=64). */
export const REPORT_SIZE = 64;

/**
 * Decoder accumulator ceiling: at 0x08002C2E the index is compared with 0x3E8 and silently
 * restarted at 0 before the next byte is stored. A frame whose unescaped length reaches 1000 bytes
 * wraps and is then rejected by its own CRC. Keep frames well under it.
 */
export const ACCUMULATOR_LIMIT = 0x3e8;

/** Firmware escape set, built as (1 << b) & 0x10012 for b <= 0x10 at 0x080031E4..0x080031EC. */
const ESCAPE_MASK = 0x10012;

export const CMD = {
	info: 1,
	erase: 2,
	program: 3,
	rangeCrc: 4,
	finalize: 5,
} as const;

export type Command = (typeof CMD)[keyof typeof CMD];

let tableCache: Uint16Array | null = null;

/**
 * The 16-entry nibble table at 0x0800324A, regenerated instead of read so the value in the image
 * and the value in the host can be compared by a test.
 */
export function nibbleTable(): Uint16Array {
	if (tableCache) return tableCache;
	const t = new Uint16Array(16);
	for (let i = 0; i < 16; i++) {
		let c = i << 12;
		for (let b = 0; b < 4; b++) c = c & 0x8000 ? ((c << 1) ^ 0x1021) & 0xffff : (c << 1) & 0xffff;
		t[i] = c;
	}
	tableCache = t;
	return t;
}

/**
 * Bit-for-bit the firmware routine (0x080025AC): half a table step per nibble, high nibble first,
 * so a byte is fed MSB-first. Equivalent to CRC-16/XMODEM with init 0.
 */
export function crc16(bytes: Uint8Array, init = 0): number {
	const t = nibbleTable();
	let crc = init & 0xffff;
	for (const byte of bytes) {
		crc = (((crc << 4) & 0xffff) ^ t[((crc >> 12) ^ (byte >> 4)) & 0xf]) & 0xffff;
		crc = (((crc << 4) & 0xffff) ^ t[((crc >> 12) ^ (byte & 0xf)) & 0xf]) & 0xffff;
	}
	return crc;
}

/** CRC-16/XMODEM reference, used only to cross-check `crc16` in tests. */
export function crc16Reference(bytes: Uint8Array): number {
	let crc = 0;
	for (const byte of bytes) {
		crc ^= byte << 8;
		for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
	}
	return crc;
}

function needsEscape(byte: number): boolean {
	return byte <= 0x10 && ((1 << byte) & ESCAPE_MASK) !== 0;
}

/** Encoder half of the pair, mirroring 0x080031D0..0x08003208. */
export function escapePayload(bytes: Uint8Array): Uint8Array {
	const out: number[] = [];
	for (const byte of bytes) {
		if (needsEscape(byte)) out.push(ESC);
		out.push(byte);
	}
	return Uint8Array.from(out);
}

/**
 * Decoder half, mirroring 0x08002C22..0x08002C94. Returns null while an escape is pending, which is
 * exactly what the firmware does between reports (the pending flag lives in RAM at 0x2000027C and
 * survives the report boundary).
 */
export function unescapePayload(bytes: Uint8Array, pending = false): { bytes: Uint8Array; pending: boolean } {
	const out: number[] = [];
	let esc = pending;
	for (const byte of bytes) {
		if (esc) {
			out.push(byte);
			esc = false;
		} else if (byte === ESC) {
			esc = true;
		} else {
			out.push(byte);
		}
	}
	return { bytes: Uint8Array.from(out), pending: esc };
}

/** Host frame builder: SOF, escaped payload with its CRC trailer, EOF. */
export function buildFrame(payload: Uint8Array): Uint8Array {
	const crc = crc16(payload);
	const body = new Uint8Array(payload.length + 2);
	body.set(payload, 0);
	body[payload.length] = crc & 0xff;
	body[payload.length + 1] = (crc >> 8) & 0xff;
	const escaped = escapePayload(body);
	const frame = new Uint8Array(escaped.length + 2);
	frame[0] = SOF;
	frame.set(escaped, 1);
	frame[frame.length - 1] = EOF;
	if (body.length > ACCUMULATOR_LIMIT) {
		throw new Error(
			`frame accumulates ${body.length} bytes; the decoder discards at ${ACCUMULATOR_LIMIT} (0x08002C2E)`,
		);
	}
	return frame;
}

/**
 * Split a frame into 64-byte OUT reports. The trailing bytes of the last report are padding: 0x01 is
 * chosen because an unescaped SOF outside a frame is the only byte that resets the accumulator
 * index (0x08002C96) — it is a no-op there, where a 0x04 pad would run a doomed CRC compare.
 */
export function splitReports(frame: Uint8Array, pad = SOF): Uint8Array[] {
	const reports: Uint8Array[] = [];
	for (let i = 0; i < frame.length; i += REPORT_SIZE) {
		const report = new Uint8Array(REPORT_SIZE).fill(pad);
		report.set(frame.subarray(i, Math.min(i + REPORT_SIZE, frame.length)), 0);
		reports.push(report);
	}
	return reports;
}

/**
 * Parse one 64-byte IN report. Returns the verified payload of the first complete frame, or null.
 *
 * The device sends a full 64-byte report and does not clear its TX buffer first (0x080031A0 writes
 * into 0x200015A4 and leaves the rest alone), so everything after the first EOF is stale bytes from
 * an earlier reply. They are discarded here, never parsed.
 */
export function parseReport(report: Uint8Array): Uint8Array | null {
	let i = 0;
	while (i < report.length && report[i] !== SOF) i++;
	if (i >= report.length) return null;
	i++;
	const body: number[] = [];
	let esc = false;
	for (; i < report.length; i++) {
		const byte = report[i];
		if (esc) {
			body.push(byte);
			esc = false;
		} else if (byte === ESC) {
			esc = true;
		} else if (byte === EOF) {
			if (body.length < 3) return null; // 0x08002CA2: idx < 2 is ignored, nothing is dispatched
			const payload = Uint8Array.from(body.slice(0, body.length - 2));
			const stored = body[body.length - 2] | (body[body.length - 1] << 8);
			return crc16(payload) === stored ? payload : null;
		} else {
			body.push(byte);
		}
	}
	return null;
}

// ---------------------------------------------------------------------------------------------
// Payload codecs. Request layouts are read from the dispatcher at 0x08002CF0 and its cases.
// ---------------------------------------------------------------------------------------------

export function infoRequest(): Uint8Array {
	return Uint8Array.of(CMD.info);
}

/** cmd 2 sends no operands; the 111-page window is hard-coded at 0x08002D28. */
export function eraseRequest(): Uint8Array {
	return Uint8Array.of(CMD.erase);
}

/** cmd 5 sends no operands. */
export function finalizeRequest(): Uint8Array {
	return Uint8Array.of(CMD.finalize);
}

/**
 * cmd 4: address at payload[1..4] (0x08002E22, LDR) and a 16-bit length at payload[5..6]
 * (0x08002E1E, LDRH.W). The 16-bit read is why a request for 0x20000 asks for zero bytes.
 */
export function rangeCrcRequest(address: number, length: number): Uint8Array {
	if (!Number.isInteger(address) || address < 0 || address > 0xffffffff) throw new Error("address must be a u32");
	if (!Number.isInteger(length) || length < 0 || length > 0xffff) {
		throw new Error(`length ${length} does not survive the 16-bit field at 0x08002E1E (max 0xFFFF)`);
	}
	const p = new Uint8Array(7);
	p[0] = CMD.rangeCrc;
	new DataView(p.buffer).setUint32(1, address, true);
	new DataView(p.buffer).setUint16(5, length, true);
	return p;
}

/** cmd 3: payload[0] = 3, payload[1..] = the record stream (see hexrecords.ts). */
export function programRequest(records: Uint8Array): Uint8Array {
	const p = new Uint8Array(records.length + 1);
	p[0] = CMD.program;
	p.set(records, 1);
	return p;
}

export interface InfoReply {
	cmd: number;
	status: number;
	state: number;
}

/**
 * cmd 1 replies with a 3-byte payload {1, status, state} (0x08002D0A: len 3, 0x08002D10 writes
 * 0x0001 over bytes 3..4).
 */
export function parseInfoReply(payload: Uint8Array): InfoReply {
	if (payload[0] !== CMD.info) throw new Error(`expected cmd 1 reply, got ${payload[0]}`);
	if (payload.length !== 3) throw new Error(`cmd 1 reply is 3 bytes, got ${payload.length}`);
	return { cmd: payload[0], status: payload[1], state: payload[2] };
}

/**
 * cmd 4 replies with a 3-byte payload {4, crc_lo, crc_hi} (0x08002E2E: len 3, crc stored at
 * bytes 3..4). 16 bits is the whole checksum.
 */
export function parseRangeCrcReply(payload: Uint8Array): number {
	if (payload[0] !== CMD.rangeCrc) throw new Error(`expected cmd 4 reply, got ${payload[0]}`);
	if (payload.length !== 3) throw new Error(`cmd 4 reply is 3 bytes, got ${payload.length}`);
	return payload[1] | (payload[2] << 8);
}

/**
 * cmd 2 replies with a ONE-byte payload {2}. The `STRB R0,[R5,#3]` at 0x08002D32 writes a second
 * byte that the length field (R4 = 1 at 0x08002D1C) never includes, so it is not on the wire.
 */
export function parseEraseReply(payload: Uint8Array): void {
	if (payload.length !== 1 || payload[0] !== CMD.erase) {
		throw new Error(`cmd 2 reply is the single byte 0x02, got [${[...payload].join(", ")}]`);
	}
}

/**
 * Command 3's only reply: len 1, payload {3} (0x08002E3A..0x08002E42). The same reply is produced
 * by the record loop's exit, whether the records were written or silently skipped, so it is an
 * acknowledgement of the frame and nothing else.
 */
export function parseProgramReply(payload: Uint8Array): void {
	if (payload.length !== 1 || payload[0] !== CMD.program) {
		throw new Error(`cmd 3 guard reply is the single byte 0x03, got [${[...payload].join(", ")}]`);
	}
}
