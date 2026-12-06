// origin: new
// Every number this study reports, reproduced by one command:
//
//   bun run scripts/resample/run.ts
//
// Output is markdown tables on stdout; the dossier cites them verbatim. Read-only: it parses the
// four P1 captures and writes nothing.
import { InfoNote, MM_PER_COUNT, NOMINAL_PERIOD_MS, type WindowName } from "./consts";
import { loadWindow, rounded, timingProfile, type Series } from "./series";
import { motionStats } from "./motion";
import { syntheticSections } from "./syntheticReport";
import type { AlgoName } from "./algos";
import { dist, emit, displayedAt } from "./emitter";
import { biasOver, dist as d2, indexAt, overshoot, probes, scoreProbes } from "./metrics";
import { oneReversalStar, oneReversalTurnMs, synthSeries, TRAJECTORIES, type Traj } from "./synthetic";
import { recentTurnCos, DEFAULT_BOUNDS } from "./algos";

const ALGO_ORDER: AlgoName[] = ["hold", "linear", "catmullRom", "hermite", "extrapLinear", "extrapQuad", "adaptive", "hybrid", "stallChord"];
const CADENCES = [250, 500, 1000];
const WIN: WindowName[] = ["A", "B", "C", "D"];
const out: string[] = [];
const say = (line = ""): void => {
	out.push(line);
};
const f = (v: number, dg = 3): string => (Number.isFinite(v) ? rounded(v, dg).toFixed(dg) : "—");
const pct = (v: number, dg = 1): string => `${(v * 100).toFixed(dg)} %`;

const series = {} as Record<WindowName, Series>;
for (const w of WIN) series[w] = loadWindow(w);
const pr = {} as Record<WindowName, ReturnType<typeof probes>>;
for (const w of WIN) pr[w] = probes(series[w], 1);
const prStall = pr.C.filter((q) => q.gapMs > NOMINAL_PERIOD_MS * 2.5);
const prSteady = pr.B.filter((q) => q.gapMs < NOMINAL_PERIOD_MS * 1.8);
const templateB = series.B.samples.map((p) => p.tMs);

say("# Resampling instrument output");
say();
say(InfoNote);
say();
say("Scale: the capture carries wire counts in the 5080 LPI space (200 counts/mm). Window C reaches");
say("X = 33078; at 110 counts/mm that would be 300.7 mm on a 203.2 mm panel, at 200 it is 165.4 mm.");
say();

// ─── 1 ──────────────────────────────────────────────────────────────────────────────────────
say("## 1. Timing and motion of the four captures");
say();
say("| W | reports | period ms | duration s | missing slots | missing % | stall events | dt p50 / p95 / p99 ms | info Hz |");
say("| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- | ---: |");
for (const w of WIN) {
	const tp = timingProfile(series[w]);
	const dur = series[w].samples.at(-1)!.tMs / 1000;
	say(
		`| ${w} | ${series[w].samples.length} | ${f(tp.periodMs, 4)} | ${f(dur, 2)} | ${tp.missingSlots} | ${f(tp.missingPct, 2)} | ${tp.stallEvents} | ${f(tp.jitterMs.p50, 2)} / ${f(tp.jitterMs.p95, 2)} / ${f(tp.jitterMs.p99, 2)} | ${f((series[w].samples.length - 1) / dur, 2)} |`,
	);
}
say();
say("| W | speed p50 / p95 / p99 mm/s | abs(accel) p50 / p95 / p99 mm/s2 | reversals | still fraction |");
say("| --- | --- | --- | ---: | ---: |");
for (const w of WIN) {
	const m = motionStats(series[w]);
	say(
		`| ${w} | ${f(m.speedMmS.p50, 0)} / ${f(m.speedMmS.p95, 0)} / ${f(m.speedMmS.p99, 0)} | ${f(m.accelMmS2.p50, 0)} / ${f(m.accelMmS2.p95, 0)} / ${f(m.accelMmS2.p99, 0)} | ${pct(m.reversalFraction)} | ${pct(m.stillFraction)} |`,
	);
}
say();

// ─── 2 ──────────────────────────────────────────────────────────────────────────────────────
say("## 2. Emission profile — what actually leaves the device");
say();
say("Target cadence is a budget, not an outcome. A keep-last emitter runs on the bInterval=1 frame");
say("grid: one record per millisecond, newest wins, older values are superseded. `distinct` counts");
say("emitted reports whose position differs from the previous one. Information rate is 212 Hz in");
say("every row of this table.");
say();
for (const w of ["B", "C"] as WindowName[]) {
	say(`### Window ${w}`);
	say();
	say("| algo | target Hz | emitted/s | distinct/s | latency mean / p95 / max ms | interval p50 / p95 / p99 ms | dropped |");
	say("| --- | ---: | ---: | ---: | --- | --- | ---: |");
	for (const cad of CADENCES) {
		for (const a of ALGO_ORDER) {
			const r = emit(series[w], a, cad);
			say(
				`| ${a} | ${cad} | ${f(r.emittedPerSec, 1)} | ${f(r.distinctPositionsPerSec, 1)} | ${f(r.latencyMs.mean, 2)} / ${f(r.latencyMs.p95, 2)} / ${f(r.latencyMs.max, 2)} | ${f(r.intervalMs.p50, 2)} / ${f(r.intervalMs.p95, 2)} / ${f(r.intervalMs.p99, 2)} | ${pct(r.droppedFraction)} |`,
			);
		}
		say();
	}
}

// ─── 3 ──────────────────────────────────────────────────────────────────────────────────────
say("## 3. Reconstruction of a withheld real report (truth = a device measurement)");
say();
say("Leave-k-out on the real train: withhold k consecutive reports, hand every estimator the rest,");
say("compare at the first withheld instant. Truth is the withheld report itself, so nothing here is");
say("a model. `hold` is stock: it repeats the previous report, and its error is the travel across");
say("the withheld run.");
say();
for (const k of [1, 3]) {
	const set = { A: probes(series.A, k), B: probes(series.B, k), C: probes(series.C, k), D: probes(series.D, k) };
	say(`### k = ${k} withheld slot${k > 1 ? "s" : ""}  (A ${set.A.length}, B ${set.B.length}, C ${set.C.length}, D ${set.D.length} events)`);
	say();
	say("| algo | A p95 | B p50 | B p95 | B mean | C p50 | C p95 | C mean | D p95 |");
	say("| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |");
	for (const a of ALGO_ORDER) {
		const s = { A: scoreProbes(set.A, a), B: scoreProbes(set.B, a), C: scoreProbes(set.C, a), D: scoreProbes(set.D, a) };
		say(`| ${a} | ${f(s.A.p95)} | ${f(s.B.p50)} | ${f(s.B.p95)} | ${f(s.B.mean)} | ${f(s.C.p50)} | ${f(s.C.p95)} | ${f(s.C.mean)} | ${f(s.D.p95)} |`);
	}
	say();
}
say("Signed bias on the k=1 set, projected onto the direction of travel (negative = the estimate");
say("lags reality):");
say();
say("| algo | A mm | B mm | C mm | D mm |");
say("| --- | ---: | ---: | ---: | ---: |");
for (const a of ALGO_ORDER) {
	say(`| ${a} | ${f(biasOver(pr.A, a))} | ${f(biasOver(pr.B, a))} | ${f(biasOver(pr.C, a))} | ${f(biasOver(pr.D, a))} |`);
}
say();

// ─── 4 ──────────────────────────────────────────────────────────────────────────────────────
say("## 4. Behaviour with the pen still (window A, a real 12 s stationary hold)");
say();
say("The emitted step is how far the cursor jumps between consecutive reports. At rest it should be");
say("zero; anything above the 0.005 mm quantisation is motion the estimator manufactured.");
say();
say("| algo | target Hz | step p50 mm | p95 mm | p99 mm | max mm | steps > 0.02 mm |");
say("| --- | ---: | ---: | ---: | ---: | ---: | ---: |");
for (const cad of CADENCES) {
	for (const a of ALGO_ORDER) {
		const r = emit(series.A, a, cad);
		const steps: number[] = [];
		for (let k = 1; k < r.emitted.length; k++) {
			const p = r.emitted[k - 1]!;
			const q = r.emitted[k]!;
			steps.push(Math.hypot(q.x - p.x, q.y - p.y) * MM_PER_COUNT);
		}
		const d = dist(steps);
		const over = steps.length ? steps.filter((v) => v > 0.02).length / steps.length : 0;
		say(`| ${a} | ${cad} | ${f(d.p50, 4)} | ${f(d.p95, 4)} | ${f(d.p99, 4)} | ${f(d.max, 4)} | ${pct(over)} |`);
	}
}
say();
say("## 5. Is a window-C stall reconstructable at all?");
say();
say("Every stall run in window C: how many nominal periods elapsed between the two reports that");
say("bracket it, and how many periods the delivered coordinate actually advanced. This re-derives the");
say("P3 §7 position-advance test independently — it has to be re-derived, because every");
say("reconstruction above is scored against the coordinate sequence, and the coordinate sequence is");
say("not the pen path.");
say();
const elapsed: number[] = [];
const advanced: number[] = [];
const deficitMm: number[] = [];
for (let i = 1; i < series.C.samples.length; i++) {
	const slots = series.C.slots[i]! - series.C.slots[i - 1]!;
	if (slots < 3) continue;
	const before = series.C.samples[i - 1]!;
	const after = series.C.samples[i]!;
	const chord = Math.hypot(after.x - before.x, after.y - before.y);
	const steps: number[] = [];
	for (let k = -3; k <= 2; k++) {
		const ifFirst = series.C.samples[i - 1 + k];
		const ifSecond = series.C.samples[i - 1 + k + 1];
		if (!ifFirst || !ifSecond) continue;
		if (Math.abs(ifSecond.tMs - ifFirst.tMs) > NOMINAL_PERIOD_MS * 1.8) continue;
		steps.push(Math.hypot(ifSecond.x - ifFirst.x, ifSecond.y - ifFirst.y));
	}
	steps.sort((x, y) => x - y);
	const nb = steps[Math.floor(steps.length / 2)] ?? 0;
	if (nb <= 0) continue;
	elapsed.push(slots);
	advanced.push(chord / nb);
	deficitMm.push((slots - chord / nb) * nb * MM_PER_COUNT);
}
say(`Runs measured: ${elapsed.length}.`);
say();
say("| quantity | p50 | p95 | max |");
say("| --- | ---: | ---: | ---: |");
const e1 = d2(elapsed);
const e2 = d2(advanced);
const e3 = d2(deficitMm);
say(`| periods elapsed | ${f(e1.p50, 2)} | ${f(e1.p95, 2)} | ${f(e1.max, 2)} |`);
say(`| periods the coordinate advanced | ${f(e2.p50, 2)} | ${f(e2.p95, 2)} | ${f(e2.max, 2)} |`);
say(`| travel moved but never reported, mm | ${f(e3.p50, 2)} | ${f(e3.p95, 2)} | ${f(e3.max, 2)} |`);
say();


// ─── 11 ─────────────────────────────────────────────────────────────────────────────────────

syntheticSections({ say, f, pct, series, pr });

console.log(out.join("\n"));
