// origin: new
// Host-side OTD plugin benchmark runner: evaluates individual filters and Profiles A-E.
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { evaluateSynthetic, type SynthResults } from "./benchMetrics.ts";
import {
	evaluateCaptureReplay,
	loadUsbpcapPenEvents,
	measureCpuCostUs,
	type CaptureReplayMetrics,
} from "./captureBench.ts";
import {
	BezierInterpolatorFilter,
	ChatterExterminatorFilter,
	DevocubAntichatterFilter,
	HawkuNoiseReductionFilter,
	HawkuSmoothingFilter,
	RadialFollowFilter,
	ReconstructorFilter,
	SlimyScyllaEmaFilter,
	StockPassthroughFilter,
} from "./otdFilters.ts";
import { composeFilterPipeline, runOtdPipeline, type PipelineConfig } from "./pipelineSim.ts";
import { TemporalResamplerFilter } from "./temporalResampler.ts";

interface CandidateReport {
	id: string;
	label: string;
	category: "individual" | "profile";
	synthetic: SynthResults;
	captures: CaptureReplayMetrics[];
	cpuUsPerReport: number;
}

function buildCandidates(): { cfg: PipelineConfig; category: "individual" | "profile" }[] {
	return [
		// Individual filter candidates (tested before combinations)
		{ category: "individual", cfg: composeFilterPipeline("stock", "A: Stock OTD Baseline (passthrough)", [new StockPassthroughFilter()]) },
		{ category: "individual", cfg: composeFilterPipeline("radial-tablet-r0.25", "Radial Follow Tablet (outer=0.25mm, c=0.80, knee=2)", [new RadialFollowFilter({ outerRadiusMm: 0.25, innerRadiusMm: 0, smoothingCoef: 0.80, softKneeScale: 2.0, leakCoef: 0 })]) },
		{ category: "individual", cfg: composeFilterPipeline("radial-tablet-r0.35", "Radial Follow Tablet (outer=0.35mm, c=0.85, knee=2)", [new RadialFollowFilter({ outerRadiusMm: 0.35, innerRadiusMm: 0, smoothingCoef: 0.85, softKneeScale: 2.0, leakCoef: 0 })]) },
		{ category: "individual", cfg: composeFilterPipeline("radial-tablet-default", "Radial Follow Tablet default (outer=1.0mm, c=0.95, knee=1)", [new RadialFollowFilter({ outerRadiusMm: 1.0, innerRadiusMm: 0, smoothingCoef: 0.95, softKneeScale: 1.0, leakCoef: 0 })]) },
		{ category: "individual", cfg: composeFilterPipeline("chatter-smooth-s12", "Chatter Exterminator SMOOTH (Strength=12 counts)", [new ChatterExterminatorFilter({ position: "pre", strength: 12 })]) },
		{ category: "individual", cfg: composeFilterPipeline("chatter-raw-s2", "Chatter Exterminator RAW (Strength=2 px, dragging default)", [new ChatterExterminatorFilter({ position: "post", strength: 2 })]) },
		{ category: "individual", cfg: composeFilterPipeline("chatter-raw-s3", "Chatter Exterminator RAW (Strength=3 px)", [new ChatterExterminatorFilter({ position: "post", strength: 3 })]) },
		{ category: "individual", cfg: composeFilterPipeline("slimy-ema-a0.08", "Slimy Scylla EMA (amount=0.08, alwaysHover=true)", [new SlimyScyllaEmaFilter({ amount: 0.08, alwaysApplyToHover: true })]) },
		{ category: "individual", cfg: composeFilterPipeline("hawku-nr-b5-t0.25", "Hawku Noise Reduction (buf=5, thr=0.25mm)", [new HawkuNoiseReductionFilter({ samples: 5, thresholdMm: 0.25 })]) },
		{ category: "individual", cfg: composeFilterPipeline("hawku-smooth-5ms", "Hawku Smoothing (latency=5ms @1000Hz)", [new HawkuSmoothingFilter({ latencyMs: 5, frequencyHz: 1000 })]) },
		{ category: "individual", cfg: composeFilterPipeline("devocub-4ms-nopred", "Devocub Antichatter (latency=4ms, S=3, M=1, Pred=off)", [new DevocubAntichatterFilter({ latencyMs: 4, frequencyHz: 1000, strength: 3, mult: 1, offsetX: 0, offsetY: 1, predEnabled: false })]) },
		{ category: "individual", cfg: composeFilterPipeline("devocub-15ms-pred", "Devocub Antichatter (latency=15ms, Pred=on)", [new DevocubAntichatterFilter({ latencyMs: 15, frequencyHz: 1000, strength: 3, mult: 1, offsetX: 0, offsetY: 1, predEnabled: true })]) },
		{ category: "individual", cfg: composeFilterPipeline("reconstructor-w0.5", "Reconstructor (EMA Weight=0.5)", [new ReconstructorFilter({ emaWeight: 0.5 })]) },
		{ category: "individual", cfg: composeFilterPipeline("bezier-1000hz-s1", "BezierInterpolator (1000Hz, s=1.0)", [new BezierInterpolatorFilter({ frequencyHz: 1000, smoothingFactor: 1.0 })]) },
		{ category: "individual", cfg: composeFilterPipeline("bezier-1000hz-s0.7", "BezierInterpolator (1000Hz, s=0.7)", [new BezierInterpolatorFilter({ frequencyHz: 1000, smoothingFactor: 0.7 })]) },
		{ category: "individual", cfg: composeFilterPipeline("tr-pr0.0-extra1", "Temporal Resampler (1000Hz, PR=0.0, extra=true)", [new TemporalResamplerFilter({ frequencyHz: 1000, frameShift: 0.0, latencyMs: 0, reverseSmoothing: 1.0, extraFrames: true })]) },
		{ category: "individual", cfg: composeFilterPipeline("tr-pr0.0-extra0", "Temporal Resampler (1000Hz, PR=0.0, extra=false)", [new TemporalResamplerFilter({ frequencyHz: 1000, frameShift: 0.0, latencyMs: 0, reverseSmoothing: 1.0, extraFrames: false })]) },
		{ category: "individual", cfg: composeFilterPipeline("tr-pr0.5-lat0", "Temporal Resampler (1000Hz, PR=0.5, lat=0)", [new TemporalResamplerFilter({ frequencyHz: 1000, frameShift: 0.5, latencyMs: 0, reverseSmoothing: 1.0, extraFrames: true })]) },
		{ category: "individual", cfg: composeFilterPipeline("tr-pr1.0-lat0", "Temporal Resampler (1000Hz, PR=1.0, lat=0)", [new TemporalResamplerFilter({ frequencyHz: 1000, frameShift: 1.0, latencyMs: 0, reverseSmoothing: 1.0, extraFrames: true })]) },
		{ category: "individual", cfg: composeFilterPipeline("tr-hoverbridge-pr0.5", "Local HoverBridge fork (PR=0.5, bridge=on, 30/60ms)", [new TemporalResamplerFilter({ frequencyHz: 1000, frameShift: 0.5, latencyMs: 0, reverseSmoothing: 1.0, extraFrames: true, hoverBridge: true, bridgeDecayMs: 30, bridgeMaxMs: 60 })]) },

		// Comparison Profiles A-E
		{ category: "profile", cfg: composeFilterPipeline("profile-A-stock", "Profile A: Stock OTD Baseline", [new StockPassthroughFilter()]) },
		{ category: "profile", cfg: composeFilterPipeline("profile-B-antijitter", "Profile B: Minimal Anti-Jitter (Chatter Exterminator SMOOTH S=12)", [new ChatterExterminatorFilter({ position: "pre", strength: 12 })]) },
		{ category: "profile", cfg: composeFilterPipeline("profile-C-lowlat-smooth", "Profile C: Low-Latency Smoothing (Radial Follow Tablet 0.25mm, c=0.80, knee=2)", [new RadialFollowFilter({ outerRadiusMm: 0.25, innerRadiusMm: 0, smoothingCoef: 0.80, softKneeScale: 2.0, leakCoef: 0 })]) },
		{ category: "profile", cfg: composeFilterPipeline("profile-D-pure-resample", "Profile D: Conventional Resampling (Temporal Resampler 1000Hz, PR=0.0, extra=false)", [new TemporalResamplerFilter({ frequencyHz: 1000, frameShift: 0.0, latencyMs: 0, reverseSmoothing: 1.0, extraFrames: false })]) },
		{ category: "profile", cfg: composeFilterPipeline("profile-D2-bezier", "Profile D2: Conventional Resampling (BezierInterpolator 1000Hz, s=1.0)", [new BezierInterpolatorFilter({ frequencyHz: 1000, smoothingFactor: 1.0 })]) },
		{ category: "profile", cfg: composeFilterPipeline("profile-E-combined-ce-tr", "Profile E: Combined (Chatter Exterminator SMOOTH S=12 -> Temporal Resampler PR=0.0)", [new ChatterExterminatorFilter({ position: "pre", strength: 12 }), new TemporalResamplerFilter({ frequencyHz: 1000, frameShift: 0.0, latencyMs: 0, reverseSmoothing: 1.0, extraFrames: false })]) },
	];
}

function fmt(n: number, d = 2): string {
	return Number.isFinite(n) ? n.toFixed(d) : "NaN";
}

function main(): void {
	const root = resolve(import.meta.dir, "../..");
	const captures = [
		loadUsbpcapPenEvents(resolve(root, "artifacts/captures/p1-20261206T020502Z-usbpcap-winA.pcap"), "winA-stat"),
		loadUsbpcapPenEvents(resolve(root, "artifacts/captures/p1-20261206T020502Z-usbpcap-winB.pcap"), "winB-drag"),
		loadUsbpcapPenEvents(resolve(root, "artifacts/captures/p1-20261206T020502Z-usbpcap-winC.pcap"), "winC-hover"),
		loadUsbpcapPenEvents(resolve(root, "artifacts/captures/p1-20261206T020502Z-usbpcap-winD.pcap"), "winD-mixed"),
	];

	const stockCfg = composeFilterPipeline("stock-ref", "Stock", [new StockPassthroughFilter()]);
	const stockOuts = new Map(captures.map((c) => [c.name, runOtdPipeline(c.events, stockCfg)]));

	const results: CandidateReport[] = [];
	for (const { cfg, category } of buildCandidates()) {
		const synthetic = evaluateSynthetic(cfg);
		const capMetrics = captures.map((c) => evaluateCaptureReplay(c, cfg, stockOuts.get(c.name)!));
		const cpu = measureCpuCostUs(captures[1]!.events, cfg, 20);
		results.push({
			id: cfg.id,
			label: cfg.label,
			category,
			synthetic,
			captures: capMetrics,
			cpuUsPerReport: cpu.usPerReport,
		});
	}

	mkdirSync(resolve(root, ".scratch"), { recursive: true });
	writeFileSync(resolve(root, ".scratch/host-bench-results.json"), JSON.stringify(results, null, 2));

	console.log("=== SYNTHETIC BENCHMARK (180 Hz Display Grid / 212 Hz Input, 1920x1080px, 16:9 Custom Area) ===");
	console.log("id | statRms | turn90 | lagMs | slowLag | zeroLag | u350% | over% | us/rpt");
	for (const r of results) {
		const s = r.synthetic;
		console.log(
			[
				r.id.padEnd(24),
				fmt(s.stationaryRmsPx, 3).padStart(7),
				fmt(s.corner90MaxErrPx, 2).padStart(6),
				fmt(s.circleLagMs, 2).padStart(5),
				fmt(s.slowRampLagMs, 1).padStart(7),
				fmt(s.circleZeroLagRmsPx, 2).padStart(7),
				fmt(s.micro350umRetentionPct, 1).padStart(5),
				fmt(s.stepOvershootPct, 2).padStart(5),
				fmt(r.cpuUsPerReport, 2).padStart(6),
			].join(" | "),
		);
	}

	console.log("\n=== REAL CAPTURE REPLAY (WinB fast drag & WinC hover dropouts) ===");
	console.log("id | winB Hz | winB dtP50/P99 | winB devPx | winC Hz | winC jerkPx/s2 | winC devPx");
	for (const r of results) {
		const b = r.captures.find((c) => c.window === "winB-drag")!;
		const c = r.captures.find((c) => c.window === "winC-hover")!;
		console.log(
			[
				r.id.padEnd(24),
				fmt(b.outputRateHz, 1).padStart(7),
				`${fmt(b.dtMedianMs, 2)}/${fmt(b.dtP99Ms, 2)}`.padStart(12),
				fmt(b.pathDevFromStockPx, 2).padStart(8),
				fmt(c.outputRateHz, 1).padStart(7),
				fmt(c.jerkRmsPxPerS2, 0).padStart(12),
				fmt(c.pathDevFromStockPx, 2).padStart(8),
			].join(" | "),
		);
	}
}

main();
