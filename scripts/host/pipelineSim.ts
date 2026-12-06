// origin: new
// Event-driven OpenTabletDriver pipeline simulator (PreTransform -> AbsoluteMode -> PostTransform).
import {
	DECO_MW_SPEC,
	OWNER_AREA_SPEC,
	rawToPx,
	type OtdAreaSpec,
	type OtdFilter,
	type PipelineSample,
	type TabletSpec,
	type Vec2,
} from "./otdTypes.ts";

export interface RawReportEvent {
	tMs: number;
	posRaw: Vec2;
	pressure: number;
}

export interface PipelineConfig {
	id: string;
	label: string;
	preFilters: OtdFilter[];
	postFilters: OtdFilter[];
	spec?: TabletSpec;
	area?: OtdAreaSpec;
}

function stepFilterChain(
	filters: OtdFilter[],
	startIdx: number,
	sample: PipelineSample,
): PipelineSample | null {
	let cur: PipelineSample | null = sample;
	for (let i = startIdx; i < filters.length; i++) {
		if (!cur) return null;
		cur = filters[i]!.consume(cur.tMs, cur.pos, cur.pressure);
	}
	return cur;
}

/**
 * Simulates OTD's synchronous + 1000 Hz async pipeline in chronological event order.
 * Tablet reports enter PreTransform filters; async elements also tick at their configured Frequency.
 * Once a sample crosses Transform, it maps raw digitizer units -> screen pixels for PostTransform.
 */
export function runOtdPipeline(
	events: RawReportEvent[],
	config: PipelineConfig,
): PipelineSample[] {
	if (events.length === 0) return [];
	const spec = config.spec ?? DECO_MW_SPEC;
	const area = config.area ?? OWNER_AREA_SPEC;

	for (const f of config.preFilters) f.reset();
	for (const f of config.postFilters) f.reset();

	const asyncPre = config.preFilters.map((f, idx) => ({ f, idx })).filter((x) => x.f.isAsync);
	const asyncPost = config.postFilters.map((f, idx) => ({ f, idx })).filter((x) => x.f.isAsync);

	// Build priority schedule or 1 ms ticks interleaved with exact report timestamps.
	const freqHz =
		asyncPre[0]?.f.frequencyHz ||
		asyncPost[0]?.f.frequencyHz ||
		1000;
	const tickPeriodMs = 1000 / freqHz;
	const startMs = events[0]!.tMs;
	const endMs = events[events.length - 1]!.tMs + 10;

	const outputs: PipelineSample[] = [];
	const emitPost = (tMs: number, posPx: Vec2, pressure: number): void => {
		outputs.push({ tMs, pos: posPx, pressure });
	};
	const forwardToPost = (preOut: PipelineSample, startPostIdx = 0): void => {
		const pxSample: PipelineSample = {
			tMs: preOut.tMs,
			pos: rawToPx(preOut.pos, spec, area),
			pressure: preOut.pressure,
		};
		const postOut = stepFilterChain(config.postFilters, startPostIdx, pxSample);
		if (postOut) emitPost(postOut.tMs, postOut.pos, postOut.pressure);
	};

	let evIdx = 0;
	let nextTickMs = startMs + tickPeriodMs;

	while (evIdx < events.length || nextTickMs <= endMs) {
		const nextEvMs = evIdx < events.length ? events[evIdx]!.tMs : Number.POSITIVE_INFINITY;
		if (nextEvMs <= nextTickMs && evIdx < events.length) {
			const ev = events[evIdx++]!;
			const preOut = stepFilterChain(config.preFilters, 0, {
				tMs: ev.tMs,
				pos: ev.posRaw,
				pressure: ev.pressure,
			});
			if (preOut) forwardToPost(preOut, 0);
		} else {
			const tMs = nextTickMs;
			nextTickMs += tickPeriodMs;
			for (const entry of asyncPre) {
				const emitted = entry.f.update?.(tMs) ?? null;
				if (!emitted) continue;
				const tail = stepFilterChain(config.preFilters, entry.idx + 1, emitted);
				if (tail) forwardToPost(tail, 0);
			}
			for (const entry of asyncPost) {
				const emitted = entry.f.update?.(tMs) ?? null;
				if (!emitted) continue;
				const tail = stepFilterChain(config.postFilters, entry.idx + 1, emitted);
				if (tail) emitPost(tail.tMs, tail.pos, tail.pressure);
			}
		}
	}

	return outputs;
}

/** Sample a sorted output stream on a 180 Hz (5.5556 ms) display refresh grid via zero-order hold. */
export function sampleOnDisplayGrid(
	outputs: PipelineSample[],
	startMs: number,
	endMs: number,
	refreshHz = 180,
): PipelineSample[] {
	if (outputs.length === 0) return [];
	const stepMs = 1000 / refreshHz;
	const grid: PipelineSample[] = [];
	let outIdx = 0;
	let current = outputs[0]!;
	for (let t = startMs; t <= endMs; t += stepMs) {
		while (outIdx + 1 < outputs.length && outputs[outIdx + 1]!.tMs <= t) {
			outIdx++;
			current = outputs[outIdx]!;
		}
		grid.push({ tMs: t, pos: { ...current.pos }, pressure: current.pressure });
	}
	return grid;
}

export function composeFilterPipeline(
	id: string,
	label: string,
	filters: OtdFilter[],
): PipelineConfig {
	return {
		id,
		label,
		preFilters: filters.filter((f) => f.position === "pre"),
		postFilters: filters.filter((f) => f.position === "post"),
	};
}
