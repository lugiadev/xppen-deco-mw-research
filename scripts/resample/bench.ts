// origin: new
// The benchmark half of the causal resampler: what the four captured streams pay for each mode,
// what a withheld report is reconstructed as, and how much of the answer a synthetic trajectory is
// allowed to speak for. Run it with
//
//   bun run scripts/resample/bench.ts
//
// Read-only: it parses the four P1 captures and writes nothing. Every table names its feedstock —
// REAL means a captured device report, SYNTHETIC means an analytic path with an exact truth — and
// every rate column is printed beside the 212 Hz the stream actually carries.
import { InfoNote, MM_PER_COUNT, NOMINAL_PERIOD_MS, type WindowName } from "./consts";
import { loadWindow, timingProfile, type Series } from "./series";
import { dist, probes } from "./metrics";
import { BOUNDS, runResampler } from "./causal";
import { CAD, MODES, VARIANTS, scoreProbes } from "./shared";
import { branchMix, distinctRate, fresh, inter, lag, ratePerSec } from "./stream";
import { syntheticTables } from "./bumps";
import { f, pctf } from "./fmt";

const WIN: WindowName[] = ["A", "B", "C", "D"];

export function main(): string {
	const out: string[] = [];
	const say = (s = ""): void => void out.push(s);
	const series = {} as Record<WindowName, Series>;
	for (const w of WIN) series[w] = loadWindow(w);

	say("# Causal resampler — instrument output");
	say();
	say(InfoNote);
	say();
	say("Feedstocks, named in every table:");
	say();
	say("- **REAL** — a report captured from XHW-01 on `EP 0x83`, replayed at its recorded arrival");
	say("  instant. The coordinate is a device measurement; there is no truth between reports.");
	say("- **SYNTHETIC** — an analytic path with an exact position at every instant, sampled on a");
	say("  real capture's inter-report intervals, quantised to integer wire counts, ±0.5 count of");
	say("  noise. Every number from this feedstock is a model output, not a measurement.");
	say();
	say("Every report the resampler emits carries `provenance: REAL | SYNTHETIC`, and every per-stream");
	say("row below repeats it in the `src` column. Aggregate tables name the feedstock in the heading.");
	say();
	say("Frame model: `EP 0x83` has `bInterval = 1`, so a report accepted at frame `f` reaches the");
	say("host at `f + 1 ms`. One report per frame leaves, at most. Every mode pays that millisecond;");
	say("it cancels between modes and not against zero, so it is printed in every lag column.");
	say();
	say(
		`Bounds shipped: horizon ${f(BOUNDS.horizonMs, 3)} ms / ${f(BOUNDS.horizonMm, 1)} mm, gap factor ${BOUNDS.gapFactor}, order ${BOUNDS.order}, speed floor ${BOUNDS.speedFloorMmS} mm/s.`,
	);
	say();

	// §1 ───────────────────────────────────────────────────────────────────────────────────────
	say("## 1. What the four windows contain — REAL");
	say();
	say("| W | reports | period ms | missing slots | stall runs | dt p50 / p95 / p99 ms | info Hz |");
	say("| --- | ---: | ---: | ---: | ---: | --- | ---: |");
	for (const w of WIN) {
		const tp = timingProfile(series[w]);
		const dur = series[w].samples.at(-1)!.tMs / 1000;
		say(
			`| ${w} | ${series[w].samples.length} | ${f(tp.periodMs, 4)} | ${f(tp.missingPct, 2)} % | ${tp.stallEvents} | ${f(tp.jitterMs.p50, 2)} / ${f(tp.jitterMs.p95, 2)} / ${f(tp.jitterMs.p99, 2)} | ${f((series[w].samples.length - 1) / dur, 2)} |`,
		);
	}
	say();
	say("The information rate is the report rate. Nothing downstream changes it, and every rate");
	say("column below is emission, not measurement.");
	say();

	// §2 ───────────────────────────────────────────────────────────────────────────────────────
	say("## 2. Emission profile — REAL input, one row per mode and cadence");
	say();
	say("`lag` is `arrival − the instant the value describes`; for a hold that is its staleness, for");
	say("a predictor it is the frame quantisation. `fresh` is `arrival − newest real report`: the");
	say("column that must not move, because a mode that lowers it is inventing information.");
	say();
	for (const w of ["B", "C"] as WindowName[]) {
		say(
			`### Window ${w} — REAL (information rate ${f((series[w].samples.length - 1) / (series[w].samples.at(-1)!.tMs / 1000), 2)} Hz)`,
		);
		say();
		say(
			"| mode | src | Hz | emitted/s | distinct/s | branch hold/lin/extrap % | lag mean / p95 ms | fresh mean ms | interval p50 / p95 / p99 ms |",
		);
		say("| --- | --- | ---: | ---: | ---: | --- | --- | ---: | --- |");
		for (const cad of CAD) {
			for (const v of VARIANTS) {
				const r = runResampler(series[w].samples, { mode: v.mode, rateHz: cad, provenance: "REAL", holdBackMs: v.back });
				const l = lag(r);
				const iv = inter(r);
				say(
					`| ${v.id} | REAL | ${cad} | ${f(ratePerSec(r), 1)} | ${f(distinctRate(r), 1)} | ${branchMix(r)} | ${f(l.mean, 2)} / ${f(l.p95, 2)} | ${f(fresh(r).mean, 2)} | ${f(iv.p50, 2)} / ${f(iv.p95, 2)} / ${f(iv.p99, 2)} |`,
				);
			}
			say();
		}
	}

	// §3 ───────────────────────────────────────────────────────────────────────────────────────
	say("## 3. Freshness is a property of the input, not of the mode — REAL");
	say();
	say("If a mode could lower this it would be measuring something the device did not. Four windows,");
	say("three cadences, seven modes: one number per cell, or a range when the modes disagree.");
	say();
	say("| W | 250 Hz | 500 Hz | 1000 Hz |");
	say("| --- | ---: | ---: | ---: |");
	for (const w of WIN) {
		const cells = CAD.map((cad) => {
			const vals = VARIANTS.map(
				(v) => fresh(runResampler(series[w].samples, { mode: v.mode, rateHz: cad, provenance: "REAL", holdBackMs: v.back })).mean,
			);
			const lo = Math.min(...vals);
			const hi = Math.max(...vals);
			return Math.abs(hi - lo) < 0.005 ? f(lo, 2) : `${f(lo, 2)}–${f(hi, 2)}`;
		});
		say(`| ${w} | ${cells.join(" | ")} |`);
	}
	say();

	// §4 ───────────────────────────────────────────────────────────────────────────────────────
	say("## 4. Accuracy at a sample instant that produced no report — REAL");
	say();
	say("Leave-k-out on the captured train: k consecutive reports are removed, the kernels get the");
	say("rest, and the estimate at the first missing instant is scored against the withheld report.");
	say("Truth is a device measurement, so this is the only positional-accuracy table on real data.");
	say("At an instant that *did* produce a report every kernel returns it exactly — hold, bracket and");
	say("extrap all pass through real samples, asserted in `ta2.test.ts` — so the missing instant is");
	say("the only one worth tabulating.");
	say();
	say("| k | W | events | hold mm | bracket mm | extrap mm | hybrid mm |");
	say("| ---: | --- | ---: | ---: | ---: | ---: | ---: |");
	for (const k of [1, 3]) {
		const per = [];
		for (const w of WIN) {
			const set = probes(series[w], k);
			const row = MODES.map((m) => scoreProbes(set, m));
			per.push(row);
			say(`| ${k} | ${w} | ${row[0]!.n} | ${f(row[0]!.mean)} | ${f(row[1]!.mean)} | ${f(row[2]!.mean)} | ${f(row[3]!.mean)} |`);
		}
		const mean = MODES.map((_, i) => per.reduce((a, r) => a + r[i]!.mean, 0) / per.length);
		say(`| ${k} | **all four** | | ${f(mean[0]!)} | ${f(mean[1]!)} | ${f(mean[2]!)} | ${f(mean[3]!)} |`);
	}
	say();
	say("Window C, k = 1, split by whether the withheld report sat in a gap. Only the second row is");
	say("about a missing sample; the first is ordinary steady motion.");
	say();
	say("| subset | events | hold mm | bracket mm | extrap mm | hybrid mm |");
	say("| --- | ---: | ---: | ---: | ---: | ---: |");
	for (const [label, set] of [
		["C steady", probes(series.C, 1).filter((q) => q.gapMs < NOMINAL_PERIOD_MS * 1.8)],
		["C across a gap", probes(series.C, 1).filter((q) => q.gapMs > NOMINAL_PERIOD_MS * 2.5)],
	] as const) {
		const row = MODES.map((m) => scoreProbes(set, m));
		say(`| ${label} | ${row[0]!.n} | ${f(row[0]!.mean)} | ${f(row[1]!.mean)} | ${f(row[2]!.mean)} | ${f(row[3]!.mean)} |`);
	}
	say();

	syntheticTables(say, series);
	void MM_PER_COUNT;
	return out.join("\n");
}

if (import.meta.main) console.log(main());
