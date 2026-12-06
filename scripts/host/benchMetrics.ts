// origin: new
// Repeatable synthetic trajectory generators and display-grid accuracy/lag metrics.
import { percentile } from "../bench/parseUsbpcap.ts";
import { DECO_MW_SPEC, dist2, mmToRaw, rawToPx, type Vec2 } from "./otdTypes.ts";
import { runOtdPipeline, sampleOnDisplayGrid, type PipelineConfig, type RawReportEvent } from "./pipelineSim.ts";

function makePrng(seed: number): () => number {
	let s = seed >>> 0;
	return () => {
		s = (1664525 * s + 1013904223) >>> 0;
		return s / 4294967296;
	};
}

function gauss(rng: () => number): number {
	const u1 = Math.max(1e-9, rng());
	return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * rng());
}

function quantizeRaw(mm: Vec2): Vec2 {
	const raw = mmToRaw(mm, DECO_MW_SPEC);
	return { x: Math.round(raw.x), y: Math.round(raw.y) };
}

function sampleTabletStream(
	durationMs: number,
	truthMm: (tMs: number) => { pos: Vec2; pressure: number; drop?: boolean },
	opts: { cadenceMs?: number; usbJitterMs?: number; noiseCounts?: number; seed?: number } = {},
): RawReportEvent[] {
	const cadenceMs = opts.cadenceMs ?? 1000 / 212;
	const usbJitterMs = opts.usbJitterMs ?? 0.35;
	const noiseCounts = opts.noiseCounts ?? 2.2;
	const rng = makePrng(opts.seed ?? 42);
	const out: RawReportEvent[] = [];
	for (let k = 0; ; k++) {
		const tNominal = k * cadenceMs;
		if (tNominal > durationMs) break;
		const tMeas = Math.max(0, tNominal + gauss(rng) * usbJitterMs);
		const st = truthMm(tNominal);
		if (st.drop) continue;
		const rawIdeal = mmToRaw(st.pos, DECO_MW_SPEC);
		out.push({
			tMs: tMeas,
			posRaw: { x: Math.round(rawIdeal.x + gauss(rng) * noiseCounts), y: Math.round(rawIdeal.y + gauss(rng) * noiseCounts) },
			pressure: st.pressure,
		});
	}
	return out.sort((a, b) => a.tMs - b.tMs);
}

export interface SynthResults {
	stationaryRmsPx: number;
	stationaryP99Px: number;
	stationaryMovedFrac: number;
	stepSettling95Ms: number;
	stepOvershootPct: number;
	corner90MaxErrPx: number;
	reversal180MaxErrPx: number;
	circleLagMs: number;
	circleZeroLagRmsPx: number;
	circleRms180HzPx: number;
	slowRampLagMs: number;
	micro1200umRetentionPct: number;
	micro350umRetentionPct: number;
	gapMaxFreezeMs: number;
	gapExcursionPx: number;
	streamIntervalMedianMs: number;
	streamIntervalP99Ms: number;
	streamRateHz: number;
}

export function evaluateSynthetic(config: PipelineConfig): SynthResults {
	const cMm = { x: 103.0, y: 60.2 };
	// 1. Stationary hover noise (4 s)
	const statEvents = sampleTabletStream(4000, () => ({ pos: cMm, pressure: 0 }), { seed: 101, noiseCounts: 2.2 });
	const stat180 = sampleOnDisplayGrid(runOtdPipeline(statEvents, config), 200, 3900, 180);
	const cPx = rawToPx(quantizeRaw(cMm));
	const statErrs = stat180.map((s) => dist2(s.pos, cPx)).sort((a, b) => a - b);
	const stationaryRmsPx = Math.sqrt(statErrs.reduce((a, b) => a + b * b, 0) / Math.max(1, statErrs.length));
	const stationaryP99Px = percentile(statErrs, 99);
	let statMoved = 0;
	for (let i = 1; i < stat180.length; i++) if (dist2(stat180[i]!.pos, stat180[i - 1]!.pos) > 0.05) statMoved++;

	// 2. Circle sweep (220 mm/s on R = 18 mm)
	const circleTruth = (tMs: number): Vec2 => {
		const a = (220 / 18 / 1000) * tMs;
		return { x: cMm.x + 18 * Math.cos(a), y: cMm.y + 18 * Math.sin(a) };
	};
	const circleOut = runOtdPipeline(
		sampleTabletStream(2500, (t) => ({ pos: circleTruth(t), pressure: 0 }), { seed: 202, noiseCounts: 1.8 }),
		config,
	);
	const dts: number[] = [];
	for (let i = 1; i < circleOut.length; i++) dts.push(circleOut[i]!.tMs - circleOut[i - 1]!.tMs);
	const sortedDts = [...dts].sort((a, b) => a - b);
	const durS = circleOut.length > 1 ? (circleOut[circleOut.length - 1]!.tMs - circleOut[0]!.tMs) / 1000 : 1;
	const circle180 = sampleOnDisplayGrid(circleOut, 1200, 2400, 180);
	const sampleErrAtLag = (lagMs: number): number => {
		let sumSq = 0;
		for (const s of circle180) {
			const e = dist2(s.pos, rawToPx(mmToRaw(circleTruth(s.tMs - lagMs))));
			sumSq += e * e;
		}
		return Math.sqrt(sumSq / Math.max(1, circle180.length));
	};
	const circleRms180HzPx = sampleErrAtLag(0);
	let bestLagMs = 0;
	let bestLagErr = Number.POSITIVE_INFINITY;
	for (let lag = -10; lag <= 40; lag += 0.25) {
		const err = sampleErrAtLag(lag);
		if (err < bestLagErr) {
			bestLagErr = err;
			bestLagMs = lag;
		}
	}

	// 3. Slow continuous slider ramp (18 mm/s = ~1.5 px/report) to expose step-threshold stickiness
	const slowTruth = (tMs: number): Vec2 => ({ x: cMm.x - 15 + tMs * 0.018, y: cMm.y });
	const slow180 = sampleOnDisplayGrid(
		runOtdPipeline(sampleTabletStream(1600, (t) => ({ pos: slowTruth(t), pressure: 0 }), { seed: 255, noiseCounts: 1.0 }), config),
		600,
		1500,
		180,
	);
	let slowLagMs = 0;
	let slowBestErr = Number.POSITIVE_INFINITY;
	for (let lag = -5; lag <= 180; lag += 0.5) {
		let ss = 0;
		for (const s of slow180) {
			const e = dist2(s.pos, rawToPx(mmToRaw(slowTruth(s.tMs - lag))));
			ss += e * e;
		}
		const rms = Math.sqrt(ss / Math.max(1, slow180.length));
		if (rms < slowBestErr) {
			slowBestErr = rms;
			slowLagMs = lag;
		}
	}

	// 4. Step response (30 mm jump at t = 400 ms)
	const startPx = rawToPx(mmToRaw(cMm));
	const targetPx = rawToPx(mmToRaw({ x: cMm.x + 30, y: cMm.y }));
	const stepDistPx = Math.abs(targetPx.x - startPx.x);
	const stepOut = runOtdPipeline(
		sampleTabletStream(900, (t) => ({ pos: t < 400 ? cMm : { x: cMm.x + 30, y: cMm.y }, pressure: 0 }), { seed: 303, noiseCounts: 0.5 }),
		config,
	);
	let maxOvershoot = 0;
	let lastOutside95Ms = 0;
	for (const s of stepOut) {
		if (s.tMs < 400) continue;
		const prog = s.pos.x - startPx.x;
		if (prog > stepDistPx) maxOvershoot = Math.max(maxOvershoot, prog - stepDistPx);
		if (Math.abs(s.pos.x - targetPx.x) > 0.05 * stepDistPx) lastOutside95Ms = s.tMs - 400;
	}

	// 5. Sharp 90 deg corner & 180 deg reversal at 250 mm/s
	const evalTurn = (mode: "90" | "180"): number => {
		const truth = (t: number): Vec2 => {
			if (t <= 400) return { x: cMm.x - (400 - t) * 0.25, y: cMm.y };
			const dt = t - 400;
			return mode === "90" ? { x: cMm.x, y: cMm.y + dt * 0.25 } : { x: cMm.x - dt * 0.25, y: cMm.y };
		};
		const out = runOtdPipeline(
			sampleTabletStream(800, (t) => ({ pos: truth(t), pressure: 0 }), { seed: mode === "90" ? 404 : 505, noiseCounts: 0.8 }),
			config,
		);
		let maxPerp = 0;
		for (const s of out) {
			if (s.tMs < 360 || s.tMs > 460) continue;
			let minD = Number.POSITIVE_INFINITY;
			for (let ts = 300; ts <= 520; ts += 0.25) minD = Math.min(minD, dist2(s.pos, rawToPx(mmToRaw(truth(ts)))));
			maxPerp = Math.max(maxPerp, minD);
		}
		return maxPerp;
	};

	// 6. Micro-adjustments (1.2 mm and 0.35 mm)
	const evalMicro = (deltaMm: number): number => {
		const out = sampleOnDisplayGrid(
			runOtdPipeline(
				sampleTabletStream(1000, (t) => ({ pos: t < 400 ? cMm : { x: cMm.x + deltaMm, y: cMm.y }, pressure: 0 }), { seed: 606, noiseCounts: 0.3 }),
				config,
			),
			650,
			950,
			180,
		);
		const expected = Math.abs(rawToPx(mmToRaw({ x: cMm.x + deltaMm, y: cMm.y })).x - startPx.x);
		const meanEnd = out.reduce((acc, s) => acc + (s.pos.x - startPx.x), 0) / Math.max(1, out.length);
		return (meanEnd / Math.max(1e-6, expected)) * 100;
	};

	// 7. 3-slot (~15 ms) hover dropout gap during 200 mm/s sweep
	const gapTruth = (t: number) => ({ pos: { x: cMm.x - 40 + t * 0.2, y: cMm.y }, pressure: 0, drop: t >= 300 && t <= 315 });
	const gapOut = sampleOnDisplayGrid(runOtdPipeline(sampleTabletStream(650, gapTruth, { seed: 707, noiseCounts: 1.0 }), config), 250, 400, 180);
	let maxFreezeMs = 0;
	let runStart = gapOut[0]?.tMs ?? 250;
	let gapExcursionPx = 0;
	for (let i = 1; i < gapOut.length; i++) {
		if (dist2(gapOut[i]!.pos, gapOut[i - 1]!.pos) < 0.05) maxFreezeMs = Math.max(maxFreezeMs, gapOut[i]!.tMs - runStart);
		else runStart = gapOut[i]!.tMs;
		if (gapOut[i]!.tMs >= 300 && gapOut[i]!.tMs <= 325) {
			gapExcursionPx = Math.max(gapExcursionPx, dist2(gapOut[i]!.pos, rawToPx(mmToRaw(gapTruth(gapOut[i]!.tMs).pos))));
		}
	}

	return {
		stationaryRmsPx,
		stationaryP99Px,
		stationaryMovedFrac: stat180.length > 1 ? statMoved / (stat180.length - 1) : 0,
		stepSettling95Ms: lastOutside95Ms,
		stepOvershootPct: (maxOvershoot / Math.max(1e-6, stepDistPx)) * 100,
		corner90MaxErrPx: evalTurn("90"),
		reversal180MaxErrPx: evalTurn("180"),
		circleLagMs: bestLagMs,
		circleZeroLagRmsPx: bestLagErr,
		circleRms180HzPx,
		slowRampLagMs: slowLagMs,
		micro1200umRetentionPct: evalMicro(1.2),
		micro350umRetentionPct: evalMicro(0.35),
		gapMaxFreezeMs: maxFreezeMs,
		gapExcursionPx,
		streamIntervalMedianMs: percentile(sortedDts, 50),
		streamIntervalP99Ms: percentile(sortedDts, 99),
		streamRateHz: circleOut.length / Math.max(1e-6, durS),
	};
}
