// origin: new
// Minimal, second-opinion USBPcap (.pcap) reader. Written from the USBPcap header layout,
// importing nothing from scripts/bench/parseUsbpcap.ts: the point is an independent decode.
// Read-only, zero device I/O.
import { readFileSync } from "node:fs";

const LINKTYPE_USBPCAP = 249;

export interface Urbpkt {
	/** pcap record index, 0-based */
	rec: number;
	/** capture timestamp, microseconds */
	tUs: number;
	irpId: bigint;
	status: number;
	function: number;
	info: number;
	bus: number;
	device: number;
	endpoint: number;
	transfer: number;
	/** true = device->host ("completion" of an IN URB) */
	isComplete: boolean;
	payload: Uint8Array;
}

const u16 = (b: Uint8Array, o: number): number => b[o]! | (b[o + 1]! << 8);
const u32 = (b: Uint8Array, o: number): number =>
	(b[o]! | (b[o + 1]! << 8) | (b[o + 2]! << 16) | (b[o + 3]! << 24)) >>> 0;
const hex = (b: Uint8Array): string => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");

export function readPcap(file: string): Urbpkt[] {
	const buf = readFileSync(file);
	if (buf.length < 24) throw new Error(`${file}: shorter than pcap global header`);
	const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
	const magic = dv.getUint32(0, true);
	// USBPCapCMD writes classic microsecond pcap on Windows.
	const ns = magic === 0xa1b23c4d || magic === 0x4d3cb2a1;
	if (![0xa1b2c3d4, 0xa1b23c4d, 0xd4c3b2a1, 0x4d3cb2a1].includes(magic))
		throw new Error(`${file}: unsupported pcap magic 0x${magic.toString(16)}`);
	const link = dv.getUint32(20, true);
	if (link !== LINKTYPE_USBPCAP) throw new Error(`${file}: linktype ${link} != ${LINKTYPE_USBPCAP}`);

	const out: Urbpkt[] = [];
	let off = 24;
	let rec = 0;
	while (off + 16 <= buf.length) {
		const sec = u32(buf, off);
		const sub = u32(buf, off + 4);
		const incl = u32(buf, off + 8);
		off += 16;
		if (off + incl > buf.length) break; // truncated tail: stop, count it upstream
		// USBPCAP_BUFFER_PACKET_HEADER: 27 bytes; EXTENDED adds controlStage -> 28.
		const hdrLen = u16(buf, off);
		if (hdrLen >= 27 && hdrLen <= 64 && hdrLen <= incl) {
			const irpId = dv.getBigUint64(off + 2, true);
			const status = u32(buf, off + 10);
			const fn = u16(buf, off + 14);
			const info = buf[off + 16]!;
			const bus = u16(buf, off + 17);
			const device = u16(buf, off + 19);
			const endpoint = buf[off + 21]!;
			const transfer = buf[off + 22]!;
			const dlen = u32(buf, off + 23);
			const body = off + hdrLen;
			const avail = Math.min(dlen, Math.max(0, incl - hdrLen));
			out.push({
				rec: rec++,
				tUs: sec * 1_000_000 + (ns ? Math.round(sub / 1000) : sub),
				irpId,
				status,
				function: fn,
				info,
				bus,
				device,
				endpoint,
				transfer,
				// info bit0 == 1 -> PDO->FDO, i.e. the URB came back from the device.
				isComplete: (info & 0x01) === 1,
				payload: buf.subarray(body, body + avail) as unknown as Uint8Array,
			});
		}
		off += incl;
	}
	return out;
}
