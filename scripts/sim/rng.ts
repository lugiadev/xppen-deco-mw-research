// origin: new — deterministic PRNG so a run is reproducible from (seed, params).
// mulberry32: 32-bit state, uniform in [0,1). No dependency, no global state.

export class Rng {
	private s: number;

	constructor(seed: number) {
		this.s = seed >>> 0 || 0x9e3779b9;
	}

	next(): number {
		this.s = (this.s + 0x6d2b79f5) >>> 0;
		let t = this.s;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	}

	/** Box-Muller, one normal per call. Zero sigma returns zero without consuming randomness. */
	normal(sigma: number): number {
		if (sigma <= 0) return 0;
		const u = Math.max(this.next(), 1e-12);
		const v = this.next();
		return sigma * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
	}

	/** A normal truncated at 0. Used for jitter that cannot be negative. */
	nonNegative(sigma: number): number {
		return Math.abs(this.normal(sigma));
	}
}
