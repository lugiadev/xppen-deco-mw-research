#!/usr/bin/env bun
// origin: new — the RC's offline benchmark. Read-only over artifacts/captures/.
//
//   bun run scripts/patches/rc/bench.ts [--json]
//
// Six questions, per mode, per captured window:
//   1. how often a report leaves the device;
//   2. what fraction of them are the panel's own bytes (REAL) versus manufactured (SYNTHETIC) or
//      contact-cleared (STALE);
//   3. how far the displayed position is from the truth **at a sample instant** — a real
//      measurement exists there, so the truth is real. Measured by withholding one report and
//      asking what the host would have been showing at the instant it would have landed;
//   4. how far the displayed position is from the truth **at a display instant** — no real
//      measurement exists between reports, so the truth is an analytic trajectory sampled on the
//      window's own arrival times. Every number in §4 is MODEL;
//   5. lag: arrival minus the instant the value claims to describe;
//   6. how many reports were stale enough to have the contact bit cleared.
//
// Instruments: `scripts/patches/rc/fwModel.ts` (the algorithm in the binary, transcribed) over
// `artifacts/captures/p1-20261206T020502Z-usbpcap-win{A,B,C,D}.pcap`. No device, no firmware,
// nothing written outside stdout.

import { readPenPayloads } from "../../emit/capture";
import { mulberry32 } from "../../resample/synthetic";
import { MM_PER_COUNT } from "../../resample/consts";
import {
	type Arrival,
	type Emit,
	X_MAX,
	Y_MAX,
	replayWithout,
	runFw,
	tickOf,
	writeU16,
	xOf,
	yOf,
} from "./fwModel";

const WINDOWS = ["A", "B", "C", "D"] as const;
type WindowName = (typeof WINDOWS)[number];
const PATH = (w: WindowName): string => `artifacts/captures/p1-20261206T020502Z-usbpcap-win${w}.pcap`;

/** Selector values 0..7. Bit 2 is the hold flag, not a fifth cadence. */
export const MODES: { value: number; cadence: string; extrap: boolean }[] = [
	{ value: 0, cadence: "native", extrap: false },
	{ value: 1, cadence: "250 Hz", extrap: true },
	{ value: 2, cadence: "500 Hz", extrap: true },
	{ value: 3, cadence: "1000 Hz", extrap: true },
	{ value: 4, cadence: "native", extrap: false },
	{ value: 5, cadence: "250 Hz", extrap: false },
	{ value: 6, cadence: "500 Hz", extrap: false },
	{ value: 7, cadence: "1000 Hz", extrap: false },
];

const modeLabel = (v: number): string => `m${v} ${MODES.find((m) => m.value === v)!.cadence}${MODES.find((m) => m.value === v)!.extrap ? "" : " hold"}`;

export function loadWindow(w: WindowName): Arrival[] {
	const payloads = readPenPayloads(PATH(w));
	const t0 = payloads[0]?.tUs ?? 0;
	return payloads.map((p) => ({ tMs: (p.tUs - t0) / 1000, raw: p.b }));
}

const mean = (v: number[]): number => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0);
const pct = (sorted: number[], f: number): number =>
	sorted.length ? sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(f * sorted.length) - 1))]! : 0;
const q = (v: number[], f: number): number => pct([...v].sort((a, b) => a - b), f);
export const f = (v: number, d = 3): string => (Number.isFinite(v) ? v.toFixed(d) : "—");

// ── closed-form trajectories, in millimetres ──────────────────────────────────────────────────

const smoothstep = (u: number): number => u * u * (3 - 2 * u);
const HEADING = (18 * Math.PI) / 180;

interface Traj {
	id: string;
	pos: (tMs: number) => { x: number; y: number };
}
/**
 * A straight line that bounces between two ends 140 mm apart, so a 12 s window at 1100 mm/s
 * stays on the panel instead of running off it and being clamped (which would measure the clamp).
 * The legs also give the distance bound something to act on at every turn.
 */
const line = (v: number, legMm = 140): Traj => ({
	id: `line${v}`,
	pos: (t) => {
		const d = (v / 1000) * t;
		const k = Math.floor(d / legMm);
		const u = d - k * legMm;
		const s = k % 2 === 0 ? u : legMm - u;
		return { x: 30 + s * Math.cos(HEADING), y: 30 + s * Math.sin(HEADING) };
	},
});
const reversal = (v: number, span = 40): Traj => {
	const half = (span / v) * 1000;
	return {
		id: `reversal${v}`,
		pos: (t) => {
			const c = Math.floor(t / half);
			const u = (t % half) / half;
			return { x: 25 + span * (c % 2 === 0 ? smoothstep(u) : 1 - smoothstep(u)), y: 60 };
		},
	};
};
export const TRAJECTORIES: Traj[] = [line(60), line(200), line(400), line(750), line(1100), reversal(400)];

/** A trajectory sampled on a window's own arrival instants: ±0.5 count of sensor noise, SYNTHETIC. */
function synthArrivals(times: number[], traj: Traj, seed: number): Arrival[] {
	const rnd = mulberry32(seed);
	const out: Arrival[] = [];
	for (const t of times) {
		const p = traj.pos(t);
		const b = new Uint8Array(12);
		b[0] = 0x02;
		b[1] = 0xa1;
		writeU16(b, 2, Math.max(0, Math.min(X_MAX, Math.round(p.x / MM_PER_COUNT + rnd() - 0.5))));
		writeU16(b, 4, Math.max(0, Math.min(Y_MAX, Math.round(p.y / MM_PER_COUNT + rnd() - 0.5))));
		writeU16(b, 6, 8192 + 1200);
		out.push({ tMs: t, raw: b });
	}
	return out;
}

// ── measurements ─────────────────────────────────────────────────────────────────────────────

interface Shape {
	emitted: number;
	ratePerSec: number;
	real: number;
	synth: number;
	stale: number;
	extrap: number;
	lagMean: number;
	lagP95: number;
}

export function shape(emits: Emit[]): Shape {
	const span = emits.length > 1 ? emits.at(-1)!.arrive - emits[0]!.arrive : 0;
	const lags = emits.map((e) => e.arrive - e.claim);
	let real = 0;
	let synth = 0;
	let stale = 0;
	let extrap = 0;
	for (const e of emits) {
		if (e.kind === "REAL") real++;
		else if (e.kind === "SYNTHETIC") synth++;
		else stale++;
		if (e.branch === "extrap") extrap++;
	}
	return {
		emitted: emits.length,
		ratePerSec: span > 0 ? ((emits.length - 1) / span) * 1000 : 0,
		real,
		synth,
		stale,
		extrap,
		lagMean: mean(lags),
		lagP95: q(lags, 0.95),
	};
}

/**
 * §3 — error at the sample instants, against real truth. One withheld report at a time: the host's
 * display at the instant that report would have landed, versus the report itself.
 */
export function sampleInstantError(arrivals: Arrival[], mode: number): { mean: number; p95: number; n: number } {
	const base = runFw(arrivals, mode);
	const lastAt: (Emit | undefined)[] = [];
	let last: Emit | undefined;
	const end = tickOf(arrivals.at(-1)!.tMs);
	for (let t = 0; t <= end; t++) {
		for (const e of base.emits) if (e.tick === t) last = e;
		lastAt[t] = last;
	}
	const errs: number[] = [];
	for (let i = 1; i < arrivals.length; i++) {
		const ti = tickOf(arrivals[i]!.tMs);
		const replayed = replayWithout(base, arrivals, mode, ti, ti + 2, i);
		const shown = replayed.find((e) => e.tick === ti) ?? lastAt[ti - 1];
		if (!shown) continue;
		const dx = (xOf(shown.bytes) - xOf(arrivals[i]!.raw)) * MM_PER_COUNT;
		const dy = (yOf(shown.bytes) - yOf(arrivals[i]!.raw)) * MM_PER_COUNT;
		errs.push(Math.hypot(dx, dy));
	}
	return { mean: mean(errs), p95: q(errs, 0.95), n: errs.length };
}

/**
 * §4 — error at every display instant on an analytic trajectory. MODEL: the truth is a closed-form
 * position, the input is that trajectory sampled on the window's real arrival times.
 */
export function displayInstantError(arrivals: Arrival[], mode: number, traj: Traj, seed: number): number {
	const times = arrivals.map((a) => a.tMs);
	const synth = synthArrivals(times, traj, seed);
	const emits = runFw(synth, mode).emits;
	if (!emits.length) return Number.NaN;
	const end = Math.floor(synth.at(-1)!.tMs);
	const errs: number[] = [];
	let k = 0;
	let shown: Emit | undefined;
	for (let w = emits[0]!.arrive; w <= end; w++) {
		while (k < emits.length && emits[k]!.arrive <= w) shown = emits[k++];
		if (!shown) continue;
		const truth = traj.pos(w);
		errs.push(Math.hypot(xOf(shown.bytes) * MM_PER_COUNT - truth.x, yOf(shown.bytes) * MM_PER_COUNT - truth.y));
	}
	return mean(errs);
}

/**
 * The mode-0 identity claim, checked rather than asserted: the emitted stream must be the panel's
 * own reports, in the panel's own order, one per report, with byte 1 bit 0 never cleared.
 */
export function modeZeroIsStock(arrivals: Arrival[], emits: Emit[]): { ok: boolean; detail: string } {
	if (emits.length !== arrivals.length) return { ok: false, detail: `${emits.length} emitted for ${arrivals.length} arrivals` };
	for (let i = 0; i < arrivals.length; i++) {
		const a = arrivals[i]!.raw;
		const b = emits[i]!.bytes;
		for (let j = 0; j < 12; j++) {
			if (a[j] !== b[j]) return { ok: false, detail: `report ${i} byte ${j}: ${a[j]} -> ${b[j]}` };
		}
		if (emits[i]!.kind !== "REAL" || emits[i]!.branch !== "held") return { ok: false, detail: `report ${i} classed ${emits[i]!.kind}` };
	}
	return { ok: true, detail: `${emits.length} reports, all 12 bytes identical, none manufactured` };
}

// ── report ──────────────────────────────────────────────────────────────────────────────────

function main(): void {
	const wantJson = process.argv.includes("--json");
	const data = WINDOWS.map((w) => ({ w, arrivals: loadWindow(w) }));
	const out: string[] = [];
	const say = (s = ""): void => void out.push(s);

	say("## §1 Stream shape — what leaves the device, per mode, per window");
	say();
	say("| mode | window | emitted | emitted/s | REAL | SYNTHETIC | STALE | extrapolated | lag mean ms | lag p95 ms |");
	say("| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |");
	const shapes: Record<string, Shape> = {};
	for (const m of MODES) {
		for (const { w, arrivals } of data) {
			const s = shape(runFw(arrivals, m.value).emits);
			shapes[`${m.value}/${w}`] = s;
			const p = (v: number): string => `${((100 * v) / Math.max(1, s.emitted)).toFixed(1)} %`;
			say(
				`| ${modeLabel(m.value)} | ${w} | ${s.emitted} | ${f(s.ratePerSec, 1)} | ${p(s.real)} | ${p(s.synth)} | ${p(s.stale)} | ${p(s.extrap)} | ${f(s.lagMean, 2)} | ${f(s.lagP95, 2)} |`,
			);
		}
	}

	say();
	say("## §2 Error at the sample instants — real truth, leave-one-report-out");
	say();
	say("Mean / p95 millimetres. The withheld report is the truth; the value is whatever the host was");
	say("displaying at the instant it would have landed. No model enters this table.");
	say();
	const si: Record<string, { mean: number; p95: number; n: number }> = {};
	say("| mode | A | B | C | D | pooled mean |");
	say("| --- | ---: | ---: | ---: | ---: | ---: |");
	for (const m of MODES) {
		const cells: string[] = [];
		let pooled = 0;
		for (const { w, arrivals } of data) {
			const r = sampleInstantError(arrivals, m.value);
			si[`${m.value}/${w}`] = r;
			cells.push(`${f(r.mean)} / ${f(r.p95)}`);
			pooled += r.mean;
		}
		say(`| ${modeLabel(m.value)} | ${cells.join(" | ")} | ${f(pooled / data.length)} |`);
	}

	say();
	say("## §3 Error at every display instant — MODEL, analytic truth on real timing");
	say();
	say("Mean delivered-cursor error in millimetres over 6 trajectories (lines at 60, 200, 400, 750 and");
	say("1100 mm/s, and a 400 mm/s reversal), each sampled on the window's own arrival times with");
	say("±0.5 count of sensor noise. **SYNTHETIC truth**: this table cannot be produced from a capture,");
	say("because a capture only knows where the pen was when it reported.");
	say();
	const di: Record<string, number> = {};
	say("| mode | A | B | C | D | pooled mean |");
	say("| --- | ---: | ---: | ---: | ---: | ---: |");
	for (const m of MODES) {
		const cells: string[] = [];
		let pooled = 0;
		for (const { w, arrivals } of data) {
			const vals = TRAJECTORIES.map((t, k) => displayInstantError(arrivals, m.value, t, 1000 + k * 7));
			const v = mean(vals);
			di[`${m.value}/${w}`] = v;
			cells.push(f(v));
			pooled += v;
		}
		say(`| ${modeLabel(m.value)} | ${cells.join(" | ")} | ${f(pooled / data.length)} |`);
	}

	say();
	say("## §4 Mode 0 is stock — checked, not asserted");
	say();
	say("| window | result |");
	say("| --- | --- |");
	let allOk = true;
	for (const { w, arrivals } of data) {
		const r = modeZeroIsStock(arrivals, runFw(arrivals, 0).emits);
		allOk &&= r.ok;
		say(`| ${w} | ${r.ok ? "**identical**" : "**FAILED**"} — ${r.detail} |`);
	}
	say();
	say(`Mode 0 also equals mode 4 on every window: both take the stock branch. ${
		WINDOWS.every((w) => JSON.stringify(runFw(data.find((d) => d.w === w)!.arrivals, 0).emits.map((e) => e.bytes.join(","))) === JSON.stringify(runFw(data.find((d) => d.w === w)!.arrivals, 4).emits.map((e) => e.bytes.join(","))))
			? "Confirmed."
			: "**MISMATCH**"
	}`);
	say();
	say(`Overall: ${allOk ? "**mode 0 reproduces the stock stream byte for byte on all four windows**" : "**MODE 0 DIFFERS FROM STOCK**"}.`);

	const text = out.join("\n");
	if (wantJson) {
		process.stdout.write(`${JSON.stringify({ shapes, sampleInstant: si, displayInstant: di, mode0Stock: allOk }, null, 2)}\n`);
	} else {
		process.stdout.write(`${text}\n`);
	}
}

if (import.meta.main) main();
