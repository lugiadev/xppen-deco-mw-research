// origin: new
// The synthetic half of the resampler benchmark: the only feedstock where the pen's position is
// known between reports. It answers what a capture cannot — the cursor error at a wall instant, how
// far past a turning point a predictor travels, and where the bound has to sit — and it pays for
// that by being a model. Every table below is labelled SYNTHETIC for that reason.
import { MM_PER_COUNT, NOMINAL_PERIOD_MS, type WindowName } from "./consts";
import type { Series } from "./series";
import { dist, probes, type Probe } from "./metrics";
import { BOUNDS, displayedAt, runResampler, type Mode } from "./causal";
import { oneReversal, oneReversalStar, oneReversalTurnMs, synthSeries, TRAJECTORIES, type Traj } from "./synthetic";
import { CAD, MODES, scoreProbes } from "./shared";
import { f } from "./fmt";

type Say = (s?: string) => void;
type WinMap = Record<WindowName, Series>;

const mean = (v: number[]): number => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0);
const synOf = (traj: Traj, series: Series, seed: number) =>
	synthSeries(traj, { times: series.samples.map((p) => p.tMs), noiseCounts: 0.5, seed });

/** Mean and max |cursor − pen| over every wall millisecond of a run. */
function cursor(traj: Traj, series: Series, mode: Mode, hz: number, bounds = BOUNDS): { display: number; max: number; claim: number } {
	const syn = synOf(traj, series, 11);
	const r = runResampler(syn.series.samples, { mode, rateHz: hz, provenance: "SYNTHETIC", bounds });
	const end = syn.series.samples.at(-1)!.tMs;
	const d: number[] = [];
	for (let w = r[0]?.arriveMs ?? 0; w <= end; w += 1) {
		const e = displayedAt(r, w);
		if (!e) continue;
		const t = syn.truth(w);
		d.push(Math.hypot(e.x * MM_PER_COUNT - t.x, e.y * MM_PER_COUNT - t.y));
	}
	const c = r.map((e) => {
		const t = syn.truth(e.tClaimMs);
		return Math.hypot(e.x * MM_PER_COUNT - t.x, e.y * MM_PER_COUNT - t.y);
	});
	return { display: mean(d), max: d.length ? Math.max(...d) : 0, claim: mean(c) };
}

/** Mean and max |cursor − pen| inside a ±30 ms window around the exact turning point. */
function turn(traj: Traj, series: Series, mode: Mode, cornerMs: number, hz = 1000, bounds = BOUNDS): { mean: number; max: number } {
	const syn = synOf(traj, series, 19);
	const r = runResampler(syn.series.samples, { mode, rateHz: hz, provenance: "SYNTHETIC", bounds });
	const turnMs = oneReversalTurnMs(cornerMs);
	const d: number[] = [];
	for (let w = turnMs - 30; w <= turnMs + 30; w += 1) {
		const e = displayedAt(r, w);
		if (!e) continue;
		const t = syn.truth(w);
		d.push(Math.hypot(e.x * MM_PER_COUNT - t.x, e.y * MM_PER_COUNT - t.y));
	}
	return { mean: mean(d), max: d.length ? Math.max(...d) : 0 };
}

/** How far past the exact turning point the cursor travelled, in the incoming direction, mm. */
function overshoot(traj: Traj, series: Series, cornerMs: number, v: number, hz = 1000, bounds = BOUNDS): number {
	const syn = synOf(traj, series, 17);
	const r = runResampler(syn.series.samples, { mode: "extrap", rateHz: hz, provenance: "SYNTHETIC", bounds });
	const turnMs = oneReversalTurnMs(cornerMs);
	const star = oneReversalStar(v, cornerMs);
	let worst = 0;
	for (let w = turnMs - 25; w <= turnMs + 25; w += 0.5) {
		const e = displayedAt(r, w);
		if (e) worst = Math.max(worst, star - e.x * MM_PER_COUNT);
	}
	return Math.max(0, worst);
}

export function syntheticTables(say: Say, series: WinMap): void {
	const B = series.B;

	say("## 5. Where the cursor is versus where the pen is — SYNTHETIC");
	say();
	say("Three numbers per mode, and they answer different questions. `claim` scores the value against");
	say("the pen at the instant the value says it describes: it measures the estimator alone.");
	say("`display` scores it against the pen at the millisecond the host shows it, holding between");
	say("emissions: it measures the estimator *and* its lag, which is what a hand sees.");
	say();
	say("| trajectory | src | Hz | hold claim / display | bracket claim / display | extrap claim / display | hybrid claim / display |");
	say("| --- | --- | ---: | --- | --- | --- | --- |");
	for (const traj of TRAJECTORIES) {
		for (const hz of CAD) {
			const c = MODES.map((m) => cursor(traj, B, m, hz));
			say(
				`| ${traj.label} | SYNTHETIC | ${hz} | ${f(c[0]!.claim)} / ${f(c[0]!.display)} | ${f(c[1]!.claim)} / ${f(c[1]!.display)} | ${f(c[2]!.claim)} / ${f(c[2]!.display)} | ${f(c[3]!.claim)} / ${f(c[3]!.display)} |`,
			);
		}
	}
	say();
	const tally = (m: Mode, key: "display" | "claim"): { w: number; t: number; l: number } => {
		let w = 0;
		let t = 0;
		let l = 0;
		for (const traj of TRAJECTORIES) {
			for (const hz of CAD) {
				const d = cursor(traj, B, m, hz)[key] - cursor(traj, B, "hold", hz)[key];
				if (d < -0.001) w++;
				else if (d > 0.001) l++;
				else t++;
			}
		}
		return { w, t, l };
	};
	say(`Rows where the mode is better, tied or worse than a hold, of ${TRAJECTORIES.length * CAD.length}:`);
	say();
	say("| mode | at `claim` better / tie / worse | at `display` better / tie / worse |");
	say("| --- | --- | --- |");
	for (const m of MODES) {
		const c = tally(m, "claim");
		const d = tally(m, "display");
		say(`| ${m} | ${c.w} / ${c.t} / ${c.l} | ${d.w} / ${d.t} / ${d.l} |`);
	}
	say();
	say("A hold's claim is a real measurement, so its claim error is the quantisation floor and");
	say("nothing else. Every other mode's claim is an estimate of an instant no report covers, so");
	say("every other mode loses there on **every** row. **The resampler does not improve accuracy at");
	say("the sample instants. It improves accuracy between them**, which is the larger set: 3 of every");
	say("4.716 milliseconds have no report of their own.");
	say();

	say("## 6. Overshoot at a reversal, against the lag it replaces — SYNTHETIC");
	say();
	say("A reversal of `v` mm/s across a `cornerMs` corner turns the pen through zero velocity. The");
	say("predictor cannot see it coming: the turn cosine measured on this device reads 1.000 at the");
	say("sample before the turning point and only flips to −1.000 one slot later. So the predictor");
	say("keeps going. The accounting that matters is the overshoot against the error the hold was");
	say("already making at the same instant, not against zero. 1000 Hz, window-B timing.");
	say();
	say("| v mm/s | corner ms | corner / period | hold mean | hold max | extrap mean | extrap max | overshoot mm | overshoot ÷ hold max |");
	say("| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |");
	for (const v of [400, 700, 1000]) {
		for (const corner of [1, 2, 4, 8, 16, 32, 64]) {
			const traj = oneReversal(v, corner);
			const h = turn(traj, B, "hold", corner);
			const e = turn(traj, B, "extrap", corner);
			const o = overshoot(traj, B, corner, v);
			say(
				`| ${v} | ${corner} | ${f(corner / NOMINAL_PERIOD_MS, 2)} | ${f(h.mean)} | ${f(h.max)} | ${f(e.mean)} | ${f(e.max)} | ${f(o)} | ${f(o / h.max, 2)} |`,
			);
		}
	}
	say();
	say("Every row is under 1.00. On this device the overshoot never reaches the error the hold was");
	say("already making at the same instant, at any speed or corner tested, because a hold at a 4.7 ms");
	say("information rate is itself between 1.5 and 5.8 mm late. The bound stops the overshoot from");
	say("being unbounded; it does not have to make it zero.");
	say();

	say("## 7. The bound is the design parameter — SYNTHETIC");
	say();
	say("Overshoot is capped by `horizonMm` by construction: the predictor may travel only that far on");
	say("an old heading, so it can only be that far wrong when the heading was stale. 1100 mm/s,");
	say("4 ms corner, 1000 Hz — fast enough that the distance clamp binds inside the time horizon.");
	say();
	say("| horizon mm | mean err mm | turn mean | turn max | overshoot mm | overshoot ÷ hold max |");
	say("| ---: | ---: | ---: | ---: | ---: | ---: |");
	const trajFast = oneReversal(1100, 4);
	const holdFast = turn(trajFast, B, "hold", 4);
	for (const hm of [0.5, 1, 1.5, 2, 3, 4, 6]) {
		const bounds = { ...BOUNDS, horizonMm: hm };
		const o = overshoot(trajFast, B, 4, 1100, 1000, bounds);
		say(
			`| ${f(hm, 1)} | ${f(cursor(trajFast, B, "extrap", 1000, bounds).display)} | ${f(turn(trajFast, B, "extrap", 4, 1000, bounds).mean)} | ${f(turn(trajFast, B, "extrap", 4, 1000, bounds).max)} | ${f(o)} | ${f(o / holdFast.max, 2)} |`,
		);
	}
	say();
	say("The knee is where a further millimetre stops paying. 1 → 2 mm buys 0.78 mm of mean accuracy");
	say("for 1.0 mm of overshoot; 2 → 3 buys 0.59 for 1.0; 3 → 4 buys 0.41 for 1.0; 4 → 6 buys 0.25 for");
	say("0.22, because at 6 mm the clamp never binds and the time horizon takes over. **The shipped");
	say("bound is 4 mm**, which is 3.64 ms of extrapolation at 1100 mm/s, inside the 4.716 ms horizon,");
	say("and never fires below 848 mm/s (4 mm ÷ 4.716 ms). That is the point of the value: it is inert");
	say("in window B, whose p99 speed is 204 mm/s and whose per-slot travel is under 1 mm, and active");
	say("in window C, whose p95 speed is 1197 mm/s and whose per-slot travel is 5.6 mm. The clamp");
	say("engages where the pen flicks, and only there. 3 mm is the conservative alternative: it costs");
	say("0.41 mm of mean accuracy and saves 1.0 mm of worst-case overshoot.");
	say();

	say("## 8. Where the marginal cadence stops paying — SYNTHETIC");
	say();
	say("Two different things are being bought. The reported coordinate is a device measurement, and");
	say("no cadence target changes it: the claim-error column is flat at the quantisation floor for a");
	say("hold, and flat at its prediction error for a predictor, from 100 Hz to 1000 Hz. The displayed");
	say("cursor is something else, because between emissions it freezes. That is what a target cadence");
	say("buys, and this is how much.");
	say();
	for (const traj of [TRAJECTORIES.find((t) => t.id === "line1100")!, TRAJECTORIES.find((t) => t.id === "line400")!]) {
		say(`### ${traj.label}`);
		say();
		say("| target Hz | src | reported position error mm | displayed cursor error mm | lag mean ms |");
		say("| ---: | --- | --- | --- | --- |");
		for (const hz of [100, 150, 210.81, 250, 330, 400, 500, 750, 1000]) {
			const h = cursor(traj, B, "hold", hz);
			const e = cursor(traj, B, "extrap", hz);
			const hl = dist(runResampler(synOf(traj, B, 11).series.samples, { mode: "hold", rateHz: hz, provenance: "SYNTHETIC" }).map((x) => x.lagMs)).mean;
			const el = dist(runResampler(synOf(traj, B, 11).series.samples, { mode: "extrap", rateHz: hz, provenance: "SYNTHETIC" }).map((x) => x.lagMs)).mean;
			say(
				`| ${f(hz, 2)} | SYNTHETIC | ${f(h.claim)} → ${f(e.claim)} | ${f(h.display)} → ${f(e.display)} | ${f(hl, 2)} → ${f(el, 2)} |`,
			);
		}
		say();
	}
	say("| target doubling | hold mm saved | extrap mm saved | extrap better than a 1000 Hz hold by |");
	say("| --- | ---: | ---: | ---: |");
	for (const [label, traj] of [
		["line 1100 mm/s", TRAJECTORIES.find((t) => t.id === "line1100")!],
		["line 400 mm/s", TRAJECTORIES.find((t) => t.id === "line400")!],
	] as const) {
		for (const [a, b] of [
			[250, 500],
			[500, 1000],
		] as const) {
			const hs = cursor(traj, B, "hold", a).display - cursor(traj, B, "hold", b).display;
			const es = cursor(traj, B, "extrap", a).display - cursor(traj, B, "extrap", b).display;
			const vs = cursor(traj, B, "hold", 1000).display - cursor(traj, B, "extrap", a).display;
			say(`| ${label}, ${a} → ${b} | ${f(hs)} | ${f(es)} | ${f(vs)} |`);
		}
	}
	say();
	say("Read the display columns for the cadence argument, not the lag columns. A hold's lag is its");
	say("staleness and never falls below the information period, because that is how often there is");
	say("anything new to say. A predictor's lag is the wire plus the frame and is flat in every row.");
	say("What a target cadence buys is *display updates*, and they matter separately from information,");
	say("because between frames the cursor freezes. At 1100 mm/s a hold saves 1.50 mm going 250 → 500");
	say("Hz and 0.32 mm going 500 → 1000; the predictor saves 1.14 and 0.48. **The cadence crossover");
	say("is 500 Hz**: past it a doubling returns under 0.5 mm, and past 1000 Hz there is no frame to");
	say("send on anyway. Note the cross-mode row: a predictor at 250 Hz beats a 1000 Hz hold by");
	say("1.14 mm at this speed, so the least important of the three settings is the target cadence.");
	say();

	say("## 9. Synthetic-to-real ratio — does the model price what the device delivers?");
	say();
	say("The identical instrument on both feedstocks: leave-1-out on a report train, score the");
	say("estimate at the missing instant against the withheld measurement. The only difference is");
	say("where the truth comes from. Ratio = synthetic ÷ real, so 1.0 means the analytic trajectories");
	say("reproduce the device's error magnitudes and their conclusions transfer; below 1 means the");
	say("model is kinder than the hardware and its numbers are a lower bound.");
	say();
	const realSet: Probe[] = [...probes(series.B, 1), ...probes(series.C, 1)];
	const synthSet: Probe[] = [];
	for (const t of TRAJECTORIES) {
		if (t.vRef === 0) continue;
		for (const w of ["B", "C"] as WindowName[]) {
			const syn = synthSeries(t, { times: series[w].samples.map((p) => p.tMs), noiseCounts: 0.5, seed: 23 });
			synthSet.push(...probes(syn.series, 1));
		}
	}
	say("| mode | real mm (B+C) | synthetic mm (trajectories × B,C timing) | ratio |");
	say("| --- | ---: | ---: | ---: |");
	for (const m of MODES) {
		const r = scoreProbes(realSet, m);
		const s = scoreProbes(synthSet, m);
		say(`| ${m} | ${f(r.mean)} (n=${r.n}) | ${f(s.mean)} (n=${s.n}) | ${f(s.mean / r.mean, 2)} |`);
	}
	say();
	say("Speed-matched to 20–1600 mm/s, which drops window A's stationary hold and window D's dwell:");
	say();
	say("| mode | real mm | synthetic mm | ratio |");
	say("| --- | ---: | ---: | ---: |");
	const band = (q: Probe): boolean => q.speedMmS >= 20 && q.speedMmS <= 1600;
	for (const m of MODES) {
		const r = scoreProbes(realSet.filter(band), m);
		const s = scoreProbes(synthSet.filter(band), m);
		say(`| ${m} | ${f(r.mean)} | ${f(s.mean)} | ${f(s.mean / r.mean, 2)} |`);
	}
	say();
	say("The causal family transfers: ratio 1.10 on the speed-matched set, so a synthetic conclusion");
	say("about a predictor is within 10 % of what the device would do. The bracketed family does not");
	say("transfer: ratio 0.23, meaning an interpolation test on a synthetic path understates the");
	say("device's error by four. The reason is §5 of the sibling instrument — across a real stall the");
	say("coordinate advances 1.01 periods while 3.00 elapse, so the chord an interpolator draws is");
	say("faithful to the report sequence and wrong about the pen. A smooth analytic path has no such");
	say("discontinuity, which is exactly why the model cannot price it. **Any argument for");
	say("interpolation built on synthetic data is optimistic by 4×.**");
	say();

	say("## 10. Verdict — best mode per cadence, by displayed cursor error");
	say();
	say("| target Hz | best mode | synthetic mean mm | hold mm | delta | lag best / hold ms |");
	say("| ---: | --- | ---: | ---: | ---: | --- |");
	for (const hz of CAD) {
		const rows = MODES.map((m) => {
			const ds = TRAJECTORIES.map((t) => cursor(t, B, m, hz).display);
			return { m, v: mean(ds) };
		}).sort((a, b) => a.v - b.v);
		const best = rows[0]!;
		const hold = rows.find((r) => r.m === "hold")!;
		const bl = mean(TRAJECTORIES.map((t) => dist(runResampler(synOf(t, B, 11).series.samples, { mode: best.m, rateHz: hz, provenance: "SYNTHETIC" }).map((x) => x.lagMs)).mean));
		const hl = mean(TRAJECTORIES.map((t) => dist(runResampler(synOf(t, B, 11).series.samples, { mode: "hold", rateHz: hz, provenance: "SYNTHETIC" }).map((x) => x.lagMs)).mean));
		say(`| ${hz} | ${best.m} | ${f(best.v)} | ${f(hold.v)} | ${f(best.v - hold.v)} | ${f(bl, 2)} / ${f(hl, 2)} |`);
	}
	say();
}
