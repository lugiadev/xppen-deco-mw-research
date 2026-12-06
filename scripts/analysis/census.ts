// origin: new
// Byte census over EP 0x83 payloads: independent of parseUsbpcap.ts.
// Read-only. Zero device I/O.
import { readFileSync } from "node:fs";
import { readPcap } from "../bench/usbpcapReader.ts";

const files = process.argv.slice(2);
for (const f of files) {
	const pkts = readPcap(f);
	const inComp = pkts.filter((p) => p.isComplete && p.status === 0 && p.transfer === 1 && p.payload.length > 0);
	const ep = new Map<number, number>();
	for (const p of pkts) ep.set(p.endpoint, (ep.get(p.endpoint) ?? 0) + 1);
	const b0 = new Map<number, number>();
	const b1 = new Map<number, number>();
	const len = new Map<number, number>();
	for (const p of inComp) {
		b0.set(p.payload[0]!, (b0.get(p.payload[0]!) ?? 0) + 1);
		b1.set(p.payload[1]!, (b1.get(p.payload[1]!) ?? 0) + 1);
		len.set(p.payload.length, (len.get(p.payload.length) ?? 0) + 1);
	}
	const fmt = (m: Map<number, number>) =>
		[...m.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k.toString(16).padStart(2, "0")}:${v}`).join(" ");
	console.log(`\n=== ${f.split(/[\/]/).pop()} pkts=${pkts.length} inCompletions=${inComp.length}`);
	console.log(`  endpoints  ${[...ep.entries()].map(([k, v]) => `0x${k.toString(16)}:${v}`).join(" ")}`);
	console.log(`  lengths    ${fmt(len)}`);
	console.log(`  byte0      ${fmt(b0)}`);
	console.log(`  byte1      ${fmt(b1)}`);
}
