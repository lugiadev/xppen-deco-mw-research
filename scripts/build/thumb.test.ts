// origin: new — see specs/results/2026-12-08-i1-build-pipeline/README.md
// Ground truth: every vector below is a real instruction at the stated address in the stock
// image (artifacts/blobs/deco-mw/ic902-main-f6e8eb565043.bin). The test encodes the instruction
// from its operands and asserts the bytes equal the image's bytes at that address. If an
// encoder is wrong, the image disagrees — not an opinion about the ARM ARM.

import { describe, expect, test } from "bun:test";
import { Asm, bytesToHex, readWord } from "./asm";
import * as T from "./thumb";
import {
	b,
	bW,
	bcond,
	COND,
	bicImm,
	bl,
	blx,
	bx,
	cmpImm,
	cmpReg,
	ldrbImm,
	ldrImm,
	ldrLit,
	ldrReg,
	ldrhImm,
	lslsImm,
	lsrsImm,
	movW,
	movsImm,
	movw,
	orrImm,
	orrReg,
	strbImm,
	strhImm,
	strImm,
	subW,
	subsImm,
	subsReg,
	thumbExpandImm,
} from "./thumb";

const STOCK = new URL("../../artifacts/blobs/deco-mw/ic902-main-f6e8eb565043.bin", import.meta.url);
const image = new Uint8Array(await Bun.file(STOCK).arrayBuffer());
const at = (address: number, length: number): number[] =>
	Array.from(image.slice(address - 0x08000000, address - 0x08000000 + length));

const VECTORS: { addr: number; bytes: number[]; what: string }[] = [
	{ addr: 0x08003970, bytes: ldrLit(13, 0x08003970, 0x08003980), what: "LDR.W SP,=0x200046C0" },
	{ addr: 0x08003974, bytes: bl(0x08003974, 0x08003de8), what: "BL sub_8003DE8" },
	{ addr: 0x08003978, bytes: ldrLit(0, 0x08003978, 0x0800397c), what: "LDR R0,=literal (zero offset)" },
	{ addr: 0x0800397a, bytes: bx(0), what: "BX R0" },
	{ addr: 0x08003986, bytes: blx(0), what: "BLX R0" },
	{ addr: 0x08003988, bytes: ldrLit(0, 0x08003988, 0x080039a4), what: "LDR R0,=literal (offset 6 words)" },
	{ addr: 0x0800398c, bytes: b(0x0800398c, 0x0800398c), what: "B ." },
	{ addr: 0x080039b6, bytes: ldrImm(1, 0, 0x18), what: "LDR R1,[R0,#0x18]" },
	{ addr: 0x080039b8, bytes: ldrbImm(1, 1, -2), what: "LDRB.W R1,[R1,#-2]" },
	{ addr: 0x080039bc, bytes: cmpImm(1, 0), what: "CMP R1,#0" },
	{ addr: 0x080039dc, bytes: strImm(2, 3, 0), what: "STR R2,[R3]" },
	{ addr: 0x08003a02, bytes: ldrReg(12, 2, 1, 2), what: "LDR.W R12,[R2,R1,LSL#2]" },
	{ addr: 0x08003a0e, bytes: strImm(0, 12, 0), what: "STR.W R0,[R12]" },
	{ addr: 0x08003a16, bytes: bl(0x08003a16, 0x08007f1c), what: "BL sub_8007F1C" },
	{ addr: 0x08003a42, bytes: movsImm(0, 0), what: "MOVS R0,#0" },
	{ addr: 0x08003a4e, bytes: movsImm(4, 0x40), what: "MOVS R4,#0x40" },
	{ addr: 0x08003a50, bytes: b(0x08003a50, 0x08003a8a), what: "B loc_8003A8A" },
	{ addr: 0x08003a62, bytes: subsReg(0, 0, 3), what: "SUBS R0,R0,R3" },
	{ addr: 0x08003a8a, bytes: subsImm(0, 4, 0), what: "SUBS R0,R4,#0" },
	{ addr: 0x08003a8c, bytes: subW(4, 4, 1), what: "SUB.W R4,R4,#1" },
	{ addr: 0x08003a9e, bytes: orrReg(3, 0, 1), what: "ORR.W R3,R0,R1" },
	{ addr: 0x08003aa2, bytes: lslsImm(3, 3, 0x1e), what: "LSLS R3,R3,#0x1E" },
	{ addr: 0x08003ad0, bytes: movsImm(2, 0), what: "MOVS R2,#0" },
	{ addr: 0x08003b00, bytes: cmpReg(3, 2), what: "CMP R3,R2" },
	{ addr: 0x08003b08, bytes: subsReg(0, 0, 5), what: "SUBS R0,R0,R5" },
	{ addr: 0x08003b1a, bytes: bicImm(1, 1, 0x80000000), what: "BIC.W R1,R1,#0x80000000" },
	{ addr: 0x08003b20, bytes: movW(11, 0), what: "MOV.W R11,#0" },
	{ addr: 0x08003b3c, bytes: T.addReg(4, 5), what: "ADD R4,R5" },
	{ addr: 0x08003b4c, bytes: orrImm(1, 1, 0x100000), what: "ORR.W R1,R1,#0x100000" },
	{ addr: 0x08003b60, bytes: lsrsImm(4, 0, 0xa), what: "LSRS R4,R0,#0xA" },
	{ addr: 0x08003bfc, bytes: movsImm(3, 0x96), what: "MOVS R3,#0x96" },
	{ addr: 0x08003c00, bytes: bW(0x08003c00, 0x08003cd2), what: "B.W loc_8003CD2" },
	{ addr: 0x08003c06, bytes: movw(1, 0x433), what: "MOVW R1,#0x433" },
	{ addr: 0x08003c60, bytes: bicImm(0, 0, 0x80000000, true), what: "BICS.W R0,R0,#0x80000000" },
	{ addr: 0x0800409a, bytes: ldrbImm(2, 0, 6), what: "LDRB R2,[R0,#6]" },
	{ addr: 0x0800511a, bytes: strbImm(1, 2, 1), what: "STRB R1,[R2,#1]" },
	{ addr: 0x08004804, bytes: strhImm(1, 0, 2), what: "STRH R1,[R0,#2]" },
	{ addr: 0x08004844, bytes: ldrImm(0, 0, 0x5e8), what: "LDR.W R0,[R0,#0x5E8]" },
	{ addr: 0x08004f36, bytes: ldrhImm(2, 0, 0xc), what: "LDRH R2,[R0,#0xC]" },
	{ addr: 0x0800991c, bytes: bcond(0x0800991c, 0x0800992a, COND.mi), what: "BMI loc_800992A" },
	{ addr: 0x0800992c, bytes: bcond(0x0800992c, 0x080099dc, COND.cc), what: "BCC locret_80099DC" },
	{ addr: 0x0800994a, bytes: bcond(0x0800994a, 0x080099dc, COND.cc), what: "BCC locret_80099DC (handshake)" },
	{ addr: 0x080099a4, bytes: bcond(0x080099a4, 0x080099d8, COND.ne), what: "BNE loc_80099D8" },
];

describe("encoders against the stock image", () => {
	for (const v of VECTORS) {
		test(`${v.addr.toString(16)} ${v.what}`, () => {
			expect(bytesToHex(v.bytes)).toBe(bytesToHex(at(v.addr, v.bytes.length)));
		});
	}
});

describe("modified immediates", () => {
	test("thumbExpandImm patterns", () => {
		expect(thumbExpandImm(0x000)).toBe(0x00000000);
		expect(thumbExpandImm(0x0ff)).toBe(0x000000ff);
		expect(thumbExpandImm(0x400)).toBe(0x80000000);
		expect(thumbExpandImm(0x980)).toBe(0x00100000);
	});

	test("movW uses a modified immediate when it can, else MOVW+MOVT", () => {
		expect(bytesToHex(movW(0, 0))).toBe("4f f0 00 00");
		expect(bytesToHex(movW(0, 0xffff))).toBe("4f f6 ff 70");
		expect(bytesToHex(movW(0, 0x12345678))).toBe("45 f2 78 60 c1 f2 34 20");
	});

	test("unrepresentable modified immediate throws rather than truncating", () => {
		expect(() => orrImm(0, 0, 0x12345678)).toThrow();
	});

	test("nop is 0xBF00 (spec-derived; no occurrence in the application image)", () => {
		expect(bytesToHex(T.nop())).toBe("00 bf");
	});
});
describe("conditional branches", () => {
	test("a forward BNE matches the stock image at 0x080099A4", () => {
		expect(bytesToHex(bcond(0x080099a4, 0x080099d8, COND.ne))).toBe("18 d1");
	});

	test("the short form refuses a target it cannot reach", () => {
		expect(() => bcond(0x080099a4, 0x0800ab60, COND.ne)).toThrow();
	});

	test("condition codes 14 and 15 are UDF and SVC, not branches", () => {
		expect(() => bcond(0x080099a4, 0x080099d8, 14)).toThrow();
		expect(() => bcond(0x080099a4, 0x080099d8, 15)).toThrow();
	});
});

describe("assembler", () => {
	test("resolves a forward branch and places the literal pool", () => {
		const a = new Asm(0x0800ab08);
		a.ldrConst(0, 0x200046c0);
		a.b("done");
		a.emit(T.movsImm(0, 1));
		a.label("done");
		a.emit(T.bx(14));
		const out = a.finish();
		expect(out.bytes.length).toBe(16); // 10 body bytes padded to 12, plus one 4-byte literal
		const pc = (0x0800ab08 + 4) & ~3;
		const ldrWord = (out.bytes[0]! | (out.bytes[1]! << 8)) & 0xffff;
		expect(ldrWord).toBe(0xf8df);
		const imm12 = (out.bytes[2]! | (out.bytes[3]! << 8)) & 0x0fff;
		const literalAddress = pc + imm12;
		expect(out.pool[0]!.address).toBe(literalAddress);
		const litOffset = literalAddress - out.origin;
		expect(readWord(new Uint8Array(out.bytes), litOffset)).toBe(0x200046c0);
		// B at 0x0800ab0c target 0x0800ab10: delta 0 => 0xE000
		expect(bytesToHex([out.bytes[4]!, out.bytes[5]!])).toBe("00 e0");
	});

	test("a backward branch is encoded with a negative delta", () => {
		const a = new Asm(0x0800ac00);
		a.label("loop");
		a.emit(T.movsImm(0, 0));
		a.b("loop");
		const out = a.finish();
		// B at 0x0800ac02, target 0x0800ac00, delta = -6 => 0xE7FD
		expect(bytesToHex([out.bytes[2]!, out.bytes[3]!])).toBe("fd e7");
	});

	test("unknown label throws at finish", () => {
		const a = new Asm(0x0800ac00);
		a.b("nowhere");
		expect(() => a.finish()).toThrow();
	});
});
