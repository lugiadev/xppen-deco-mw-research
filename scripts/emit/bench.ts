// origin: new — the harness. Run every architecture against every input, keep the numbers apart.
//
//   bun scripts/emit/bench.ts              # tables for both input families
//   bun scripts/emit/bench.ts real         # only the four captured windows
//   bun scripts/emit/bench.ts syn          # only the analytic trajectories
//   bun scripts/emit/bench.ts --json path  # machine-readable results
//
// Nothing here writes to artifacts/. The captures are opened read-only through capture.ts.

import { Stamped } from "./arch/stamped";
import { Hold } from "./arch/hold";
import { Hybrid } from "./arch/hybrid";
import { Interp } from "./arch/interp";
import { Predict } from "./arch/predict";
import { Stock } from "./arch/stock";
import { costed, type Costed } from "./cost";
import { CAPTURES, type Input, loadReal, loadSynthetic, travelMm } from "./streams";
import { type Metrics, measure } from "./metrics";
import { type Emitter } from "./types";
import { runStream } from "./usb";

export interface Cell {
	arch: string;
	input: string;
	kind: "real" | "synthetic";
	metrics: Metrics;
}

export interface BenchResult {
	real: Cell[];
	syn: Cell[];
	cost: Costed[];
	inputs: { id: string; kind: "real" | "synthetic"; note: string; frames: number; travelMm: number; spanS: number; meanGapMs: number }[];
}

export const ARCHES: { id: string; make: () => Emitter; stamped: boolean }[] = [
	{ id: "A-stock", make: () => new Stock(), stamped: false },
	{ id: "B-hold", make: () => new Hold(), stamped: false },
	{ id: "C-interp", make: () => new Interp(), stamped: false },
	{ id: "D-predict", make: () => new Predict(), stamped: false },
	{ id: "E-hybrid", make: () => new Hybrid(), stamped: false },
	{ id: "A+F", make: () => new Stamped(new Stock()), stamped: true },
	{ id: "B+F", make: () => new Stamped(new Hold()), stamped: true },
	{ id: "C+F", make: () => new Stamped(new Interp()), stamped: true },
	{ id: "D+F", make: () => new Stamped(new Predict()), stamped: true },
	{ id: "E+F", make: () => new Stamped(new Hybrid()), stamped: true },
];

export function runOne(make: () => Emitter, input: Input): Metrics {
	const arch = make();
	const run = runStream(arch, input.samples);
	const last = input.samples[input.samples.length - 1]!.tUs;
	let srcMaxGap = 0;
	for (let i = 1; i < input.samples.length; i++) srcMaxGap = Math.max(srcMaxGap, input.samples[i]!.tUs - input.samples[i - 1]!.tUs);
	const m = measure(run.emits, run.fromUs, run.toUs, input.samples.length, run.declined, input.truth, last, srcMaxGap / 1000);
	// Mode histograms and detector liveness live on the concrete class, not on the interface.
	const anyArch = arch as unknown as { modes?: Record<string, number>; turnMarksUs?: number[]; clamped?: number; held?: number };
	if (anyArch.modes) (m as Metrics & { modes?: Record<string, number> }).modes = { ...anyArch.modes };
	if (anyArch.turnMarksUs) (m as Metrics & { turns?: number }).turns = anyArch.turnMarksUs.length;
	return m;
}

export function runBench(root = "."): BenchResult {
	const real = loadReal(root);
	const cadence = real.find((r) => r.id === "real-B")?.samples ?? real[0]?.samples ?? [];
	const syn = loadSynthetic(cadence);
	const cells: BenchResult = { real: [], syn: [], cost: costed(), inputs: [] };

	for (const input of [...real, ...syn]) {
		const spanS = (input.samples[input.samples.length - 1]!.tUs - input.samples[0]!.tUs) / 1e6;
		cells.inputs.push({
			id: input.id,
			kind: input.kind,
			note: input.note,
			frames: input.samples.length,
			travelMm: Math.round(travelMm(input.samples)),
			spanS,
			meanGapMs: (spanS * 1000) / Math.max(1, input.samples.length - 1),
		});
		for (const a of ARCHES) {
			const m = runOne(a.make, input);
			const cell: Cell = { arch: a.id, input: input.id, kind: input.kind, metrics: m };
			if (input.kind === "real") cells.real.push(cell);
			else cells.syn.push(cell);
		}
	}
	return cells;
}

const fmt = (v: number, d = 2): string => (Number.isFinite(v) ? v.toFixed(d) : "—");

function table(title: string, header: string[], rows: string[][]): string {
	const w = header.map((h, i) => Math.max(h.length, ...rows.map((r) => (r[i] ?? "").length)));
	const line = (r: string[]): string => `| ${r.map((c, i) => (c ?? "").padEnd(w[i]!)).join(" | ")} |`;
	return [`### ${title}`, "", line(header), `| ${w.map((x) => "-".repeat(x)).join(" | ")} |`, ...rows.map(line), ""].join("\n");
}

/** Stock is the baseline for every comparison; it is looked up, never hard-coded. */
function baseline<T extends { arch: string }>(cells: T[]): T | undefined {
	return cells.find((c) => c.arch === "A-stock");
}

export function reportReal(b: BenchResult): string {
	const out: string[] = [];
	const byInput = new Map<string, Cell[]>();
	for (const c of b.real) {
		if (!byInput.has(c.input)) byInput.set(c.input, []);
		byInput.get(c.input)!.push(c);
	}
	for (const [input, cells] of byInput) {
		const info = b.inputs.find((i) => i.id === input)!;
		const base = baseline(cells)!.metrics;
		const rows = cells
			.filter((c) => !c.arch.includes("+"))
			.map((c) => {
				const m = c.metrics;
				return [
					c.arch,
					fmt(m.emitPerSec, 1),
				fmt(m.distinct10PerSec, 1),
				fmt(m.syntheticFrac * 100, 0),
				fmt(m.sampleAgeMs.p50, 2),
				fmt(m.sampleAgeMs.p95, 2),
				fmt(m.declaredAgeMs.p50, 2),
				fmt(m.declaredAgeMs.p50 - base.declaredAgeMs.p50, 2),
				fmt(m.interEmitMs.p50, 2),
				fmt(m.interEmitMs.p95, 2),
				fmt(m.interEmitMs.p99, 2),
				fmt(m.excessGapMs, 1),
				m.stable ? "yes" : "NO",
			];
		});
		out.push(
			table(
				`${input} — ${info.note} (${info.frames} frames, ${info.spanS.toFixed(2)} s, ${info.travelMm} mm of travel, mean frame gap ${info.meanGapMs.toFixed(2)} ms)`,
				[
					"arch",
					"emit/s",
					"dist10/s",
					"% synth",
					"sampleAge p50",
					"sampleAge p95",
					"declAge p50",
					"Δlat vs A",
					"jit p50",
					"jit p95",
					"jit p99",
					"excessGap",
					"stable",
				],
				rows,
			),
		);
	}
	return out.join("\n");
}

export function reportSynthetic(b: BenchResult): string {
	const out: string[] = [];
	const byInput = new Map<string, Cell[]>();
	for (const c of b.syn) {
		if (!byInput.has(c.input)) byInput.set(c.input, []);
		byInput.get(c.input)!.push(c);
	}
	for (const [input, cells] of byInput) {
		const info = b.inputs.find((i) => i.id === input)!;
		const rows = cells
			.filter((c) => !c.arch.includes("+"))
			.map((c) => {
			const m = c.metrics;
			return [
				c.arch,
				fmt(m.posErrInstantMm?.p50 ?? Number.NaN, 3),
				fmt(m.posErrInstantMm?.p95 ?? Number.NaN, 3),
				fmt(m.posErrDeclaredMm?.p50 ?? Number.NaN, 3),
				fmt(m.posErrDeclaredMm?.p95 ?? Number.NaN, 3),
				fmt(m.overshootMm?.max ?? Number.NaN, 3),
				fmt(m.extrapolatedFrac * 100, 1),
				fmt(m.distinct10PerSec, 1),
			];
		});
		out.push(
			table(
				`${input} — ${info.note} (${info.frames} frames, ${info.spanS.toFixed(2)} s, ${info.travelMm} mm)`,
				["arch", "err@wire p50", "err@wire p95", "err@claim p50", "err@claim p95", "overshoot max", "% extrapolated", "dist10/s"],
				rows,
			),
		);
	}
	return out.join("\n");
}

/** Mean across the eight trajectories, which is where a single ranked answer can be read. */
export function reportAggregate(b: BenchResult): string {
	const ids = [...new Set(b.syn.map((c) => c.input))];
	const rows: string[][] = [];
	for (const arch of ARCHES) {
		const cells = b.syn.filter((c) => c.arch === arch.id);
		const mean = (f: (m: Metrics) => number): number => cells.reduce((s, c) => s + f(c.metrics), 0) / cells.length;
		const worst = (f: (m: Metrics) => number): number => Math.max(...cells.map((c) => f(c.metrics)));
		const cost = b.cost.find((c) => arch.id.startsWith(c.id.slice(0, 1)));
		rows.push([
			arch.id,
			fmt(mean((m) => m.declaredAgeMs.p50), 2),
			fmt(mean((m) => m.posErrInstantMm?.p50 ?? Number.NaN), 3),
			fmt(mean((m) => m.posErrInstantMm?.p95 ?? Number.NaN), 3),
			fmt(worst((m) => m.posErrInstantMm?.max ?? Number.NaN), 3),
			fmt(worst((m) => m.overshootMm?.max ?? Number.NaN), 3),
			fmt(mean((m) => m.posErrDeclaredMm?.p50 ?? Number.NaN), 3),
			fmt(mean((m) => m.interEmitMs.p99), 2),
			fmt(mean((m) => m.emitPerSec), 0),
			fmt(mean((m) => m.distinct10PerSec), 0),
			cost ? String(cost.cyclesPerReport) : "—",
			cost ? String(cost.ramBytes) : "—",
		]);
	}
	return table(
		`All ${ids.length} trajectories — mean of per-trajectory statistics, worst-case column where marked`,
		[
			"arch",
			"declAge p50",
			"err@wire p50",
			"err@wire p95",
			"err max",
			"overshoot max",
			"err@claim p50",
			"jit p99",
			"emit/s",
			"dist10/s",
			"cyc/rpt",
			"RAM B",
		],
		rows,
	);
}

/** The question the ticket asks, answered on data: does anything beat stock on freshness AND error. */export function verdict(b: BenchResult): string {
	const ids = [...new Set(b.syn.map((c) => c.input))];
	const rows: string[][] = [];
	for (const arch of ARCHES) {
		let fresh = 0;
		let acc50 = 0;
		let acc95 = 0;
		let both = 0;
		for (const id of ids) {
			const base = b.syn.find((c) => c.input === id && c.arch === "A-stock")!.metrics;
			const cell = b.syn.find((c) => c.input === id && c.arch === arch.id)!.metrics;
			const f = cell.declaredAgeMs.p50 < base.declaredAgeMs.p50;
			const a50 = (cell.posErrInstantMm?.p50 ?? Infinity) < (base.posErrInstantMm?.p50 ?? 0);
			const a95 = (cell.posErrInstantMm?.p95 ?? Infinity) < (base.posErrInstantMm?.p95 ?? 0);
			if (f) fresh++;
			if (a50) acc50++;
			if (a95) acc95++;
			if (f && a50) both++;
		}
		rows.push([arch.id, `${fresh}/${ids.length}`, `${acc50}/${ids.length}`, `${acc95}/${ids.length}`, `${both}/${ids.length}`]);
	}
	return table("Beats stock on each axis, per trajectory", ["arch", "fresher", "acc p50", "acc p95", "both (p50)"], rows);
}

/**
 * The bound is the only free parameter in D and E, and it is not free: it is the lag the estimator is
 * allowed to cancel, and the same number is the distance a wrong prediction may travel past a
 * turning point. This sweep is the design chart.
 */
export function boundSweep(root = ""): string {
	const real = loadReal(root || ".");
	const cadence = real.find((r) => r.id === "real-B")?.samples ?? real[0]?.samples ?? [];
	const syn = loadSynthetic(cadence);
	const rows: string[][] = [];
	for (const bmm of [0.5, 1, 2, 3, 4, 6, 8]) {
		for (const [label, make] of [
			["D-predict", () => new Predict(Math.round(bmm * 200))],
			["E-hybrid", () => new Hybrid(Math.round(bmm * 200))],
		] as [string, () => Emitter][]) {
			const ms = syn.map((i) => runOne(make, i));
			const meanOf = (f: (m: Metrics) => number): number => ms.reduce((s, m) => s + f(m), 0) / ms.length;
			rows.push([
				`${bmm.toFixed(1)} mm`,
				label,
				fmt(meanOf((m) => m.posErrInstantMm?.p50 ?? Number.NaN), 3),
				fmt(Math.max(...ms.map((m) => m.posErrInstantMm?.max ?? Number.NaN)), 3),
				fmt(Math.max(...ms.map((m) => m.overshootMm?.max ?? 0)), 3),
				fmt(meanOf((m) => m.declaredAgeMs.p50), 2),
				fmt(meanOf((m) => m.extrapolatedFrac) * 100, 1),
			]);
		}
	}
	const base = syn.map((i) => runOne(() => new Stock(), i));
	rows.push([
		"stock",
		"A-stock",
		fmt(base.reduce((s, m) => s + (m.posErrInstantMm?.p50 ?? 0), 0) / base.length, 3),
		fmt(Math.max(...base.map((m) => m.posErrInstantMm?.max ?? 0)), 3),
		fmt(Math.max(...base.map((m) => m.overshootMm?.max ?? 0)), 3),
		fmt(base.reduce((s, m) => s + m.declaredAgeMs.p50, 0) / base.length, 2),
		"0.0",
	]);
	return table(
		"Prediction bound sweep — mean over the 8 trajectories; overshoot is the worst single trajectory",
		["bound", "arch", "err@wire p50", "err max", "overshoot max", "declAge p50", "% extrap"],
		rows,
	);
}

/**
 * What the two free bytes do. Without them a held report is indistinguishable from a new one, so the
 * receiver cannot tell a 1 kHz stream carrying 200 samples/s from a 200 Hz stream. With them every
 * report is individually identified and dattable.
 */
export function stampTable(root = ""): string {
	const real = loadReal(root || ".");
	const rows: string[][] = [];
	for (const input of real) {
		for (const [label, make] of [
			["A-stock", () => new Stock()],
			["A+F", () => new Stamped(new Stock())],
			["B-hold", () => new Hold()],
			["B+F", () => new Stamped(new Hold())],
		] as [string, () => Emitter][]) {
			const m = runOne(make, input);
			rows.push([
				input.id,
				label,
				fmt(m.emitPerSec, 1),
				fmt(m.distinct10PerSec, 1),
				fmt(m.distinct12PerSec, 1),
				fmt((1 - m.distinct12PerSec / m.emitPerSec) * 100, 1),
			]);
		}
	}
	return table(
		"Timestamp effect: distinct payloads on the stock 10 bytes, and on all 12",
		["window", "arch", "emit/s", "dist10/s", "dist12/s", "unidentified %"],
		rows,
	);
}

if (import.meta.main) {	const args = process.argv.slice(2);
	const jsonAt = args.indexOf("--json");
	const which = args.find((a) => a === "real" || a === "syn" || a === "agg" || a === "verdict" || a === "sweep" || a === "stamp");
	const b = runBench();
	if (jsonAt >= 0 && args[jsonAt + 1]) {
		const { writeFileSync } = await import("node:fs");
		writeFileSync(args[jsonAt + 1]!, JSON.stringify(b, null, 1));
		console.log(`wrote ${args[jsonAt + 1]}`);
	}
	if (!which || which === "real") console.log(reportReal(b));
	if (!which || which === "syn") console.log(reportSynthetic(b));
	if (!which || which === "agg") console.log(reportAggregate(b));
	if (!which || which === "sweep") console.log(boundSweep());
	if (!which || which === "stamp") console.log(stampTable());
	if (!which || which === "verdict") console.log(verdict(b));
	console.log(`\ninputs: ${CAPTURES.length} captures, ${b.inputs.filter((i) => i.kind === "synthetic").length} trajectories`);
}
