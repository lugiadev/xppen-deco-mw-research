// origin: new
// Motion-degradation study driver: field-map validation, cadence, slot accounting, report classes,
// bucketed correlation, stall continuity and capture integrity. One command reproduces every number
// quoted in specs/results/2026-12-06-p3-motion-degradation/README.md.
//   bun run scripts/analysis/run.ts artifacts/captures/p1-*-win{A,B,C,D}.pcap
// Read-only. Zero device I/O. Writes nothing.
import { type Derived, type Report, derive, fitSlots, fmt, loadWindow, mean, median, pearson, quantile, spearman } from "./decode.ts";
import { readPcap } from "../bench/usbpcapReader.ts";

const files = process.argv.slice(2);
const wins = files.map((f) => {
	const w = loadWindow(f);
	return { name: w.name, file: f, d: derive(w.reports), reports: w.reports };
});
const h = (s: string) => console.log(`\n## ${s}\n`);

/* ============ 1. field map validation ============ */
h("1. Field-map validation");
for (const w of wins) {
	const r = w.reports;
	const byteMinMax = (i: number) => {
		let lo = 255;
		let hi = 0;
		for (const x of r) {
			lo = Math.min(lo, x.raw[i]!);
			hi = Math.max(hi, x.raw[i]!);
		}
		return `${lo}..${hi}`;
	};
	const smooth = (f: (x: Report) => number) => {
		let s = 0;
		for (let i = 1; i < r.length; i++) s += Math.abs(f(r[i]!) - f(r[i - 1]!));
		return s / (r.length - 1);
	};
	const xle = smooth((x) => x.x);
	const xbe = smooth((x) => (x.raw[2]! << 8) | x.raw[3]!);
	const yle = smooth((x) => x.y);
	const ybe = smooth((x) => (x.raw[4]! << 8) | x.raw[5]!);
	const tagCount = new Map<number, number>();
	for (const x of r) tagCount.set(x.tag, (tagCount.get(x.tag) ?? 0) + 1);
	const tipNoP = r.filter((x) => x.tag === 0xa1 && x.p === 0).length;
	const hovWithP = r.filter((x) => x.tag === 0xa0 && x.p > 0).length;
	const b7bit5 = r.every((x) => (x.b7 & 0x20) !== 0);
	const b7bit6 = r.some((x) => (x.b7 & 0x40) !== 0);
	const hi = r.filter((x) => x.raw[10] !== 0 || x.raw[11] !== 0).length;
	const tiltSpread = (f: (x: Report) => number) => {
		const v = r.map(f);
		return `${Math.min(...v)}..${Math.max(...v)} (${new Set(v).size} values)`;
	};
	console.log(
		`${w.name}: n=${r.length} | byte0 ${byteMinMax(0)} | byte1 ${[...tagCount.entries()].map(([k, v]) => `0x${k.toString(16)}×${v}`).join(" ")} | byte10/11 nonzero ${hi}`,
	);
	console.log(
		`   X/Y LE vs BE mean |step|: X ${fmt(xle, 2)} vs ${fmt(xbe, 2)} | Y ${fmt(yle, 2)} vs ${fmt(ybe, 2)} (LE wins ⇒ little-endian, 16-bit)`,
	);
	console.log(
		`   tag/pressure coupling: tip-without-pressure ${tipNoP}, hover-with-pressure ${hovWithP} | b7 bit5 always set ${b7bit5}, bit6 seen ${b7bit6} | b7 ${byteMinMax(7)}`,
	);
	console.log(`   byte8 ${tiltSpread((x) => x.tiltA)} | byte9 ${tiltSpread((x) => x.tiltB)}`);
}

/* ============ 2. cadence and slot accounting ============ */
h("2. Cadence and slot accounting");
const fit: Record<string, { b: number; ks: number[]; dts: number[] }> = {};
console.log("| W | n | dur s | report Hz | fitted period ms | implied Hz | slots | missing slots | missing % | k=1 | k=2 | k=3 | k=4-6 | k>=7 |");
console.log("| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |");
for (const w of wins) {
	const dts = w.d.slice(1).map((r) => r.dtMs);
	const { b, ks } = fitSlots(dts);
	fit[w.name] = { b, ks, dts };
	const dur = (w.d.at(-1)!.tUs - w.d[0]!.tUs) / 1e6;
	const slots = ks.reduce((s, k) => s + k, 0);
	const c = (lo: number, hi: number) => ks.filter((k) => k >= lo && k <= hi).length;
	console.log(
		`| ${w.name} | ${w.d.length} | ${dur.toFixed(2)} | ${fmt((w.d.length - 1) / dur)} | ${fmt(b, 3)} | ${fmt(1000 / b)} | ${slots} | ${slots - ks.length} | ${fmt((100 * (slots - ks.length)) / slots, 1)} | ${c(1, 1)} | ${c(2, 2)} | ${c(3, 3)} | ${c(4, 6)} | ${c(7, 99)} |`,
	);
}
console.log("\ninterval histogram, ms:count (whole capture)");
for (const w of wins) {
	const hist = new Map<number, number>();
	for (const v of fit[w.name]!.dts) hist.set(Math.round(v), (hist.get(Math.round(v)) ?? 0) + 1);
	console.log(`${w.name}: ${[...hist.entries()].sort((a, b) => a[0] - b[0]).map(([k, v]) => `${k}:${v}`).join(" ")}`);
}
console.log("\nstep against interval (median |Δ| in counts) — if the sample interval scaled with dt, these would differ");
for (const w of wins) {
	const g = new Map<number, number[]>();
	w.d.forEach((r, i) => {
		if (i === 0) return;
		const k = Math.round(r.dtMs);
		if (k < 3 || k > 11) return;
		if (!g.has(k)) g.set(k, []);
		g.get(k)!.push(Math.hypot(r.dx, r.dy));
	});
	console.log(`${w.name}: ${[...g.entries()].sort((a, b) => a[0] - b[0]).map(([k, v]) => `${k}ms n=${v.length} med=${median(v).toFixed(0)}`).join(" | ")}`);
}

/* ============ 3. report classes ============ */
h("3. Report classes (bit-exact over all 12 bytes)");
const GROUPS: [string, number[]][] = [
	["status", [1]],
	["x", [2, 3]],
	["y", [4, 5]],
	["pressure", [6, 7]],
	["tiltA", [8]],
	["tiltB", [9]],
];
console.log("| W | pairs | identical | status-only | pressure-only | tilt-only | no position change | position change |");
console.log("| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |");
for (const w of wins) {
	const n = { id: 0, st: 0, pr: 0, ti: 0, noPos: 0, pos: 0 };
	const r = w.reports;
	for (let i = 1; i < r.length; i++) {
		const a = r[i - 1]!.raw;
		const b = r[i]!.raw;
		const diff = new Set(GROUPS.filter(([, idx]) => idx.some((k) => a[k] !== b[k])).map(([g]) => g));
		if (diff.size === 0) n.id++;
		if (diff.size === 1 && diff.has("status")) n.st++;
		if (diff.size === 1 && diff.has("pressure")) n.pr++;
		if (diff.size > 0 && [...diff].every((g) => g === "tiltA" || g === "tiltB")) n.ti++;
		if (diff.has("x") || diff.has("y")) n.pos++;
		else n.noPos++;
	}
	console.log(`| ${w.name} | ${r.length - 1} | ${n.id} | ${n.st} | ${n.pr} | ${n.ti} | ${n.noPos} | ${n.pos} |`);
}

/* ============ 4. stall rate against state ============ */
h("4. Stalls (k>=2) against pen state");
console.log("| W | hover s | tip s | hover stalls | tip stalls | stalls/s hover | stalls/s tip |");
console.log("| --- | ---: | ---: | ---: | ---: | ---: | ---: |");
for (const w of wins) {
	const { ks } = fit[w.name]!;
	let hov = 0;
	let tip = 0;
	let he = 0;
	let te = 0;
	for (let i = 1; i < w.d.length; i++) {
		if (w.d[i - 1]!.kind === "tip") {
			tip += w.d[i]!.dtMs;
			if (ks[i - 1]! >= 2) te++;
		} else {
			hov += w.d[i]!.dtMs;
			if (ks[i - 1]! >= 2) he++;
		}
	}
	console.log(`| ${w.name} | ${(hov / 1000).toFixed(2)} | ${(tip / 1000).toFixed(2)} | ${he} | ${te} | ${fmt(he / (hov / 1000), 2)} | ${fmt(te / (tip / 1000), 2)} |`);
}

/* ============ 5. continuity across a stall ============ */
h("5. Continuity across a stall: how far did the position advance?");
console.log("| W | stalls (8..11 ms) | step / median neighbour step | stalls (>=12 ms) | step / median neighbour step |");
console.log("| --- | ---: | ---: | ---: | ---: |");
for (const w of wins) {
	const d = w.d;
	const ratio = (lo: number, hi: number) => {
		const out: number[] = [];
		for (let i = 6; i < d.length - 6; i++) {
			if (d[i]!.dtMs < lo || d[i]!.dtMs > hi) continue;
			const local: number[] = [];
			for (let j = i - 6; j <= i + 6; j++) {
				if (j === i || j < 1) continue;
				const dd = d[j]!.dtMs;
				if (dd < 3 || dd > 6) continue;
				local.push(Math.hypot(d[j]!.x - d[j - 1]!.x, d[j]!.y - d[j - 1]!.y));
			}
			if (local.length < 6) continue;
			out.push(Math.hypot(d[i]!.x - d[i - 1]!.x, d[i]!.y - d[i - 1]!.y) / median(local));
		}
		return out;
	};
	const a = ratio(8, 11.5);
	const b = ratio(12, 1e9);
	console.log(`| ${w.name} | ${a.length} | ${fmt(median(a))} | ${b.length} | ${fmt(median(b))} |`);
}

/* ============ 5b. turning angle across an interval ============ */
h("5b. Turning angle: cosine between the step before and the step across an interval");
console.log("| W | normal (k=1) n | median cos | share cos<0.5 | stalls n | median cos | share cos<0.5 |");
console.log("| --- | ---: | ---: | ---: | ---: | ---: | ---: |");
for (const w of wins) {
	const d = w.d;
	const norm: number[] = [];
	const stall: number[] = [];
	for (let i = 2; i < d.length; i++) {
		const ax = d[i - 1]!.x - d[i - 2]!.x;
		const ay = d[i - 1]!.y - d[i - 2]!.y;
		const bx = d[i]!.x - d[i - 1]!.x;
		const by = d[i]!.y - d[i - 1]!.y;
		const na = Math.hypot(ax, ay);
		const nb = Math.hypot(bx, by);
		if (na < 5 || nb < 5) continue;
		const cos = (ax * bx + ay * by) / (na * nb);
		if (d[i]!.dtMs >= 8) stall.push(cos);
		else norm.push(cos);
	}
	const share = (a: number[]) => (a.length ? fmt((100 * a.filter((v) => v < 0.5).length) / a.length, 0) : "—");
	console.log(`| ${w.name} | ${norm.length} | ${fmt(median(norm))} | ${share(norm)} | ${stall.length} | ${fmt(median(stall))} | ${share(stall)} |`);
}

/* ============ 6. bucketed correlation ============ */
h("6. Bucketed correlation, 250 ms");
console.log("| W | buckets | rate↔speed | rate↔\\|a\\| | rate↔pressure | rate↔hover | stalls/bucket↔speed |");
console.log("| --- | ---: | --- | --- | --- | --- | --- |");
const bucketsOf: Record<string, { t: number; rate: number; sp: number; ac: number; pr: number; hv: number; ev: number }[]> = {};
for (const w of wins) {
	const { ks } = fit[w.name]!;
	const t0 = w.d[0]!.tMs;
	const t1 = w.d.at(-1)!.tMs;
	const rows: { t: number; rate: number; sp: number; ac: number; pr: number; hv: number; ev: number }[] = [];
	for (let s = t0; s + 250 <= t1; s += 250) {
		const inB = w.d.filter((r) => r.tMs >= s && r.tMs < s + 250);
		let ev = 0;
		for (let i = 1; i < w.d.length; i++) {
			const t = w.d[i]!.tMs;
			if (t >= s && t < s + 250 && ks[i - 1]! >= 2) ev++;
		}
		const pen = inB.filter((r) => r.kind !== "oor");
		rows.push({
			t: s - t0,
			rate: inB.length / 0.25,
			sp: mean(inB.map((r) => r.speed).filter(Number.isFinite)),
			ac: mean(inB.map((r) => Math.abs(r.accel)).filter(Number.isFinite)),
			pr: mean(pen.map((r) => r.p)),
			hv: pen.length ? pen.filter((r) => r.kind === "hover").length / pen.length : Number.NaN,
			ev,
		});
	}
	bucketsOf[w.name] = rows;
	const f = (g: (r: (typeof rows)[number]) => number) => rows.map(g);
	console.log(
		`| ${w.name} | ${rows.length} | r=${fmt(pearson(f((r) => r.rate), f((r) => r.sp)))} ρ=${fmt(spearman(f((r) => r.rate), f((r) => r.sp)))} | r=${fmt(pearson(f((r) => r.rate), f((r) => r.ac)))} ρ=${fmt(spearman(f((r) => r.rate), f((r) => r.ac)))} | r=${fmt(pearson(f((r) => r.rate), f((r) => r.pr)))} | r=${fmt(pearson(f((r) => r.rate), f((r) => r.hv)))} | r=${fmt(pearson(f((r) => r.ev), f((r) => r.sp)))} |`,
	);
}

h("7. Scatter, window C: bucket rate (Hz) against mean pen speed (mm/s), 250 ms");
{
	const rows = bucketsOf.C ?? [];
	const pts = rows.filter((r) => Number.isFinite(r.sp));
	const W = 44;
	const H = 12;
	const xs = pts.map((p) => p.sp);
	const ys = pts.map((p) => p.rate);
	const x0 = Math.min(...xs);
	const x1 = Math.max(...xs);
	const y0 = Math.min(...ys);
	const y1 = Math.max(...ys);
	const grid: number[][] = Array.from({ length: H }, () => new Array<number>(W).fill(0));
	for (const p of pts) {
		const gx = Math.min(W - 1, Math.round(((p.sp - x0) / (x1 - x0)) * (W - 1)));
		const gy = Math.min(H - 1, Math.round(((p.rate - y0) / (y1 - y0)) * (H - 1)));
		grid[H - 1 - gy]![gx]!++;
	}
	const ramp = " .:-=+*#%@";
	const lines = grid.map((row) => row.map((c) => (c === 0 ? " " : ramp[Math.min(9, c)]!)).join(""));
	console.log(`rate ${y1.toFixed(0)} |${lines[0]}`);
	for (const l of lines.slice(1, -1)) console.log(`        |${l}`);
	console.log(`rate ${y0.toFixed(0)} |${lines.at(-1)}`);
	console.log(`        +${"-".repeat(W)}`);
	console.log(`         speed ${x0.toFixed(0)} .. ${x1.toFixed(0)} mm/s`);
}

/* ============ 8. capture integrity ============ */
h("8. Capture integrity: EP 0x83 submit/complete alternation");
for (const w of wins) {
	const recs = readPcap(w.file).filter((p) => p.endpoint === 0x83);
	const per = new Map<string, string>();
	let repeats = 0;
	let sub = 0;
	let com = 0;
	for (const r of recs) {
		const k = r.irpId.toString();
		const cur = r.isComplete ? "C" : "S";
		if (cur === "C") com++;
		else sub++;
		if (per.get(k) === cur) repeats++;
		per.set(k, cur);
	}
	console.log(`${w.name}: submits=${sub} completes=${com} irpIds=${per.size} same-direction-repeats=${repeats}`);
}

/* ============ 9. wire budget ============ */
h("9. Rate decomposition");
for (const w of wins) {
	const { b, ks } = fit[w.name]!;
	const slots = ks.reduce((s, k) => s + k, 0);
	const keep = ks.length / slots;
	const dur = (w.d.at(-1)!.tUs - w.d[0]!.tUs) / 1e6;
	console.log(
		`${w.name}: ${fmt(1000 / b)} Hz × ${fmt(keep, 4)} slots delivered = ${fmt((1000 / b) * keep)} Hz  (observed ${fmt((w.d.length - 1) / dur)})`,
	);
}

h("10. Wire budget");
console.log("Interrupt IN, full speed, 12 B payload, bInterval 1 ms (1 000 frames/s).");
console.log("Per transfer: 15 B USB packet overhead + 12 B payload + handshake ≈ 27 B ≈ 216 bit-times ≈ 18 µs at 12 Mbit/s.");
for (const w of wins) {
	const dur = (w.d.at(-1)!.tUs - w.d[0]!.tUs) / 1e6;
	const rate = (w.d.length - 1) / dur;
	console.log(
		`${w.name}: ${fmt(rate)} reports/s → bus busy ${fmt((rate * 18) / 1000, 2)} % of a 12 Mbit/s frame stream; ${fmt(100 - 100 * rate / 1000, 1)} % of 1 ms frames carry nothing`,
	);
}
