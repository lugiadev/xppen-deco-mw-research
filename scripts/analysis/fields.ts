// origin: new
// Per-byte distribution + sweep monotonicity probes to validate a field map.
import { readFileSync } from "node:fs";
import { readPcap } from "../bench/usbpcapReader.ts";

const [file, win] = [process.argv[2]!, process.argv[3] ?? "?"];
const ev = readPcap(file).filter((p) => p.isComplete && p.status === 0 && p.transfer === 1 && p.payload.length === 12);
const u16 = (b: Uint8Array, o: number) => b[o]! | (b[o + 1]! << 8);

const perByte: number[][] = Array.from({ length: 12 }, () => []);
for (const e of ev) for (let i = 0; i < 12; i++) perByte[i]!.push(e.payload[i]!);
console.log(`window ${win} n=${ev.length}`);
console.log("byte  min  max  distinct  top");
for (let i = 0; i < 12; i++) {
	const c = new Map<number, number>();
	for (const v of perByte[i]!) c.set(v, (c.get(v) ?? 0) + 1);
	const top = [...c.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, v]) => `${k}:${v}`).join(" ");
	const vals = [...c.keys()].sort((a, b) => a - b);
	console.log(`${i.toString().padStart(4)}  ${vals[0]!.toString().padStart(3)}  ${vals.at(-1)!.toString().padStart(3)}  ${String(c.size).padStart(8)}  ${top}`);
}

// 16-bit word candidates: are bytes 10/11 ever non-zero?
const nz = (i: number) => perByte[i]!.filter((v) => v !== 0).length;
console.log(`\nnonzero counts: b6=${nz(6)} b7=${nz(7)} b8=${nz(8)} b9=${nz(9)} b10=${nz(10)} b11=${nz(11)}`);
console.log(`b7 & 0x80 count=${perByte[7]!.filter((v) => v & 0x80).length} b7 & 0x60=${perByte[7]!.filter((v) => v & 0x60).length} b7&0xe0=${perByte[7]!.filter((v)=>v&0xe0).length}`);
console.log(`b10 max=${Math.max(...perByte[10]!)} b11 max=${Math.max(...perByte[11]!)}`);

// Coordinate plausibility: ranges and step sizes under the assumed LE16 map.
const X = ev.map((e) => u16(e.payload, 2));
const Y = ev.map((e) => u16(e.payload, 4));
const P = ev.map((e) => u16(e.payload, 6));
console.log(`\nX range ${Math.min(...X)}..${Math.max(...X)} span ${Math.max(...X) - Math.min(...X)}`);
console.log(`Y range ${Math.min(...Y)}..${Math.max(...Y)} span ${Math.max(...Y) - Math.min(...Y)}`);
console.log(`P range ${Math.min(...P)}..${Math.max(...P)}`);
// monotonic run score: fraction of adjacent steps in the dominant sign direction
function mono(a: number[]) {
	let up = 0, down = 0, flat = 0, jit = 0;
	for (let i = 1; i < a.length; i++) { const d = a[i]! - a[i - 1]!; if (d > 0) up++; else if (d < 0) down++; else flat++; if (Math.abs(d) > 512) jit++; }
	return { up, down, flat, big: jit };
}
console.log(`X steps ${JSON.stringify(mono(X))}`);
console.log(`Y steps ${JSON.stringify(mono(Y))}`);
// if the sweep is diagonal, the product of steps should have one dominant sign
let same = 0, opp = 0;
for (let i = 1; i < X.length; i++) { const dx = X[i]! - X[i - 1]!, dy = Y[i]! - Y[i - 1]!; if (dx * dy > 0) same++; else if (dx * dy < 0) opp++; }
console.log(`dx*dy same=${same} opp=${opp}`);

// byte-order check: BE interpretation should be far less smooth (bigger steps) than LE if LE is right
function smooth(a: number[]) { let s = 0; for (let i = 1; i < a.length; i++) s += Math.abs(a[i]! - a[i - 1]!); return s / (a.length - 1); }
const Xbe = ev.map((e) => (e.payload[2]! << 8) | e.payload[3]!);
const Ybe = ev.map((e) => (e.payload[4]! << 8) | e.payload[5]!);
console.log(`mean |step| LE X=${smooth(X).toFixed(2)} Y=${smooth(Y).toFixed(2)} | BE X=${smooth(Xbe).toFixed(2)} Y=${smooth(Ybe).toFixed(2)}`);
