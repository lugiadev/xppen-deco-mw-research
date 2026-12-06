// origin: new — scenario sweep for the telemetry spec.
//
//   bun run scripts/telemetry/run.ts
//
// Prints the wrap horizons, then scores every scheme against injected faults whose ground truth
// the simulator knows exactly. Nothing here is a measurement of the tablet.

import { type Scheme, horizon } from "./codec";
import { episodes, headOf, predict, scoreEpisodes, truthBetween } from "./classify";
import { STOCK, type Fault, type SimResult, simulate } from "./sim";

const SCHEMES: Scheme[] = ["seq8", "waste8", "flush8", "ts16", "pair88", "pair79"];
const FRAMES = 2532;

interface Scenario {
	name: string;
	faults: Fault[];
	timing?: Partial<typeof STOCK>;
}

const range = (a: number, b: number): number[] => Array.from({ length: b - a }, (_, i) => a + i);

const SCENARIOS: Scenario[] = [
	{ name: "clean", faults: [] },
	{ name: "panel-skip x5", faults: [{ kind: "panel-skip", frames: [200, 700, 1200, 1700, 2200] }] },
	{ name: "bad-type x5", faults: [{ kind: "bad-type", frames: [200, 700, 1200, 1700, 2200] }] },
	{
		name: "byte-loss x3",
		faults: [
			{ kind: "byte-loss", at: [{ frame: 300, index: 4 }, { frame: 900, index: 7 }, { frame: 1500, index: 2 }] },
		],
	},
	{ name: "long stall x1", faults: [{ kind: "panel-skip", frames: range(1000, 1200) }] },
	{ name: "endpoint-busy x2", faults: [{ kind: "endpoint-busy", reports: [400, 1100] }] },
	{ name: "saturated", faults: [], timing: { backToBack: true } },
	{
		name: "mixed",
		faults: [
			{ kind: "panel-skip", frames: [500, 1500] },
			{ kind: "bad-type", frames: [800, 2100] },
			{ kind: "endpoint-busy", reports: [2000] },
		],
	},
];

const pad = (s: string, n: number): string => (s.length >= n ? s : s + " ".repeat(n - s.length));
const pct = (v: number): string => `${(v * 100).toFixed(1)}%`;

function run(s: Scenario): SimResult {
	return simulate({ timing: { ...STOCK, ...s.timing }, faults: s.faults, frames: FRAMES, jitterUs: 300, seed: 7 });
}

function main(): void {
	console.log("== wrap horizons ==");
	console.log(pad("scheme", 9) + pad("sequence", 34) + pad("waste", 26) + "timestamp");
	for (const s of SCHEMES) {
		const a = horizon(s, 211.3, 10);
		const b = horizon(s, 1000, 10);
		const seq = a.seqMs === null ? "-" : `${a.seqMs.toFixed(0)} ms @211 Hz, ${b.seqMs!.toFixed(0)} ms @1000 Hz`;
		const waste = a.wasteFrames === null ? "-" : `${a.wasteFrames.toFixed(0)} frames, any rate`;
		const ts = a.tsMs === null ? "-" : `${a.tsMs.toFixed(1)} ms`;
		console.log(pad(s, 9) + pad(seq, 34) + pad(waste, 26) + ts);
	}

	const results: Record<string, SimResult> = {};
	console.log("\n== per-scenario counters ==");
	for (const s of SCENARIOS) {
		const r = run(s);
		results[s.name] = r;
		const c = r.counters;
		console.log(
			`${pad(s.name, 16)} emitted ${pad(String(c.framesEmitted), 5)} parsed ${pad(String(c.framesParsed), 5)} ` +
				`rx ${pad(String(c.bytesReceived), 6)} discarded ${pad(String(c.discarded), 6)}`,
		);
	}

	console.log("\n== episode detection: caught/total ==");
	console.log(pad("scenario", 16) + pad("kind", 6) + SCHEMES.map((s) => pad(s, 10)).join(""));
	for (const s of SCENARIOS) {
		const kinds = new Map<string, Map<Scheme, string>>();
		for (const scheme of SCHEMES) {
			const esc = scoreEpisodes(scheme, results[s.name]!.built);
			for (const [kind, b] of Object.entries(esc.byKind)) {
				const m = kinds.get(kind) ?? new Map<Scheme, string>();
				m.set(scheme, `${b.caught}/${b.n}`);
				kinds.set(kind, m);
			}
		}
		for (const [kind, m] of kinds) {
			console.log(pad(s.name, 16) + pad(kind, 6) + SCHEMES.map((sc) => pad(m.get(sc) ?? "-", 10)).join(""));
		}
	}

	console.log("\n== the two mechanisms, side by side (pair79, interval view) ==");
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
				`${pad(label, 11)} gap=${pad(String(gap), 6)} sofar dSeq=${pad(String(dSeq), 3)} dWaste=${pad(String(dWaste), 4)} ` +
					`truth[panel=${t.panel} bridge=${t.bridge}] decode[panel=${h.panel} bridge=${h.bridge}]`,
			);
			shown++;
		}
	};
	show("panel-skip", results["panel-skip x5"]!.built, 2);
	show("bad-type", results["bad-type x5"]!.built, 3);

	console.log("\n== episode view of the byte-loss event ==");
	for (const e of episodes("pair79", results["byte-loss x3"]!.built).slice(0, 2)) {
		console.log(
			`slots=${pad(String(e.slots), 3)} received=${pad(String(e.received), 3)} dSeq=${pad(String(e.dSeq), 4)} ` +
				`dWaste=${pad(String(e.dWaste), 5)} truth[panel=${e.truth.panel} bridge=${e.truth.bridge} host=${e.truth.host}] ` +
				`decode[panel=${e.predicted.panel} bridge=${e.predicted.bridge} host=${e.predicted.host}]`,
		);
	}

	console.log("\n== a lost byte with no immediately rejected window ==");
	const one = simulate({ timing: STOCK, faults: [{ kind: "byte-loss", at: [{ frame: 600, index: 5 }] }], frames: 1200, seed: 3 });
	const eps = episodes("pair79", one.built);
	const first = eps[0];
	console.log(
		`discarded=${one.counters.discarded} parsed=${one.counters.framesParsed}/${one.counters.framesEmitted} ` +
			`episodes=${eps.length}`,
	);
	if (first) {
		console.log(
			`first episode slots=${first.slots} dWaste=${first.dWaste} truth[panel=${first.truth.panel} bridge=${first.truth.bridge}] ` +
				`decode[panel=${first.predicted.panel} bridge=${first.predicted.bridge}]`,
		);
	}
}

main();
