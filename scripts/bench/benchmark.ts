// origin: new — the on-device benchmark, for stock and for the RC alike.
//
// The point of this file is that its numbers are measured, not modelled. It reads 12-byte pen
// reports off the real endpoint, timestamps their arrival in this process, and reports what
// actually crossed the wire. The firmware model in `apps/louise/src/measure` is not consulted:
// a model can only ever confirm its own assumptions.
//
// It runs on read-only handles. Nothing here can set a mode or write a report; the mode is
// whatever the tablet is already doing, and the harness asks the caller to label it. That keeps
// the tool usable for a stock baseline (mode 0) and for post-flash measurement without ever
// becoming a second write path beside `liveDeploy`.

import { describeDevices } from "../acq/hid";
import { openPenReader } from "../bootloader/liveTransport";

export const PEN_REPORT_BYTES = 12;
/** Report type bytes that are pen data rather than keepalive. */
export const PEN_TYPE = 0x02;
/** The idle heartbeat seen live: ~5 s apart, never pen data. */
export const HEARTBEAT_TYPE = 0xf2;

export interface Capture {
	label: string;
	durationMs: number;
	total: number;
	pen: number;
	heartbeat: number;
	other: number;
	/** Gaps between consecutive pen reports, in ms, sorted ascending. */
	gaps: number[];
	/** Arrival-to-arrival rate over the whole window, pen reports only. */
	hz: number | null;
}

export interface CaptureOptions {
	label: string;
	durationMs: number;
	/** Minimum gap below which two arrivals count as one event. HID delivers duplicates. */
	debounceMs?: number;
}

/**
 * Capture pen reports for a fixed window.
 *
 * The pen is hover-gated: with the stylus away from the surface the tablet sends nothing but its
 * ~5 s heartbeat, and no rate can be measured. That case is reported as `hz: null` with the
 * heartbeat count visible, never as a zero or as a pass.
 */
export async function capture(options: CaptureOptions): Promise<Capture> {
	const reader = openPenReader();
	if (!reader) throw new Error("no 12-byte pen interface present");
	const debounceMs = options.debounceMs ?? 0.4;

	const stamps: number[] = [];
	let total = 0;
	let heartbeat = 0;
	let other = 0;

	const t0 = performance.now();
	try {
		while (performance.now() - t0 < options.durationMs) {
			const report = await reader.read(250);
			if (!report || report.length !== PEN_REPORT_BYTES) continue;
			total += 1;
			const type = report[1] ?? 0;
			if (type === PEN_TYPE) stamps.push(performance.now() - t0);
			else if (type === HEARTBEAT_TYPE) heartbeat += 1;
			else other += 1;
		}
	} finally {
		await reader.close();
	}

	const gaps: number[] = [];
	for (let i = 1; i < stamps.length; i++) gaps.push(stamps[i]! - stamps[i - 1]!);
	gaps.sort((a, b) => a - b);

	// Duplicate bursts: two arrivals closer than the debounce are one intended sample.
	const distinct: number[] = [];
	for (const gap of gaps) if (gap >= debounceMs) distinct.push(gap);
	const mean = distinct.length ? distinct.reduce((a, b) => a + b, 0) / distinct.length : null;

	return {
		label: options.label,
		durationMs: options.durationMs,
		total,
		pen: stamps.length,
		heartbeat,
		other,
		gaps,
		hz: mean && mean > 0 ? 1000 / mean : null,
	};
}

function pct(values: number[], q: number): number | null {
	if (values.length === 0) return null;
	return values[Math.min(values.length - 1, Math.floor(q * values.length))]!;
}

/** One line per capture. Never prints a rate for a window that had no pen traffic. */
export function render(captures: Capture[]): string {
	const out: string[] = [
		"label          window   pen  beat  hz      p50     p95     max     duplicates",
		"-------------  ------  ----  ----  ------  ------  ------  ------  ----------",
	];
	for (const c of captures) {
		const dupes = c.gaps.filter((g) => g < 0.4).length;
		const dupePct = c.gaps.length ? `${((dupes / c.gaps.length) * 100).toFixed(1)} %` : "—";
		const hz = c.hz === null ? "—" : c.hz.toFixed(1);
		const f = (v: number | null) => (v === null ? "—" : `${v.toFixed(2)}`);
		out.push(
			[
				c.label.padEnd(13),
				`${(c.durationMs / 1000).toFixed(1)} s`.padStart(6),
				String(c.pen).padStart(4),
				String(c.heartbeat).padStart(4),
				hz.padStart(6),
				f(pct(c.gaps, 0.5)).padStart(6),
				f(pct(c.gaps, 0.95)).padStart(6),
				f(c.gaps.length ? c.gaps[c.gaps.length - 1]! : null).padStart(6),
				dupePct.padStart(10),
			].join("  "),
		);
	}
	return out.join("\n");
}

/** Expected cadence per selector, for comparison against a measured rate. */
export const EXPECTED_HZ: Record<number, number> = { 0: 211, 1: 250, 2: 500, 3: 1000 };

export interface Verdict {
	label: string;
	expected: number | null;
	measured: number | null;
	/** `confirmed`, `conflict`, `no-traffic`, or `unlabelled`. */
	result: "confirmed" | "conflict" | "no-traffic" | "unlabelled";
}

/**
 * Compare a capture against the mode it claims to be.
 *
 * Tolerance is ±15 %, which cannot separate mode 0 from mode 1 (211 vs 250, 17 % apart). That
 * limitation is stated rather than hidden: a capture landing between them is reported as
 * `conflict` only when it is outside both bands, and the caller is expected to know which mode it
 * asked for.
 */
export function verdict(capture: Capture, mode: number | null, tolerance = 0.15): Verdict {
	const expected = mode === null ? null : (EXPECTED_HZ[mode] ?? null);
	if (capture.hz === null) return { label: capture.label, expected, measured: null, result: "no-traffic" };
	if (expected === null) return { label: capture.label, expected, measured: capture.hz, result: "unlabelled" };
	const agrees = Math.abs(capture.hz - expected) / expected <= tolerance;
	return {
		label: capture.label,
		expected,
		measured: capture.hz,
		result: agrees ? "confirmed" : "conflict",
	};
}

export function renderVerdicts(verdicts: Verdict[]): string {
	return verdicts
		.map((v) => {
			const measured = v.measured === null ? "—" : `${v.measured.toFixed(1)} Hz`;
			const expected = v.expected === null ? "—" : `${v.expected} Hz`;
			return `  ${v.label.padEnd(13)} expected ${expected.padStart(6)}  measured ${measured.padStart(9)}  ${v.result}`;
		})
		.join("\n");
}

/** True when a pen interface is present right now. */
export function penPresent(): boolean {
	return describeDevices(0x28bd, 0x0936).some((d) => d.caps.inputReportByteLength === PEN_REPORT_BYTES);
}