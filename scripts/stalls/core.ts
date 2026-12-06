// origin: new
// Stall enumeration and pre-stall feature extraction for XHW-01 EP 0x83 captures.
// Standalone: decodes the 12-byte pen payload itself so the stall instrument does not inherit
// the slot model of an earlier pass. Read-only, zero device I/O, writes nothing.
import { readPcap } from "../bench/usbpcapReader.ts";

export const COUNTS_PER_MM = 200; // INFERENCE, p3 §10: 5080 LPI from the MI_02 geometry
export const TAG_HOVER = 0xa0;
export const TAG_TIP = 0xa1;
/** A stall is an interval longer than one nominal period plus the 1 ms grid jitter allows. */
export const STALL_MS = 6.0;

export interface Rep {
	i: number;
	tUs: number;
	tMs: number;
	raw: Uint8Array;
	tag: number;
	mode: "hover" | "tip" | "oor";
	x: number;
	y: number;
	p: number;
	tiltA: number;
	tiltB: number;
	/** fitted slot ordinal, assigned after the period fit */
	slot: number;
}

export interface Window {
	name: string;
	file: string;
	reps: Rep[];
	b: number;
	slots: number;
	occupancy: Int32Array;
	/** absolute time of slot 0, ms */
	t0Ms: number;
	stalls: Stall[];
	submits: { irpId: bigint; tUs: number }[];
	completes: { irpId: bigint; tUs: number }[];
}

export interface Stall {
	w: string;
	/** index into reps of the last report before the hole */
	before: number;
	/** index into reps of the first report after the hole */
	after: number;
	onsetSlot: number;
	onsetMs: number;
	dtMs: number;
	/** nominal periods spanned, rounded */
	k: number;
	/** whole slots lost, k - 1 minus any slot that carried two reports */
	missing: number;
}

const u16 = (b: Uint8Array, o: number): number => b[o]! | (b[o + 1]! << 8);
const i8 = (v: number): number => (v > 127 ? v - 256 : v);

export function loadWindow(file: string): Window {
	const name = /win([A-D])/i.exec(file)?.[1]?.toUpperCase() ?? "?";
	const pkts = readPcap(file);
	const reps: Rep[] = [];
	const submits: { irpId: bigint; tUs: number }[] = [];
	const completes: { irpId: bigint; tUs: number }[] = [];
	for (const p of pkts) {
		if (p.endpoint !== 0x83) continue;
		if (!p.isComplete) {
			submits.push({ irpId: p.irpId, tUs: p.tUs });
			continue;
		}
		if (p.status !== 0 || p.payload.length !== 12) continue;
		completes.push({ irpId: p.irpId, tUs: p.tUs });
		const raw = p.payload;
		const tag = raw[1]!;
		reps.push({
			i: reps.length,
			tUs: p.tUs,
			tMs: p.tUs / 1000,
			raw,
			tag,
			mode: tag === 0xc0 ? "oor" : tag === TAG_TIP ? "tip" : "hover",
			x: u16(raw, 2),
			y: u16(raw, 4),
			p: u16(raw, 6) & 0x1fff,
			tiltA: i8(raw[8]!),
			tiltB: i8(raw[9]!),
			slot: 0,
		});
	}
	if (reps.length < 10) throw new Error(`${file}: ${reps.length} reports`);
	const b = fitPeriod(reps);
	const slots = assignSlots(reps, b);
	const occupancy = new Int32Array(slots);
	for (const r of reps) occupancy[r.slot]!++;
	return {
		name,
		file,
		reps,
		b,
		slots,
		occupancy,
		t0Ms: reps[0]!.tMs,
		stalls: enumerateStalls(name, reps, b),
		submits,
		completes,
	};
}

/** Iterative slot fit: b = mean(dt / round(dt / b)). Identical definition to p3 §3. */
export function fitPeriod(reps: Rep[]): number {
	const dts: number[] = [];
	for (let i = 1; i < reps.length; i++) dts.push((reps[i]!.tUs - reps[i - 1]!.tUs) / 1000);
	let b = 4.716;
	for (let it = 0; it < 6; it++) {
		let s = 0;
		let n = 0;
		for (const dt of dts) {
			const k = Math.max(1, Math.round(dt / b));
			s += dt / k;
			n++;
		}
		b = s / n;
	}
	return b;
}

/**
 * Slot ordinal per report, accumulated integral of `round(dt / b)`. Accumulating the interval (not
 * rounding absolute time) keeps the grid drift-free: an error in the fitted period cannot slowly
 * swallow or invent slots, which is what a `round((t - t0) / b)` assignment does over 2 500 slots.
 */
function assignSlots(reps: Rep[], b: number): number {
	reps[0]!.slot = 0;
	let last = 0;
	for (let i = 1; i < reps.length; i++) {
		const dt = (reps[i]!.tUs - reps[i - 1]!.tUs) / 1000;
		last += Math.max(1, Math.round(dt / b));
		reps[i]!.slot = last;
	}
	return last + 1;
}

export function enumerateStalls(w: string, reps: Rep[], b: number): Stall[] {
	const out: Stall[] = [];
	for (let i = 1; i < reps.length; i++) {
		const a = reps[i - 1]!;
		const c = reps[i]!;
		const dtMs = (c.tUs - a.tUs) / 1000;
		// Slot units, not milliseconds: on the 1 ms delivery grid plus a drifting sub-ms offset a
		// one-period interval lands anywhere in 3..6.1 ms, so a ms threshold misfires at the seam.
		const k = Math.round(dtMs / b);
		if (k < 2) continue;
		out.push({
			w,
			before: i - 1,
			after: i,
			onsetSlot: a.slot + 1,
			onsetMs: a.tMs + (c.tMs - a.tMs) / k,
			dtMs,
			k,
			missing: k - 1,
		});
	}
	return out;
}

export interface Feature {
	speed: number;
	accel: number;
	jerk: number;
	curv: number;
	distC: number;
	distE: number;
	press: number;
	pressMax: number;
	pressRate: number;
	tilt: number;
	tiltSpan: number;
	hoverFrac: number;
	n: number;
}

export interface Frame {
	/** bbox used for "centre" and "edge" distances, in counts */
	loX: number;
	hiX: number;
	loY: number;
	hiY: number;
}

export function bbox(wins: Window[]): Frame {
	let loX = Infinity, hiX = -Infinity, loY = Infinity, hiY = -Infinity;
	for (const w of wins)
		for (const r of w.reps) {
			if (r.mode === "oor") continue;
			loX = Math.min(loX, r.x);
			hiX = Math.max(hiX, r.x);
			loY = Math.min(loY, r.y);
			hiY = Math.max(hiY, r.y);
		}
	return { loX, hiX, loY, hiY };
}

/**
 * Features over the reports in [t_end - spanMs, t_end]. `endIdx` is the last report of the window.
 * Motion quantities reject any leg that crosses a hole, so a stall inside the lookback cannot
 * manufacture the very feature it is being tested against.
 */
export function featuresAt(reps: Rep[], endIdx: number, spanMs: number, frame: Frame, b = 4.716): Feature | null {
	const tEnd = reps[endIdx]!.tMs;
	const idx: number[] = [];
	for (let j = endIdx; j >= 0; j--) {
		const t = reps[j]!.tMs;
		if (t < tEnd - spanMs) break;
		idx.push(j);
	}
	if (idx.length < 5) return null;
	idx.reverse();
	const sp: number[] = [];
	const ac: number[] = [];
	const jk: number[] = [];
	const turn: number[] = [];
	const pr: number[] = [];
	let tiltSpanLo = Infinity, tiltSpanHi = -Infinity, tiltSum = 0;
	let hover = 0;
	for (let q = 1; q < idx.length; q++) {
		const a = reps[idx[q - 1]!]!;
		const c = reps[idx[q]!]!;
		const dt = (c.tMs - a.tMs) / 1000;
		if (dt <= 0 || dt > (1.5 * b) / 1000) {
			sp.push(Number.NaN);
			continue;
		}
		const d = Math.hypot(c.x - a.x, c.y - a.y) / COUNTS_PER_MM;
		sp.push(d / dt);
	}
	for (let q = 2; q < idx.length; q++) {
		const a = sp[q - 1]!, c = sp[q - 2]!;
		if (!Number.isFinite(a) || !Number.isFinite(c)) continue;
		const dt = (reps[idx[q]!]!.tMs - reps[idx[q - 2]!]!.tMs) / 2000;
		if (dt <= 0) continue;
		ac.push((a - c) / dt);
	}
	for (let q = 2; q < ac.length; q++) jk.push(Math.abs(ac[q]! - ac[q - 1]!) * 1000);
	for (let q = 2; q < idx.length; q++) {
		const a = reps[idx[q - 2]!]!, c1 = reps[idx[q - 1]!]!, c2 = reps[idx[q]!]!;
		const v1x = c1.x - a.x, v1y = c1.y - a.y;
		const v2x = c2.x - c1.x, v2y = c2.y - c1.y;
		const n1 = Math.hypot(v1x, v1y), n2 = Math.hypot(v2x, v2y);
		if (n1 < 1 || n2 < 1) continue;
		turn.push(Math.acos(Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / (n1 * n2)))));
	}
	for (let q = 1; q < idx.length; q++) {
		const dt = (reps[idx[q]!]!.tMs - reps[idx[q - 1]!]!.tMs) / 1000;
		if (dt <= 0 || dt > (1.5 * b) / 1000) continue;
		pr.push((reps[idx[q]!]!.p - reps[idx[q - 1]!]!.p) / dt);
	}
	let pressSum = 0, pressMax = 0;
	for (const j of idx) {
		const r = reps[j]!;
		pressSum += r.p;
		pressMax = Math.max(pressMax, r.p);
		if (r.mode === "hover") hover++;
		const tl = r.tiltA + r.tiltB;
		tiltSum += tl;
		tiltSpanLo = Math.min(tiltSpanLo, tl);
		tiltSpanHi = Math.max(tiltSpanHi, tl);
	}
	const last = reps[endIdx]!;
	const cx = (frame.loX + frame.hiX) / 2;
	const cy = (frame.loY + frame.hiY) / 2;
	const halfW = (frame.hiX - frame.loX) / 2, halfH = (frame.hiY - frame.loY) / 2;
	const distC = Math.hypot(last.x - cx, last.y - cy) / COUNTS_PER_MM;
	const distE =
		Math.min(last.x - frame.loX, frame.hiX - last.x, last.y - frame.loY, frame.hiY - last.y) / COUNTS_PER_MM;
	// edge distance normalised by the frame half-extent: 0 at the border, 1 at the centre line
	const distEn = Math.min(
		(last.x - frame.loX) / halfW,
		(frame.hiX - last.x) / halfW,
		(last.y - frame.loY) / halfH,
		(frame.hiY - last.y) / halfH,
	);
	const fin = (v: number[]) => v.filter(Number.isFinite);
	const s = fin(sp), a2 = fin(ac).map(Math.abs), p2 = fin(pr);
	return {
		speed: s.length ? s.reduce((x, y) => x + y, 0) / s.length : Number.NaN,
		accel: a2.length ? a2.reduce((x, y) => x + y, 0) / a2.length : Number.NaN,
		jerk: jk.length ? jk.reduce((x, y) => x + y, 0) / jk.length : 0,
		curv: turn.length ? turn.reduce((x, y) => x + y, 0) / turn.length : 0,
		distC,
		distE: distEn,
		press: pressSum / idx.length,
		pressMax,
		pressRate: p2.length ? p2.reduce((x, y) => x + y, 0) / p2.length : 0,
		tilt: tiltSum / idx.length,
		tiltSpan: tiltSpanHi - tiltSpanLo,
		hoverFrac: hover / idx.length,
		n: idx.length,
	};
}

export const FEATURE_KEYS: (keyof Feature)[] = [
	"speed",
	"accel",
	"jerk",
	"curv",
	"distC",
	"distE",
	"press",
	"pressMax",
	"pressRate",
	"tilt",
	"tiltSpan",
	"hoverFrac",
];
