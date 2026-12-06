// origin: new — see specs/results/2026-12-08-i1-build-pipeline/README.md
// Loads, stores and register arithmetic — [Rn,#imm], negative imm8 forms, register ops.
//
// Each encoder picks the compact 16-bit form when the operands allow it and the 32-bit
// form otherwise. The choice is asserted against the stock image in thumb.test.ts.

import { type Bytes, alignCheck, hw, hw2, immRange, reg } from "./bits";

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
