// origin: new — is report byte 10 and 11 really free?
//
//   bun run scripts/telemetry/freeBytes.ts
//
// Reads the four P1 captures and counts every distinct value in the two bytes the telemetry
// design wants. Read-only: no device, no writes, no artifact modification.

import { readPcap } from "../bench/usbpcapReader.ts";

const CAPTURES = [
	"artifacts/captures/p1-20261206T020502Z-usbpcap-winA.pcap",
	"artifacts/captures/p1-20261206T020502Z-usbpcap-winB.pcap",
	"artifacts/captures/p1-20261206T020502Z-usbpcap-winC.pcap",
	"artifacts/captures/p1-20261206T020502Z-usbpcap-winD.pcap",
];

const counts = (): Map<number, number> => new Map();
const bump = (m: Map<number, number>, k: number): void => void m.set(k, (m.get(k) ?? 0) + 1);
const fmt = (m: Map<number, number>): string =>
	[...m.entries()]
		.sort((a, b) => b[1] - a[1])
		.slice(0, 6)
		.map(([k, v]) => `0x${k.toString(16).padStart(2, "0")}:${v}`)
		.join(" ") || "-";

export interface FreeByteReport {
	reports: number;
	lengths: Map<number, number>;
	id: Map<number, number>;
	b10: Map<number, number>;
	b11: Map<number, number>;
	/** Bit 5 of byte 8, the contact flag, to prove the sample spans hover and tip-down. */
	contactSet: number;
}

export function scan(files: string[] = CAPTURES): FreeByteReport {
	const out: FreeByteReport = { reports: 0, lengths: counts(), id: counts(), b10: counts(), b11: counts(), contactSet: 0 };
	for (const file of files) {
		for (const p of readPcap(file)) {
			if (p.endpoint !== 0x83) continue;
			bump(out.lengths, p.payload.length);
			if (!p.isComplete || p.status !== 0 || p.payload.length !== 12) continue;
			out.reports++;
			bump(out.id, p.payload[0]!);
			bump(out.b10, p.payload[10]!);
			bump(out.b11, p.payload[11]!);
			if ((p.payload[8]! & 0x20) !== 0) out.contactSet++;
		}
	}
	return out;
}

if (import.meta.main) {
	const r = scan();
	console.log(`reports            ${r.reports}`);
	console.log(`payload lengths    ${[...r.lengths.entries()].map(([k, v]) => `${k}B:${v}`).join(" ")}`);
	console.log(`report ID          ${fmt(r.id)}`);
	console.log(`byte 10            ${fmt(r.b10)}`);
	console.log(`byte 11            ${fmt(r.b11)}`);
	console.log(`byte 8 bit 5 set   ${r.contactSet} of ${r.reports}`);
	const free = r.b10.size === 1 && r.b10.has(0) && r.b11.size === 1 && r.b11.has(0);
	console.log(free ? "verdict            both bytes constant 0x00 — free" : "verdict            NOT free, see the histogram");
}
