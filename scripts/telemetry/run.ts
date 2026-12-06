// origin: new — scenario sweep for the telemetry spec.
//
//   bun run scripts/telemetry/run.ts
//
// Prints the wrap horizons, then scores every scheme against injected faults whose ground truth
// the simulator knows exactly. Nothing here is a measurement of the tablet.

import { type Scheme, horizon } from "./codec";
import { score, truthBetween, headOf, predict } from "./classify";
import { STOCK, simulate, type Fault, type SimResult } from "./sim";

const SCHEMES: Scheme[] = ["seq8", "waste8", "flush8", "ts16", "pair88", "pair79"];
const FRAMES = 2532;

interface Scenario {
	name: string;
	faults: Fault[];
	timing?: Partial<typeof STOCK>;
}

const SCENARIOS: Scenario[] = [
	{ name: "clean", faults: [] },
	{ name: "panel-skip x5", faults: [{ kind: "panel-skip", frames: [200, 700, 1200, 1700, 2200] }] },
	{
		name: "byte-loss x3",
		faults: [
			{ kind: "byte-loss", at: [{ frame: 300, index: 4 }, { frame: 900, index: 7 }, { frame: 1500, index: 2 }] },
		],
	},
	{ name: "endpoint-busy x2", faults: [{ kind: "endpoint-busy", reports: [400, 1100] }] },
	{ name: "saturated wire", faults: [], timing: { backToBack: true } },
	{
		name: "mixed",
		faults: [
			{ kind: "panel-skip", frames: [500, 1500] },
			{ kind: "byte-loss", at: [{ frame: 800, index: 3 }] },
			{ kind: "endpoint-busy", reports: [2000] },
		],
	},
];

function pct(v: number): string {
	return `${(v * 100).toFixed(1)}%`;
}

function pad(s: string, n: number): string {
	return s.length >= n ? s : s + " ".repeat(n - s.length);
}

function run(s: Scenario): SimResult {
	return simulate({ timing: { ...STOCK, ...s.timing }, faults: s.faults, frames: FRAMES, jitterUs: 300, seed: 7 });
}

function main(): void {
	console.log("== wrap horizons, stock cadence (211.3 reports/s, 10-byte frames) ==");
	console.log(pad("scheme", 9) + pad("seq", 26) + pad("waste", 26) + "timestamp");
	for (const s of SCHEMES) {
		const a = horizon(s, 211.3, 10);
		const b = horizon(s, 1000, 10);
		const seq = a.seqMs === null ? "-" : `${a.seqMs.toFixed(0)} ms @211 / ${b.seqMs!.toFixed(0)} ms @1000`;
		const waste = a.wasteFrames === null ? "-" : `${a.wasteFrames.toFixed(0)} frames of waste`;
		const ts = a.tsMs === null ? "-" : `${a.tsMs.toFixed(1)} ms`;
		console.log(pad(s, 9) + pad(seq, 26) + pad(waste, 26) + ts);
	}

	console.log("\n== per-scenario counters ==");
	const results: Record<string, SimResult> = {};
	for (const s of SCENARIOS) {
		const r = run(s);
		results[s.name] = r;
		const c = r.counters;
		console.log(
			`${pad(s.name, 16)} emitted ${pad(String(c.framesEmitted), 5)} parsed ${pad(String(c.framesParsed), 5)} ` +
				`bytes-rx ${pad(String(c.bytesReceived), 6)} discarded ${pad(String(c.discarded), 5)}`,
		);
	}

	console.log("\n== decoder score (coverage = all three classes decided, accuracy = all decided right) ==");
	console.log(pad("scenario", 16) + SCHEMES.map((s) => pad(s, 18)).join(""));
	for (const s of SCENARIOS) {
		const row = SCHEMES.map((scheme) => {
			const sc = score(scheme, results[s.name]!.built);
			return pad(`${pct(sc.coverage)} / ${pct(sc.accuracy)}`, 18);
		});
		console.log(pad(s.name, 16) + row.join(""));
	}

	console.log("\n== the two mechanisms, side by side ==");
	const clean = results.clean!.built.filter((r) => r.delivered);
	const skip = results["panel-skip x5"]!.built.filter((r) => r.delivered);
	const loss = results["byte-loss x3"]!.built.filter((r) => r.delivered);
	const show = (label: string, list: typeof clean, at: number): void => {
		for (let i = 1; i < list.length; i++) {
			const prev = list[i - 1]!;
			const next = list[i]!;
			const d = next.truth.panelSkipped - prev.truth.panelSkipped;
			const w = next.truth.bytesDiscarded - prev.truth.bytesDiscarded;
			if (d === 0 && w === 0) continue;
			const gap = next.arrivalUs - prev.arrivalUs;
			const h = predict(headOf("pair79", prev), headOf("pair79", next), next.nominalGapUs, gap);
			const truth = truthBetween(prev, next);
			console.log(
				`${pad(label, 12)} ${pad(`+${gap}us`, 10)} dSeq=${pad(String((next.seq - prev.seq + 128) % 128), 3)} ` +
					`dWaste=${pad(String((next.waste - prev.waste + 512) % 512), 4)} ` +
					`truth(panel=${truth.panel} bridge=${truth.bridge}) ` +
					`decode(panel=${h.panel} bridge=${h.bridge})`,
			);
			if (--at <= 0) return;
		}
	};
	show("panel-skip", skip, 2);
	show("byte-loss", loss, 3);

	console.log("\n== a single lost byte mid-frame is invisible when no window is rejected ==");
	const one = simulate({ timing: STOCK, faults: [{ kind: "byte-loss", at: [{ frame: 600, index: 5 }] }], frames: 1200, seed: 3 });
	const s1 = score("pair79", one.built);
	console.log(
		`one byte lost: discarded=${one.counters.discarded} parsed=${one.counters.framesParsed} ` +
			`panel-flag tp/fn=${s1.tp.panel}/${s1.fn.panel} bridge-flag tp/fn=${s1.tp.bridge}/${s1.fn.bridge}`,
	);

	console.log("\n== saturated wire: the clear costs a byte, and waste is what sees it ==");
	const sat = run({ name: "saturated wire", faults: [], timing: { backToBack: true } });
	console.log(
		`frames emitted ${sat.counters.framesEmitted}, parsed ${sat.counters.framesParsed}, ` +
			`discarded ${sat.counters.discarded}, loss ${pct(1 - sat.counters.framesParsed / sat.counters.framesEmitted)}`,
	);
}

main();
