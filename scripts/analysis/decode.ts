// origin: new
// Independent decode of XHW-01 EP 0x83 12-byte reports for the motion-degradation study.
// Field map is derived and validated in specs/results/2026-12-06-p3-motion-degradation/README.md §1.
// Read-only. Zero device I/O. Does not write artifacts.
import { readPcap } from "../bench/usbpcapReader.ts";

export const TAG_HOVER = 0xa0;
export const TAG_TIP = 0xa1;
export const TAG_OOR = 0xc0;
/** 5080 LPI = 200 counts/mm. INFERENCE: taken from the MI_02 geometry, not re-measured here. */
export const COUNTS_PER_MM = 200;
export const BASE_PERIOD_MS = 4.74;
/** A gap is an interval longer than 2.5 base periods; nothing between 8 and 12 ms was observed. */
export const GAP_MS = 12;

export interface Report {
	rec: number;
	tUs: number;
	tMs: number;
	raw: Uint8Array;
	tag: number;
	kind: "hover" | "tip" | "oor";
	x: number;
	y: number;
	p: number;
	b7: number;
	tiltA: number; // byte 8, signed
	tiltB: number; // byte 9, signed
}

export interface Derived extends Report {
	dtMs: number;
	dx: number;
	dy: number;
	dCounts: number;
	speed: number; // mm/s, central difference, NaN across a gap
	accel: number; // mm/s^2, NaN where undefined
	gap: boolean;
}

const u16 = (b: Uint8Array, o: number): number => b[o]! | (b[o + 1]! << 8);
const i8 = (v: number): number => (v > 127 ? v - 256 : v);

/** Decode one 12-byte payload. Throws on a length that is not 12: this path never sees another. */
export function decode(raw: Uint8Array, rec: number, tUs: number): Report {
	if (raw.length !== 12) throw new Error(`payload ${raw.length} B, expected 12`);
	const tag = raw[1]!;
	const kind = tag === TAG_OOR ? "oor" : tag === TAG_TIP ? "tip" : tag === TAG_HOVER ? "hover" : "hover";
	return {
		rec,
		tUs,
		tMs: tUs / 1000,
		raw,
		tag,
		kind,
		x: u16(raw, 2),
		y: u16(raw, 4),
		p: u16(raw, 6) & 0x1fff,
		b7: raw[7]!,
		tiltA: i8(raw[8]!),
		tiltB: i8(raw[9]!),
	};
}

/** EP 0x83 IN completions carrying data, in capture order. */
export function loadWindow(file: string): { name: string; reports: Report[]; allRecords: number } {
	const name = /win([A-D])/i.exec(file)?.[1]?.toUpperCase() ?? "?";
	const pkts = readPcap(file);
	const data = pkts.filter((p) => p.isComplete && p.status === 0 && p.endpoint === 0x83 && p.payload.length === 12);
	return { name, reports: data.map((p, i) => decode(p.payload, i, p.tUs)), allRecords: pkts.length };
}

export const toMm = (c: number): number => c / COUNTS_PER_MM;

/** Per-report kinematics. Speed/accel use a symmetric window that refuses to span a gap. */
export function derive(rs: Report[]): Derived[] {
	const out: Derived[] = [];
	for (let i = 0; i < rs.length; i++) {
		const r = rs[i]!;
		const prev = rs[i - 1];
		const dtMs = prev ? (r.tUs - prev.tUs) / 1000 : 0;
		const dx = prev ? r.x - prev.x : 0;
		const dy = prev ? r.y - prev.y : 0;
		out.push({ ...r, dtMs, dx, dy, dCounts: Math.hypot(dx, dy), speed: Number.NaN, accel: Number.NaN, gap: dtMs > GAP_MS });
	}
	// central difference over [i-1, i+1]; requires both legs <= GAP_MS
	const speeds: number[] = out.map(() => Number.NaN);
	for (let i = 1; i < out.length - 1; i++) {
		const a = out[i - 1]!, b = out[i + 1]!;
		const span = (b.tUs - a.tUs) / 1000;
		if (span <= 0 || span > 2 * GAP_MS) continue;
		const v = (Math.hypot(b.x - a.x, b.y - a.y) / COUNTS_PER_MM) / (span / 1000);
		speeds[i] = v;
		out[i]!.speed = v;
	}
	for (let i = 2; i < out.length - 2; i++) {
		const a = speeds[i - 1]!, b = speeds[i + 1]!;
		const dt = (out[i + 1]!.tUs - out[i - 1]!.tUs) / 1000;
		if (!Number.isFinite(a) || !Number.isFinite(b) || dt <= 0) continue;
		out[i]!.accel = (b - a) / (dt / 1000);
	}
	return out;
}

export const mean = (a: number[]): number => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : Number.NaN);
export function median(a: number[]): number {
	if (!a.length) return Number.NaN;
	const s = [...a].sort((p, q) => p - q);
	const m = s.length >> 1;
	return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}
export function quantile(a: number[], p: number): number {
	if (!a.length) return Number.NaN;
	const s = [...a].sort((x, y) => x - y);
	const pos = (p / 100) * (s.length - 1);
	const lo = Math.floor(pos), hi = Math.ceil(pos);
	return lo === hi ? s[lo]! : s[lo]! + (s[hi]! - s[lo]!) * (pos - lo);
}

/** Slot model: one nominal period with whole frames missing. b is refitted as mean(dt/k). */
export function fitSlots(dts: number[]): { b: number; ks: number[] } {
	let b = BASE_PERIOD_MS;
	let ks = dts.map((v) => Math.max(1, Math.round(v / b)));
	for (let it = 0; it < 4; it++) {
		b = mean(dts.map((v, i) => v / ks[i]!));
		ks = dts.map((v) => Math.max(1, Math.round(v / b)));
	}
	return { b, ks };
}

export function pearson(a: number[], b: number[]): number {
	if (a.length < 3) return Number.NaN;
	const ma = mean(a);
	const mb = mean(b);
	let sab = 0;
	let sa = 0;
	let sb = 0;
	for (let i = 0; i < a.length; i++) {
		sab += (a[i]! - ma) * (b[i]! - mb);
		sa += (a[i]! - ma) ** 2;
		sb += (b[i]! - mb) ** 2;
	}
	return sa > 0 && sb > 0 ? sab / Math.sqrt(sa * sb) : Number.NaN;
}

/** Spearman: Pearson over average ranks (ties get the mean rank). */
export function spearman(a: number[], b: number[]): number {
	const rank = (v: number[]) => {
		const idx = v.map((x, i) => ({ x, i })).sort((p, q) => p.x - q.x);
		const r = new Array<number>(v.length);
		let i = 0;
		while (i < idx.length) {
			let j = i;
			while (j + 1 < idx.length && idx[j + 1]!.x === idx[i]!.x) j++;
			for (let k = i; k <= j; k++) r[idx[k]!.i] = (i + j) / 2 + 1;
			i = j + 1;
		}
		return r;
	};
	return pearson(rank(a), rank(b));
}

/** Fixed-width number with an em dash for NaN, so an undefined statistic cannot print as 0. */
export const fmt = (v: number, d = 2): string => (Number.isFinite(v) ? v.toFixed(d) : "—");
