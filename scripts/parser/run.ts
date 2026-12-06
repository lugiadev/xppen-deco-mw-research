// origin: new
// Driver for the parser-recovery study. One command reproduces every number in
// specs/results/2026-12-08-a2-parser-recovery/README.md:
//
//   bun run scripts/parser/run.ts [section ...]
//
// Sections: provenance, baseline, drop, rate, hazard, holes, mecha, adversarial, ring, ceiling,
// state. With no argument every section runs. Read-only: it reads the four P1 captures and writes
// nothing.

import { defaultWindows, loadWindow, measurePayload } from "./corpus.ts";
import { DONT_CARE, serialise } from "./geometry.ts";
import {
	adversarial,
	cleanBaseline,
	mechanismA,
	parsers,
	singleDropSweep,
} from "./experiments.ts";
import {
	holeRow,
	sample,
	sampleMean,
	solveDataRate,
	solveSlotRate,
	ringUnderDamage,
	suppressionModel,
} from "./rates.ts";

const h = (s: string) => console.log(`\n## ${s}\n`);

const wins = defaultWindows().map(loadWindow);
const byName = new Map(wins.map((w) => [w.name, w]));
const C = byName.get("C") ?? wins[0]!;
const allFrames = wins.flatMap((w) => w.frames);
const want = new Set(process.argv.slice(2));
const section = (s: string) => want.size === 0 || want.has(s);

// Measured in XPD-RES-2026-12-06-p20-stall-gating, window C.
const MEASURED_K: [number, number][] = [
	[2, 109], [3, 46], [4, 6], [5, 6], [6, 2], [7, 3], [8, 5], [9, 2], [14, 1], [25, 1],
];
const MEASURED_HAZARD = [0.494, 0.341, 0.225, 0.086, 0.032];

if (section("provenance")) {
	h("0. Provenance");
	console.log("| window | frames | wire bytes reconstructed | unmapped reports | encode/decode pressure error |");
	console.log("| --- | ---: | ---: | ---: | ---: |");
	for (const w of wins)
		console.log(
			`| ${w.name} | ${w.frames.length} | ${w.frames.length * 10} | ${w.unmapped} | ${w.pressureBias} |`,
		);
	const s = measurePayload(allFrames);
	console.log("\n| payload statistic | don't-care fill 0x00 | don't-care fill 0xFF |");
	console.log("| --- | ---: | ---: |");
	console.log(
		`| bytes 1..9 with bit 7 set | ${(s.bit7.fill0 * 100).toFixed(2)} % | ${(s.bit7.fill1 * 100).toFixed(2)} % |`,
	);
	console.log(
		`| frames with a live header inside bytes 1..9 | ${(s.collision.fill0 * 100).toFixed(2)} % | ${(s.collision.fill1 * 100).toFixed(2)} % |`,
	);
	console.log(`| don't-care bits per frame | ${s.freeBits} | ${s.freeBits} |`);
	console.log(
		`| headers observed at byte 0 | ${[...s.headers].map(([v, c]) => `0x${v.toString(16)}×${c}`).join(", ")} | — |`,
	);
	console.log(
		`\ndon't-care masks by wire byte 0..9: ${DONT_CARE.map((m) => `0x${m.reduce((a, b) => a | b, 0).toString(16)}`).join(" ")}`,
	);
}

if (section("baseline")) {
	h("1. Clean streams: every parser must recover every frame");
	console.log("| parser | A lost | B lost | C lost | D lost | phantom | whole-buffer clears |");
	console.log("| --- | ---: | ---: | ---: | ---: | ---: | ---: |");
	const rows = wins.map((w) => cleanBaseline(w.frames));
	for (let i = 0; i < rows[0]!.length; i++) {
		const r = rows.map((x) => x[i]!);
		console.log(
			`| ${r[0]!.name} | ${r.map((x) => x.lost).join(" | ")} | ${r.reduce((a, x) => a + x.phantom, 0)} | ${r[0]!.ring.clears} |`,
		);
	}
}

if (section("drop")) {
	h("2. One lost character, every byte position in window C");
	for (const fill of [0x00, 0xff] as const) {
		const rows = singleDropSweep(C.frames, fill);
		console.log(`\n### don't-care fill 0x${fill.toString(16)} — ${rows[0]!.drops} drop events\n`);
		console.log(
			"| parser | data lost / event | phantom / event | cost 0 | cost 1 | cost 2 | cost ≥3 | worst | header drop (n, lost) | payload drop (n, lost) |",
		);
		console.log("| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- |");
		for (const r of rows) {
			const ge3 = r.cost.slice(3).reduce((a, b) => a + b, 0);
			console.log(
				`| ${r.parser} | ${(r.lost / r.drops).toFixed(4)} | ${(r.phantom / r.drops).toFixed(4)} | ${r.cost[0]} | ${r.cost[1]} | ${r.cost[2]} | ${ge3} | ${r.worst} | ${r.headerDrop.n}, ${r.headerDrop.lost} | ${r.payloadDrop.n}, ${r.payloadDrop.lost} |`,
			);
		}
	}
}

if (section("rate")) {
	h("3. Memoryless character loss: data loss and slot loss are different numbers");
	for (const fill of [0x00, 0xff] as const) {
		const pStar = solveSlotRate(C.frames, fill, 14.1, 4);
		console.log(
			`\n### don't-care fill 0x${fill.toString(16)} — p(char lost) that makes stock lose 14.1 % of *slots* = ${(pStar * 100).toFixed(3)} %\n`,
		);
		console.log("| parser | data lost | slot lost | phantom reports | phantom per hole |");
		console.log("| --- | ---: | ---: | ---: | ---: |");
		for (const r of sampleMean(C.frames, fill, pStar, 8)) {
			const holes = [...r.holes.values()].reduce((x, y) => x + y, 0);
			console.log(
				`| ${r.name} | ${r.dataLostPct.toFixed(2)} % | ${r.slotMissingPct.toFixed(2)} % | ${r.phantom.toFixed(0)} | ${(r.phantom / Math.max(1, holes)).toFixed(3)} |`,
			);
		}
	}
	const pd = solveDataRate(C.frames, 0x00, 14.1, 4);
	console.log(
		`\np(char) that makes stock's *data* loss 14.1 % at fill 0x00: ${(pd * 100).toFixed(3)} % — quoted only to show the two fits differ.`,
	);
}

if (section("hazard")) {
	h("4. The hazard shape a memoryless channel predicts");
	const pStar = solveSlotRate(C.frames, 0x00, 14.1, 4);
	console.log(`p(char) fitted on slot loss = 14.1 % at fill 0x00: ${(pStar * 100).toFixed(3)} %\n`);
	console.log("| parser | seed | data lost | slot lost | P(empty\\|n) n=0/1/2/3/4+ |");
	console.log("| --- | ---: | ---: | ---: | --- |");
	const show = ["P0 stock", "P5 anchored"];
	for (const seed of [1, 2, 3]) {
		for (const r of sample(C.frames, 0x00, pStar, seed)) {
			if (!show.includes(r.name)) continue;
			console.log(
				`| ${r.name} | ${seed} | ${r.dataLostPct.toFixed(2)} % | ${r.slotMissingPct.toFixed(2)} % | ${r.hazardTable.map((t) => t.p.toFixed(3)).join(" / ")} |`,
			);
		}
	}
	console.log(
		`\nmeasured, window C: P(empty|n) = ${MEASURED_HAZARD.join(" / ")}; P(empty) = 0.141; P(empty | prev empty) = 0.496; P(empty | prev delivered) = 0.083`,
	);
}

if (section("holes")) {
	h("5. The hole-length fingerprint");
	const pStar = solveSlotRate(C.frames, 0x00, 14.1, 4);
	const measured = new Map<number, number>(MEASURED_K);
	console.log(`p(char) = ${(pStar * 100).toFixed(3)} %, fitted on stock's slot loss\n`);
	console.log("| source | k=2 | k=3 | k=4 | k=5 | k=6 | k=7 | k=8 | k=9 | >9 | slots missing |");
	console.log("| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | ---: |");
	console.log(`| measured, window C | ${holeRow(measured)} |`);
	for (const r of sampleMean(C.frames, 0x00, pStar, 8)) console.log(`| ${r.name} @ p* | ${holeRow(r.holes)} |`);
}

if (section("mecha")) {
	h("6. Mechanism (a): the frame is not all there");
	for (const fill of [0x00, 0xff] as const) {
		const rows = mechanismA(C.frames.slice(0, 400), fill);
		console.log(`\n### don't-care fill 0x${fill.toString(16)} — 400 events of each kind\n`);
		console.log("| parser | event | data lost / event | phantom / event |");
		console.log("| --- | --- | ---: | ---: |");
		for (const r of rows)
			console.log(
				`| ${r.parser} | ${r.kind} | ${r.lostPerEvent.toFixed(3)} | ${(r.phantom / r.events).toFixed(3)} |`,
			);
	}
}

if (section("adversarial")) {
	h("7. Genuinely corrupt input: no panel on the line");
	const rows = adversarial(C.frames, 0x00);
	console.log("| input | parser | emits | reports per 10 bytes | ring zeroed (bytes) | peak depth |");
	console.log("| --- | --- | ---: | ---: | ---: | ---: |");
	for (const r of rows)
		console.log(
			`| ${r.input} | ${r.parser} | ${r.emits} | ${r.phantomRatio.toFixed(3)} | ${r.memsetBytes} | ${r.peakDepth} |`,
		);
}

if (section("ring")) {
	h("8. Ring depth, work per byte, and the cycle budget");
	const clean = cleanBaseline(C.frames);
	const damaged = ringUnderDamage(C.frames, solveSlotRate(C.frames, 0x00, 14.1, 4));
	const rnd = adversarial(C.frames, 0x00).filter((r) => r.input === "uniform random bytes");
	console.log(
		"| parser | peak ring depth | clears, clean | bytes zeroed, clean | bytes zeroed, 1.72 % char loss | bytes zeroed, random line | compares / frame | extra state |",
	);
	console.log("| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |");
	for (const p of parsers()) {
		const r0 = clean.find((x) => x.name === p.name)!;
		const r1 = damaged.get(p.name) ?? 0;
		const rz = rnd.find((x) => x.parser === p.name);
		console.log(
			`| ${p.name} | ${r0.ring.peak} | ${r0.ring.clears} | ${r0.ring.bytesZeroed} | ${r1} | ${rz?.memsetBytes ?? 0} | ${(r0.counters.compares / r0.frames).toFixed(2)} | ${r0.counters.stateBytes} B |`,
		);
	}
	console.log(
		"\npeak depth is identical everywhere: the ring never holds more than one frame on any stream, " +
			"because the parser drains it on every parse and the wire is 82 % idle. A parser that keeps the " +
			"remainder therefore has nothing to keep, and the byte-zeroing column is the only ring difference.",
	);
	console.log(
		"\nAt 72 MHz HCLK a 0x100-byte memset is about 270 cycles, 3.75 us, and a byte on a 115200 8N1 " +
			"line takes 86.8 us. One clear per frame is 0.07 % of the core over a 12 s capture. Every " +
			"variant here is cheaper than stock by that measure. The cost of the stock parser is not time.",
	);
}

if (section("ceiling")) {
	h("9. The recovery ceiling");
	const rows = singleDropSweep(C.frames, 0x00);
	const stock = rows[0]!;
	const best = rows.reduce((a, b) => (a.lost / a.drops <= b.lost / b.drops ? a : b));
	const cStock = stock.lost / stock.drops;
	const cBest = best.lost / best.drops;
	console.log("| quantity | value |");
	console.log("| --- | ---: |");
	console.log(`| drop events per parser | ${stock.drops} |`);
	console.log(`| reports lost per lost character, stock | ${cStock.toFixed(4)} |`);
	console.log(`| reports lost per lost character, ${best.parser} | ${cBest.toFixed(4)} |`);
	console.log(`| phantom reports per lost character, stock | ${(stock.phantom / stock.drops).toFixed(4)} |`);
	console.log(`| phantom reports per lost character, ${best.parser} | ${(best.phantom / best.drops).toFixed(4)} |`);
	console.log(`| unrecoverable, the frame the character left | 1.0000 |`);
	console.log(`| recoverable per event | ${(cStock - 1).toFixed(4)} |`);
	console.log(
		`| recoverable share of the data loss if all of it were lost characters | ${(((cStock - 1) / cStock) * 100).toFixed(1)} % |`,
	);
	console.log(
		`| of a 14.1 % data loss that is | ${(14.1 * ((cStock - 1) / cStock)).toFixed(2)} percentage points |`,
	);
	console.log(`| visible slots lost per event, stock | 1.0000 |`);
	console.log(`| visible slots lost per event, ${best.parser} | 1.0000 |`);
	console.log(`| visible-slot recovery available | 0.0000 |`);
}

if (section("state")) {
	h("10. What the shape requires: a suppression state, not a channel");
	const measured = new Map<number, number>(MEASURED_K);
	console.log("| model | k=2 | k=3 | k=4 | k=5 | k=6 | k=7 | k=8 | k=9 | >9 | slots missing |");
	console.log("| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | ---: |");
	console.log(`| measured, window C | ${holeRow(measured)} |`);
	for (const seed of [1, 2, 3]) {
		const m = suppressionModel(C.frames.length, MEASURED_HAZARD, seed);
		console.log(`| measured hazard fed back, seed ${seed} | ${holeRow(m.holes)} |`);
	}
	const total = (m: Map<number, number>) => [...m].reduce((a, [, n]) => a + n, 0);
	const ge3 = (m: Map<number, number>) => [...m].filter(([k]) => k >= 3).reduce((a, [, n]) => a + n, 0);
	console.log(
		`\nmeasured: ${total(measured)} holes, ${ge3(measured)} of them k>=3 (${((ge3(measured) / total(measured)) * 100).toFixed(0)} %)`,
	);
}
