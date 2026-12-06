// origin: new
// CLI for the acquisition-pipeline study. Prints markdown tables; writes nothing to artifacts/.
//
//   bun run scripts/pipeline/run.ts            # all tables
//   bun run scripts/pipeline/run.ts --json     # machine-readable dump on stdout
//
// Every row states which stimulus produced it. A row built on synthetic() is a model result,
// not a measurement, and says so. Windows are pooled by concatenating their per-delivery
// age samples, never by running one stream with fake gaps in it.

import { ARCHS, BYTES_PER_S, FRAME_US, PEN_BAUD, type Arch, cost } from "./arch";
import { type Result, run, stats } from "./sim";
import { type Capture, loadAll, fromCapture, synthetic, type Stimulus } from "./trace";

const root = new URL("../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");

function ms(us: number): string {
	return (us / 1000).toFixed(us < 1000 ? 3 : 2);
}

function merge(a: Arch, runs: Result[], id: string, cadence: "REAL" | "SYNTHETIC"): Result {
	const ageUsList = runs.flatMap((r) => r.ageUsList);
	const heldUsList = runs.flatMap((r) => r.heldUsList);
	const seconds = runs.reduce((s, r) => s + r.seconds, 0);
	const polls = runs.reduce((s, r) => s + r.polls, 0);
	const emitted = runs.reduce((s, r) => s + r.emitted, 0);
	const duplicates = runs.reduce((s, r) => s + r.duplicates, 0);
	return {
		arch: a.id,
		stimulus: id,
		cadence,
		seconds,
		polls,
		emitted,
		emittedReal: runs.reduce((s, r) => s + r.emittedReal, 0),
		emittedNotReal: runs.reduce((s, r) => s + r.emittedNotReal, 0),
		duplicates,
		staleDeliveries: runs.reduce((s, r) => s + r.staleDeliveries, 0),
		lost: runs.reduce((s, r) => s + r.lost, 0),
		queueMax: Math.max(...runs.map((r) => r.queueMax)),
		zeroPolls: runs.reduce((s, r) => s + r.zeroPolls, 0),
		multiPolls: runs.reduce((s, r) => s + r.multiPolls, 0),
		age: stats(ageUsList),
		held: stats(heldUsList),
		cost: cost(a, emitted, seconds, polls, emitted - duplicates),
		slips: runs.reduce((s, r) => s + r.slips, 0),
		ageUsList,
		heldUsList,
	};
}

function pooled(a: Arch, caps: Capture[]): Result {
	return merge(
		a,
		caps.map((c) => run(a, fromCapture(c))),
		"winA+B+C+D",
		"REAL",
	);
}

function synthAll(a: Arch, stim: Stimulus): Result {
	return run(a, stim);
}

const HEAD = [
	"arch",
	"emitted",
	"REAL/SYN",
	"age p50",
	"age p95",
	"age p99",
	"age max",
	"held p50",
	"held p95",
	"cyc/report",
	"cpu %",
	"lost",
	"dup",
	"stale",
	"cadence",
].join(" | ");

function row(r: Result): string {
	return [
		r.arch,
		String(r.emitted),
		`${r.emittedReal}/${r.emittedNotReal}`,
		ms(r.age.p50),
		ms(r.age.p95),
		ms(r.age.p99),
		ms(r.age.max),
		ms(r.held.p50),
		ms(r.held.p95),
		r.cost.cyclesPerReport.toFixed(0),
		r.cost.cpuPct.toFixed(2),
		String(r.lost),
		String(r.duplicates),
		String(r.staleDeliveries),
		r.cadence,
	].join(" | ");
}

function table(rows: Result[]): string {
	const sep = HEAD.split("|")
		.map(() => "---")
		.join(" | ");
	return ["| " + HEAD + " |", "| " + sep + " |", ...rows.map((r) => "| " + row(r) + " |")].join("\n");
}

const caps = loadAll(root);

if (process.argv.includes("--json")) {
	console.log(
		JSON.stringify(
			{
				link: { baud: PEN_BAUD, bytesPerSecond: BYTES_PER_S, frameUs: FRAME_US },
				captures: caps.map((c) => ({ id: c.id, n: c.tUs.length })),
				pooled: ARCHS.map((a) => {
					const r = pooled(a, caps);
					return { ...r, ageUsList: undefined, heldUsList: undefined };
				}),
			},
			null,
			2,
		),
	);
	process.exit(0);
}

console.log(`# pen link ${PEN_BAUD} baud 8N1 -> ${BYTES_PER_S.toFixed(0)} B/s; frame ${FRAME_US} us; 9 B record = 4.6875 ms\n`);

console.log("## 1. capture cadence — REAL (host completion times, USBPcap EP 0x83)\n");
console.log("| window | reports | duration s | mean interval ms | p95 ms | max ms | cadence |");
console.log("| --- | ---: | ---: | ---: | ---: | ---: | --- |");
for (const c of caps) {
	const gaps = c.tUs.map((t, i) => (i ? t - c.tUs[i - 1]! : -1)).slice(1);
	const s = stats(gaps);
	console.log(
		`| ${c.id} | ${c.tUs.length} | ${((c.tUs[c.tUs.length - 1] ?? 0) / 1e6).toFixed(2)} | ${ms(s.mean)} | ${ms(s.p95)} | ${ms(s.max)} | REAL |`,
	);
}

const realRows = ARCHS.map((a) => pooled(a, caps));
console.log("\n## 2. architectures, four captures pooled — REAL stimulus\n");
console.log("age = sample-available at the MCU boundary -> host completion. held = age of the newest");
console.log("sample the host holds, sampled at every 1 ms host frame.\n");
console.log(table(realRows));

const stock = realRows.find((r) => r.arch === "s0-stock")!;
console.log("\n### 2b. delta against stock, freshness age (negative = fresher)\n");
console.log("| arch | d age p50 ms | d age p95 ms | d held p50 ms | d held p95 ms | d cpu pp |");
console.log("| --- | ---: | ---: | ---: | ---: | ---: |");
for (const r of realRows) {
	console.log(
		`| ${r.arch} | ${((r.age.p50 - stock.age.p50) / 1000).toFixed(3)} | ${((r.age.p95 - stock.age.p95) / 1000).toFixed(3)} | ${((r.held.p50 - stock.held.p50) / 1000).toFixed(3)} | ${((r.held.p95 - stock.held.p95) / 1000).toFixed(3)} | ${(r.cost.cpuPct - stock.cost.cpuPct).toFixed(2)} |`,
	);
}

console.log("\n## 3. synthetic 1:1 — one record per frame, XH-02 refuted (SYNTHETIC)\n");
const one = synthetic({ id: "synth-1to1", periodUs: FRAME_US, seconds: 30, jitter: 0.12, recordsPerFrame: 1, stallP: 0, stallMs: 0, seed: 0x51 });
console.log(table(ARCHS.map((a) => synthAll(a, one))));

console.log("\n## 4. synthetic 6:1 at 115200 — XH-02 supported *and* the baud raised (SYNTHETIC, precondition: device-write)\n");
console.log(`At ${PEN_BAUD} the wire carries at most ${(BYTES_PER_S / 9).toFixed(1)} nine-byte records/s; stock emits 211.`);
console.log("This stimulus is arithmetically impossible on the stock link. It prices the architectures");
console.log("for the case where the link is opened up, not for the stock machine.\n");
const burst = synthetic({ id: "synth-6to1-115200", periodUs: FRAME_US, seconds: 30, jitter: 0.12, recordsPerFrame: 6, stallP: 0, stallMs: 0, seed: 0x51 });
console.log(table(ARCHS.map((a) => synthAll(a, burst))));

console.log("\n## 5. consumer slower than producer — REAL grid, host frame 10 ms (100 Hz)\n");
console.log("| arch | emitted | lost | age p50 ms | held p50 ms | held p99 ms | queue max |");
console.log("| --- | ---: | ---: | ---: | ---: | ---: | ---: |");
for (const a of ARCHS.filter((x) => x.id.startsWith("a6"))) {
	const r = pooledSlow(a);
	console.log(
		`| ${a.id} | ${r.emitted} | ${r.lost} | ${ms(r.age.p50)} | ${ms(r.held.p50)} | ${ms(r.held.p99)} | ${r.queueMax} |`,
	);
}

console.log("\n## 6. emission-clock drift, 1 kHz emitter against a 1 kHz host grid\n");
console.log("| clock source | error | slips per 30 s | consequence |");
console.log("| --- | --- | ---: | --- |");
for (const [src, ppm] of [
	["SOF (host-generated)", 0],
	["HSE, typical", 30],
	["HSI, typical", 10_000],
] as const) {
	console.log(`| ${src} | ${ppm} ppm | ${((30 * 1000 * ppm) / 1e6).toFixed(2)} | one duplicate or one skipped duplicate |`);
}

function pooledSlow(a: Arch): Result {
	return merge(
		a,
		caps.map((c) => run(a, fromCapture(c), { consumerHz: 100 })),
		"winA+B+C+D@100Hz",
		"REAL",
	);
}
