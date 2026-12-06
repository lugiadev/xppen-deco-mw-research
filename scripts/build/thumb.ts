// Thumb-2 encoder — the minimum instruction surface a firmware patch needs.
//
// Why hand-encode: this machine has no ARM cross-compiler (no arm-none-eabi-gcc, no Keil, no
// clang). The build strategy is binary patching, so a patch has to assemble its own bytes. Every
// form here is checked against a real instruction lifted from the stock image in thumb.test.ts;
// the listing and the artifact are the ground truth, not memory of the ARM ARM.
//
// All encoders return little-endian byte arrays. Encoders throw on a form they cannot represent
// rather than silently truncating — a wrong immediate is a bricked tablet.

export type Bytes = number[];

export const hw = (w: number): Bytes => [w & 0xff, (w >>> 8) & 0xff];
export const hw2 = (a: number, b: number): Bytes => [...hw(a), ...hw(b)];

const reg = (r: number, what = "register"): number => {
	if (!Number.isInteger(r) || r < 0 || r > 15) throw new Error(`${what} out of range: ${r}`);
	return r;
};
const immRange = (v: number, lo: number, hi: number, what: string): number => {
	if (!Number.isInteger(v) || v < lo || v > hi) throw new Error(`${what} out of range: ${v}`);
	return v;
};
const alignCheck = (v: number, n: number, what: string): number => {
	if (v % n !== 0) throw new Error(`${what} must be ${n}-byte aligned: 0x${v.toString(16)}`);
	return v;
};

// ---------------------------------------------------------------------------------------------
// Modified immediate (ThumbExpandImm, ARMv7-M A5.3.2). Enumerating the 4096 encodings once is
// cheaper to trust than re-deriving the rotation rule at every call site, and it picks the
// lowest encoding when a value has more than one — which is what real assemblers do.
// ---------------------------------------------------------------------------------------------

const ror32 = (v: number, r: number): number => {
	const n = r & 31;
	if (n === 0) return v >>> 0;
	return ((v >>> n) | (v << (32 - n))) >>> 0;
};

export function thumbExpandImm(imm12: number): number {
	if (imm12 < 0 || imm12 > 0xfff) throw new Error(`imm12 out of range: ${imm12}`);
	const i = (imm12 >> 11) & 1;
	const imm3 = (imm12 >> 8) & 7;
	const imm8 = imm12 & 0xff;
	if (i === 0 && (imm3 & 4) === 0) {
		switch (imm3 & 3) {
			case 0:
				return imm8 >>> 0;
			case 1:
				return (((imm8 << 16) | imm8) >>> 0) >>> 0;
			case 2:
				return (((imm8 << 24) | (imm8 << 8)) >>> 0) >>> 0;
			default:
				return (imm8 * 0x01010101) >>> 0;
		}
	}
	return ror32(0x80 | (imm12 & 0x7f), (imm12 >> 7) & 0x1f);
}

const MODIFIED = (() => {
	const m = new Map<number, number>();
	for (let imm12 = 0; imm12 <= 0xfff; imm12++) {
		const v = thumbExpandImm(imm12);
		if (!m.has(v)) m.set(v, imm12);
	}
	return m;
})();

export function encodeModifiedImm(value: number): number {
	const v = value >>> 0;
	const enc = MODIFIED.get(v);
	if (enc === undefined) throw new Error(`0x${v.toString(16)} is not a modified immediate`);
	return enc;
}

export const isModifiedImm = (value: number): boolean => MODIFIED.has(value >>> 0);

// Data-processing (modified immediate) opcodes for the 0xF0xx family.
const DP_OP = { and: 0x0, bic: 0x1, orr: 0x2, orn: 0x3, eor: 0x4, add: 0x8, sub: 0xb } as const;

function dpImm(op: number, s: boolean, rn: number, rd: number, value: number): Bytes {
	const imm12 = encodeModifiedImm(value);
	const i = (imm12 >> 11) & 1;
	const imm3 = (imm12 >> 8) & 7;
	const imm8 = imm12 & 0xff;
	const first = 0xf000 | (i << 10) | (op << 5) | (s ? 0x10 : 0) | reg(rn, "Rn");
	const second = (imm3 << 12) | (reg(rd, "Rd") << 8) | imm8;
	return hw2(first, second);
}

export const andImm = (rd: number, rn: number, value: number, s = false): Bytes =>
	dpImm(DP_OP.and, s, rn, rd, value);
export const orrImm = (rd: number, rn: number, value: number, s = false): Bytes =>
	dpImm(DP_OP.orr, s, rn, rd, value);
export const bicImm = (rd: number, rn: number, value: number, s = false): Bytes =>
	dpImm(DP_OP.bic, s, rn, rd, value);
export const eorImm = (rd: number, rn: number, value: number, s = false): Bytes =>
	dpImm(DP_OP.eor, s, rn, rd, value);

/** MOV.W Rd,#imm — assembler semantics: modified immediate, else MOVW, else MOVW+MOVT. */
export function movW(rd: number, value: number, s = false): Bytes {
	const v = value >>> 0;
	if (isModifiedImm(v)) return dpImm(DP_OP.orr, s, 15, rd, v);
	if (v <= 0xffff) return movw(rd, v);
	return [...movw(rd, v & 0xffff), ...movt(rd, (v >>> 16) & 0xffff)];
}

/** MOVS Rd,#imm — 16-bit form when it fits, MOV.W otherwise. */
export const movsImm = (rd: number, value: number): Bytes =>
	reg(rd, "Rd") < 8 && value >= 0 && value <= 0xff ? hw(0x2000 | (rd << 8) | value) : movW(rd, value, true);

export function movw(rd: number, value: number): Bytes {
	const v = immRange(value, 0, 0xffff, "MOVW imm16");
	const i = (v >> 11) & 1;
	const imm4 = (v >> 12) & 0xf;
	const imm3 = (v >> 8) & 7;
	const imm8 = v & 0xff;
	return hw2(0xf240 | (i << 10) | imm4, (imm3 << 12) | (reg(rd, "Rd") << 8) | imm8);
}

export function movt(rd: number, value: number): Bytes {
	const v = immRange(value, 0, 0xffff, "MOVT imm16");
	const i = (v >> 11) & 1;
	const imm4 = (v >> 12) & 0xf;
	const imm3 = (v >> 8) & 7;
	const imm8 = v & 0xff;
	return hw2(0xf2c0 | (i << 10) | imm4, (imm3 << 12) | (reg(rd, "Rd") << 8) | imm8);
}

// ---------------------------------------------------------------------------------------------
// Branches
// ---------------------------------------------------------------------------------------------

const branchDelta = (at: number, target: number): number => {
	const delta = target - (at + 4);
	alignCheck(delta, 2, "branch delta");
	return delta;
};

export function b(at: number, target: number): Bytes {
	const d = branchDelta(at, target);
	if (d >= -2048 && d <= 2046) return hw(0xe000 | ((d >> 1) & 0x7ff));
	return bW(at, target);
}

export function bW(at: number, target: number): Bytes {
	const d = branchDelta(at, target);
	if (d < -0x1000000 || d > 0xfffffe) throw new Error(`B.W target out of range: 0x${target.toString(16)}`);
	const abs = d < 0 ? -d : d;
	const s = d < 0 ? 1 : 0;
	const i1 = (abs >> 23) & 1;
	const i2 = (abs >> 22) & 1;
	const j1 = (i1 ^ s ^ 1) & 1;
	const j2 = (i2 ^ s ^ 1) & 1;
	const imm10 = (abs >> 12) & 0x3ff;
	const imm11 = (abs >> 1) & 0x7ff;
	return hw2(0xf000 | (s << 10) | imm10, 0x9000 | (j1 << 13) | (j2 << 11) | imm11);
}

export function bl(at: number, target: number): Bytes {
	const d = branchDelta(at, target);
	if (d < -0x1000000 || d > 0xfffffe) throw new Error(`BL target out of range: 0x${target.toString(16)}`);
	const abs = d < 0 ? -d : d;
	const s = d < 0 ? 1 : 0;
	const i1 = (abs >> 23) & 1;
	const i2 = (abs >> 22) & 1;
	const j1 = (i1 ^ s ^ 1) & 1;
	const j2 = (i2 ^ s ^ 1) & 1;
	const imm10 = (abs >> 12) & 0x3ff;
	const imm11 = (abs >> 1) & 0x7ff;
	return hw2(0xf000 | (s << 10) | imm10, 0xd000 | (j1 << 13) | (j2 << 11) | imm11);
}

export const bx = (rm: number): Bytes => hw(0x4700 | (reg(rm, "Rm") << 3));
export const blx = (rm: number): Bytes => hw(0x4780 | (reg(rm, "Rm") << 3));

// ---------------------------------------------------------------------------------------------
// Loads and stores
// ---------------------------------------------------------------------------------------------

const scaledOffset = (imm: number, scale: number, what: string): number => {
	alignCheck(imm, scale, `${what} offset`);
	return imm / scale;
};

function wordImm(rt: number, rn: number, imm: number, load: boolean): Bytes {
	rt = reg(rt, "Rt");
	rn = reg(rn, "Rn");
	if (imm >= 0) {
		if (imm % 4 === 0 && imm <= 124 && rt < 8 && rn < 8) {
			return hw((load ? 0x6800 : 0x6000) | (scaledOffset(imm, 4, "word") << 6) | (rn << 3) | rt);
		}
		immRange(imm, 0, 4095, "word imm12");
		return hw2((load ? 0xf8d0 : 0xf8c0) | rn, (rt << 12) | imm);
	}
	immRange(imm, -255, -1, "word negative imm8");
	return hw2((load ? 0xf850 : 0xf840) | rn, (rt << 12) | 0x0c00 | (-imm & 0xff));
}

export const ldrImm = (rt: number, rn: number, imm = 0): Bytes => wordImm(rt, rn, imm, true);
export const strImm = (rt: number, rn: number, imm = 0): Bytes => wordImm(rt, rn, imm, false);

function byteImm(rt: number, rn: number, imm: number, load: boolean): Bytes {
	rt = reg(rt, "Rt");
	rn = reg(rn, "Rn");
	if (imm >= 0) {
		if (imm <= 31 && rt < 8 && rn < 8) return hw((load ? 0x7800 : 0x7000) | (imm << 6) | (rn << 3) | rt);
		immRange(imm, 0, 4095, "byte imm12");
		return hw2((load ? 0xf890 : 0xf880) | rn, (rt << 12) | imm);
	}
	immRange(imm, -255, -1, "byte negative imm8");
	return hw2((load ? 0xf810 : 0xf800) | rn, (rt << 12) | 0x0c00 | (-imm & 0xff));
}

export const ldrbImm = (rt: number, rn: number, imm = 0): Bytes => byteImm(rt, rn, imm, true);
export const strbImm = (rt: number, rn: number, imm = 0): Bytes => byteImm(rt, rn, imm, false);

function halfImm(rt: number, rn: number, imm: number, load: boolean): Bytes {
	rt = reg(rt, "Rt");
	rn = reg(rn, "Rn");
	if (imm >= 0) {
		if (imm % 2 === 0 && imm <= 62 && rt < 8 && rn < 8) {
			return hw((load ? 0x8800 : 0x8000) | (scaledOffset(imm, 2, "halfword") << 6) | (rn << 3) | rt);
		}
		immRange(imm, 0, 4095, "halfword imm12");
		return hw2((load ? 0xf8b0 : 0xf8a0) | rn, (rt << 12) | imm);
	}
	immRange(imm, -255, -1, "halfword negative imm8");
	return hw2((load ? 0xf830 : 0xf820) | rn, (rt << 12) | 0x0c00 | (-imm & 0xff));
}

export const ldrhImm = (rt: number, rn: number, imm = 0): Bytes => halfImm(rt, rn, imm, true);
export const strhImm = (rt: number, rn: number, imm = 0): Bytes => halfImm(rt, rn, imm, false);

/** LDR Rt,[PC,#imm] for a literal pool slot. `at` is the instruction's own address. */
export function ldrLit(rt: number, at: number, literal: number): Bytes {
	rt = reg(rt, "Rt");
	alignCheck(literal, 4, "literal address");
	const pc = (at + 4) & ~3;
	const off = literal - pc;
	if (off >= 0 && off % 4 === 0 && off <= 124 && rt < 8) return hw(0x4800 | (rt << 8) | (off >> 2));
	immRange(off, 0, 4095, "literal forward offset");
	return hw2(0xf8df, (rt << 12) | off);
}

/** LDR.W Rt,[Rn,Rm,LSL#shift]. Scaled register offset, shift 0..3. */
export function ldrReg(rt: number, rn: number, rm: number, shift = 0): Bytes {
	immRange(shift, 0, 3, "LDR shift");
	return hw2(0xf850 | reg(rn, "Rn"), (reg(rt, "Rt") << 12) | (shift << 4) | reg(rm, "Rm"));
}

/** STR.W Rt,[Rn,Rm,LSL#shift]. */
export function strReg(rt: number, rn: number, rm: number, shift = 0): Bytes {
	immRange(shift, 0, 3, "STR shift");
	return hw2(0xf840 | reg(rn, "Rn"), (reg(rt, "Rt") << 12) | (shift << 4) | reg(rm, "Rm"));
}

// ---------------------------------------------------------------------------------------------
// Arithmetic, compare, shifts, register data processing
// ---------------------------------------------------------------------------------------------

export function addsImm(rd: number, rn: number, imm: number): Bytes {
	rd = reg(rd, "Rd");
	rn = reg(rn, "Rn");
	if (imm >= 0 && imm <= 7 && rd < 8 && rn < 8) return hw(0x1c00 | (imm << 6) | (rn << 3) | rd);
	if (imm >= 0 && imm <= 0xff && rd < 8 && rn === rd) return hw(0x3000 | (rd << 8) | imm);
	immRange(imm, 0, 4095, "ADD imm12");
	return hw2(0xf100 | rn, ((imm >> 8) << 12) | (rd << 8) | (imm & 0xff));
}

export function subsImm(rd: number, rn: number, imm: number): Bytes {
	rd = reg(rd, "Rd");
	rn = reg(rn, "Rn");
	if (imm >= 0 && imm <= 7 && rd < 8 && rn < 8) return hw(0x1e00 | (imm << 6) | (rn << 3) | rd);
	if (imm >= 0 && imm <= 0xff && rd < 8 && rn === rd) return hw(0x3800 | (rd << 8) | imm);
	immRange(imm, 0, 4095, "SUB imm12");
	return hw2(0xf1a0 | rn, ((imm >> 8) << 12) | (rd << 8) | (imm & 0xff));
}

/** ADD.W / SUB.W with a 12-bit immediate, always the 32-bit form. */
export const addW = (rd: number, rn: number, imm: number): Bytes => {
	immRange(imm, 0, 4095, "ADD.W imm12");
	return hw2(0xf100 | reg(rn, "Rn"), ((imm >> 8) << 12) | (reg(rd, "Rd") << 8) | (imm & 0xff));
};
export const subW = (rd: number, rn: number, imm: number): Bytes => {
	immRange(imm, 0, 4095, "SUB.W imm12");
	return hw2(0xf1a0 | reg(rn, "Rn"), ((imm >> 8) << 12) | (reg(rd, "Rd") << 8) | (imm & 0xff));
};

export const addsReg = (rd: number, rn: number, rm: number): Bytes =>
	hw(0x1800 | (reg(rm, "Rm") << 6) | (reg(rn, "Rn") << 3) | reg(rd, "Rd"));
export const subsReg = (rd: number, rn: number, rm: number): Bytes =>
	hw(0x1a00 | (reg(rm, "Rm") << 6) | (reg(rn, "Rn") << 3) | reg(rd, "Rd"));

/** ADD Rdn,Rm — the high-register 16-bit form; destination and first operand are the same. */
export const addReg = (rdn: number, rm: number): Bytes =>
	hw(0x4400 | (reg(rm, "Rm") << 3) | reg(rdn, "Rdn"));

export const cmpImm = (rn: number, imm: number): Bytes => {
	immRange(imm, 0, 0xff, "CMP imm8");
	return hw(0x2800 | (reg(rn, "Rn") << 8) | imm);
};
export const cmpReg = (rn: number, rm: number): Bytes =>
	hw(0x4280 | (reg(rm, "Rm") << 3) | reg(rn, "Rn"));

export const lslsImm = (rd: number, rm: number, imm: number): Bytes => {
	immRange(imm, 0, 31, "LSL imm5");
	return hw(0x0000 | (imm << 6) | (reg(rm, "Rm") << 3) | reg(rd, "Rd"));
};
export const lsrsImm = (rd: number, rm: number, imm: number): Bytes => {
	immRange(imm, 1, 32, "LSR imm5");
	return hw(0x0800 | ((imm & 31) << 6) | (reg(rm, "Rm") << 3) | reg(rd, "Rd"));
};

/** ORR.W Rd,Rn,Rm — register form; `s` sets flags. */
export const orrReg = (rd: number, rn: number, rm: number, s = false): Bytes =>
	hw2(0xea40 | (s ? 0x10 : 0) | reg(rn, "Rn"), (reg(rd, "Rd") << 8) | reg(rm, "Rm"));

export const nop = (): Bytes => hw(0xbf00);
