// origin: new
// Structure report: periodicity, hazard, spatial, host and stationarity sections of the stall
// study. Called by run.ts; prints only, computes nothing that is not quotable, writes nothing.
import { type Frame, type Window } from "./core.ts";
import { allIntervals, spatialGrid, spatialTimeMatched } from "./features.ts";
import { hazardStratified, rankCorr, rateVsSpeedBySecond, spectrumCoherence } from "./controls.ts";
import { frameOffset, hazardByRun, perSecond, precursorByPrevInterval } from "./hazard.ts";
import {
	conditionalEmpty,
	digest,
	driftFit,
	gridResidual,
	interStall,
	modTest,
	occupancySeries,
	periodGrid,
	phaseReport,
	quarters,
	runLengths,
	slotIntervalHistogram,
	spectrumVsShuffle,
	lastNullMaxP,
} from "./periodic.ts";
import { median, quantile } from "./stats.ts";

const h = (s: string) => console.log(`\n## ${s}\n`);
const pad = (s: string | number, n: number) => String(s).padStart(n);

export function printStructure(W: Window[], frame: Frame): void {
	const C = W.find((x) => x.name === "C")!;

	h("8. Periodicity — inter-stall intervals");
	console.log("| W | events | intervals | min ms | p50 ms | mean ms | max ms | CV | lag-1 r | frac below mean |");
	console.log("| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |");
	for (const w of W) {
		if (!w.stalls.length) continue;
		const iv = interStall(w);
		console.log(
			`| ${w.name} | ${w.stalls.length} | ${iv.intervals.length} | ${iv.minMs.toFixed(1)} | ${iv.p50Ms.toFixed(1)} | ${iv.meanMs.toFixed(1)} | ${iv.maxMs.toFixed(1)} | ${iv.cv.toFixed(2)} | ${iv.ac1.toFixed(3)} | ${iv.shortFrac.toFixed(3)} |`,
		);
	}
	{
		const iv = interStall(C);
		const hist = slotIntervalHistogram(iv, 60);
		const top = [...hist.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
		console.log(
			`\nC inter-stall intervals in slots, min/p25/p50/p75/max: ${digest(iv.intervalsSlots)}. Most common: ${top.map(([k, v]) => `${k}×${v}`).join(", ")}.`,
		);
	}

	h("9. Periodicity — circular phase tests (Rayleigh; epoch-invariant, so an unknown timer origin is not a problem)");
	console.log("| W | period | R | Z | p | n |");
	console.log("| --- | ---: | ---: | ---: | ---: | ---: |");
	for (const w of W) {
		if (w.stalls.length < 20) continue;
		const on = w.stalls.map((s) => s.onsetMs - w.t0Ms);
		for (const P of [10, 20, 25, 50, 100, 250, 500, 1000]) {
			const r = phaseReport(on, P);
			console.log(`| ${w.name} | ${P} ms | ${r.R.toFixed(4)} | ${(r.n * r.R * r.R).toFixed(2)} | ${r.p.toExponential(2)} | ${r.n} |`);
		}
	}

	h("10. Periodicity — occupancy spectrum against a shuffled-gap null");
	for (const w of W) {
		if (w.stalls.length < 20) continue;
		const grid = periodGrid(2, 400, 48);
		const peaks = spectrumVsShuffle(w, grid, 200);
		const best = [...peaks].sort((a, b) => b.power - a.power).slice(0, 6);
		console.log(`\n**${w.name}** — top peaks over 2–400 slots (${(2 * w.b).toFixed(0)}–${(400 * w.b).toFixed(0)} ms), 200 shuffles`);
		console.log(`maximum over the whole grid: corrected p = ${lastNullMaxP.toFixed(3)} (the null is each shuffle's own maximum)`);
		console.log("| period ms | periods | power | null p |");
		console.log("| ---: | ---: | ---: | ---: |");
		for (const p of best) console.log(`| ${p.periodMs.toFixed(1)} | ${p.periodSlots.toFixed(1)} | ${p.power.toFixed(3)} | ${p.nullP.toFixed(3)} |`);
		for (const ms of [10, 100]) {
			const near = peaks.reduce((a, b) => (Math.abs(b.periodMs - ms) < Math.abs(a.periodMs - ms) ? b : a));
			console.log(`named ${ms} ms → nearest grid ${near.periodMs.toFixed(2)} ms, power ${near.power.toFixed(3)}, null p ${near.nullP.toFixed(3)}`);
		}
	}

	h("11. Periodicity — count-based gates (slot-ordinal residue classes)");
	for (const w of W) {
		if (w.stalls.length < 20) continue;
		let bestP = 1, bestN = 0, bestWorst = 0;
		for (let N = 2; N <= 64; N++) {
			const m = modTest(w, N);
			if (Number.isFinite(m.p) && m.p < bestP) {
				bestP = m.p;
				bestN = N;
				bestWorst = m.worst;
			}
		}
		console.log(
			`${w.name}: best residue class N=${bestN}, p=${bestP.toExponential(2)}, max/expected ${bestWorst.toFixed(2)}×; Bonferroni over 63 tests → ${(bestP * 63).toExponential(2)}`,
		);
	}

	h("12. Periodicity — clumping, run structure, drift");
	console.log("| W | P(empty) | P(empty\\|prev empty) | P(empty\\|prev present) | isolated holes | longest run |");
	console.log("| --- | ---: | ---: | ---: | ---: | ---: |");
	for (const w of W) {
		const c = conditionalEmpty(w);
		const r = runLengths(w);
		console.log(
			`| ${w.name} | ${c.base.toFixed(3)} | ${c.givenEmpty.toFixed(3)} | ${c.givenOne.toFixed(3)} | ${r.isolated}/${r.runs.length} | ${r.maxRun} |`,
		);
	}
	console.log("\nStall onsets per quarter, slot-grid drift fit, and closing-report residual against a perfect grid:");
	for (const w of W) {
		const d = driftFit(w);
		console.log(
			`  ${w.name}: quarters ${JSON.stringify(quarters(w))} | fitted period ${d.slope.toFixed(4)} ms | max grid residual ${d.residualMax.toFixed(1)} ms`,
		);
	}
	console.log(`  C closing-report residual vs a perfect grid, min/p25/p50/p75/max: ${digest(gridResidual(C))} ms`);
	{
		const rl = runLengths(C);
		const kk = [...rl.byK.entries()].sort((a, b) => a[0] - b[0]);
		console.log(`  C hole length histogram k: ${kk.map(([k, v]) => `${k}→${v}`).join(", ")}`);
	}

	h("13. Hazard — is a slot more likely to be empty after a run of good slots?");
	console.log("| W | run 0 | 1 | 2 | 3 | 4–6 | 7–12 | 13+ |");
	console.log("| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |");
	for (const w of W) {
		if (w.stalls.length < 20) continue;
		const rows = hazardByRun(w, 20);
		const agg = (lo: number, hi: number) => {
			let s = 0, n = 0;
			for (let i = lo; i <= hi; i++) {
				s += rows[i]!.holes;
				n += rows[i]!.slots;
			}
			return n ? (s / n).toFixed(3) : "—";
		};
		console.log(
			`| ${w.name} | ${agg(0, 0)} | ${agg(1, 1)} | ${agg(2, 2)} | ${agg(3, 3)} | ${agg(4, 6)} | ${agg(7, 12)} | ${agg(13, 20)} |`,
		);
	}
	console.log("\nC hazard run by run, `run → holes/slots = rate`:");
	console.log(
		"  " +
			hazardByRun(C, 16)
				.map((r) => `${r.run}→${r.holes}/${r.slots}=${r.rate.toFixed(3)}`)
				.join("  "),
	);
	console.log("\nC hazard split by the pen's speed at that slot (motion control):");
	console.log("| speed band | slots | P(hole after 1 good slot) | n | P(hole after ≥3 good slots) | n |");
	console.log("| --- | ---: | ---: | ---: | ---: | ---: |");
	for (const r of hazardStratified(C))
		console.log(
			`| ${r.speedBand} | ${r.n} | ${r.rateRun1.toFixed(3)} | ${r.nRun1} | ${r.rateRun3.toFixed(3)} | ${r.nRun3} |`,
		);

	h("14. Precursor — does an early-delivered interval precede a hole?");
	console.log("| W | previous interval | intervals | next is a hole | rate |");
console.log("| --- | --- | ---: | ---: | ---: |");
	for (const w of W) {
		if (w.stalls.length < 20) continue;
		for (const r of precursorByPrevInterval(w))
			console.log(`| ${w.name} | ${r.prevClass} | ${r.intervals} | ${r.nextIsHole} | ${r.rate.toFixed(3)} |`);
	}

	h("15. Spatial clustering");
	for (const w of W) {
		if (w.stalls.length < 20) continue;
		const { pos, neg } = allIntervals(w, 200, frame);
		const g = spatialGrid(pos, neg, frame, 8, 5);
		const tm = spatialTimeMatched(pos, neg, frame, 300);
		console.log(`\n**${w.name}** — ${pos.length} onsets over ${neg.length} baseline samples, 8×5 grid`);
		console.log(
			`chi² ${g.chi2.toFixed(1)}, df ${g.df}, p ${g.p.toExponential(2)} | time-matched null: median chi² ${tm.nullMedian.toFixed(1)}, p ${tm.nullP.toFixed(3)}`,
		);
		console.log("cells, `onsets/baseline`:");
		for (let iy = 4; iy >= 0; iy--) {
			const row = g.cells
				.slice(iy * 8, iy * 8 + 8)
				.map((c) => `${pad(c.pos, 3)}/${pad(c.neg, 5)}`)
				.join(" ");
			console.log(`  ${row}`);
		}
		const rates = g.cells.filter((c) => c.neg >= 20).map((c) => c.ratio).sort((a, b) => a - b);
		console.log(`  cell rate ratio, min/p25/p50/p75/max over cells with ≥20 baseline samples: ${digest(rates)}`);
	}

	h("16. Pressure, tilt, hover state");
	console.log("| W | hover | tip | oor | p>0 | pressure p50 (tip) | tiltA | tiltB |");
	console.log("| --- | ---: | ---: | ---: | ---: | ---: | --- | --- |");
	for (const w of W) {
		const t = w.reps.filter((r) => r.mode === "tip");
		console.log(
			`| ${w.name} | ${w.reps.filter((r) => r.mode === "hover").length} | ${t.length} | ${w.reps.filter((r) => r.mode === "oor").length} | ${w.reps.filter((r) => r.p > 0).length} | ${t.length ? median(t.map((r) => r.p)).toFixed(0) : "—"} | ${Math.min(...w.reps.map((r) => r.tiltA))}..${Math.max(...w.reps.map((r) => r.tiltA))} | ${Math.min(...w.reps.map((r) => r.tiltB))}..${Math.max(...w.reps.map((r) => r.tiltB))} |`,
		);
	}

	h("17. Host-side — was a read already pending when each hole began?");
	console.log("| W | stalls | request in flight before onset | median latency of the closing completion ms | min ms |");
	console.log("| --- | ---: | ---: | ---: | ---: |");
	for (const w of W) {
		const sub = new Map<string, number[]>();
		for (const s of w.submits) {
			const k = s.irpId.toString();
			(sub.get(k) ?? sub.set(k, []).get(k)!).push(s.tUs);
		}
		let waiting = 0;
		const lat: number[] = [];
		for (const s of w.stalls) {
			const onUs = w.reps[s.before]!.tUs + (w.reps[s.after]!.tUs - w.reps[s.before]!.tUs) / s.k;
			const closing = w.completes.find((c) => c.tUs === w.reps[s.after]!.tUs);
			if (!closing) continue;
			const prior = (sub.get(closing.irpId.toString()) ?? []).filter((t) => t < onUs);
			if (prior.length) waiting++;
			const last = prior[prior.length - 1];
			if (last !== undefined) lat.push((w.reps[s.after]!.tUs - last) / 1000);
		}
		console.log(
			`| ${w.name} | ${w.stalls.length} | ${waiting} | ${lat.length ? median(lat).toFixed(1) : "—"} | ${lat.length ? Math.min(...lat).toFixed(1) : "—"} |`,
		);
	}

	h("18. Sub-millisecond timestamp offset — a step at a hole means a timebase change");
	{
		const fo = frameOffset(C);
		console.log(`  C offset before a hole, p50 ${median(fo.before).toFixed(0)} µs; after a hole, p50 ${median(fo.after).toFixed(0)} µs`);
		const s = perSecond(C, (i) => fo.series[i]!);
		console.log("  per second, median offset µs (p10–p90):");
		console.log("  " + s.map((r) => `s${r.second}:${r.median.toFixed(0)}(${r.p10.toFixed(0)}–${r.p90.toFixed(0)})`).join("  "));
	}

	h("19. Per-second stationarity (window C)");
	console.log("| s | reports | missing | median speed mm/s | p10 | p90 |");
	console.log("| ---: | ---: | ---: | ---: | ---: | ---: |");
	{
		const sp = new Map<number, number>();
		for (const s of C.stalls) {
			const sec = Math.floor((s.onsetMs - C.t0Ms) / 1000);
			sp.set(sec, (sp.get(sec) ?? 0) + 1);
		}
		const spd = new Map<number, number[]>();
		for (let i = 2; i < C.reps.length - 2; i++) {
			const a = C.reps[i - 2]!, b = C.reps[i + 2]!;
			const sec = Math.floor((a.tMs - C.t0Ms) / 1000);
			const dt = (b.tMs - a.tMs) / 1000;
			if (dt <= 0 || dt > 0.03) continue;
			(spd.get(sec) ?? spd.set(sec, []).get(sec)!).push(Math.hypot(b.x - a.x, b.y - a.y) / 200 / dt);
		}
		for (let s = 0; s < 12; s++) {
			const n = C.reps.filter((r) => Math.floor((r.tMs - C.t0Ms) / 1000) === s).length;
			if (!n) continue;
			const v = spd.get(s) ?? [];
			console.log(
				`| ${s} | ${n} | ${sp.get(s) ?? 0} | ${v.length ? median(v).toFixed(0) : "—"} | ${v.length ? quantile(v, 10).toFixed(0) : "—"} | ${v.length ? quantile(v, 90).toFixed(0) : "—"} |`,
			);
		}
	}

	h("20. Occupancy series, window C (1 = a report arrived, 0 = slot empty)");
	{
		const occ = occupancySeries(C);
		console.log("  first 240 slots, 48 per line:");
		for (let i = 0; i < 240; i += 48) console.log("    " + Array.from(occ.slice(i, i + 48)).join(""));
		console.log(`  window C total: ${C.reps.length} ones, ${C.slots - C.reps.length} zeros, ${C.slots} slots`);
	}

	h("21. Is the low-frequency spectrum the pen or the panel?");
	{
		const grid = periodGrid(2, 400, 48);
		const co = spectrumCoherence(C, grid);
		const r = rankCorr(
			co.map((x) => x.holePower),
			co.map((x) => x.speedPower),
		);
		console.log(`C: rank correlation between the hole spectrum and the pen-speed spectrum over 48 periods = ${r.toFixed(3)}`);
		console.log("top hole peaks with the pen-speed power standing at the same period:");
		console.log("| period ms | hole power | speed power |");
		console.log("| ---: | ---: | ---: |");
		for (const x of [...co].sort((a, b) => b.holePower - a.holePower).slice(0, 6))
			console.log(`| ${x.periodMs.toFixed(0)} | ${x.holePower.toFixed(3)} | ${(x.speedPower / 1e6).toFixed(2)} ×10⁶ |`);
		console.log("top pen-speed periods:");
		console.log(
			"  " +
				[...co]
					.sort((a, b) => b.speedPower - a.speedPower)
					.slice(0, 6)
					.map((x) => `${x.periodMs.toFixed(0)} ms`)
					.join(", "),
		);
	}

	h("22. Per-second loss against per-second pen speed (window C)");
	console.log("| s | missing | slots | loss % | median speed mm/s | p90 |");
	console.log("| ---: | ---: | ---: | ---: | ---: | ---: |");
	{
		const t = rateVsSpeedBySecond(C);
		for (const r of t)
			console.log(
				`| ${r.second} | ${r.missing} | ${r.slots} | ${((100 * r.missing) / r.slots).toFixed(1)} | ${r.medianSpeed.toFixed(0)} | ${r.p90Speed.toFixed(0)} |`,
			);
		const m = t.map((r) => r.missing / r.slots), v = t.map((r) => r.medianSpeed);
		const mm = median(m), vv = median(v);
		let sab = 0, sa = 0, sb = 0;
		for (let i = 0; i < m.length; i++) {
			sab += (m[i]! - mm) * (v[i]! - vv);
			sa += (m[i]! - mm) ** 2;
			sb += (v[i]! - vv) ** 2;
		}
		console.log(`\nPearson r(loss fraction per second, median speed per second) = ${(sab / Math.sqrt(sa * sb)).toFixed(3)} over ${m.length} seconds`);
	}
}
