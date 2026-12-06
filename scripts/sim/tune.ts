// origin: new — tune the model against the P1 window A capture, then cross-check on window B.
//
//   bun scripts/sim/tune.ts
//
// The observation is a host fact: 2534 EP 0x83 completions in 12.010 s, mean gap 4.741 ms, gaps on
// the 1 ms frame grid. The model is a guess about the device. Agreement is not identification: a
// parameter set that matches is a parameter set that has not been excluded yet.

import { readPenCompletions } from "./observe";
import { simulate } from "./model";
import { DEFAULT_PARAMS, type Params, withParams } from "./params";
import { gapsMs, histDistance, msHistogram } from "./stats";

const CAPTURES = {
	A: "artifacts/captures/p1-20261206T020502Z-usbpcap-winA.pcap",
	B: "artifacts/captures/p1-20261206T020502Z-usbpcap-winB.pcap",
};

function observe(file: string): { rate: number; hist: Map<number, number>; n: number } {
	const c = readPenCompletions(file);
	const gaps = gapsMs(c.map((x) => x.tUs));
	const t = c.map((x) => x.tUs);
	return { rate: ((c.length - 1) * 1e6) / (t.at(-1)! - t[0]!), hist: msHistogram(gaps), n: c.length };
}

function rateOf(p: Params): number {
	const r = simulate(p);
	const c = r.completions;
	if (c.length < 2) return 0;
	return ((c.length - 1) * 1e6) / (c.at(-1)! - c[0]!);
}

const obsA = observe(CAPTURES.A);
const obsB = observe(CAPTURES.B);

console.log("=== observed ===");
for (const [k, o] of [
	["A", obsA],
	["B", obsB],
] as const) {
	console.log(
		`  window ${k}: n=${o.n} rate=${o.rate.toFixed(2)} Hz  buckets ${[...o.hist.entries()].sort((a, b) => a[0] - b[0]).map(([m, v]) => `${m}:${v}`).join(" ")}`,
	);
}

interface Row {
	score: number;
	label: string;
	p: Params;
	rate: number;
	tv: number;
	rateB: number;
	tvB: number;
}

const grid = {
	baud: [19200, 21090, 21333, 38400, 115200],
	frameBytes: [9, 10],
	sourceRateHz: [200, 210, 213.33, 216],
	hostJitterMs: [0, 0.5, 0.7, 0.9, 1.1, 1.4, 1.8, 2.4],
	wakeQuantised: [false, true],
	senderMode: ["thread", "isr"] as const,
};

const rows: Row[] = [];
for (const baud of grid.baud) {
	for (const frameBytes of grid.frameBytes) {
		for (const sourceRateHz of grid.sourceRateHz) {
			for (const hostJitterMs of grid.hostJitterMs) {
				for (const wakeQuantised of grid.wakeQuantised) {
					for (const senderMode of grid.senderMode) {
						const p = withParams(DEFAULT_PARAMS, {
							baud,
							frameBytes,
							sourceRateHz,
							hostJitterMs,
							wakeQuantised,
							senderMode,
							runSeconds: 12,
						});
						const r = simulate(p);
						const rate = ((r.completions.length - 1) * 1e6) / (r.completions.at(-1)! - r.completions[0]!);
						const tv = histDistance(msHistogram(gapsMs(r.completions)), obsA.hist);
						const pB = { ...p, seed: 2 };
						const rB = simulate(pB);
						const rateB = ((rB.completions.length - 1) * 1e6) / (rB.completions.at(-1)! - rB.completions[0]!);
						const tvB = histDistance(msHistogram(gapsMs(rB.completions)), obsB.hist);
						const score = Math.abs(rate - obsA.rate) / 5 + tv * 2;
						rows.push({
							score,
							label: `${String(baud).padStart(6)}b ${frameBytes}B N=${String(sourceRateHz).padEnd(6)} hj=${hostJitterMs} wake=${wakeQuantised ? "tick" : "fast"} ${senderMode}`,
							p,
							rate,
							tv,
							rateB,
							tvB,
						});
					}
				}
			}
		}
	}
}

rows.sort((a, b) => a.score - b.score);
console.log(`\n=== ranked over ${rows.length} parameter sets (fit on window A, check on B) ===`);
console.log("  score  | rate A  |  TV A | rate B  |  TV B | set");
for (const r of rows.slice(0, 14)) {
	console.log(
		`  ${r.score.toFixed(3).padStart(5)}  | ${r.rate.toFixed(2).padStart(7)} | ${r.tv.toFixed(3).padStart(5)} | ${r.rateB.toFixed(2).padStart(7)} | ${r.tvB.toFixed(3).padStart(5)} | ${r.label}`,
	);
}
console.log(`  (observed: A ${obsA.rate.toFixed(2)} Hz, B ${obsB.rate.toFixed(2)} Hz)`);

// Histogram shape at the best set, against the observation.
{
	const r = simulate(rows[0]!.p);
	const model = msHistogram(gapsMs(r.completions));
	console.log("\n=== gaps, best set vs window A ===");
	console.log("  bucket | observed | model");
	for (const k of [1, 2, 3, 4, 5, 6, 7, 8]) {
		const o = obsA.hist.get(k) ?? 0;
		const m = model.get(k) ?? 0;
		console.log(`  ${String(k).padStart(6)} | ${String(o).padStart(8)} | ${String(m).padStart(5)}`);
	}
}

// A pass is "rate within 1 Hz and TV distance under 0.10" on both windows.
const pass = rows.filter((r) => Math.abs(r.rate - obsA.rate) < 1 && Math.abs(r.rateB - obsB.rate) < 1 && r.tv < 0.1 && r.tvB < 0.1);
console.log(`\n=== sets that pass both windows (|Δrate| < 1 Hz, TV < 0.10) ===`);
if (!pass.length) console.log("  none");
for (const r of pass.slice(0, 12)) console.log(`  ${r.label}  →  A ${r.rate.toFixed(2)} Hz TV ${r.tv.toFixed(3)}, B ${r.rateB.toFixed(2)} Hz TV ${r.tvB.toFixed(3)}`);

const bauds = new Set(pass.map((r) => r.p.baud));
const frames = new Set(pass.map((r) => r.p.frameBytes));
console.log(`\n  passing baud values: ${[...bauds].sort((a, b) => a - b).join(", ") || "none"}`);
console.log(`  passing frameBytes:  ${[...frames].join(", ") || "none"}`);

const need = obsA.rate * 10 * 10;
console.log(`\n=== the line the observation implies ===`);
console.log(`  ${obsA.rate.toFixed(2)} frames/s x 10 B x 10 bit = ${need.toFixed(0)} bit/s with 10-byte frames`);
console.log(`  the verified 19200 fits ${(19200 / 100).toFixed(2)} frames/s of 10 bytes, and ${(19200 / 90).toFixed(2)} of 9 bytes`);
console.log(`  bytes per frame available at 19200 and ${obsA.rate.toFixed(2)} frames/s: ${(19200 / (10 * obsA.rate)).toFixed(3)}`);

// Sensitivity on the winning region only.
const best = rows[0]!;
console.log(`\n=== sensitivity around the best set (${best.label}) ===`);
console.log("  variant                              rate Hz    TV A");
const base = simulate(best.p);
const baseRate = ((base.completions.length - 1) * 1e6) / (base.completions.at(-1)! - base.completions[0]!);
const variants: [string, Partial<Params>][] = [
	["as fitted", {}],
	["baud -5 %", { baud: Math.round(best.p.baud * 0.95) }],
	["baud +5 %", { baud: Math.round(best.p.baud * 1.05) }],
	["source -5 %", { sourceRateHz: best.p.sourceRateHz * 0.95 }],
	["source +5 %", { sourceRateHz: best.p.sourceRateHz * 1.05 }],
	["host jitter 0", { hostJitterMs: 0 }],
	["host jitter 1.5 ms", { hostJitterMs: 1.5 }],
	["source jitter 0.5 ms", { sourceJitterMs: 0.5 }],
	["wakeQuantised", { wakeQuantised: true }],
	["senderMode isr", { senderMode: "isr" }],
	["fifoDepth 3", { fifoDepth: 3 }],
	["serviceUs 500", { serviceUs: 500 }],
	["frameBytes 9", { frameBytes: 9 }],
	["overrunPolicy drop", { overrunPolicy: "drop" }],
];
for (const [name, over] of variants) {
	const p = withParams(best.p, over);
	const r = simulate(p);
	const rate = ((r.completions.length - 1) * 1e6) / (r.completions.at(-1)! - r.completions[0]!);
	const tv = histDistance(msHistogram(gapsMs(r.completions)), obsA.hist);
	console.log(`  ${name.padEnd(34)} ${rate.toFixed(2).padStart(8)} (${(rate - baseRate).toFixed(2).padStart(6)})  ${tv.toFixed(3)}`);
}
console.log(`\n  best fitted set: ${JSON.stringify({ baud: best.p.baud, frameBytes: best.p.frameBytes, sourceRateHz: best.p.sourceRateHz, hostJitterMs: best.p.hostJitterMs, wakeQuantised: best.p.wakeQuantised, senderMode: best.p.senderMode })}`);
console.log(`  WARNING: every number above is a model prediction, not a measurement.`);
