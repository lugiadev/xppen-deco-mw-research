// origin: new
// Independent USBPcap characteriser for XHW-01 captures: census, rate, gaps, duplicates,
// URB concurrency, frame-grid probes. Second opinion to parseUsbpcap.ts, not a wrapper.
// Read-only. Zero device I/O. Never writes to artifacts/.
//
//   bun run scripts/bench/captureStats.ts <capture.pcap ...> [--json] [--descriptors]
import { basename } from "node:path";
import { readPcap, type Urbpkt } from "./usbpcapReader.ts";

export { readPcap };
export type { Urbpkt };

/* ---------------- order statistics ---------------- */

const hex = (b: Uint8Array): string => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");

export function quantile(sortedAsc: number[], p: number): number {
	if (!sortedAsc.length) return NaN;
	if (sortedAsc.length === 1) return sortedAsc[0]!;
	const pos = (p / 100) * (sortedAsc.length - 1);
	const lo = Math.floor(pos);
	const hi = Math.ceil(pos);
	if (lo === hi) return sortedAsc[lo]!;
	return sortedAsc[lo]! + (sortedAsc[hi]! - sortedAsc[lo]!) * (pos - lo);
}

/** Linear-interpolated quantile (R type 7) — stated in the report so it can be reproduced. */
export const q = quantile;

export function hist(values: number[], edges: number[]): { lo: number; hi: number; n: number }[] {
	const rows = edges.slice(0, -1).map((lo, i) => ({ lo, hi: edges[i + 1]!, n: 0 }));
	let under = 0;
	let over = 0;
	for (const v of values) {
		let put = false;
		for (const r of rows) {
			if (v >= r.lo && v < r.hi) {
				r.n++;
				put = true;
				break;
			}
		}
		if (!put) (v < edges[0]! ? under++ : over++);
	}
	if (under) rows.unshift({ lo: -Infinity, hi: edges[0]!, n: under });
	if (over) rows.push({ lo: edges[edges.length - 1]!, hi: Infinity, n: over });
	return rows;
}

/* ---------------- report classifier (independent of parseUsbpcap) ---------------- */

/**
 * Census over payload first bytes. We do not presume which report ids are "pen";
 * we report the byte-0 histogram and let the numbers name the payload classes.
 */
export function byteCensus(payloads: Uint8Array[]): Map<string, { n: number; lens: Map<number, number> }> {
	const m = new Map<string, { n: number; lens: Map<number, number> }>();
	for (const p of payloads) {
		const k = `0x${(p[0] ?? -1).toString(16).padStart(2, "0")}`;
		let e = m.get(k);
		if (!e) {
			e = { n: 0, lens: new Map() };
			m.set(k, e);
		}
		e.n++;
		e.lens.set(p.length, (e.lens.get(p.length) ?? 0) + 1);
	}
	return m;
}

/* ---------------- capture analysis ---------------- */

export interface GapStats {
	n: number;
	p10: number;
	p50: number;
	p90: number;
	p99: number;
	max: number;
	mean: number;
	min: number;
}

export function gapStats(gapsUs: number[]): GapStats {
	const s = [...gapsUs].sort((a, b) => a - b);
	const mean = gapsUs.reduce((a, b) => a + b, 0) / (gapsUs.length || 1);
	return {
		n: gapsUs.length,
		min: s[0] ?? NaN,
		p10: q(s, 10),
		p50: q(s, 50),
		p90: q(s, 90),
		p99: q(s, 99),
		max: s[s.length - 1] ?? NaN,
		mean,
	};
}

/** Longest run of consecutive byte-identical payloads; returns report index spans. */
export function duplicateRuns(hexes: string[]): { longest: number; runs: { start: number; len: number; hex: string }[]; identicalPairs: number } {
	const runs: { start: number; len: number; hex: string }[] = [];
	let identicalPairs = 0;
	let i = 0;
	while (i < hexes.length) {
		let j = i + 1;
		while (j < hexes.length && hexes[j] === hexes[i]) j++;
		const len = j - i;
		if (len > 1) {
			runs.push({ start: i, len, hex: hexes[i]! });
			identicalPairs += len - 1;
		}
		i = j;
	}
	runs.sort((a, b) => b.len - a.len);
	return { longest: runs[0]?.len ?? (hexes.length ? 1 : 0), runs, identicalPairs };
}

export interface CaptureReport {
	file: string;
	captureSpanS: number;
	firstTUs: number;
	lastTUs: number;
	records: number;
	byEndpoint: {
		endpoint: string;
		transfer: number;
		nRecords: number;
		nSubmits: number;
		nCompletes: number;
		nWithData: number;
		payloadLens: [number, number][];
		statuses: [string, number][];
	}[];
	interruptIn?: {
		endpoint: string;
		nReports: number;
		durationFirstLastS: number;
		rateFirstLastHz: number;
		durationWindowS: number;
		rateWindowHz: number;
		rateMeanGapHz: number;
		gapMs: GapStats;
		gapHist: { lo: number; hi: number; n: number }[];
		byte0: [string, number][];
		payloadLens: [number, number][];
		distinctPayloads: number;
		dup: { fraction: number; identicalPairs: number; longestRun: number; topRuns: { start: number; len: number; hex: string }[] };
		urbConcurrencyMax: number;
		urbSubmitToCompleteMs: GapStats;
		gapsOver: { gt2ms: number; gt5ms: number; gt10ms: number; gt20ms: number };
		tsFrac: { subMsBuckets: { us: number; n: number }[]; distinctSubMs: number; distinctSubMsResidue: [number, number][] };
	};
}

export function analyse(file: string, nominalWindowS = 12): CaptureReport {
	const evs = readPcap(file);
	const firstT = evs[0]?.tUs ?? 0;
	const lastT = evs[evs.length - 1]?.tUs ?? 0;

	const groups = new Map<string, Urbpkt[]>();
	for (const e of evs) {
		const k = `${e.endpoint.toString(16)}|${e.transfer}`;
		(groups.get(k) ?? groups.set(k, []).get(k)!).push(e);
	}

	const byEndpoint: CaptureReport["byEndpoint"] = [];
	for (const [k, list] of [...groups].sort()) {
		const [epS, xS] = k.split("|");
		const lens = new Map<number, number>();
		const st = new Map<string, number>();
		let withData = 0;
		for (const e of list) {
			if (e.isComplete && e.payload.length > 0) {
				withData++;
				lens.set(e.payload.length, (lens.get(e.payload.length) ?? 0) + 1);
			}
			st.set(`0x${e.status.toString(16)}`, (st.get(`0x${e.status.toString(16)}`) ?? 0) + 1);
		}
		byEndpoint.push({
			endpoint: `0x${Number.parseInt(epS!, 16).toString(16).padStart(2, "0")}`,
			transfer: Number(xS),
			nRecords: list.length,
			nSubmits: list.filter((e) => !e.isComplete).length,
			nCompletes: list.filter((e) => e.isComplete).length,
			nWithData: withData,
			payloadLens: [...lens].sort((a, b) => b[1] - a[1]),
			statuses: [...st].sort((a, b) => b[1] - a[1]),
		});
	}

	// The pen channel is the interrupt-IN endpoint: transfer==1 (interrupt), isComplete, status 0.
	const penList = evs.filter((e) => e.transfer === 1 && e.isComplete && e.endpoint !== 0 && e.status === 0 && e.payload.length > 0);
	let interruptIn: CaptureReport["interruptIn"];
	if (penList.length > 1) {
		const t0 = penList[0]!.tUs;
		const t1 = penList[penList.length - 1]!.tUs;
		const durFirstLast = (t1 - t0) / 1e6;
		const durWindow = nominalWindowS;
		const gapsUs: number[] = [];
		for (let i = 1; i < penList.length; i++) gapsUs.push(penList[i]!.tUs - penList[i - 1]!.tUs);
		const gs = gapStats(gapsUs);

		// URB concurrency: track open irpIds to bound host queue depth.
		const open = new Set<string>();
		let maxConc = 0;
		const latencies: number[] = [];
		const submitAt = new Map<string, number>();
		for (const e of evs) {
			if (e.endpoint !== penList[0]!.endpoint || e.transfer !== 1) continue;
			const id = e.irpId.toString(16);
			if (!e.isComplete) {
				open.add(id);
				submitAt.set(id, e.tUs);
				if (open.size > maxConc) maxConc = open.size;
			} else {
				open.delete(id);
				const s = submitAt.get(id);
				if (s !== undefined) latencies.push((e.tUs - s) / 1000);
				submitAt.delete(id);
			}
		}

		const hexes = penList.map((e) => hex(e.payload));
		const dup = duplicateRuns(hexes);
		const dupFraction = 1 - new Set(hexes).size / hexes.length;

		const sub = new Map<number, number>();
		const residue = new Map<number, number>();
		for (const e of penList) {
			const s = e.tUs % 1000;
			sub.set(s, (sub.get(s) ?? 0) + 1);
			const r = e.tUs % 1000; // us residue within the ms
			residue.set(r, (residue.get(r) ?? 0) + 1);
		}
		const bc = byteCensus(penList.map((e) => e.payload));
		const lens = new Map<number, number>();
		for (const e of penList) lens.set(e.payload.length, (lens.get(e.payload.length) ?? 0) + 1);

		interruptIn = {
			endpoint: `0x${penList[0]!.endpoint.toString(16).padStart(2, "0")}`,
			nReports: penList.length,
			durationFirstLastS: durFirstLast,
			rateFirstLastHz: (penList.length - 1) / durFirstLast,
			durationWindowS: durWindow,
			rateWindowHz: penList.length / durWindow,
			rateMeanGapHz: 1e6 / gs.mean,
			gapMs: {
				n: gs.n,
				min: gs.min / 1000,
				p10: gs.p10 / 1000,
				p50: gs.p50 / 1000,
				p90: gs.p90 / 1000,
				p99: gs.p99 / 1000,
				max: gs.max / 1000,
				mean: gs.mean / 1000,
			},
			gapHist: hist(gapsUs.map((g) => g / 1000), [0, 0.5, 1, 1.5, 2, 3, 4, 5, 6, 8, 10, 15, 20, 50, 100, Infinity]),
			byte0: [...bc].map(([k, v]) => [k, v.n] as [string, number]).sort((a, b) => b[1] - a[1]),
			payloadLens: [...lens].sort((a, b) => b[1] - a[1]),
			distinctPayloads: new Set(hexes).size,
			dup: { fraction: dupFraction, identicalPairs: dup.identicalPairs, longestRun: dup.longest, topRuns: dup.runs.slice(0, 8) },
			urbConcurrencyMax: maxConc,
			urbSubmitToCompleteMs: (() => {
				const s = gapStats(latencies);
				return { n: s.n, min: s.min, p10: s.p10, p50: s.p50, p90: s.p90, p99: s.p99, max: s.max, mean: s.mean };
			})(),
			gapsOver: {
				gt2ms: gapsUs.filter((g) => g > 2000).length,
				gt5ms: gapsUs.filter((g) => g > 5000).length,
				gt10ms: gapsUs.filter((g) => g > 10_000).length,
				gt20ms: gapsUs.filter((g) => g > 20_000).length,
			},
			tsFrac: {
				subMsBuckets: [...sub].sort((a, b) => a[0] - b[0]).slice(0, 4).map(([us, n]) => ({ us, n })),
				distinctSubMs: residue.size,
				distinctSubMsResidue: [...residue].sort((a, b) => b[1] - a[1]).slice(0, 4) as [number, number][],
			},
		};
	}

	return {
		file: basename(file),
		captureSpanS: (lastT - firstT) / 1e6,
		firstTUs: firstT,
		lastTUs: lastT,
		records: evs.length,
		byEndpoint,
		interruptIn,
	};
}

if (import.meta.main) {
	const args = process.argv.slice(2);
	const asJson = args.includes("--json");
	const wantDescriptors = args.includes("--descriptors");
	const files = args.filter((a) => !a.startsWith("--"));
	if (!files.length) {
		console.error("usage: bun run scripts/bench/captureStats.ts [--json] <capture.pcap ...>");
		process.exit(2);
	}
	const reps = files.map((f) => analyse(f));
	if (wantDescriptors) {
		// Synthetic records written by USBPcapCMD --inject-descriptors: irpId 0, one shared timestamp.
		for (const f of files) {
			console.log(`\n== ${basename(f)} control records`);
			for (const e of readPcap(f)) {
				if (e.transfer !== 2) continue;
				const body = Array.from(e.payload, (x) => x.toString(16).padStart(2, "0")).join("");
				console.log(
					`   irp=${e.irpId.toString(16)} ${e.isComplete ? "CMP" : "SUB"} ep=0x${e.endpoint.toString(16).padStart(2, "0")} len=${e.payload.length} ${body}`,
				);
			}
		}
	}
	if (asJson) {
		console.log(JSON.stringify(reps, (_k, v) => (typeof v === "bigint" ? v.toString() : v), 2));
	} else {
		for (const r of reps) {
			console.log(`\n== ${r.file}  records=${r.records}  captureSpan=${r.captureSpanS.toFixed(3)}s`);
			for (const e of r.byEndpoint)
				console.log(
					`   ep ${e.endpoint} xfer=${e.transfer} recs=${e.nRecords} sub=${e.nSubmits} cmp=${e.nCompletes} withData=${e.nWithData} lens=${e.payloadLens.map(([l, n]) => `${l}x${n}`).join(",")} status=${e.statuses.map(([s, n]) => `${s}:${n}`).join(",")}`,
				);
			const i = r.interruptIn;
			if (i) {
				console.log(
					`   PEN ${i.endpoint}: n=${i.nReports} dur(first-last)=${i.durationFirstLastS.toFixed(3)}s rate=${i.rateFirstLastHz.toFixed(2)}Hz | nominal ${i.durationWindowS}s rate=${i.rateWindowHz.toFixed(2)}Hz | 1/meanGap=${i.rateMeanGapHz.toFixed(2)}Hz`,
				);
				console.log(
					`   gap ms: min=${i.gapMs.min.toFixed(3)} p10=${i.gapMs.p10.toFixed(3)} p50=${i.gapMs.p50.toFixed(3)} p90=${i.gapMs.p90.toFixed(3)} p99=${i.gapMs.p99.toFixed(3)} max=${i.gapMs.max.toFixed(3)} mean=${i.gapMs.mean.toFixed(3)}`,
				);
				console.log(`   hist: ${i.gapHist.map((h) => `[${h.lo},${h.hi})=${h.n}`).join(" ")}`);
				console.log(`   byte0: ${i.byte0.map(([k, n]) => `${k}:${n}`).join(" ")}  lens=${i.payloadLens.map(([l, n]) => `${l}x${n}`).join(",")}`);
				console.log(
					`   distinctPayloads=${i.distinctPayloads} dupFraction=${(i.dup.fraction * 100).toFixed(2)}% longestIdenticalRun=${i.dup.longestRun}`,
				);
				console.log(`   urb concurrency max=${i.urbConcurrencyMax} submit->complete ms ${JSON.stringify(i.urbSubmitToCompleteMs)}`);
				console.log(`   gaps>2ms=${i.gapsOver.gt2ms} >5ms=${i.gapsOver.gt5ms} >10ms=${i.gapsOver.gt10ms} >20ms=${i.gapsOver.gt20ms}`);
				console.log(`   ts sub-ms distinct=${i.tsFrac.distinctSubMs}`);
			}
		}
	}
}
