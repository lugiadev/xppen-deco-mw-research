// origin: new — see specs/results/2026-12-08-i1-build-pipeline/README.md
// A tiny assembler context: fixed origin, literal pool, label fixups.
//
// Patches are small and self-contained, so a full assembler is overkill, but two things are
// unavoidable: an LDR literal needs a pool placed after the code, and B/BL needs a label whose
// address is not known when the branch is written. Both resolve at finish().

import { type Bytes, hw, hw2, ldrLit, b as encodeB, bl as encodeBl, reg } from "./thumb";

interface BranchFixup {
	at: number;
	label: string;
	link: boolean;
}

interface PoolFixup {
	at: number;
	rt: number;
	value: number;
}

export interface Assembled {
	origin: number;
	bytes: Bytes;
	labels: Record<string, number>;
	pool: { address: number; value: number }[];
}

export class Asm {
	readonly origin: number;
	readonly limit: number;
	private out: Bytes = [];
	private labels = new Map<string, number>();
	private branches: BranchFixup[] = [];
	private poolFixups: PoolFixup[] = [];
	private poolValues: number[] = [];

	constructor(origin: number, limit = 0x4000) {
		if (!Number.isInteger(origin) || origin % 2 !== 0) throw new Error(`origin must be even: ${origin}`);
		this.origin = origin;
		this.limit = limit;
	}

	get here(): number {
		return this.origin + this.out.length;
	}

	get size(): number {
		return this.out.length;
	}

	emit(bytes: Bytes): this {
		if (bytes.length % 2 !== 0) throw new Error(`instruction must be whole halfwords: ${bytes.length} bytes`);
		for (const b of bytes) {
			if (!Number.isInteger(b) || b < 0 || b > 0xff) throw new Error(`byte out of range: ${b}`);
			this.out.push(b);
		}
		if (this.out.length > this.limit) throw new Error(`assembled body exceeds limit ${this.limit} bytes`);
		return this;
	}

	emitInstr(fn: (at: number) => Bytes): this {
		return this.emit(fn(this.here));
	}

	label(name: string): this {
		if (this.labels.has(name)) throw new Error(`duplicate label: ${name}`);
		this.labels.set(name, this.here);
		return this;
	}

	b(label: string): this {
		this.branches.push({ at: this.here, label, link: false });
		return this.emit([0x00, 0xe0]);
	}

	bl(label: string): this {
		this.branches.push({ at: this.here, label, link: true });
		return this.emit([0x00, 0xf0, 0x00, 0xf8]);
	}

	/** LDR Rt,=value — reserves a 32-bit LDR.W literal and appends the value to the pool. */
	ldrConst(rt: number, value: number): this {
		reg(rt, "Rt");
		this.poolFixups.push({ at: this.here, rt, value: value >>> 0 });
		return this.emit(hw2(0xf8df, (rt << 12) | 0x0ff)); // imm12 patched at finish
	}

	align(n: number, fill = 0x00): this {
		while (this.out.length % n !== 0) this.out.push(fill);
		return this;
	}

	finish(): Assembled {
		// Literal pool first: its address depends on the current body length, and branch fixups
		// must see the final layout.
		for (const fix of this.poolFixups) {
			let slot = this.poolValues.indexOf(fix.value);
			if (slot < 0) {
				slot = this.poolValues.push(fix.value) - 1;
			}
			const pcAligned = (fix.at + 4) & ~3;
			const poolBase = (this.origin + this.out.length + 3) & ~3;
			const literalAddress = poolBase + slot * 4;
			const off = literalAddress - pcAligned;
			if (off < 0 || off > 4095) throw new Error(`literal pool out of reach at 0x${fix.at.toString(16)}`);
			// Always the 32-bit LDR form: the reservation was four bytes, so the short form
			// cannot be substituted after the fact without moving every later instruction.
			const bytes = hw2(0xf8df, (fix.rt << 12) | off);
			this.out[fix.at - this.origin + 0] = bytes[0];
			this.out[fix.at - this.origin + 1] = bytes[1];
			this.out[fix.at - this.origin + 2] = bytes[2];
			this.out[fix.at - this.origin + 3] = bytes[3];
		}
		const poolBase = (this.origin + this.out.length + 3) & ~3;
		while ((this.origin + this.out.length) % 4 !== 0) this.out.push(0x00);
		for (const value of this.poolValues) this.out.push(...hw(value & 0xffff), ...hw((value >>> 16) & 0xffff));

		const labelAt = (name: string): number => {
			const a = this.labels.get(name);
			if (a === undefined) throw new Error(`unknown label: ${name}`);
			return a;
		};
		for (const fix of this.branches) {
			const target = labelAt(fix.label);
			const bytes = fix.link ? encodeBl(fix.at, target) : encodeB(fix.at, target);
			for (let i = 0; i < bytes.length; i++) this.out[fix.at - this.origin + i] = bytes[i]!;
		}
		if (this.out.length > this.limit) throw new Error(`assembled body exceeds limit ${this.limit} bytes`);
		return {
			origin: this.origin,
			bytes: this.out,
			labels: Object.fromEntries(this.labels),
			pool: this.poolValues.map((value, i) => ({ address: poolBase + i * 4, value })),
		};
	}
}

/** Print bytes as `df f8 0c d0` — the shape a listing uses. */
export const bytesToHex = (bytes: Bytes): string =>
	bytes.map((b) => b.toString(16).padStart(2, "0")).join(" ");

/** Read a little-endian 32-bit word, for decoding a patch back out of an image. */
export function readWord(bytes: Uint8Array, offset: number): number {
	return (bytes[offset]! | (bytes[offset + 1]! << 8) | (bytes[offset + 2]! << 16) | (bytes[offset + 3]! << 24)) >>> 0;
}
