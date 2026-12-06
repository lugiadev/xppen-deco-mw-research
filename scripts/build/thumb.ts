// origin: new — see specs/results/2026-12-08-i1-build-pipeline/README.md
// Thumb-2 encoder — the minimum instruction surface a firmware patch needs.
//
// Why hand-encode: this machine has no ARM cross-compiler (no arm-none-eabi-gcc, no Keil, no
// clang). The build strategy is binary patching, so a patch has to assemble its own bytes. Every
// form here is checked against a real instruction lifted from the stock image in thumb.test.ts;
// the listing and the artifact are the ground truth, not memory of the ARM ARM.
//
// All encoders return little-endian byte arrays. Encoders throw on a form they cannot represent
// rather than silently truncating — a wrong immediate is a bricked tablet.

import { type Bytes, alignCheck, hw, hw2, immRange, reg } from "./bits";

export * from "./bits";
export * from "./ops";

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
	// The immediate is the 25-bit two's complement of d. Masking d directly is the encoding:
	// for a negative delta the borrow shows up in imm10/imm11 as well as in the sign fields.
	const s = d < 0 ? 1 : 0;
	const i1 = (d >> 23) & 1;
	const i2 = (d >> 22) & 1;
	const j1 = (i1 ^ s ^ 1) & 1;
	const j2 = (i2 ^ s ^ 1) & 1;
	const imm10 = (d >> 12) & 0x3ff;
	const imm11 = (d >> 1) & 0x7ff;
	return hw2(0xf000 | (s << 10) | imm10, 0x9000 | (j1 << 13) | (j2 << 11) | imm11);
}

export function bl(at: number, target: number): Bytes {
	const d = branchDelta(at, target);
	if (d < -0x1000000 || d > 0xfffffe) throw new Error(`BL target out of range: 0x${target.toString(16)}`);
	const s = d < 0 ? 1 : 0;
	const i1 = (d >> 23) & 1;
	const i2 = (d >> 22) & 1;
	const j1 = (i1 ^ s ^ 1) & 1;
	const j2 = (i2 ^ s ^ 1) & 1;
	const imm10 = (d >> 12) & 0x3ff;
	const imm11 = (d >> 1) & 0x7ff;
	return hw2(0xf000 | (s << 10) | imm10, 0xd000 | (j1 << 13) | (j2 << 11) | imm11);
}

export const bx = (rm: number): Bytes => hw(0x4700 | (reg(rm, "Rm") << 3));
export const blx = (rm: number): Bytes => hw(0x4780 | (reg(rm, "Rm") << 3));

/** The 14 condition codes a 16-bit conditional branch can carry; 14 and 15 are UDF and SVC. */
export const COND = {
	eq: 0,
	ne: 1,
	cs: 2,
	cc: 3,
	mi: 4,
	pl: 5,
	vs: 6,
	vc: 7,
	hi: 8,
	ls: 9,
	ge: 10,
	lt: 11,
	gt: 12,
	le: 13,
} as const;

/**
 * `BEQ`..`BLS` in the 16-bit form: reach ±256 bytes from `at + 4`. A code cave that branches back
 * into the application needs a wide conditional; the alternative is a conditional to a local
 * trampoline that holds the B.W, and this encoder is that trampoline's two-byte half.
 */
export function bcond(at: number, target: number, cond: number): Bytes {
	if (!Number.isInteger(cond) || cond < 0 || cond > 13) {
		throw new Error(`condition code not encodable in a 16-bit branch: ${cond}`);
	}
	const d = branchDelta(at, target);
	if (d < -256 || d > 254) throw new Error(`conditional branch out of range: 0x${target.toString(16)}`);
	return hw(0xd000 | (cond << 8) | ((d >> 1) & 0xff));
}
