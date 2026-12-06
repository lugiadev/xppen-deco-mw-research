// origin: new — see specs/results/2026-12-08-i1-build-pipeline/README.md
// Shared encoder primitives: byte emission, register and immediate checks.
//
// Kept separate so the instruction modules can share them without importing each other.

export type Bytes = number[];

export const hw = (w: number): Bytes => [w & 0xff, (w >>> 8) & 0xff];
export const hw2 = (a: number, b: number): Bytes => [...hw(a), ...hw(b)];

export const reg = (r: number, what = "register"): number => {
	if (!Number.isInteger(r) || r < 0 || r > 15) throw new Error(`${what} out of range: ${r}`);
	return r;
};

export const immRange = (v: number, lo: number, hi: number, what: string): number => {
	if (!Number.isInteger(v) || v < lo || v > hi) throw new Error(`${what} out of range: ${v}`);
	return v;
};

export const alignCheck = (v: number, n: number, what: string): number => {
	if (v % n !== 0) throw new Error(`${what} must be ${n}-byte aligned: 0x${v.toString(16)}`);
	return v;
};
