// origin: new — parameter sweeps over the pen-path model.
//
//   bun scripts/sim/sweep.ts            # every table in the dossier
//   bun scripts/sim/sweep.ts baseline   # one section
//
// Every number printed here is a MODEL PREDICTION. None of it is a measurement of XHW-01.

import { simulate, type SimResult } from "./model";
import { DEFAULT_PARAMS, PROVENANCE, type Params, link, withParams } from "./params";
import { DROPPED_TYPES } from "./parser";
import { formatHistogram, gapsMs, histDistance, mean, msHistogram, quantile, stdev } from "./stats";

const OBSERVED_RATE_HZ = 210.91;
const OBSERVED_HIST = new Map<number, number>([
	[1, 2],
	[2, 4],
	[3, 63],
	[4, 1074],
	[5, 888],
	[6, 500],
]);

function rate(result: SimResult): number {
	const c = result.completions;
	if (c.length < 2) return 0;
	return ((c.length - 1) * 1e6) / (c.at(-1)! - c[0]!);
}

function losses(r: SimResult): string {
	const c = r.counters;
	const entries: [string, number][] = [
		["framing", c.framing],
		["ringResync", c.ringResync],
		["noSession", c.noSession],
		["droppedType", c.droppedType],
		["latch", c.latchOverwrite],
		["epBusy", c.epBusy],
	];
	const total = entries.reduce((a, [, v]) => a + v, 0);
	if (!total) return "none";
	return entries
		.filter(([, v]) => v > 0)
		.sort((a, b) => b[1] - a[1])
		.map(([k, v]) => `${k} ${((v / total) * 100).toFixed(0)}%`)
		.join(", ");
}

function dominant(r: SimResult): string {
	const c = r.counters;
	const entries: [string, number][] = [
		["framing", c.framing],
		["ringResync", c.ringResync],
		["noSession", c.noSession],
		["droppedType", c.droppedType],
		["latch", c.latchOverwrite],
		["epBusy", c.epBusy],
	];
	const top = entries.sort((a, b) => b[1] - a[1])[0]!;
	return top[1] ? top[0] : "none";
}

function sectionBaseline(): void {
	const r = simulate(DEFAULT_PARAMS);
	const lk = link(DEFAULT_PARAMS);
	const gaps = gapsMs(r.completions);
	const sorted = [...gaps].sort((a, b) => a - b);
	console.log("\n=== 1. Baseline, everything at its measured value ===");
	console.log(`  wire            ${DEFAULT_PARAMS.baud} 8N1 → ${(lk.bytePeriodUs / 1000).toFixed(4)} ms/byte`);
	console.log(`  frame           ${DEFAULT_PARAMS.frameBytes} B → ${(lk.framePeriodUs / 1000).toFixed(4)} ms → line cap ${lk.maxFrameRateHz.toFixed(2)} frames/s`);
	console.log(`  endpoint        1 report per ${lk.maxReportRateHz.toFixed(0)} ms slot, FIFO ${DEFAULT_PARAMS.fifoDepth}`);
	console.log(`  source          ${DEFAULT_PARAMS.sourceRateHz} Hz, policy ${DEFAULT_PARAMS.overrunPolicy}`);
	console.log(`  offered ${r.counters.framesOffered}, parsed ${r.counters.framesParsed}, emitted ${r.counters.reportsEmitted}, completed ${r.counters.reportsCompleted}`);
	console.log(`  host rate       ${rate(r).toFixed(2)} Hz   mean gap ${mean(gaps).toFixed(3)} ms   p50 ${quantile(sorted, 0.5).toFixed(3)}  p95 ${quantile(sorted, 0.95).toFixed(3)}`);
	console.log(`  loss            ${losses(r)}`);
	console.log(`  flush reasons   noSession ${r.counters.noSession}, droppedType ${r.counters.droppedType}, a0 ${r.counters.a0}, ringResync ${r.counters.ringResync}`);
	console.log(`  dispatch table  ${DROPPED_TYPES} of 58 type bytes drop (measured)`);
}

function sectionSaturation(): void {
	console.log("\n=== 2. Saturation: source rate up, everything else measured ===");
	console.log("  `stale` = frame start → host stamp, p50. A blocked sender samples late and reports fresh data:");
	console.log("  rate falls, age does not. A buffering sender keeps its clock and its backlog becomes age.");
	for (const frameBytes of [10, 9]) {
		console.log(`\n  frameBytes=${frameBytes}  line cap ${(19200 / (10 * frameBytes)).toFixed(2)} frames/s`);
		console.log("   src Hz | host Hz | parsed | stale ms | stale fifo | backlog | dominant | loss mix");
		for (const n of [50, 100, 150, 180, 190, 200, 213, 300, 500, 1000, 2000]) {
			const r = simulate(withParams(DEFAULT_PARAMS, { frameBytes, sourceRateHz: n, runSeconds: 12 }));
			const rf = simulate(withParams(DEFAULT_PARAMS, { frameBytes, sourceRateHz: n, sourceHasFifo: true, runSeconds: 12 }));
			const total = r.counters.framesOffered;
			const lost = total - r.counters.reportsCompleted;
			console.log(
				`  ${String(n).padStart(6)} | ${rate(r).toFixed(2).padStart(7)} | ${String(r.counters.framesParsed).padStart(6)} | ${staleness(r).toFixed(3).padStart(8)} | ${staleness(rf).toFixed(1).padStart(10)} | ${((lost / Math.max(total, 1)) * 100).toFixed(1).padStart(7)} | ${dominant(r).padStart(11)} | ${losses(r)}`,
			);
		}
	}
}

function sectionNativeRates(): void {
	console.log("\n=== 3. If the digitiser's native rate were N Hz ===");
	console.log("  frameBytes 10, both UARTs at the cell baud, source paced on its own clock");
	console.log("  `unreported` mixes discarded frames (policy drop) with frames still queued at t=end (stall).");
	for (const policy of ["stall", "drop"] as const) {
		for (const baud of [19200, 115200, 460800]) {
			const cap = 1e6 / (10 * (10 * 1e6 / baud));
			console.log(`\n  baud ${baud} (${cap.toFixed(1)} frames/s) policy=${policy}`);
			console.log("     N Hz | host Hz | parsed | stale ms | unreported | dominant | loss mix");
			for (const n of [100, 200, 400, 1000, 2000]) {
				const r = simulate(withParams(DEFAULT_PARAMS, { baud, sourceRateHz: n, overrunPolicy: policy, runSeconds: 12 }));
				const total = r.counters.framesOffered;
				const lost = total - r.counters.reportsCompleted;
				console.log(
					`  ${String(n).padStart(6)} | ${rate(r).toFixed(2).padStart(7)} | ${String(r.counters.framesParsed).padStart(6)} | ${staleness(r).toFixed(2).padStart(8)} | ${((lost / Math.max(total, 1)) * 100).toFixed(1).padStart(10)} | ${dominant(r).padStart(11)} | ${losses(r)}`,
				);
			}
		}
	}
}

function sectionLatency(): void {
	console.log("\n=== 4. Where the time goes (baseline, 12 s) ===");
	const r = simulate(withParams(DEFAULT_PARAMS, { runSeconds: 12 }));
	const stage = (pick: (s: (typeof r.stages)[number]) => number): string => {
		const xs = r.stages.map(pick).sort((a, b) => a - b);
		return `p50 ${quantile(xs, 0.5).toFixed(3)}  p95 ${quantile(xs, 0.95).toFixed(3)}  max ${xs.at(-1)!.toFixed(3)}`;
	};
	console.log(`  frame start → frame end on the wire   ${stage((s) => s.parse - s.source)} µs`);
	console.log(`  frame end → flag latch                ${stage((s) => s.latch - s.parse)} µs`);
	console.log(`  latch → thread                        ${stage((s) => s.thread - s.latch)} µs`);
	console.log(`  thread → USB slot                     ${stage((s) => s.slot - s.thread)} µs`);
	console.log(`  slot → host stamp                     ${stage((s) => s.host - s.slot)} µs`);
	console.log(`  TOTAL frame start → host stamp        ${stage((s) => s.host - s.source)} µs`);
}

function staleness(r: SimResult): number {
	const xs = r.stages.map((s) => (s.host - s.source) / 1000);
	return xs.length ? quantile([...xs].sort((a, b) => a - b), 0.5) : Number.NaN;
}

function sectionFit(): void {
	console.log("\n=== 5. Fit to the P1 window A capture (210.91 Hz, 12.010 s) ===");
	console.log("  observed 1 ms buckets " + [...OBSERVED_HIST.entries()].map(([k, v]) => `${k}:${v}`).join(" "));
	const candidates: [string, Partial<Params>][] = [
		["measured set (19200, 10 B)", {}],
		["19200, 9 B, real 10-byte gate", { frameBytes: 9 }],
		["21333 baud, 10 B", { baud: 21333 }],
		["21333 baud, 10 B, host jitter 0.7 ms", { baud: 21333, hostJitterMs: 0.7 }],
		["115200, 10 B", { baud: 115200 }],
	];
	for (const [label, over] of candidates) {
		const r = simulate(withParams(DEFAULT_PARAMS, { ...over, runSeconds: 12 }));
		const h = msHistogram(gapsMs(r.completions));
		console.log(`\n  ${label}`);
		console.log(`    rate ${rate(r).toFixed(2)} Hz (obs ${OBSERVED_RATE_HZ})  TV distance ${histDistance(h, OBSERVED_HIST).toFixed(3)}`);
		console.log(
			"    " +
				[...h.entries()]
					.sort((a, b) => a[0] - b[0])
					.map(([k, v]) => `${k}:${v}`)
					.join(" "),
		);
	}
	console.log("\n  model baseline histogram:\n" + formatHistogram(msHistogram(gapsMs(simulate(withParams(DEFAULT_PARAMS, { runSeconds: 12 })).completions))));
}

function sectionSensitivity(): void {
	console.log("\n=== 6. Sensitivity of the measured-set prediction to each assumed parameter ===");
	const base = simulate(withParams(DEFAULT_PARAMS, { runSeconds: 12 }));
	const baseRate = rate(base);
	console.log(`  baseline ${baseRate.toFixed(2)} Hz, dominant loss ${dominant(base)}`);
	console.log("  parameter                       value        rate Hz    delta   dominant");
	const trials: [keyof Params, unknown][] = [
		["sourceRateHz", 190],
		["sourceRateHz", 240],
		["frameBytes", 9],
		["frameBytes", 12],
		["overrunPolicy", "drop"],
		["wakeQuantised", true],
		["senderMode", "isr"],
		["fifoDepth", 2],
		["serviceUs", 500],
		["sourceJitterMs", 0.5],
		["interFrameBits", 1],
		["hostJitterMs", 1],
		["sourceHasFifo", true],
	];
	for (const [k, v] of trials) {
		const r = simulate(withParams(DEFAULT_PARAMS, { ...{ [k]: v }, runSeconds: 12 } as Partial<Params>));
		const rt = rate(r);
		console.log(
			`  ${String(k).padEnd(30)} ${String(v).padEnd(11)} ${rt.toFixed(2).padStart(7)} ${(rt - baseRate).toFixed(2).padStart(8)}   ${dominant(r)}`,
		);
	}
	const gaps = gapsMs(base.completions);
	console.log(`\n  gap spread at measured set: sd ${stdev(gaps).toFixed(3)} ms, p05 ${quantile([...gaps].sort((a, b) => a - b), 0.05).toFixed(3)}, p95 ${quantile([...gaps].sort((a, b) => a - b), 0.95).toFixed(3)}`);
}

function sectionProvenance(): void {
	console.log("\n=== 7. Parameter grades ===");
	for (const [k, v] of Object.entries(PROVENANCE)) {
		console.log(`  ${k.padEnd(18)} ${v.grade.padEnd(9)} ${v.note}`);
	}
}

const which = process.argv[2];
const sections: Record<string, () => void> = {
	baseline: sectionBaseline,
	saturation: sectionSaturation,
	native: sectionNativeRates,
	latency: sectionLatency,
	fit: sectionFit,
	sensitivity: sectionSensitivity,
	provenance: sectionProvenance,
};
if (which && sections[which]) sections[which]!();
else for (const fn of Object.values(sections)) fn();
