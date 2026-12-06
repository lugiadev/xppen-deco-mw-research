// origin: new — summary statistics shared by the fit and the sweep.
// Nothing here is model-specific: the same functions run over simulated completions and over a
// real USBPcap capture, so the two are described by one instrument.

export function quantile(sorted: number[], q: number): number {
	if (!sorted.length) return Number.NaN;
	const pos = (sorted.length - 1) * q;
	const lo = Math.floor(pos);
	const hi = Math.ceil(pos);
	return lo === hi ? sorted[lo]! : sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (pos - lo);
}

export function mean(xs: number[]): number {
	if (!xs.length) return Number.NaN;
	let s = 0;
	for (const x of xs) s += x;
	return s / xs.length;
}

export function stdev(xs: number[]): number {
	if (xs.length < 2) return 0;
	const m = mean(xs);
	let s = 0;
	for (const x of xs) s += (x - m) * (x - m);
	return Math.sqrt(s / (xs.length - 1));
}

/** Inter-completion intervals in milliseconds. */
export function gapsMs(completionsUs: number[]): number[] {
	const out: number[] = [];
	for (let i = 1; i < completionsUs.length; i++) out.push((completionsUs[i]! - completionsUs[i - 1]!) / 1000);
	return out;
}

export type Histogram = Map<number, number>;

/** Gaps binned to the nearest whole millisecond. The USB frame is 1 ms, so that is the grid. */
export function msHistogram(gaps: number[], lo = 1, hi = 12): Histogram {
	const h: Histogram = new Map();
	for (let k = lo; k <= hi; k++) h.set(k, 0);
	for (const g of gaps) {
		const k = Math.round(g);
		if (k < lo || k > hi) continue;
		h.set(k, (h.get(k) ?? 0) + 1);
	}
	return h;
}

/** Total-variation distance between two 1 ms histograms, 0 = identical shape. */
export function histDistance(a: Histogram, b: Histogram): number {
	const keys = new Set([...a.keys(), ...b.keys()]);
	const na = sum(a);
	const nb = sum(b);
	if (!na || !nb) return 1;
	let d = 0;
	for (const k of keys) d += Math.abs((a.get(k) ?? 0) / na - (b.get(k) ?? 0) / nb);
	return d / 2;
}

function sum(h: Histogram): number {
	let s = 0;
	for (const v of h.values()) s += v;
	return s;
}

export function formatHistogram(h: Histogram, width = 16): string {
	const peak = Math.max(...h.values(), 1);
	const parts: string[] = [];
	for (const [k, v] of [...h.entries()].sort((x, y) => x[0] - y[0])) {
		const bar = "█".repeat(Math.round((v / peak) * width));
		parts.push(`${String(k).padStart(2)} ms ${String(v).padStart(6)} ${bar}`);
	}
	return parts.join("\n");
}
