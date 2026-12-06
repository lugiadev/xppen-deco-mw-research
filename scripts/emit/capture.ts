// origin: new — read the 12-byte EP 0x83 payloads out of a P1 USBPcap capture, in arrival order.
//
// scripts/sim/observe.ts answers "how often". This answers "with what", which is what an emission
// architecture has to work with. Read-only; the captures are immutable artifacts.
//
// The timestamps here are USBPcap's URB completion times, stamped in the kernel below HidUsb. They
// are a host observation of when a transfer finished, not when the firmware called the sender and
// not when the digitiser scanned. Every age computed downstream from this clock is an emission-side
// age with a constant host offset that cancels between architectures and does not cancel absolutely.

import { readFileSync } from "node:fs";

const LINKTYPE_USBPCAP = 249;

export interface Payload {
	/** Host completion timestamp, microseconds. */
	tUs: number;
	/** Exactly 12 bytes, the endpoint's wMaxPacketSize. */
	b: Uint8Array;
}

const u16 = (b: Uint8Array, o: number): number => b[o]! | (b[o + 1]! << 8);
const u32 = (b: Uint8Array, o: number): number =>
	(b[o]! | (b[o + 1]! << 8) | (b[o + 2]! << 16) | (b[o + 3]! << 24)) >>> 0;

export function readPenPayloads(file: string, endpoint = 0x83): Payload[] {
	const fileBuf = new Uint8Array(readFileSync(file));
	if (fileBuf.length < 24) throw new Error(`${file}: shorter than the pcap global header`);
	const dv = new DataView(fileBuf.buffer, fileBuf.byteOffset, fileBuf.byteLength);
	const magic = dv.getUint32(0, true);
	const ns = magic === 0xa1b23c4d || magic === 0x4d3cb2a1;
	if (![0xa1b2c3d4, 0xa1b23c4d, 0xd4c3b2a1, 0x4d3cb2a1].includes(magic))
		throw new Error(`${file}: unsupported pcap magic 0x${magic.toString(16)}`);
	if (u32(fileBuf, 20) !== LINKTYPE_USBPCAP) throw new Error(`${file}: not a USBPcap link type`);

	const out: Payload[] = [];
	let off = 24;
	while (off + 16 <= fileBuf.length) {
		const sec = u32(fileBuf, off);
		const sub = u32(fileBuf, off + 4);
		const incl = u32(fileBuf, off + 8);
		off += 16;
		if (off + incl > fileBuf.length) break;
		if (incl >= 27) {
			const hdrLen = u16(fileBuf, off);
			const status = u32(fileBuf, off + 10);
			const info = fileBuf[off + 16]!;
			const ep = fileBuf[off + 21]!;
			const transfer = fileBuf[off + 22]!;
			const dlen = u32(fileBuf, off + 23);
			const avail = Math.max(0, Math.min(dlen, incl - hdrLen));
			const isComplete = (info & 0x01) === 1;
			if (isComplete && status === 0 && transfer === 1 && ep === endpoint && avail === 12) {
				const tUs = sec * 1_000_000 + (ns ? Math.round(sub / 1000) : sub);
				out.push({ tUs, b: fileBuf.slice(off + hdrLen, off + hdrLen + 12) });
			}
		}
		off += incl;
	}
	return out;
}

// ---- field layout -----------------------------------------------------------------------------
// [0] reserved/0, [1] type, [2..3] X, [4..5] Y, [6..7] pressure, [8..9] tilt, [10..11] unused.
// Little-endian 16-bit fields. The absolute coordinate space is 5080 LPI = 200 units/mm over a
// 203.2 x 127.0 mm active area, so the transport domain is X 0..40640, Y 0..25400.

/** Raw units per millimetre: 5080 lines per inch / 25.4. */
export const UNITS_PER_MM = 200;
export const ACTIVE_MM = { x: 203.2, y: 127.0 } as const;

export interface Report {
	/** Report tag: 0xa0 hover / 0xa1 tip / 0xc0 out-of-range / others per the dispatch table. */
	type: number;
	x: number;
	y: number;
	pressure: number;
	tiltX: number;
	tiltY: number;
	/** Bytes 10..11 — zero in every captured report. The two free bytes. */
	aux: number;
}

export function decode(b: Uint8Array): Report {
	if (b.length !== 12) throw new Error(`report is ${b.length} bytes, expected 12`);
	return {
		type: b[1]!,
		x: u16(b, 2),
		y: u16(b, 4),
		pressure: u16(b, 6),
		tiltX: b[8]!,
		tiltY: b[9]!,
		aux: u16(b, 10),
	};
}

export function encode(r: Report): Uint8Array {
	const b = new Uint8Array(12);
	b[1] = r.type & 0xff;
	b[2] = r.x & 0xff;
	b[3] = (r.x >> 8) & 0xff;
	b[4] = r.y & 0xff;
	b[5] = (r.y >> 8) & 0xff;
	b[6] = r.pressure & 0xff;
	b[7] = (r.pressure >> 8) & 0xff;
	b[8] = r.tiltX & 0xff;
	b[9] = r.tiltY & 0xff;
	b[10] = r.aux & 0xff;
	b[11] = (r.aux >> 8) & 0xff;
	return b;
}

/** True when the report carries no in-range contact: pen lifted or outside the scan area. */
export function isOutOfRange(r: Report): boolean {
	return r.type === 0xc0 || (r.pressure === 0 && r.type !== 0xa0);
}

export const toMm = (units: number): number => units / UNITS_PER_MM;

export function distanceMm(a: Report, b: Report): number {
	const dx = toMm(a.x - b.x);
	const dy = toMm(a.y - b.y);
	return Math.hypot(dx, dy);
}

if (import.meta.main) {
	const files = process.argv.slice(2);
	if (!files.length) {
		console.error("usage: bun scripts/emit/capture.ts <capture.pcap ...>");
		process.exit(2);
	}
	for (const f of files) {
		const p = readPenPayloads(f);
		const types = new Map<number, number>();
		for (const x of p) types.set(x.b[1]!, (types.get(x.b[1]!) ?? 0) + 1);
		const rep = p.map((x) => decode(x.b));
		const xs = rep.map((r) => r.x);
		const ys = rep.map((r) => r.y);
		const aux = new Set(rep.map((r) => r.aux));
		console.log(`== ${f.split(/[\\/]/).pop()}`);
		console.log(`   n=${p.length} types=${[...types.entries()].map(([k, v]) => `0x${k.toString(16)}x${v}`).join(" ")}`);
		console.log(`   X=${Math.min(...xs)}..${Math.max(...xs)} Y=${Math.min(...ys)}..${Math.max(...ys)} auxValues=${aux.size}`);
		for (const x of p.slice(0, 3)) console.log(`   ${(x.tUs / 1000).toFixed(3)}ms ${[...x.b].map((v) => v.toString(16).padStart(2, "0")).join(" ")}`);
	}
}
