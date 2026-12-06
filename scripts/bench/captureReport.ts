// origin: new
// Report artifact for the W16 independent characterisation pass.
// Consumes the four XB-01 USBPcap captures and prints every number cited in
// specs/results/2026-12-06-hwcampaign-w16-capture/README.md so each is reproducible.
//
//   bun run scripts/bench/captureReport.ts artifacts/captures/p1-*.pcap
import { readPcap, quantile, hist } from "./captureStats.ts";

const hexOf = (b: Uint8Array): string => Buffer.from(b).toString("hex");
const f = (x: number, d = 3): string => (Number.isFinite(x) ? x.toFixed(d) : "n/a");

/** nearest-rank percentile, the alternative convention, for a stated comparison. */
function nearestRank(sortedAsc: number[], p: number): number {
	if (!sortedAsc.length) return NaN;
	const idx = Math.max(0, Math.ceil((p / 100) * sortedAsc.length) - 1);
	return sortedAsc[Math.min(idx, sortedAsc.length - 1)]!;
}

interface Row {
	win: string;
	file: string;
}
const files = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const rows: Row[] = files.map((file) => ({ win: /win([A-D])/i.exec(file)?.[1]?.toUpperCase() ?? "?", file }));

const summary: Record<string, unknown>[] = [];

for (const { win, file } of rows) {
	const evs = readPcap(file);
	const first = evs[0]!.tUs;
	const last = evs[evs.length - 1]!.tUs;
	const pen = evs.filter((e) => e.transfer === 1 && e.isComplete && e.status === 0 && e.payload.length > 0);
	const t0 = pen[0]!.tUs;
	const t1 = pen[pen.length - 1]!.tUs;
	const hexes = pen.map((e) => hexOf(e.payload));

	/* ---------- 3. gaps ---------- */
	const gapsUs: number[] = [];
	for (let i = 1; i < pen.length; i++) gapsUs.push(pen[i]!.tUs - pen[i - 1]!.tUs);
	const gs = [...gapsUs].sort((a, b) => a - b);
	const gapStats = {
		p10: quantile(gs, 10),
		p50: quantile(gs, 50),
		p90: quantile(gs, 90),
		p99: quantile(gs, 99),
		max: gs[gs.length - 1]!,
		min: gs[0]!,
		mean: gapsUs.reduce((a, b) => a + b, 0) / gapsUs.length,
	};
	const gapStatsNR = {
		p10: nearestRank(gs, 10),
		p50: nearestRank(gs, 50),
		p90: nearestRank(gs, 90),
		p99: nearestRank(gs, 99),
	};

	/* ---------- frame quantisation ---------- */
	// A host-side frame grid exists if (t mod 1000us) is confined to a narrow
	// per-capture window, and gaps land on integer milliseconds.
	const resid = pen.map((e) => ((e.tUs % 1000) + 1000) % 1000).sort((a, b) => a - b);
	const residDrift = (() => {
		const n = pen.length;
		const a = pen.slice(0, Math.floor(n / 3)).map((e) => e.tUs % 1000);
		const b = pen.slice(-Math.floor(n / 3)).map((e) => e.tUs % 1000);
		return { earlyMean: a.reduce((x, y) => x + y, 0) / a.length, lateMean: b.reduce((x, y) => x + y, 0) / b.length };
	})();
	const gapModMs = gapsUs.map((g) => {
		const r = ((g % 1000) + 1000) % 1000;
		return Math.min(r, 1000 - r);
	});
	const gapModSorted = [...gapModMs].sort((a, b) => a - b);
	const frames: number[] = gapsUs.map((g) => Math.round(g / 1000));
	const frameHist = new Map<number, number>();
	for (const k of frames) frameHist.set(k, (frameHist.get(k) ?? 0) + 1);

	/* ---------- 4. duplicates ---------- */
	let identicalTransitions = 0;
	for (let i = 1; i < hexes.length; i++) if (hexes[i] === hexes[i - 1]) identicalTransitions++;
	const runs: { start: number; len: number; hex: string }[] = [];
	let i = 0;
	while (i < hexes.length) {
		let j = i + 1;
		while (j < hexes.length && hexes[j] === hexes[i]) j++;
		if (j - i > 1) runs.push({ start: i, len: j - i, hex: hexes[i]! });
		i = j;
	}
	runs.sort((a, b) => b.len - a.len);
	// coordinate-only variant: bytes 2..5
	const xy = pen.map((e) => hexOf(e.payload.subarray(2, 6)));
	let xyIdentical = 0;
	for (let k = 1; k < xy.length; k++) if (xy[k] === xy[k - 1]) xyIdentical++;

	/* ---------- 6. burst / catch-up test ---------- */
	let afterLongShort = 0;
	for (let k = 1; k < gapsUs.length; k++) if (gapsUs[k - 1]! > 8000 && gapsUs[k]! < 2000) afterLongShort++;
	const longGaps = gapsUs.map((g, k) => ({ g, k })).filter((x) => x.g > 8000);

	/* ---------- motion correlation ---------- */
	const dxdy = pen.map((e, k) => {
		if (k === 0) return NaN;
		const p = pen[k - 1]!.payload;
		const x = e.payload[2]! | (e.payload[3]! << 8);
		const y = e.payload[4]! | (e.payload[5]! << 8);
		const px = p[2]! | (p[3]! << 8);
		const py = p[4]! | (p[5]! << 8);
		return Math.hypot(x - px, y - py);
	});
	const pairs = dxdy.map((d, k) => ({ d, g: gapsUs[k] })).filter((p) => Number.isFinite(p.d) && Number.isFinite(p.g));
	const meanD = pairs.reduce((a, b) => a + b.d, 0) / pairs.length;
	const meanG = pairs.reduce((a, b) => a + b.g, 0) / pairs.length;
	const cov = pairs.reduce((a, b) => a + (b.d - meanD) * (b.g - meanG), 0) / pairs.length;
	const sdD = Math.sqrt(pairs.reduce((a, b) => a + (b.d - meanD) ** 2, 0) / pairs.length);
	const sdG = Math.sqrt(pairs.reduce((a, b) => a + (b.g - meanG) ** 2, 0) / pairs.length);
	const pearson = cov / (sdD * sdG);

	const rec = {
		win,
		file,
		records: evs.length,
		captureSpanS: (last - first) / 1e6,
		penReports: pen.length,
		penSpanS: (t1 - t0) / 1e6,
		rate_firstLast: (pen.length - 1) / ((t1 - t0) / 1e6),
		rate_nominal12: pen.length / 12,
		rate_invMeanGap: 1e6 / gapStats.mean,
		burden: {
			acf: (() => {
				const gm = gapsUs.reduce((a, b) => a + b, 0) / gapsUs.length;
				const den = gapsUs.reduce((a, b) => a + (b - gm) ** 2, 0);
				const out: Record<string, number> = {};
				for (const lag of [1, 2, 3, 5]) {
					let num = 0;
					for (let i = 0; i + lag < gapsUs.length; i++) num += (gapsUs[i]! - gm) * (gapsUs[i + lag]! - gm);
					out[`lag${lag}`] = num / den;
				}
				return out;
			})(),
			transitions: (() => {
				const m = new Map<string, number>();
				for (let i = 0; i + 1 < frames.length; i++) {
					if (frames[i]! > 8 || frames[i + 1]! > 8) continue;
					const k = `${frames[i]}->${frames[i + 1]}`;
					m.set(k, (m.get(k) ?? 0) + 1);
				}
				return [...m].sort((a, b) => b[1] - a[1]).slice(0, 10);
			})(),
			stallsPerSecond: (() => {
				const m = new Map<number, number>();
				for (let i = 0; i < gapsUs.length; i++) {
					if (gapsUs[i]! <= 8000) continue;
					const s = Math.floor((pen[i + 1]!.tUs - t0) / 1e6);
					m.set(s, (m.get(s) ?? 0) + 1);
				}
				return [...m].sort((a, b) => a[0] - b[0]).map(([s, n]) => `t${s}s:${n}`).join(" ");
			})(),
			longestGap: (() => {
				let bi = 0;
				for (let i = 1; i < gapsUs.length; i++) if (gapsUs[i]! > gapsUs[bi]!) bi = i;
				if (!gapsUs.length) return undefined;
				return {
					ms: gapsUs[bi]! / 1000,
					fromS: (pen[bi]!.tUs - t0) / 1e6,
					toS: (pen[bi + 1]!.tUs - t0) / 1e6,
					beforeHex: hexOf(pen[bi]!.payload),
					afterHex: hexOf(pen[bi + 1]!.payload),
				};
			})(),
			longestRunSpan: runs[0]
				? {
						fromS: (pen[runs[0].start]!.tUs - t0) / 1e6,
						toS: (pen[runs[0].start + runs[0].len - 1]!.tUs - t0) / 1e6,
					}
				: undefined,
		},
		gapMs: {
			p10: gapStats.p10 / 1000,
			p50: gapStats.p50 / 1000,
			p90: gapStats.p90 / 1000,
			p99: gapStats.p99 / 1000,
			p99NR: gapStatsNR.p99 / 1000,
			max: gapStats.max / 1000,
			min: gapStats.min / 1000,
			mean: gapStats.mean / 1000,
		},
		gapHistMs: hist(gapsUs.map((g) => g / 1000), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 15, 20, 30, 50, Infinity]).map(
			(h) => ({ lo: h.lo, hi: h.hi, n: h.n }),
		),
		frameHist: [...frameHist].sort((a, b) => a[0] - b[0]),
		frameMean: frames.reduce((a, b) => a + b, 0) / frames.length,
		residUs: { p1: quantile(resid, 1), p50: quantile(resid, 50), p99: quantile(resid, 99), drift: residDrift },
		gapModMsUs: { p50: quantile(gapModSorted, 50), p99: quantile(gapModSorted, 99), max: gapModSorted[gapModSorted.length - 1]! },
		dupTransitionFraction: identicalTransitions / (pen.length - 1),
		dupSetFraction: 1 - new Set(hexes).size / hexes.length,
		dupRunsOver1: runs.length,
		longestRun: runs[0]?.len ?? 1,
		longestRuns: runs.slice(0, 5),
		xyDupTransitionFraction: xyIdentical / (xy.length - 1),
		longGapsOver8ms: longGaps.length,
		afterLongShort,
		longestGapAt: longGaps.length ? longGaps.reduce((a, b) => (b.g > a.g ? b : a)) : undefined,
		pearsonGapVsMove: pearson,
		meanStep: meanD,
	};
	summary.push(rec);

	console.log(`\n######## Window ${win} — ${file}`);
	console.log(`records=${rec.records} captureSpan=${f(rec.captureSpanS)}s penReports=${rec.penReports} penSpan=${f(rec.penSpanS)}s`);
	console.log(`rate: first-last=${f(rec.rate_firstLast, 2)}Hz  nominal12s=${f(rec.rate_nominal12, 2)}Hz  1/meanGap=${f(rec.rate_invMeanGap, 2)}Hz`);
	console.log(
		`gap ms: min=${f(rec.gapMs.min)} p10=${f(rec.gapMs.p10)} p50=${f(rec.gapMs.p50)} p90=${f(rec.gapMs.p90)} p99=${f(rec.gapMs.p99)} [nearest-rank ${f(rec.gapMs.p99NR)}] max=${f(rec.gapMs.max)} mean=${f(rec.gapMs.mean)}`,
	);
	console.log(`gap hist (ms): ${rec.gapHistMs.map((h) => `[${h.lo},${h.hi})=${h.n}`).join(" ")}`);
	console.log(`frame multiples: ${rec.frameHist.map(([k, n]) => `${k}f:${n}`).join(" ")}  mean=${f(rec.frameMean, 3)} frames`);
	console.log(
		`ts residue (t mod 1000us): p1=${f(rec.residUs.p1, 0)} p50=${f(rec.residUs.p50, 0)} p99=${f(rec.residUs.p99, 0)} | earlyMean=${f(rec.residUs.drift.earlyMean, 0)} lateMean=${f(rec.residUs.drift.lateMean, 0)}`,
	);
	console.log(`gap residue (min(g,1000-g) mod 1000): p50=${f(rec.gapModMsUs.p50, 0)}us p99=${f(rec.gapModMsUs.p99, 0)}us max=${f(rec.gapModMsUs.max, 0)}us`);
	console.log(
		`dup: transition=${f(rec.dupTransitionFraction * 100, 2)}%  set=${f(rec.dupSetFraction * 100, 2)}%  xy-only-transition=${f(rec.xyDupTransitionFraction * 100, 2)}%  runs>1=${rec.dupRunsOver1}  longest=${rec.longestRun}`,
	);
	console.log(`longest runs: ${rec.longestRuns.map((r) => `start#${r.start} len=${r.len} ${r.hex}`).join(" | ")}`);
	console.log(`gaps>8ms: ${rec.longGapsOver8ms}; of those followed by a <2ms gap: ${rec.afterLongShort}`);
	if (rec.longestGapAt) console.log(`longest gap ${f(rec.longestGapAt.g / 1000)}ms at report index ${rec.longestGapAt.k}`);
	console.log(`pearson(gap, |step|) = ${f(rec.pearsonGapVsMove, 4)}  meanStep=${f(rec.meanStep, 1)}px`);
	console.log(`gap ACF: ${Object.entries(rec.burden.acf).map(([k, v]) => `${k}=${f(v, 3)}`).join(" ")}`);
	console.log(`frame-gap transitions: ${rec.burden.transitions.map(([k, v]) => `${k}:${v}`).join(" ")}`);
	console.log(`stalls > 8 ms per second of window: ${rec.burden.stallsPerSecond}`);
	if (rec.burden.longestGap)
		console.log(
			`longest gap ${f(rec.burden.longestGap.ms, 1)} ms, t=${f(rec.burden.longestGap.fromS, 2)}→${f(rec.burden.longestGap.toS, 2)} s, ${rec.burden.longestGap.beforeHex} → ${rec.burden.longestGap.afterHex}`,
		);
	if (rec.burden.longestRunSpan)
		console.log(
			`longest identical run spans t=${f(rec.burden.longestRunSpan.fromS, 2)}→${f(rec.burden.longestRunSpan.toS, 2)} s`,
		);
}

console.log("\n######## JSON");
console.log(JSON.stringify(summary, null, 2));
