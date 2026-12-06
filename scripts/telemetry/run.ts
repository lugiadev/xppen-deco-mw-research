// origin: new — scenario sweep for the telemetry spec.
//
//   bun run scripts/telemetry/run.ts
//
// Prints the wrap horizons, then scores every scheme against injected faults whose ground truth
// the simulator knows exactly. Nothing here is a measurement of the tablet.

import { type Scheme, horizon } from "./codec";
import { headOf, predict, score, truthBetween } from "./classify";
import { STOCK, type Fault, type SimResult, simulate } from "./sim";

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
	{ name: "saturated", faults: [], timing: { backToBack: true } },
	{
		name: "mixed",
		faults: [
			{ kind: "panel-skip", frames: [500, 1500] },
			{ kind: "byte-loss", at: [{ frame: 800, index: 3 }] },
			{ kind: "endpoint-busy", reports: [2000] },
		],
	},
];

const pad = (s: string, n: number): string => (s.length >= n ? s : s + " ".repeat(n - s.length));
const pct = (v: number): string => `${(v * 100).toFixed(1)}%`;

function run(s: Scenario): SimResult {
	return simulate({ timing: { ...STOCK, ...s.timing }, faults: s.faults, frames: FRAMES, jitterUs: 300, seed: 7 });
}

/** `tp/occurrences` and a false-alarm count, or `-` when the scheme cannot decide the class. */
function classCell(tp: number, occ: number, fp: number, decided: boolean): string {
	if (!decided) return "-";
	return `${tp}/${occ}${fp ? `!${fp}` : ""}`;
}

function main(): void {
	console.log("== wrap horizons ==");
	console.log(pad("scheme", 9) + pad("sequence", 34) + pad("waste", 30) + "timestamp");
	for (const s of SCHEMES) {
		const a = horizon(s, 211.3, 10);
		const b = horizon(s, 1000, 10);
		const seq = a.seqMs === null ? "-" : `${a.seqMs.toFixed(0)} ms @211 Hz, ${b.seqMs!.toFixed(0)} ms @1000 Hz`;
		const waste = a.wasteFrames === null ? "-" : `${a.wasteFrames.toFixed(0)} frames @ any rate`;
		const ts = a.tsMs === null ? "-" : `${a.tsMs.toFixed(1)} ms`;
		console.log(pad(s, 9) + pad(seq, 34) + pad(waste, 30) + ts);
	}

	const results: Record<string, SimResult> = {};
	console.log("\n== per-scenario counters ==");
	for (const s of SCENARIOS) {
		const r = run(s);
		results[s.name] = r;
		const c = r.counters;
		console.log(
			`${pad(s.name, 16)} emitted ${pad(String(c.framesEmitted), 5)} parsed ${pad(String(c.framesParsed), 5)} ` +
				`rx ${pad(String(c.bytesReceived), 6)} discarded ${pad(String(c.discarded), 6)} decoded ${pct(c.framesParsed / c.framesEmitted)}`,
		);
	}

	console.log("\n== per-class detection: tp/occurrences, !n = false alarms ==");
	console.log(pad("scenario", 16) + pad("scheme", 9) + pad("panel", 14) + pad("bridge", 14) + "host");
	for (const s of SCENARIOS) {
		for (const scheme of SCHEMES) {
			const sc = score(scheme, results[s.name]!.built);
			const canPanel = sc.decided > 0 && sc.occurrences.panel + sc.tp.panel + sc.fp.panel > -1;
			const cell = (k: "panel" | "bridge" | "host"): string =>
				classCell(sc.tp[k], sc.occurrences[k], sc.fp[k], canPanel || k !== "panel" ? decidedFor(scheme, k) : false);
			console.log(pad(s.name, 16) + pad(scheme, 9) + pad(cell("panel"), 14) + pad(cell("bridge"), 14) + cell("host"));
		}
	}

	console.log("\n== the two mechanisms, side by side (pair79) ==");
	const show = (label: string, list: SimResult["built"], want: number): void => {
		const seen = list.filter((r) => r.delivered);
		let shown = 0;
		for (let i = 1; i < seen.length && shown < want; i++) {
			const prev = seen[i - 1]!;
			const next = seen[i]!;
			const t = truthBetween(prev, next);
			if (!t.panel && !t.bridge) continue;
			const gap = next.arrivalUs - prev.arrivalUs;
			const h = predict(headOf("pair79", prev), headOf("pair79", next), next.nominalGapUs, gap);
			const dSeq = (next.seq - prev.seq + 128) % 128;
			const dWaste = (next.waste - prev.waste + 512) % 512;
			console.log(
				`${pad(label, 11)} gap=${pad(String(gap), 6)}us dSeq=${pad(String(dSeq), 3)} dWaste=${pad(String(dWaste), 4)} ` +
					`truth[panel=${t.panel} bridge=${t.bridge}] decode[panel=${h.panel} bridge=${h.bridge}]`,
			);
			shown++;
		}
	};
	show("panel-skip", results["panel-skip x5"]!.built, 2);
	show("byte-loss", results["byte-loss x3"]!.built, 3);

	console.log("\n== a lost byte with no rejected window ==");
	const one = simulate({ timing: STOCK, faults: [{ kind: "byte-loss", at: [{ frame: 600, index: 5 }] }], frames: 1200, seed: 3 });
	const s1 = score("pair79", one.built);
	console.log(
		`discarded=${one.counters.discarded} parsed=${one.counters.framesParsed}/${one.counters.framesEmitted} ` +
			`panel tp/fn=${s1.tp.panel}/${s1.fn.panel} bridge tp/fn=${s1.tp.bridge}/${s1.fn.bridge}`,
	);
}

function decidedFor(scheme: Scheme, k: "panel" | "bridge" | "host"): boolean {
	if (k === "panel") return scheme === "pair79" || scheme === "pair88" || scheme === "waste8" || scheme === "flush8";
	if (k === "bridge") return scheme === "pair79" || scheme === "pair88" || scheme === "waste8" || scheme === "flush8";
	return scheme === "pair79" || scheme === "pair88" || scheme === "seq8";
}

main();
