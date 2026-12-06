// origin: new
// Load a pen-report train out of a USBPcap file and derive the timing facts the estimators need.
// Read-only: it parses existing captures and never writes to them.
import { readFileSync } from "node:fs";
import { decodePenReport, parsePcapUsbpcap } from "../bench/parseUsbpcap";
import { CAPTURES, MM_PER_COUNT, type WindowName } from "./consts";

export interface Sample {
	/** milliseconds since the first pen report in the window */
	tMs: number;
	/** wire counts, 5080 LPI space */
	x: number;
	y: number;
	pressure: number;
	/** index in the pen-report train */
	seq: number;
}

export interface Series {
	name: WindowName;
	samples: Sample[];
	/** fitted nominal period, ms */
	periodMs: number;
	/** slot index for each sample: round((t - t0) / period) */
	slots: number[];
}

/**
 * Fit one period to a whole train. `k = round(dt / b)` then `b = mean(dt / k)`, iterated twice.
 * This is the p3 §3 method, reproduced so the period used by every estimator below is the measured
 * one rather than a constant copied out of a dossier.
 */
export function fitPeriodMs(times: number[], seed = 4.72): number {
	let b = seed;
	for (let iter = 0; iter < 4; iter++) {
		let num = 0;
		let den = 0;
		for (let i = 1; i < times.length; i++) {
			const dt = times[i]! - times[i - 1]!;
			const k = Math.max(1, Math.round(dt / b));
			num += dt;
			den += k;
		}
		if (den === 0) break;
		b = num / den;
	}
	return b;
}

export function loadWindow(name: WindowName): Series {
	const events = parsePcapUsbpcap(readFileSync(CAPTURES[name]), { endpoint: 0x83 });
	const samples: Sample[] = [];
	let t0 = 0;
	for (const ev of events) {
		const d = decodePenReport(ev.raw);
		if (d.kind !== "pen") continue;
		if (!samples.length) t0 = ev.tUs;
		samples.push({
			tMs: (ev.tUs - t0) / 1000,
			x: d.x,
			y: d.y,
			pressure: d.pressure,
			seq: samples.length,
		});
	}
	const periodMs = fitPeriodMs(samples.map((s) => s.tMs));
	// Slot index makes whole-slot accounting exact. Anchored at sample 0.
	const slots = samples.map((s) => Math.round(s.tMs / periodMs));
	return { name, samples, periodMs, slots };
}

/** Speed at sample i as a centred difference that refuses to span a gap (p3 §10 convention). */
export function speedAtMmS(s: Series, i: number): number {
	const p = s.samples;
	if (i <= 0 || i >= p.length - 1) return Number.NaN;
	const a = p[i - 1]!;
	const b = p[i + 1]!;
	const dt = b.tMs - a.tMs;
	if (dt <= 0 || Math.abs(b.tMs - p[i]!.tMs) > s.periodMs * 1.6) return Number.NaN;
	if (Math.abs(p[i]!.tMs - a.tMs) > s.periodMs * 1.6) return Number.NaN;
	const dx = (b.x - a.x) * MM_PER_COUNT;
	const dy = (b.y - a.y) * MM_PER_COUNT;
	return (Math.hypot(dx, dy) / dt) * 1000;
}

/** Velocity vector over the step ending at i, in mm/s. */
export function velInto(s: Series, i: number): { vx: number; vy: number; dt: number } | null {
	const p = s.samples;
	if (i <= 0) return null;
	const a = p[i - 1]!;
	const b = p[i]!;
	const dt = b.tMs - a.tMs;
	if (dt <= 0) return null;
	return { vx: ((b.x - a.x) * MM_PER_COUNT) / dt * 1000, vy: ((b.y - a.y) * MM_PER_COUNT) / dt * 1000, dt };
}

/** Angle between the step into i and the step out of i: cos = -1 is a hard reversal. */
export function turnCosAt(s: Series, i: number): number {
	const p = s.samples;
	if (i <= 0 || i >= p.length - 1) return Number.NaN;
	const v1 = velInto(s, i);
	const v2 = velInto(s, i + 1);
	if (!v1 || !v2) return Number.NaN;
	const n1 = Math.hypot(v1.vx, v1.vy);
	const n2 = Math.hypot(v2.vx, v2.vy);
	if (n1 === 0 || n2 === 0) return Number.NaN;
	return (v1.vx * v2.vx + v1.vy * v2.vy) / (n1 * n2);
}

export interface TimingProfile {
	periodMs: number;
	/** distribution of inter-report intervals */
	jitterMs: { n: number; p50: number; p95: number; p99: number; max: number };
	/** gaps of >= 2 slots, counted as stall events */
	stallEvents: number;
	missingSlots: number;
	missingPct: number;
}

export function timingProfile(s: Series): TimingProfile {
	const p = s.samples;
	const dt: number[] = [];
	let stallEvents = 0;
	for (let i = 1; i < p.length; i++) {
		const d = p[i]!.tMs - p[i - 1]!.tMs;
		dt.push(d);
		if (d > s.periodMs * 1.6) stallEvents++;
	}
	const missingSlots = s.slots[s.slots.length - 1]! - (s.samples.length - 1);
	const sorted = [...dt].sort((a, b) => a - b);
	const q = (f: number) => rounded(sorted[Math.min(sorted.length - 1, Math.floor(f * sorted.length))] ?? 0);
	return {
		periodMs: s.periodMs,
		jitterMs: { n: sorted.length, p50: q(0.5), p95: q(0.95), p99: q(0.99), max: rounded(sorted.at(-1) ?? 0) },
		stallEvents,
		missingSlots,
		missingPct: (100 * missingSlots) / Math.max(1, s.slots[s.slots.length - 1]!),
	};
}

export const rounded = (v: number, digits = 3): number => {
	const f = 10 ** digits;
	return Math.round(v * f) / f;
};
