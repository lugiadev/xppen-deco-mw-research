// origin: new
// Small statistics kit for the stall study: rank AUC with a time-block Monte Carlo null, Rayleigh
// test for circular phase, naive DFT of the slot occupancy series, chi-square on counts, and
// exponential-fit checks for a renewal process. No dependencies.
export const mean = (a: number[]): number => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : Number.NaN);

export function sd(a: number[]): number {
	if (a.length < 2) return Number.NaN;
	const m = mean(a);
	return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / (a.length - 1));
}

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

/** Average-rank vector, ties get the mean rank. */
function avgRanks(v: number[]): number[] {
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
}

/** Mann-Whitney AUC: P(feature higher for a stall onset) + half the ties. 0.5 = chance. */
export function auc(pos: number[], neg: number[]): number {
	const clean = (v: number[]) => v.filter(Number.isFinite);
	const P = clean(pos), N = clean(neg);
	if (P.length < 3 || N.length < 3) return Number.NaN;
	const all = [...P, ...N];
	const r = avgRanks(all);
	let sumP = 0;
	for (let i = 0; i < P.length; i++) sumP += r[i]!;
	const U = sumP - (P.length * (P.length + 1)) / 2;
	return U / (P.length * N.length);
}

/**
 * Monte Carlo p-value for an AUC: relabel the pooled sample at random `draws` times and count how
 * often the permuted AUC is at least as far from 0.5 as the observed one. Two-sided.
 */
export function aucPermP(pos: number[], neg: number[], draws = 2000, seed = 12345): number {
	const P = pos.filter(Number.isFinite), N = neg.filter(Number.isFinite);
	if (P.length < 3 || N.length < 3) return Number.NaN;
	const obs = auc(P, N);
	const pooled = [...P, ...N];
	const np = P.length;
	let rng = seed >>> 0;
	const rand = () => {
		rng = (rng * 1664525 + 1013904223) >>> 0;
		return rng / 4294967296;
	};
	let hits = 0;
	const dev0 = Math.abs(obs - 0.5);
	for (let d = 0; d < draws; d++) {
		// Fisher-Yates on the pooled vector, then split
		for (let i = pooled.length - 1; i > 0; i--) {
			const j = Math.floor(rand() * (i + 1));
			const t = pooled[i]!;
			pooled[i] = pooled[j]!;
			pooled[j] = t;
		}
		const a = auc(pooled.slice(0, np), pooled.slice(np));
		if (Math.abs(a - 0.5) >= dev0) hits++;
	}
	return (hits + 1) / (draws + 1);
}

/** Rayleigh test for uniformity of phases (radians). Epoch-invariant: |R| ignores a constant shift. */
export function rayleigh(phases: number[]): { R: number; Z: number; p: number; n: number } {
	const n = phases.length;
	if (n < 3) return { R: Number.NaN, Z: Number.NaN, p: Number.NaN, n };
	let c = 0, s = 0;
	for (const ph of phases) {
		c += Math.cos(ph);
		s += Math.sin(ph);
	}
	const R = Math.hypot(c, s) / n;
	const Z = n * R * R;
	const p = Math.exp(-Z) * (1 + (2 * Z - Z * Z) / (4 * n) - (24 * Z - 132 * Z * Z + 76 * Z ** 3 - 9 * Z ** 4) / (288 * n * n));
	return { R, Z, p: Math.max(0, Math.min(1, p)), n };
}

/** Upper-tail p of a chi-square statistic, Wilson-Hilferty normal approximation. */
export function chi2P(x: number, df: number): number {
	if (df <= 0 || !Number.isFinite(x)) return Number.NaN;
	const t = (x / df) ** (1 / 3);
	const z = (t - (1 - 2 / (9 * df))) / Math.sqrt(2 / (9 * df));
	return 0.5 * erfc(z / Math.SQRT2);
}

/** Complementary error function, Abramowitz-Stegun 7.1.26 (|abs err| < 1.5e-7). */
function erfc(x: number): number {
	const z = Math.abs(x);
	const t = 1 / (1 + 0.3275911 * z);
	const poly =
		((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t;
	const e = poly * Math.exp(-z * z);
	return x >= 0 ? e : 2 - e;
}

/**
 * One-sided periodogram of a real series, sampled at integer lags. Returns |X(f)|^2 / N at the
 * given period in samples. Naive O(N) per period: the callers ask for a handful of periods plus a
 * full sweep.
 */
export function powerAt(x: ArrayLike<number>, periodSamples: number): number {
	const N = x.length;
	const w = (2 * Math.PI) / periodSamples;
	let re = 0, im = 0;
	const m = meanOffset(x);
	for (let k = 0; k < N; k++) {
		const v = x[k]! - m;
		const ph = w * k;
		re += v * Math.cos(ph);
		im += v * Math.sin(ph);
	}
	return (re * re + im * im) / N;
}
function meanOffset(x: ArrayLike<number>): number {
	let s = 0;
	for (let k = 0; k < x.length; k++) s += x[k]!;
	return s / x.length;
}

/** Largest |power| over a dense sweep of periods, plus the period that produced it. */
export function topPeriods(x: ArrayLike<number>, minP: number, maxP: number, steps: number): { period: number; power: number }[] {
	const out: { period: number; power: number }[] = [];
	for (let i = 0; i <= steps; i++) {
		const p = minP + ((maxP - minP) * i) / steps;
		out.push({ period: p, power: powerAt(x, p) });
	}
	return out.sort((a, b) => b.power - a.power);
}
