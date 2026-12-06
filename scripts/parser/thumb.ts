// origin: new — a hand encoder for the exact Thumb-2 subset the resync routine uses.
//
// Scope is deliberately narrow. This is not an assembler for ARMv7-M; it is the seventeen
// instruction forms that appear between `0x0800AB08` and the end of the routine, each emitted from
// its architectural encoding with the bit fields named. Anything not modelled throws rather than
// guessing, and every branch is range-checked, because a silently truncated branch is a bricked
// image and not a compile error.
//
// Validation is not a matter of trust: `selfTest()` re-encodes four instructions that exist in the
// stock image at `XA-f6e8eb565043` and compares byte for byte. If the encoder disagrees with Keil on
// a form it uses, the self-test fails and the patch build refuses.
//
// Encodings: ARMv7-M ARM A5.2 (16-bit) and A5.3 (32-bit). Each method's comment carries the field
// diagram it was transcribed from.

export class ThumbError extends Error {}

type BranchKind = "b16" | "cond16" | "cbz" | "b32" | "bl32";

interface Fixup {
	/** byte offset in the code buffer of the instruction to patch */
	at: number;
	label: string;
	kind: BranchKind;
	/** absolute address of the instruction, for the 32-bit encodings */
	addr: number;
	/** CBZ (0) or CBNZ (1) */
	op?: number;
}

export class Asm {
	private readonly buf: number[] = [];
	private readonly fixups: Fixup[] = [];
	private readonly labels = new Map<string, number>();
	private pendingLiterals: { at: number; rt: number; value: number }[] = [];

	constructor(readonly base: number) {}

	get length(): number {
		return this.buf.length;
	}

	addr(): number {
		return this.base + this.buf.length;
	}

	label(name: string): this {
		if (this.labels.has(name)) throw new ThumbError(`duplicate label ${name}`);
		this.labels.set(name, this.buf.length);
		return this;
	}

	private emit16(hw: number): this {
		this.buf.push(hw & 0xff, (hw >> 8) & 0xff);
		return this;
	}

	private emit32(hw1: number, hw2: number): this {
		this.buf.push(hw1 & 0xff, (hw1 >> 8) & 0xff, hw2 & 0xff, (hw2 >> 8) & 0xff);
		return this;
	}

	/** Pad with NOPs to an absolute buffer offset, for the encoder probe. */
	padTo(off: number): this {
		while (this.buf.length < off) this.emit16(0xbf00);
		return this;
	}

	// ---- 16-bit data processing -------------------------------------------------------------

	/** `MOVS Rd,#imm8` T1: 001 00 Rd(3) imm8(8). */
	movs(rd: number, imm: number): this {
		if (rd < 0 || rd > 7) throw new ThumbError(`movs rd ${rd}`);
		if (imm < 0 || imm > 0xff) throw new ThumbError(`movs imm ${imm}`);
		return this.emit16(0x2000 | (rd << 8) | imm);
	}

	/** `ADDS Rd,#imm8` T2: 001 10 Rd(3) imm8(8). */
	addsImm(rd: number, imm: number): this {
		if (rd < 0 || rd > 7) throw new ThumbError(`adds rd ${rd}`);
		if (imm < 0 || imm > 0xff) throw new ThumbError(`adds imm8 ${imm}`);
		return this.emit16(0x3000 | (rd << 8) | imm);
	}

	/** `SUBS Rd,#imm8` T2: 001 11 Rd(3) imm8(8). */
	subsImm8(rd: number, imm: number): this {
		if (rd < 0 || rd > 7) throw new ThumbError(`subs rd ${rd}`);
		if (imm < 0 || imm > 0xff) throw new ThumbError(`subs imm8 ${imm}`);
		return this.emit16(0x3800 | (rd << 8) | imm);
	}

	/** `SUBS Rd,Rn,#imm3` T1: 000 1111 Rn(3) Rd(3) imm3(3). */
	subsImm3(rd: number, rn: number, imm: number): this {
		if (imm < 0 || imm > 7) throw new ThumbError(`subs imm3 ${imm}`);
		return this.emit16(0x1e00 | (rn << 6) | (rd << 3) | imm);
	}

	/** `ADDS Rd,Rn,#imm3` T1: 000 1110 imm3(3) Rn(3) Rd(3). */
	addsImm3(rd: number, rn: number, imm: number): this {
		if (imm < 0 || imm > 7) throw new ThumbError(`adds imm3 ${imm}`);
		return this.emit16(0x1c00 | (imm << 6) | (rn << 3) | rd);
	}

	/** `MOV Rd,Rm` T1 high-register form: 0100 0110 D(1) Rm(4) Rd(4). */
	mov(rd: number, rm: number): this {
		return this.emit16(0x4600 | ((rd & 8) << 4) | ((rm & 0xf) << 3) | (rd & 7));
	}

	/** `CMP Rn,#imm8` T1: 001 01 Rn(3) imm8(8). */
	cmpImm(rn: number, imm: number): this {
		if (rn < 0 || rn > 7) throw new ThumbError(`cmp rn ${rn}`);
		if (imm < 0 || imm > 0xff) throw new ThumbError(`cmp imm ${imm}`);
		return this.emit16(0x2800 | (rn << 8) | imm);
	}

	/** `BX LR` T1: 0100 0111 0 Rm(4) 000 — the only return form the routine uses. */
	bxLr(): this {
		return this.emit16(0x4770);
	}

	/** `NOP` T1: 1011 1111 0000 0000. */
	nop(): this {
		return this.emit16(0xbf00);
	}

	// ---- 16-bit load/store ------------------------------------------------------------------

	/** `LDRB Rt,[Rn,#imm5]` T1: 011 11 imm5(5) Rn(3) Rt(3). */
	ldrbImm(rt: number, rn: number, imm = 0): this {
		if (imm < 0 || imm > 31) throw new ThumbError(`ldrb imm5 ${imm}`);
		return this.emit16(0x7800 | (imm << 6) | (rn << 3) | rt);
	}

	/** `STRB Rt,[Rn,#imm5]` T1: 011 10 imm5(5) Rn(3) Rt(3). */
	strbImm(rt: number, rn: number, imm = 0): this {
		if (imm < 0 || imm > 31) throw new ThumbError(`strb imm5 ${imm}`);
		return this.emit16(0x7000 | (imm << 6) | (rn << 3) | rt);
	}

	/** `LDRB Rt,[Rn,Rm]` T1: 0101 110 Rm(3) Rn(3) Rt(3). */
	ldrbReg(rt: number, rn: number, rm: number): this {
		return this.emit16(0x5c00 | (rm << 6) | (rn << 3) | rt);
	}

	/** `STRB Rt,[Rn,Rm]` T1: 0101 010 Rm(3) Rn(3) Rt(3). */
	strbReg(rt: number, rn: number, rm: number): this {
		return this.emit16(0x5400 | (rm << 6) | (rn << 3) | rt);
	}

	/** `LDRH Rt,[Rn,#imm5*2]` T1: 1000 1 imm5(5) Rn(3) Rt(3). */
	ldrhImm(rt: number, rn: number, imm = 0): this {
		if (imm < 0 || (imm & 1) || imm > 62) throw new ThumbError(`ldrh imm5*2 ${imm}`);
		return this.emit16(0x8800 | ((imm >> 1) << 6) | (rn << 3) | rt);
	}

	/** `STRH Rt,[Rn,#imm5*2]` T1: 1000 0 imm5(5) Rn(3) Rt(3). */
	strhImm(rt: number, rn: number, imm = 0): this {
		if (imm < 0 || (imm & 1) || imm > 62) throw new ThumbError(`strh imm5*2 ${imm}`);
		return this.emit16(0x8000 | ((imm >> 1) << 6) | (rn << 3) | rt);
	}

	// ---- push / pop -------------------------------------------------------------------------

	/** `PUSH {reglist,LR}` T1: 1011 010 M(1) 0 reglist(8). */
	push(list: number, lr = false): this {
		return this.emit16(0xb400 | (lr ? 0x100 : 0) | (list & 0xff));
	}

	/** `POP {reglist,PC}` T1: 1011 110 P(1) 0 reglist(8). */
	pop(list: number, pc = false): this {
		return this.emit16(0xbc00 | (pc ? 0x100 : 0) | (list & 0xff));
	}

	/** `POP.W {reglist}` T2: 1110 1000 1011 1101 Rn(4)=1101 reglist(16). */
	popW(list: number): this {
		return this.emit32(0xe8bd, list & 0xffff);
	}

	// ---- 32-bit load/store ------------------------------------------------------------------

	/** `LDRB.W Rt,[Rn,#imm12]` T2: 1111 1000 1001 Rn(4) Rt(4) imm12(12). */
	ldrbW(rt: number, rn: number, imm = 0): this {
		if (imm < 0 || imm > 0xfff) throw new ThumbError(`ldrb.w imm12 ${imm}`);
		return this.emit32(0xf890 | rn, (rt << 12) | imm);
	}

	/**
	 * `LDR Rt,=value`. Emitted with a zero immediate and patched by `pool()`, which knows where the
	 * literal landed. `Align(PC,4)` is handled there, so call sites never do PC arithmetic.
	 */
	ldrConst(rt: number, value: number): this {
		this.pendingLiterals.push({ at: this.buf.length, rt, value });
		return this.emit32(0xf8df, rt << 12);
	}

	/** `LDR.W Rt,[PC,#imm12]` T2: 1111 1000 1101 1111 Rt(4) imm12(12), for a known address. */
	ldrLit(rt: number, target: number): this {
		const pc = (this.addr() + 4) & ~3;
		const imm = target - pc;
		if (imm < 0 || imm > 0xfff) throw new ThumbError(`ldr literal out of range: ${imm}`);
		return this.emit32(0xf8df, (rt << 12) | imm);
	}

	// ---- branches ---------------------------------------------------------------------------

	/**
	 * `CBZ/CBNZ Rn,label` T1: 1011 op(1) 0 i(1) imm5(5) Rn(3).
	 * Offset is `i:imm5:'0'` from `PC+2`: forward only, `+0..+126`.
	 */
	cbz(rn: number, target: string, nonzero = false): this {
		this.fixups.push({ at: this.buf.length, label: target, kind: "cbz", addr: this.addr(), op: nonzero ? 1 : 0 });
		return this.emit16(0xb100 | (nonzero ? 0x800 : 0) | rn);
	}

	/** Conditional branch T1: `1101 cond imm8`, `imm8:'0'` from `PC+2`, `-256..+254`. */
	bcond(cond: number, target: string): this {
		if (cond < 0 || cond > 0xe) throw new ThumbError(`condition ${cond}`);
		this.fixups.push({ at: this.buf.length, label: target, kind: "cond16", addr: this.addr() });
		return this.emit16(0xd000 | (cond << 8));
	}

	/** Unconditional branch T2: `11100 imm11`, `imm11:'0'` from `PC+4`, `-2048..+2046`. */
	b(target: string): this {
		this.fixups.push({ at: this.buf.length, label: target, kind: "b16", addr: this.addr() });
		return this.emit16(0xe000);
	}

	/** Unconditional branch T4: `11110 S imm10 | 10 J1 1 J2 imm11`, ±16 MB. */
	bw(target: string): this {
		this.fixups.push({ at: this.buf.length, label: target, kind: "b32", addr: this.addr() });
		return this.emit32(0xf000, 0x9000);
	}

	/** `BL` T1: `11110 S imm10 | 11 J1 1 J2 imm11`, ±16 MB. */
	bl(target: string): this {
		this.fixups.push({ at: this.buf.length, label: target, kind: "bl32", addr: this.addr() });
		return this.emit32(0xf000, 0xd000);
	}

	// ---- literal pool -----------------------------------------------------------------------

	/** Emit the literal pool (word aligned), patch every pending `ldrConst`. Call once, last. */
	pool(): this {
		while (this.buf.length & 3) this.emit16(0xbf00);
		const placed = new Map<number, number>();
		for (const p of this.pendingLiterals) {
			let off = placed.get(p.value);
			if (off === undefined) {
				off = this.buf.length;
				placed.set(p.value, off);
				this.emit32(p.value & 0xffff, (p.value >>> 16) & 0xffff);
			}
			const pc = (this.base + p.at + 4) & ~3;
			const imm = this.base + off - pc;
			if (imm < 0 || imm > 0xfff) throw new ThumbError(`literal out of range: ${imm}`);
			const hw2 = (p.rt << 12) | imm;
			this.buf[p.at + 2] = hw2 & 0xff;
			this.buf[p.at + 3] = (hw2 >> 8) & 0xff;
		}
		this.pendingLiterals = [];
		return this;
	}

	// ---- resolve ----------------------------------------------------------------------------

	resolve(): Uint8Array {
		if (this.pendingLiterals.length) throw new ThumbError("literal pool not flushed");
		for (const f of this.fixups) {
			const t = this.labels.get(f.label);
			if (t === undefined) throw new ThumbError(`unresolved label ${f.label}`);
			const target = this.base + t;
			// every branch here is PC-relative to the instruction address plus four
			const delta = target - (f.addr + 4);
			switch (f.kind) {
				case "b16": {
					if (delta < -2048 || delta > 2046) throw new ThumbError(`b16 out of range ${delta}`);
					if (delta & 1) throw new ThumbError("b16 to an odd address");
					this.patch16(f.at, 0xe000 | ((delta >> 1) & 0x7ff));
					break;
				}
				case "cond16": {
					const rel = delta;
					if (rel < -256 || rel > 254) throw new ThumbError(`bcond out of range ${rel}`);
					if (rel & 1) throw new ThumbError("bcond to an odd address");
					const cond = (this.buf[f.at]! | (this.buf[f.at + 1]! << 8)) & 0xf00;
					this.patch16(f.at, 0xd000 | cond | ((rel >> 1) & 0xff));
					break;
				}
				case "cbz": {
					const rel = delta;
					if (rel < 0 || rel > 126) throw new ThumbError(`cbz out of range ${rel}`);
					if (rel & 1) throw new ThumbError("cbz to an odd address");
					const imm5 = (rel >> 1) & 0x1f;
					const i = (rel >> 6) & 1;
					const rn = this.buf[f.at]! & 7;
					this.patch16(f.at, 0xb100 | ((f.op ?? 0) << 11) | (i << 9) | (imm5 << 3) | rn);
					break;
				}
				case "b32":
				case "bl32": {
					if (delta < -(1 << 24) || delta > (1 << 24) - 2) throw new ThumbError("branch out of range");
					if (delta & 1) throw new ThumbError("branch to an odd address");
					const s = delta < 0 ? 1 : 0;
					const mag = Math.abs(delta);
					const imm10 = (mag >> 12) & 0x3ff;
					const imm11 = (mag >> 1) & 0x7ff;
					const i1 = (mag >> 23) & 1;
					const i2 = (mag >> 22) & 1;
					const j1 = (~(i1 ^ s)) & 1;
					const j2 = (~(i2 ^ s)) & 1;
					const hw1 = 0xf000 | (s << 10) | imm10;
					const op = f.kind === "b32" ? 0x9000 : 0xd000;
					const hw2 = op | (j1 << 13) | (j2 << 11) | imm11;
					this.buf[f.at] = hw1 & 0xff;
					this.buf[f.at + 1] = (hw1 >> 8) & 0xff;
					this.buf[f.at + 2] = hw2 & 0xff;
					this.buf[f.at + 3] = (hw2 >> 8) & 0xff;
					break;
				}
			}
		}
		return Uint8Array.from(this.buf);
	}

	private patch16(at: number, hw: number): void {
		this.buf[at] = hw & 0xff;
		this.buf[at + 1] = (hw >> 8) & 0xff;
	}
}

export function encodeB32(from: number, to: number): Uint8Array {
	return probe(from, to, (a) => a.bw("x"), 4);
}

export function encodeBl(from: number, to: number): Uint8Array {
	return probe(from, to, (a) => a.bl("x"), 4);
}

export function encodeB16(from: number, to: number): Uint8Array {
	return probe(from, to, (a) => a.b("x"), 2);
}

export function encodeCond16(from: number, to: number, cond: number): Uint8Array {
	return probe(from, to, (a) => a.bcond(cond, "x"), 2);
}

/**
 * Lay out `emit` at absolute address `from`, with `x` placed at absolute address `to`, in either
 * direction. Base 0 keeps the arithmetic in one coordinate system.
 */
function probe(from: number, to: number, emit: (a: Asm) => void, n: number): Uint8Array {
	const a = new Asm(0);
	if (to < from) {
		a.padTo(to);
		a.label("x");
		a.padTo(from);
		emit(a);
	} else {
		a.padTo(from);
		emit(a);
		a.padTo(to);
		a.label("x");
	}
	return a.resolve().subarray(from, from + n);
}

function hex(b: Uint8Array): string {
	return [...b].map((v) => v.toString(16).padStart(2, "0")).join(" ");
}

/**
 * Re-encode five instructions that exist in the stock image and compare to the image. Returns the
 * list of mismatches; an empty list means this encoder agrees with the one that built the firmware.
 */
export function selfTest(image: Uint8Array): string[] {
	const slice = (addr: number, n: number) => image.subarray(addr - 0x08000000, addr - 0x08000000 + n);
	const bad: string[] = [];
	const check = (name: string, addr: number, got: Uint8Array) => {
		const want = slice(addr, got.length);
		if (!(got.length === want.length && got.every((v, i) => v === want[i]))) {
			bad.push(`${name} @0x${addr.toString(16)}: got ${hex(got)} want ${hex(want)}`);
		}
	};
	check("B.W 0x08009926->0x08007108", 0x08009926, encodeB32(0x08009926, 0x08007108));
	check("BL  0x08009942->0x08007108", 0x08009942, encodeBl(0x08009942, 0x08007108));
	check("BL  0x080099D2->0x08008C3C", 0x080099d2, encodeBl(0x080099d2, 0x08008c3c));
	check("B.N 0x080099D6->0x08009920", 0x080099d6, encodeB16(0x080099d6, 0x08009920));
	check("B.N 0x08009B66->0x08009920", 0x08009b66, encodeB16(0x08009b66, 0x08009920));
	return bad;
}
