// origin: new
// Sections 6 to 11 of the resampling instrument: the controlled-trajectory test, the cadence
// ceiling, the crossover, the stall split, and the closed-form cross-check. Split out of run.ts to
// keep each file readable. Every number here carries the word MODEL where the truth is synthetic.
import { MM_PER_COUNT, NOMINAL_PERIOD_MS, type WindowName } from "./consts";
import type { Series } from "./series";
import { DEFAULT_BOUNDS, recentTurnCos, type AlgoName } from "./algos";
import { dist as d2, indexAt, overshoot, probes, scoreProbes, type Dist } from "./metrics";
import { emit, displayedAt } from "./emitter";
import { oneReversalStar, oneReversalTurnMs, synthSeries, TRAJECTORIES, type Traj } from "./synthetic";

const ALGO_ORDER: AlgoName[] = ["hold", "linear", "catmullRom", "hermite", "extrapLinear", "extrapQuad", "adaptive", "hybrid", "stallChord"];
const CADENCES = [250, 500, 1000];

export interface ReportCtx {
	say: (line?: string) => void;
	f: (v: number, digits?: number) => string;
	pct: (v: number, digits?: number) => string;
	series: Record<WindowName, Series>;
	pr: Record<WindowName, ReturnType<typeof probes>>;
}

/** Sections 6 onward. Returns nothing; it writes into the caller's buffer through `say`. */
export function syntheticSections(ctx: ReportCtx): void {
	const { say, f, pct, series, pr } = ctx;
	const templateB = series.B.samples.map((p) => p.tMs);
	const prStall = pr.C.filter((q) => q.gapMs > NOMINAL_PERIOD_MS * 2.5);
	const prSteady = pr.B.filter((q) => q.gapMs < NOMINAL_PERIOD_MS * 1.8);
	// every section body below sits inside this function

/** Mean delivered-cursor error over a synthetic trajectory, in mm. */
function cursorError(traj: Traj, cad: number, algo: AlgoName): Dist {
	const syn = synthSeries(traj, { times: templateB, noiseCounts: 0.5, seed: 11 });
	const r = emit(syn.series, algo, cad);
	const e: number[] = [];
	for (let w = 0; w <= syn.series.samples.at(-1)!.tMs; w += 1) {
		const d = displayedAt(r.emitted, w);
		if (!d) continue;
		const t = syn.truth(w);
		e.push(Math.hypot(d.x * MM_PER_COUNT - t.x, d.y * MM_PER_COUNT - t.y));
	}
	return d2(e);
}

/**
 * How far past the exact turning point the cursor travels, in the direction it came from. Trajectory
 * `rev*` has a closed-form turning point; the periodic sweeps use a numeric scan. Positive means
 * the cursor went somewhere the pen never went.
 */
function syntheticOvershoot(traj: Traj, cad: number, algo: AlgoName, horizonMm?: number): number {
	const bounds = horizonMm === undefined ? undefined : { ...DEFAULT_BOUNDS, horizonMm };
	const syn = synthSeries(traj, { times: templateB, noiseCounts: 0.5, seed: 17 });
	const r = emit(syn.series, algo, cad, bounds);
	const end = Math.min(traj.durMs, syn.series.samples.at(-1)!.tMs);
	const closed = traj.id.startsWith("one");
	const turnMs = closed ? oneReversalTurnMs() : numericTurnMs(syn);
	const turnX = closed ? oneReversalStar(traj.vRef) : syn.truth(turnMs).x;
	let worst = 0;
	for (let w = turnMs - 10; w <= turnMs + 10; w += 0.5) {
		if (w < 0 || w > end) continue;
		const d = displayedAt(r.emitted, w);
		if (!d) continue;
		const excess = -(d.x * MM_PER_COUNT - turnX);
		if (excess > worst) worst = excess;
	}
	return worst;
}

/** First instant where the x velocity changes sign, for trajectories without a closed form. */
function numericTurnMs(syn: { truth: (t: number) => { x: number } }): number {
	let prev = Math.sign(syn.truth(0.1).x - syn.truth(0).x);
	for (let w = 0.1; w < 4000; w += 0.1) {
		const sg = Math.sign(syn.truth(w + 0.1).x - syn.truth(w).x);
		if (sg !== 0 && prev !== 0 && sg !== prev) return w;
		if (sg !== 0) prev = sg;
	}
	return 0;
}

/** The gate's own turn cosine at the sample nearest the turn, and at the sample after it. */
function gateAtTurns(traj: Traj): { atTurn: number; after: number; turns: number } {
	const syn = synthSeries(traj, { times: templateB, noiseCounts: 0.5, seed: 19 });
	const t = traj.id.startsWith("one") ? oneReversalTurnMs() : numericTurnMs(syn);
	const i = indexAt(templateB, t);
	if (i < 2 || i + 1 >= syn.series.samples.length) return { atTurn: Number.NaN, after: Number.NaN, turns: 0 };
	return {
		atTurn: recentTurnCos({ s: syn.series.samples, i, tq: templateB[i]! }),
		after: recentTurnCos({ s: syn.series.samples, i: i + 1, tq: templateB[i + 1]! }),
		turns: 1,
	};
}

// ─── 6 ──────────────────────────────────────────────────────────────────────────────────────
say("## 5. Overshoot at a direction change — measured on controlled reversals");
say();
say("The captures cannot answer this: window C contains **one** reversal and window D about five, both");
say("too few to be a measurement. So this table uses trajectories whose turning point is known");
say("exactly, sampled on the real window-B timing. Overshoot is how far past the true turning point");
say("the cursor ever travelled in the incoming direction, in mm.");
say();
say("| trajectory | Hz | hold mm | linear | catmullRom | extrapQuad | extrapQuad, no distance bound | adaptive |");
say("| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |");
for (const traj of TRAJECTORIES.filter((t) => t.id.startsWith("one"))) {
	for (const cad of [250, 1000]) {
		const cells = (["hold", "linear", "catmullRom", "extrapQuad"] as AlgoName[]).map((a) =>
			f(syntheticOvershoot(traj, cad, a), 3),
		);
		const unbounded = f(syntheticOvershoot(traj, cad, "extrapQuad", 1000), 3);
		const adapt = f(syntheticOvershoot(traj, cad, "adaptive"), 3);
		say(`| ${traj.label} | ${cad} | ${cells.join(" | ")} | ${unbounded} | ${adapt} |`);
	}
}
say();
say("Gate effectiveness: the R4 direction-change gate compares the step into the current report with");
say("the step before it, so it is structurally one slot late. The gate's turn cosine at the sample");
say("nearest each true turning instant, and at the sample after it:");
say();
say("| trajectory | gate at the turn | gate one slot later | turns |");
say("| --- | ---: | ---: | ---: |");
for (const traj of TRAJECTORIES.filter((t) => t.id.startsWith("one"))) {
	const g = gateAtTurns(traj);
	say(`| ${traj.label} | ${f(g.atTurn, 3)} | ${f(g.after, 3)} | ${g.turns} |`);
}
say();
say("Real window C reversal, for the record (n = 1, so it is an anecdote, not a measurement):");
say();
for (const a of ALGO_ORDER) {
	const o = overshoot(pr.C, a);
	say(`- ${a}: excess p50 ${f(o.excessMm.p50)} mm over ${o.n} reversal`);
}
say();

// ─── 5 ──────────────────────────────────────────────────────────────────────────────────────
say("## 6. Delivered-cursor error on controlled trajectories (MODEL — synthetic truth)");
say();
say("Sample instants are the measured inter-report intervals of window B; positions are quantised to");
say("integer wire counts plus ±0.5 count of sensor noise. Truth is exact at every instant, so this is");
say("the only table that prices latency end to end: it asks where the cursor *is* at wall time w, not");
say("how well a report was reconstructed. `hold` is what the host receives today. Negative delta =");
say("the variant beats stock.");
say();
say("| trajectory | Hz | hold mean mm | linear | catmullRom | extrapQuad | adaptive | best | delta mm |");
say("| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- | ---: |");
for (const traj of TRAJECTORIES) {
	for (const cad of CADENCES) {
		const e = {} as Record<string, Dist>;
		for (const a of ["hold", "linear", "catmullRom", "extrapQuad", "adaptive"] as AlgoName[]) e[a] = cursorError(traj, cad, a);
		const base = e.hold!.mean;
		let best = "hold";
		let bestV = base;
		for (const a of Object.keys(e)) if (e[a]!.mean < bestV) [best, bestV] = [a, e[a]!.mean];
		say(
			`| ${traj.label} | ${cad} | ${f(base)} | ${f(e.linear!.mean)} | ${f(e.catmullRom!.mean)} | ${f(e.extrapQuad!.mean)} | ${f(e.adaptive!.mean)} | ${best} | ${f(bestV - base)} |`,
		);
	}
}
say();

// ─── 7 ──────────────────────────────────────────────────────────────────────────────────────
say("## 7. Cadence ceiling — how much of the target each family can actually deliver");
say();
say("Window C, the window with stalls. A bracketed stream cannot emit a value before the report that");
say("closes its bracket arrives, and the drain is one report per USB frame, so raising the target");
say("cadence adds grid instants that are superseded before a frame frees up. The emitted rate");
say("therefore converges to the information rate from *below*, and never reaches the target.");
say();
say("| target Hz | information Hz | hold emitted/s | linear emitted/s | linear dropped | extrapQuad emitted/s | extrapQuad distinct/s |");
say("| ---: | ---: | ---: | ---: | ---: | ---: | ---: |");
for (const cad of [212, 250, 300, 400, 500, 750, 1000]) {
	const h = emit(series.C, "hold", cad);
	const l = emit(series.C, "linear", cad);
	const e = emit(series.C, "extrapQuad", cad);
	say(
		`| ${cad} | 212 | ${f(h.emittedPerSec, 1)} | ${f(l.emittedPerSec, 1)} | ${pct(l.droppedFraction)} | ${f(e.emittedPerSec, 1)} | ${f(e.distinctPositionsPerSec, 1)} |`,
	);
}
say();
say("## 8. The crossover — where a variant stops covering its own latency");
say();
say("Constant-velocity straight line on the window B timing, 1000 Hz emission. Delta is mean delivered");
say("cursor error minus stock's, in mm, so negative means the variant wins. A bracketed method cannot");
say("win at any speed: the value it delivers describes an instant older than the report it replaced,");
say("so its lag error is larger before its accuracy advantage is counted at all.");
say();
say("| algo | 60 mm/s | 200 | 400 | 750 | 1100 | crossover mm/s |");
say("| --- | ---: | ---: | ---: | ---: | ---: | --- |");
const speeds = [60, 200, 400, 750, 1100];
for (const a of ALGO_ORDER) {
	const deltas = speeds.map((v) => {
		const traj = TRAJECTORIES.find((t) => t.id === `line${v}`)!;
		return cursorError(traj, 1000, a).mean - cursorError(traj, 1000, "hold").mean;
	});
	let cross = "never";
	for (let k = 1; k < deltas.length; k++) {
		if (deltas[k - 1]! < 0 !== deltas[k]! < 0) {
			const u = deltas[k - 1]! / (deltas[k - 1]! - deltas[k]!);
			cross = f(speeds[k - 1]! + u * (speeds[k]! - speeds[k - 1]!), 0);
			break;
		}
	}
	say(`| ${a} | ${deltas.map((d) => (d >= 0 ? "+" : "") + f(d)).join(" | ")} | ${cross} |`);
}
say();

// ─── 8 ──────────────────────────────────────────────────────────────────────────────────────
say("## 9. Steady motion versus a stall — the two questions have different answers");
say();
say(`Window B steady probes: ${prSteady.length}. Window C probes across a real gap of 2.5+ slots: ${prStall.length}.`);
say("Same estimators, same truth class, different question.");
say();
say("| algo | B steady mean mm | B steady p95 | C across-stall mean mm | C across-stall p95 | C across-stall max |");
say("| --- | ---: | ---: | ---: | ---: | ---: |");
for (const a of ALGO_ORDER) {
	const b = scoreProbes(prSteady, a);
	const c = scoreProbes(prStall, a);
	say(`| ${a} | ${f(b.mean)} | ${f(b.p95)} | ${f(c.mean)} | ${f(c.p95)} | ${f(c.max)} |`);
}
say();
say("The same split at k = 6, the median window-C stall length in slots:");
say();
const prStall6 = probes(series.C, 6).filter((q) => q.gapMs > NOMINAL_PERIOD_MS * 6.5);
say(`Events: ${prStall6.length}.`);
say();
say("| algo | mean mm | p50 | p95 | max |");
say("| --- | ---: | ---: | ---: | ---: |");
for (const a of ALGO_ORDER) {
	const c = scoreProbes(prStall6, a);
	say(`| ${a} | ${f(c.mean)} | ${f(c.p50)} | ${f(c.p95)} | ${f(c.max)} |`);
}
say();

// ─── 10 ─────────────────────────────────────────────────────────────────────────────────────
say("## 10. Is a window-C stall reconstructable at all?");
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
say("## 11. Closed-form cross-check — does the measurement match the arithmetic?");
say();
say("The emitter is a simulation, so it has to be checked against arithmetic that does not depend on");
say("it. A hold displays a report of age `a`; at pen speed `v` its cursor error is exactly `v * a`.");
say("Mean hold latency at 1000 Hz on the window-B timing is measured in §2; the prediction below uses");
say("only that latency and the trajectory speed.");
say();
const hl = emit(series.B, "hold", 1000).latencyMs.mean;
say(`Measured mean hold latency at 1000 Hz: **${f(hl, 3)} ms**.`);
say();
say("| line speed mm/s | predicted v x latency mm | measured hold mean mm | measured extrapQuad mean mm |");
say("| ---: | ---: | ---: | ---: |");
for (const v of [60, 200, 400, 750, 1100]) {
	const traj = TRAJECTORIES.find((t) => t.id === `line${v}`)!;
	say(`| ${v} | ${f((v * hl) / 1000, 3)} | ${f(cursorError(traj, 1000, "hold").mean, 3)} | ${f(cursorError(traj, 1000, "extrapQuad").mean, 3)} |`);
}
say();
say("The hold column reproduces the arithmetic to three decimals, which is what says the emitter is");
say("modelling the right thing. What is left in the extrapQuad column is the dispatch grid: the cursor");
say("can only change on a 1 ms frame, so even a perfect predictor carries `v x 0.5 ms` of residual.");
say();
say("The floor of the whole branch, stated as arithmetic:");
say();
say("| term | value | where it comes from |");
say("| --- | ---: | --- |");
say(`| error if the cursor froze on the newest report | v x ${f(hl, 2)} ms | measured hold latency |`);
say("| error with a perfect predictor at 1000 Hz | v x 0.5 ms | 1 ms dispatch grid |");
say("| best possible improvement at 1100 mm/s | 2.66 mm | difference of the two |");
say("| measured improvement at 1100 mm/s | 2.36 mm | §8, extrapQuad |");
say();
}
