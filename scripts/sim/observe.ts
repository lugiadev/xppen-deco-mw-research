// origin: new — read EP 0x83 interrupt-IN completions out of a P1 USBPcap file.
//
// Read-only. This is the fit target, and it is a host observation, not a scan rate: USBPcap stamps
// URB completion in the kernel, below HidUsb. `urb concurrency` in the P1 captures is 2, so the host
// keeps two URBs queued and a completion may be stamped up to a frame late. That delay is a property
// of the host stack and is carried in the model as `hostJitterMs`, not as device behaviour.
//
// Counts are cross-checked against `scripts/bench/captureStats.ts`, an independent parser, in the
// dossier table. Run: bun scripts/sim/observe.ts <capture.pcap ...>

import { readFileSync } from "node:fs";

const LINKTYPE_USBPCAP = 249;

export interface Completion {
	tUs: number;
	bytes: number;
	first: number;
}

const u16 = (b: Uint8Array, o: number): number => b[o]! | (b[o + 1]! << 8);
const u32 = (b: Uint8Array, o: number): number =>
	(b[o]! | (b[o + 1]! << 8) | (b[o + 2]! << 16) | (b[o + 3]! << 24)) >>> 0;

export function readPenCompletions(file: string, endpoint = 0x83): Completion[] {
	const buf = new Uint8Array(readFileSync(file));
	if (buf.length < 24) throw new Error(`${file}: shorter than the pcap global header`);
	const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
	const magic = dv.getUint32(0, true);
	const ns = magic === 0xa1b23c4d || magic === 0x4d3cb2a1;
	if (![0xa1b2c3d4, 0xa1b23c4d, 0xd4c3b2a1, 0x4d3cb2a1].includes(magic))
		throw new Error(`${file}: unsupported pcap magic 0x${magic.toString(16)}`);
	if (u32(buf, 20) !== LINKTYPE_USBPCAP) throw new Error(`${file}: not a USBPcap link type`);

	const out: Completion[] = [];
	let off = 24;
	while (off + 16 <= buf.length) {
		const sec = u32(buf, off);
		const sub = u32(buf, off + 4);
		const incl = u32(buf, off + 8);
		off += 16;
		if (off + incl > buf.length) break;
		if (incl >= 27) {
			const hdrLen = u16(buf, off);
			const status = u32(buf, off + 10);
			const info = buf[off + 16]!;
			const ep = buf[off + 21]!;
			const transfer = buf[off + 22]!;
			const dlen = u32(buf, off + 23);
			const avail = Math.max(0, Math.min(dlen, incl - hdrLen));
			const isComplete = (info & 0x01) === 1;
			if (isComplete && status === 0 && transfer === 1 && ep === endpoint && avail > 0) {
				const tUs = sec * 1_000_000 + (ns ? Math.round(sub / 1000) : sub);
				out.push({ tUs, bytes: avail, first: buf[off + hdrLen] ?? 0 });
			}
		}
		off += incl;
	}
	return out;
}

if (import.meta.main) {
	const files = process.argv.slice(2);
	if (!files.length) {
		console.error("usage: bun scripts/sim/observe.ts <capture.pcap ...>");
		process.exit(2);
	}
	for (const f of files) {
		const c = readPenCompletions(f);
		const gaps: number[] = [];
		for (let i = 1; i < c.length; i++) gaps.push((c[i]!.tUs - c[i - 1]!.tUs) / 1000);
		const span = (c.at(-1)!.tUs - c[0]!.tUs) / 1e6;
		const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length;
		console.log(`== ${f}`);
		console.log(`   completions=${c.length} span=${span.toFixed(3)}s rate=${((c.length - 1) / span).toFixed(2)}Hz meanGap=${mean.toFixed(3)}ms`);
		const h = new Map<number, number>();
		for (const g of gaps) {
			const k = Math.round(g);
			if (k >= 1 && k <= 12) h.set(k, (h.get(k) ?? 0) + 1);
		}
		const line = [...h.entries()].sort((a, b) => a[0] - b[0]).map(([k, v]) => `${k}:${v}`).join(" ");
		console.log(`   1ms buckets ${line}`);
		const bytes = new Map<number, number>();
		for (const x of c) bytes.set(x.bytes, (bytes.get(x.bytes) ?? 0) + 1);
		console.log(`   payload lengths ${[...bytes.entries()].map(([k, v]) => `${k}x${v}`).join(" ")}`);
	}
}
