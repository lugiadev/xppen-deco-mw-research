// origin: new
// USBPcap real-capture loader, replay metrics, and CPU cost helper for host filter evaluation.
import { readFileSync } from "node:fs";
import { decodePenReport, parsePcapUsbpcap, percentile } from "../bench/parseUsbpcap.ts";
import { dist2, type PipelineSample } from "./otdTypes.ts";
import { runOtdPipeline, sampleOnDisplayGrid, type PipelineConfig, type RawReportEvent } from "./pipelineSim.ts";

export interface CaptureWindowEvents {
	name: string;
	path: string;
	events: RawReportEvent[];
	durationS: number;
}

export interface CaptureReplayMetrics {
	window: string;
	inputReports: number;
	outputReports: number;
	outputRateHz: number;
	dtMedianMs: number;
	dtIqrMs: number;
	dtP99Ms: number;
	stepDistRmsPx: number;
	stepDistP99Px: number;
	jerkRmsPxPerS2: number;
	pathDevFromStockPx: number;
}

export function loadUsbpcapPenEvents(path: string, name: string): CaptureWindowEvents {
	const buf = new Uint8Array(readFileSync(path));
	const rawEvents = parsePcapUsbpcap(buf, { endpoint: 0x83 });
	const penEvents: RawReportEvent[] = [];
	let t0Us = -1;
	for (const ev of rawEvents) {
		const dec = decodePenReport(ev.raw);
		if (dec.kind !== "pen" || dec.mode !== "mi02-12b") continue;
		if (t0Us < 0) t0Us = ev.tUs;
		penEvents.push({
			tMs: (ev.tUs - t0Us) / 1000,
			posRaw: { x: dec.x, y: dec.y },
			pressure: dec.pressure,
		});
	}
	const durationS = penEvents.length > 1 ? (penEvents[penEvents.length - 1]!.tMs - penEvents[0]!.tMs) / 1000 : 0;
	return { name, path, events: penEvents, durationS };
}

export function evaluateCaptureReplay(
	cap: CaptureWindowEvents,
	config: PipelineConfig,
	stockOut: PipelineSample[],
): CaptureReplayMetrics {
	const out = runOtdPipeline(cap.events, config);
	const dts: number[] = [];
	const steps: number[] = [];
	for (let i = 1; i < out.length; i++) {
		dts.push(out[i]!.tMs - out[i - 1]!.tMs);
		steps.push(dist2(out[i]!.pos, out[i - 1]!.pos));
	}
	const sortedDt = [...dts].sort((a, b) => a - b);
	const sortedSteps = [...steps].sort((a, b) => a - b);
	const durS = out.length > 1 ? (out[out.length - 1]!.tMs - out[0]!.tMs) / 1000 : 1;

	const startMs = cap.events[0]?.tMs ?? 0;
	const endMs = cap.events[cap.events.length - 1]?.tMs ?? 0;
	const gCand = sampleOnDisplayGrid(out, startMs, endMs, 180);
	const gStock = sampleOnDisplayGrid(stockOut, startMs, endMs, 180);
	const accels: number[] = [];
	for (let i = 2; i < gCand.length; i++) {
		const dtS = (gCand[i]!.tMs - gCand[i - 1]!.tMs) / 1000;
		const vx1 = (gCand[i - 1]!.pos.x - gCand[i - 2]!.pos.x) / dtS;
		const vy1 = (gCand[i - 1]!.pos.y - gCand[i - 2]!.pos.y) / dtS;
		const vx2 = (gCand[i]!.pos.x - gCand[i - 1]!.pos.x) / dtS;
		const vy2 = (gCand[i]!.pos.y - gCand[i - 1]!.pos.y) / dtS;
		accels.push(Math.hypot(vx2 - vx1, vy2 - vy1) / dtS);
	}
	const n = Math.min(gCand.length, gStock.length);
	let devSq = 0;
	for (let i = 0; i < n; i++) {
		const d = dist2(gCand[i]!.pos, gStock[i]!.pos);
		devSq += d * d;
	}
	return {
		window: cap.name,
		inputReports: cap.events.length,
		outputReports: out.length,
		outputRateHz: out.length / Math.max(1e-6, durS),
		dtMedianMs: percentile(sortedDt, 50),
		dtIqrMs: percentile(sortedDt, 75) - percentile(sortedDt, 25),
		dtP99Ms: percentile(sortedDt, 99),
		stepDistRmsPx: Math.sqrt(steps.reduce((a, b) => a + b * b, 0) / Math.max(1, steps.length)),
		stepDistP99Px: percentile(sortedSteps, 99),
		jerkRmsPxPerS2: Math.sqrt(accels.reduce((a, b) => a + b * b, 0) / Math.max(1, accels.length)),
		pathDevFromStockPx: Math.sqrt(devSq / Math.max(1, n)),
	};
}

export function measureCpuCostUs(events: RawReportEvent[], config: PipelineConfig, repeats = 5): {
	usPerReport: number;
	totalMs: number;
} {
	const t0 = performance.now();
	for (let i = 0; i < repeats; i++) runOtdPipeline(events, config);
	const elapsedMs = performance.now() - t0;
	const totalReports = events.length * repeats;
	return {
		usPerReport: (elapsedMs * 1000) / Math.max(1, totalReports),
		totalMs: elapsedMs,
	};
}
