// origin: new
// Driver for the stall-gating study. Reproduces every number in
// specs/results/2026-12-06-p20-stall-gating/README.md with one command:
//   bun run scripts/stalls/run.ts artifacts/captures/p1-*-win{A,B,C,D}.pcap
// Read-only, zero device I/O, writes nothing.
import { type Frame, type Window, bbox, loadWindow } from "./core.ts";
import { advance, allIntervals, aucTable, collect, decileProfile, pairedBeforeAfter } from "./features.ts";
import { printStructure } from "./structure.ts";
import { median } from "./stats.ts";

const args = process.argv.slice(2);
const files = args.filter((a) => !a.startsWith("--"));
if (!files.length) {
	console.error("usage: bun run scripts/stalls/run.ts <pcap ...> [--inventory]");
	process.exit(2);
}
const W: Window[] = files.map(loadWindow);
const frame: Frame = bbox(W);
const C = W.find((x) => x.name === "C")!;
const h = (s: string) => console.log(`\n## ${s}\n`);

// `--inventory` prints the full hole table for every window as markdown and stops. It is the source
// for specs/results/2026-12-06-p20-stall-gating/01-stall-inventory.md.
if (args.includes("--inventory")) {
	for (const w of W) {
		const st = [...w.stalls].sort((a, b) => a.onsetMs - b.onsetMs);
		console.log(`\n## Window ${w.name} — ${st.length} holes, ${st.reduce((a, s) => a + s.missing, 0)} missing slots\n`);
		console.log(
			"| # | onset ms | capture t ms | k | missing | before x | before y | p | tag | after x | after y | p | tag | step |",
		);
		console.log("| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- | ---: | ---: | ---: | --- | ---: |");
		st.forEach((s, i) => {
			const a = w.reps[s.before]!;
			const c = w.reps[s.after]!;
			console.log(
				`| ${i + 1} | ${(s.onsetMs - w.t0Ms).toFixed(0)} | ${s.onsetMs.toFixed(0)} | ${s.k} | ${s.missing} | ${a.x} | ${a.y} | ${a.p} | 0x${a.tag.toString(16)} | ${c.x} | ${c.y} | ${c.p} | 0x${c.tag.toString(16)} | ${Math.hypot(c.x - a.x, c.y - a.y).toFixed(0)} |`,
			);
		});
	}
	process.exit(0);
}

h("1. Slot accounting (independent recompute)");
console.log("| W | reports | b ms | slots | missing | missing % | Hz | holes | slots in holes | k set |");
console.log("| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |");
for (const w of W) {
	const miss = w.slots - w.reps.length;
	const durS = (w.reps[w.reps.length - 1]!.tUs - w.reps[0]!.tUs) / 1e6;
	const ks = [...new Set(w.stalls.map((s) => s.k))].sort((a, b) => a - b);
	console.log(
		`| ${w.name} | ${w.reps.length} | ${w.b.toFixed(3)} | ${w.slots} | ${miss} | ${((miss / w.slots) * 100).toFixed(1)} | ${((w.reps.length - 1) / durS).toFixed(2)} | ${w.stalls.length} | ${w.stalls.reduce((a, s) => a + s.missing, 0)} | ${ks.join(",")} |`,
	);
}

h("2. Hole inventory, window C (all 181, by onset)");
console.log("| # | onset ms | k | missing | before x,y,p,tag | after x,y,p,tag | step counts |");
console.log("| ---: | ---: | ---: | ---: | --- | --- | ---: |");
[...C.stalls]
	.sort((a, b) => a.onsetMs - b.onsetMs)
	.forEach((s, i) => {
		const a = C.reps[s.before]!;
		const c = C.reps[s.after]!;
		console.log(
			`| ${i + 1} | ${(s.onsetMs - C.t0Ms).toFixed(0)} | ${s.k} | ${s.missing} | ${a.x},${a.y},${a.p},${a.tag.toString(16)} | ${c.x},${c.y},${c.p},${c.tag.toString(16)} | ${Math.hypot(c.x - a.x, c.y - a.y).toFixed(0)} |`,
		);
	});

h("3. Post-hole coordinate advance");
console.log("| W | n | median k | median step / neighbour step | fraction near one period | fraction near full k |");
console.log("| --- | ---: | ---: | ---: | ---: | ---: |");
for (const w of W) {
	const a = advance(w.reps, w.stalls);
	console.log(
		`| ${w.name} | ${a.n} | ${a.medianK} | ${a.medianRatio.toFixed(2)} | ${(a.fracNearOne * 100).toFixed(0)} % | ${(a.fracNearFull * 100).toFixed(0)} % |`,
	);
}

h("4. Feature predictiveness — every interval labelled, lookback 200 ms");
for (const w of W) {
	if (w.stalls.length < 20) continue;
	const { pos, neg } = allIntervals(w, 200, frame);
	console.log(
		`\n**${w.name}** — positives ${pos.length}, baseline ${neg.length}, base rate ${((pos.length / (pos.length + neg.length)) * 100).toFixed(1)} %`,
	);
	console.log("| feature | stall median | baseline median | AUC | permutation p |");
	console.log("| --- | ---: | ---: | ---: | ---: |");
	for (const r of aucTable(pos, neg, 1000))
		console.log(`| ${r.feature} | ${r.posMedian.toFixed(3)} | ${r.negMedian.toFixed(3)} | ${r.auc.toFixed(3)} | ${r.p.toFixed(3)} |`);
}

h("5. Feature predictiveness — clean-subset control (no hole inside the lookback)");
for (const w of W) {
	if (w.stalls.length < 20) continue;
	const { pos, neg } = collect(w, 200, frame);
	if (neg.length < 10) {
		console.log(`${w.name}: only ${neg.length} clean baseline samples — test not run`);
		continue;
	}
	console.log(`\n**${w.name}** — positives ${pos.length}, clean baseline ${neg.length} of ${w.reps.length} reports`);
	console.log("| feature | AUC | permutation p |");
	console.log("| --- | ---: | ---: |");
	for (const r of aucTable(pos, neg, 1000).slice(0, 7)) console.log(`| ${r.feature} | ${r.auc.toFixed(3)} | ${r.p.toFixed(3)} |`);
}

h("6. Paired control — the same pen state one lookback earlier (400 ms vs the 400 ms before it)");
for (const w of W) {
	if (w.stalls.length < 20) continue;
	console.log(`\n**${w.name}**`);
	console.log("| feature | rises | falls | median delta | sign-test p |");
	console.log("| --- | ---: | ---: | ---: | ---: |");
	for (const r of pairedBeforeAfter(w, 400, frame))
		console.log(`| ${r.feature} | ${r.up} | ${r.down} | ${r.medianDelta.toFixed(3)} | ${r.p.toExponential(2)} |`);
}

h("7. Decile profile — stall samples per decile vs baseline samples per decile (window C)");
{
	const { pos, neg } = allIntervals(C, 200, frame);
	for (const k of ["speed", "accel", "distE", "curv"] as const) {
		const p = decileProfile(pos, neg, k);
		console.log(`\n**${k}**`);
		console.log("| decile | " + p.map((r) => r.decile).join(" | ") + " |");
		console.log("| --- | " + p.map(() => "---:").join(" | ") + " |");
		console.log("| stall % | " + p.map((r) => (r.posRate * 100).toFixed(1)).join(" | ") + " |");
		console.log("| base % | " + p.map((r) => (r.negRate * 100).toFixed(1)).join(" | ") + " |");
	}
}

h("8. Cross-window comparison of the stall-rate-versus-speed claim");
console.log("| W | median speed mm/s | p90 speed | holes/s | holes | capture s |");
console.log("| --- | ---: | ---: | ---: | ---: | ---: |");
for (const w of W) {
	const sp: number[] = [];
	for (let i = 2; i < w.reps.length - 2; i++) {
		const a = w.reps[i - 2]!, b = w.reps[i + 2]!;
		const dt = (b.tMs - a.tMs) / 1000;
		if (dt <= 0 || dt > 0.03) continue;
		sp.push(Math.hypot(b.x - a.x, b.y - a.y) / 200 / dt);
	}
	const durS = (w.reps[w.reps.length - 1]!.tUs - w.reps[0]!.tUs) / 1e6;
	sp.sort((x, y) => x - y);
	console.log(
		`| ${w.name} | ${median(sp).toFixed(0)} | ${sp[Math.floor(sp.length * 0.9)]!.toFixed(0)} | ${(w.stalls.length / durS).toFixed(2)} | ${w.stalls.length} | ${durS.toFixed(2)} |`,
	);
}

printStructure(W, frame);
