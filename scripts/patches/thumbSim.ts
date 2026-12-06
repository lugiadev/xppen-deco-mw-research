// origin: new — a simulator for exactly the instruction subset the patch caves use.
//
// This is not an ARM emulator and does not claim to be one. It decodes the encodings that
// scripts/build/thumb.ts emits for the caves, executes them against a flat 32 KiB model of
// 0x20000000..0x20007FFF, and stops when control leaves the cave. Every decoder branch asserts
// the exact mask it matched, so a byte the simulator cannot explain is an error, not a silent
// no-op. What it proves is the arithmetic and the stores; what it cannot prove is timing,
// interrupt masking or behaviour on silicon.

export const RAM_BASE = 0x20000000;
export const RAM_SIZE = 0x8000;

export interface RegFile {
	r: number[];
	pc: number;
	lr: number;
	sp: number;
	/** APSR condition flags. Only `CMP` writes them here; only a conditional branch reads them. */
	flags: { n: boolean; z: boolean; c: boolean; v: boolean };
}

export interface Step {
	address: number;
	text: string;
}

export interface Halt {
	/** Address of the instruction that left the cave. */
	at: number;
	/** Branch target, when the cave ended on a branch. */
	target: number | null;
	reason: "branch-out" | "return" | "limit";
}

export interface RunResult {
	halt: Halt;
	trace: Step[];
	regs: RegFile;
}

const u16 = (b: Uint8Array, o: number): number => b[o]! | (b[o + 1]! << 8);
const s16 = (v: number): number => (v & 0x8000 ? v - 0x10000 : v);
const s8 = (v: number): number => (v & 0x80 ? v - 0x100 : v);

/** The 14 condition codes a 16-bit conditional branch can carry; 14 and 15 are UDF and SVC. */
const COND_NAME = ["EQ", "NE", "CS", "CC", "MI", "PL", "VS", "VC", "HI", "LS", "GE", "LT", "GT", "LE"];

function conditionHolds(cond: number, f: RegFile["flags"]): boolean {
	switch (cond) {
		case 0:
			return f.z; // EQ
		case 1:
			return !f.z; // NE
		case 2:
			return f.c; // CS/HS
		case 3:
			return !f.c; // CC/LO
		case 4:
			return f.n; // MI
		case 5:
			return !f.n; // PL
		case 6:
			return f.v; // VS
		case 7:
			return !f.v; // VC
		case 8:
			return f.c && !f.z; // HI
		case 9:
			return !f.c || f.z; // LS
		case 10:
			return f.n === f.v; // GE
		case 11:
			return f.n !== f.v; // LT
		case 12:
			return !f.z && f.n === f.v; // GT
		default:
			return f.z || f.n !== f.v; // LE
	}
}

const fail = (address: number, hw1: number, hw2?: number): never => {
	const tail = hw2 === undefined ? "" : ` ${hw2.toString(16)}`;
	throw new Error(`sim: unmodelled instruction at 0x${address.toString(16)}: ${hw1.toString(16)}${tail}`);
};

/** Sign-extend an imm12 from a data-processing (modified immediate) instruction. */
function expandModified(hw1: number, hw2: number): number {
	const i = (hw1 >> 10) & 1;
	const imm3 = (hw2 >> 12) & 7;
	const imm8 = hw2 & 0xff;
	const imm12 = (i << 11) | (imm3 << 8) | imm8;
	if (i === 0 && (imm3 & 4) === 0) {
		switch (imm3 & 3) {
			case 0:
				return imm8;
			case 1:
				return (imm8 << 16) | imm8;
			case 2:
				return (imm8 << 24) | (imm8 << 8);
			default:
				return (imm8 * 0x01010101) >>> 0;
		}
	}
	const ror = (imm12 >> 7) & 0x1f;
	const v = 0x80 | (imm12 & 0x7f);
	return ((v >>> ror) | (v << (32 - ror))) >>> 0;
}

/** Decode a B.W / BL immediate (T4 form) into a signed byte offset. */
function branchOffset(hw1: number, hw2: number): number {
	const s = (hw1 >> 10) & 1;
	const j1 = (hw2 >> 13) & 1;
	const j2 = (hw2 >> 11) & 1;
	const imm10 = hw1 & 0x3ff;
	const imm11 = hw2 & 0x7ff;
	const i1 = (j1 ^ s ^ 1) & 1;
	const i2 = (j2 ^ s ^ 1) & 1;
	const imm = (s << 24) | (i1 << 23) | (i2 << 22) | (imm10 << 12) | (imm11 << 1);
	return imm >= 0x1000000 ? imm - 0x2000000 : imm;
}

export function newRegs(overrides: Partial<RegFile> = {}): RegFile {
	const regs: RegFile = {
		r: new Array<number>(13).fill(0),
		pc: 0,
		lr: 0,
		sp: 0x20007f00,
		flags: { n: false, z: false, c: false, v: false },
		...overrides,
	};
	return regs;
}

/** Run a cave from `origin` until control leaves `[origin, limit)`. */
export function runCave(image: Uint8Array, origin: number, limit: number, regs: RegFile, ram: Uint8Array): RunResult {
	const trace: Step[] = [];
	const byte = (addr: number): number => {
		const o = addr - RAM_BASE;
		if (o < 0 || o >= ram.length) throw new Error(`sim: RAM read outside model at 0x${addr.toString(16)}`);
		return ram[o]!;
	};
	const store8 = (addr: number, v: number): void => {
		const o = addr - RAM_BASE;
		if (o < 0 || o >= ram.length) throw new Error(`sim: RAM write outside model at 0x${addr.toString(16)}`);
		ram[o] = v & 0xff;
	};
	const get = (n: number): number => (n === 15 ? regs.pc : regs.r[n]!);
	const set = (n: number, v: number): void => {
		if (n === 15) regs.pc = v >>> 0;
		else regs.r[n] = v >>> 0;
	};
	const read16 = (addr: number): number => byte(addr) | (byte(addr + 1) << 8);
	const write16 = (addr: number, v: number): void => {
		store8(addr, v);
		store8(addr + 1, v >> 8);
	};
	const code = (addr: number): number => {
		const o = addr - 0x08000000;
		if (o < 0 || o + 1 >= image.length) throw new Error(`sim: code read outside image at 0x${addr.toString(16)}`);
		return u16(image, o);
	};
	const halt = (at: number, target: number | null, reason: Halt["reason"]): RunResult => {
		regs.pc = at;
		return { halt: { at, target, reason }, trace, regs };
	};

	let pc = origin;
	while (pc < limit) {
		const hw1 = code(pc);
		regs.pc = pc;

		// ---- 32-bit forms ----------------------------------------------------------------
		if ((hw1 & 0xf800) === 0xf000 && hw1 !== 0xf8df && (code(pc + 2) & 0xc000) === 0xc000) {
			const hw2 = code(pc + 2);
			const target = pc + 4 + branchOffset(hw1, hw2);
			trace.push({ address: pc, text: "BL" });
			regs.lr = pc + 4;
			pc = target;
			continue;
		}
		if (hw1 === 0xf8df) {
			const hw2 = code(pc + 2);
			const rt = (hw2 >> 12) & 0xf;
			const pcAligned = (pc + 4) & ~3;
			// The pool lives in flash: read it from the image, not from the RAM model.
			const value = code(pcAligned + (hw2 & 0xfff)) | (code(pcAligned + (hw2 & 0xfff) + 2) << 16);
			set(rt, value);
			trace.push({ address: pc, text: `LDR.W R${rt},=0x${(value >>> 0).toString(16)}` });
			pc += 4;
			continue;
		}
		if ((hw1 & 0xfff0) === 0xf8b0 || (hw1 & 0xfff0) === 0xf8a0) {
			const hw2 = code(pc + 2);
			const rn = hw1 & 0xf;
			const rt = (hw2 >> 12) & 0xf;
			const addr = (get(rn) + (hw2 & 0xfff)) >>> 0;
			if ((hw1 & 0xfff0) === 0xf8b0) {
				set(rt, read16(addr));
				trace.push({ address: pc, text: `LDRH.W R${rt},[R${rn}]` });
			} else {
				write16(addr, get(rt));
				trace.push({ address: pc, text: `STRH.W R${rt},[R${rn}]` });
			}
			pc += 4;
			continue;
		}
		if ((hw1 & 0xfff0) === 0xf880) {
			const hw2 = code(pc + 2);
			const rn = hw1 & 0xf;
			const rt = (hw2 >> 12) & 0xf;
			store8((get(rn) + (hw2 & 0xfff)) >>> 0, get(rt));
			trace.push({ address: pc, text: `STRB.W R${rt},[R${rn},#${hw2 & 0xfff}]` });
			pc += 4;
			continue;
		}
		if ((hw1 & 0xfff0) === 0xf100) {
			const hw2 = code(pc + 2);
			const rn = hw1 & 0xf;
			const rd = (hw2 >> 8) & 0xf;
			const imm = ((hw2 >> 12) & 7) << 8 | (hw2 & 0xff);
			set(rd, get(rn) + imm);
			trace.push({ address: pc, text: `ADD.W R${rd},R${rn},#${imm}` });
			pc += 4;
			continue;
		}
		if ((hw1 & 0xfff0) === 0xf000 && (code(pc + 2) & 0x8000) === 0) {
			const hw2 = code(pc + 2);
			const rn = hw1 & 0xf;
			const rd = (hw2 >> 8) & 0xf;
			const imm = expandModified(hw1, hw2);
			set(rd, get(rn) & imm);
			trace.push({ address: pc, text: `AND.W R${rd},R${rn},#0x${imm.toString(16)}` });
			pc += 4;
			continue;
		}
		if ((hw1 & 0xfff0) === 0xea40) {
			const hw2 = code(pc + 2);
			const rn = hw1 & 0xf;
			const rd = (hw2 >> 8) & 0xf;
			const rm = hw2 & 0xf;
			set(rd, get(rn) | get(rm));
			trace.push({ address: pc, text: `ORR.W R${rd},R${rn},R${rm}` });
			pc += 4;
			continue;
		}
		if ((hw1 & 0xf800) === 0xf000 && (code(pc + 2) & 0x8000) !== 0) {
			const hw2 = code(pc + 2);
			if ((hw2 & 0x4000) !== 0) fail(pc, hw1, hw2); // BL handled above
			const target = pc + 4 + branchOffset(hw1, hw2);
			trace.push({ address: pc, text: `B.W 0x${target.toString(16)}` });
			if (target < origin || target >= limit) return halt(pc, target, "branch-out");
			pc = target;
			continue;
		}

		// ---- 16-bit forms ----------------------------------------------------------------
		if ((hw1 & 0xf800) === 0x8800) {
			const imm5 = (hw1 >> 6) & 0x1f;
			const rn = (hw1 >> 3) & 7;
			const rt = hw1 & 7;
			set(rt, read16((get(rn) + imm5 * 2) >>> 0));
			trace.push({ address: pc, text: `LDRH R${rt},[R${rn},#${imm5 * 2}]` });
			pc += 2;
			continue;
		}
		if ((hw1 & 0xf800) === 0x8000) {
			const imm5 = (hw1 >> 6) & 0x1f;
			const rn = (hw1 >> 3) & 7;
			const rt = hw1 & 7;
			write16((get(rn) + imm5 * 2) >>> 0, get(rt));
			trace.push({ address: pc, text: `STRH R${rt},[R${rn},#${imm5 * 2}]` });
			pc += 2;
			continue;
		}
		if ((hw1 & 0xf800) === 0x7000) {
			const imm5 = (hw1 >> 6) & 0x1f;
			const rn = (hw1 >> 3) & 7;
			const rt = hw1 & 7;
			store8((get(rn) + imm5) >>> 0, get(rt));
			trace.push({ address: pc, text: `STRB R${rt},[R${rn},#${imm5}]` });
			pc += 2;
			continue;
		}
		if ((hw1 & 0xf800) === 0x7800) {
			const imm5 = (hw1 >> 6) & 0x1f;
			const rn = (hw1 >> 3) & 7;
			const rt = hw1 & 7;
			set(rt, byte((get(rn) + imm5) >>> 0));
			trace.push({ address: pc, text: `LDRB R${rt},[R${rn},#${imm5}]` });
			pc += 2;
			continue;
		}
		if ((hw1 & 0xf800) === 0x3000) {
			const rd = (hw1 >> 8) & 7;
			set(rd, get(rd) + (hw1 & 0xff));
			trace.push({ address: pc, text: `ADDS R${rd},#${hw1 & 0xff}` });
			pc += 2;
			continue;
		}
		if ((hw1 & 0xf800) === 0x0000) {
			const rd = hw1 & 7;
			const rm = (hw1 >> 3) & 7;
			const imm = (hw1 >> 6) & 0x1f;
			set(rd, get(rm) << imm);
			trace.push({ address: pc, text: `LSLS R${rd},R${rm},#${imm}` });
			pc += 2;
			continue;
		}
		if ((hw1 & 0xf800) === 0x0800) {
			const rd = hw1 & 7;
			const rm = (hw1 >> 3) & 7;
			let imm = (hw1 >> 6) & 0x1f;
			if (imm === 0) imm = 32;
			set(rd, get(rm) >>> imm);
			trace.push({ address: pc, text: `LSRS R${rd},R${rm},#${imm}` });
			pc += 2;
			continue;
		}
		if ((hw1 & 0xfe00) === 0x1a00) {
			const rm = (hw1 >> 6) & 7;
			const rn = (hw1 >> 3) & 7;
			const rd = hw1 & 7;
			set(rd, get(rn) - get(rm));
			trace.push({ address: pc, text: `SUBS R${rd},R${rn},R${rm}` });
			pc += 2;
			continue;
		}
		if ((hw1 & 0xff00) === 0x4400) {
			const rm = (hw1 >> 3) & 0xf;
			const rdn = hw1 & 7;
			set(rdn, get(rdn) + get(rm));
			trace.push({ address: pc, text: `ADD R${rdn},R${rm}` });
			pc += 2;
			continue;
		}
		if (hw1 === 0x4770) {
			trace.push({ address: pc, text: "BX LR" });
			return halt(pc, regs.lr, "return");
		}
		if ((hw1 & 0xf800) === 0x2800) {
			const rn = (hw1 >> 8) & 7;
			const imm = hw1 & 0xff;
			const a = get(rn);
			const diff = (a - imm) >>> 0;
			regs.flags = { n: (diff & 0x80000000) !== 0, z: diff === 0, c: a >= imm, v: false };
			trace.push({ address: pc, text: `CMP R${rn},#${imm}` });
			pc += 2;
			continue;
		}
		if ((hw1 & 0xf800) === 0xe000) {
			const imm = hw1 & 0x7ff;
			const d = (imm & 0x400 ? imm - 0x800 : imm) * 2;
			const target = (pc + 4 + d) >>> 0;
			trace.push({ address: pc, text: `B 0x${target.toString(16)}` });
			if (target < origin || target >= limit) return halt(pc, target, "branch-out");
			pc = target;
			continue;
		}
		if ((hw1 & 0xf000) === 0xd000 && ((hw1 >> 8) & 0xf) < 0xe) {
			const cond = (hw1 >> 8) & 0xf;
			const target = (pc + 4 + s8(hw1 & 0xff) * 2) >>> 0;
			const taken = conditionHolds(cond, regs.flags);
			trace.push({ address: pc, text: `B${COND_NAME[cond]} 0x${target.toString(16)}${taken ? "" : " (not taken)"}` });
			if (!taken) {
				pc += 2;
				continue;
			}
			if (target < origin || target >= limit) return halt(pc, target, "branch-out");
			pc = target;
			continue;
		}
		fail(pc, hw1);
	}
	return halt(pc, null, "limit");
}

export { s16, branchOffset };
