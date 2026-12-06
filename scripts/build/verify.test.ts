// origin: new — see specs/results/2026-12-08-i1-build-pipeline/README.md
// Verifier behaviour: the stock image must pass every structural check, and each kind of
// corruption must be caught by the check that owns it.

import { describe, expect, test } from "bun:test";
import { type Patch, applyPatch, loadStock } from "./patch";
import { crc16ccitt, verify } from "./verify";

const stock = loadStock();
const identity: Patch = { id: "identity", title: "identity", description: "", ops: [] };
const patch = (ops: Patch["ops"]): Patch => ({ id: "probe", title: "probe", description: "", ops });

describe("crc", () => {
	test("CRC-16/CCITT-FALSE check value for '123456789' is 0x29B1", () => {
		const data = new TextEncoder().encode("123456789");
		expect(crc16ccitt(data)).toBe(0x29b1);
	});
});

describe("stock image verification", () => {
	const result = verify(stock, stock, identity);

	test("passes every check", () => {
		expect(result.checks.filter((c) => !c.ok)).toEqual([]);
		expect(result.ok).toBe(true);
	});

	test("reports zero changed bytes", () => {
		expect(result.byteDiff.length).toBe(0);
		expect(result.unaccounted.length).toBe(0);
	});

	test("pins the vector table", () => {
		expect(result.vector.sp).toBe(0x200046c0);
		expect(result.vector.reset).toBe(0x08003985);
		expect(result.vector.patched).toBe(false);
	});

	test("reports the same CRC for both images", () => {
		expect(result.crc.image).toBe(result.crc.stock);
		expect(result.crc.algorithm).toBe("CRC-16/CCITT-FALSE");
	});
});

describe("corruption is caught", () => {
	test("a bootloader change fails the bootloader check", () => {
		const image = new Uint8Array(stock);
		image[0x100] ^= 0xff;
		const result = verify(image, stock, identity);
		expect(result.ok).toBe(false);
		expect(result.checks.find((c) => c.name === "bootloader-identical")?.ok).toBe(false);
	});

	test("a settings change fails the settings check", () => {
		const image = new Uint8Array(stock);
		image[0x1c000] ^= 0xff;
		const result = verify(image, stock, identity);
		expect(result.ok).toBe(false);
		expect(result.checks.find((c) => c.name === "settings-identical")?.ok).toBe(false);
	});

	test("an undeclared application change is reported unaccounted", () => {
		const image = new Uint8Array(stock);
		image[0x4000] ^= 0xff;
		const result = verify(image, stock, identity);
		expect(result.ok).toBe(false);
		expect(result.unaccounted).toEqual([0x08004000]);
	});

	test("a wrong image size fails", () => {
		const result = verify(stock.slice(0, 1024), stock, identity);
		expect(result.checks.find((c) => c.name === "size")?.ok).toBe(false);
	});

	test("a declared change passes and is listed", () => {
		const op = { addr: 0x0800f400, bytes: [0x00, 0xbf], note: "probe" };
		const { image } = applyPatch(stock, patch([op]));
		const result = verify(image, stock, patch([op]));
		expect(result.ok).toBe(true);
		expect(result.byteDiff.map((c) => c.address)).toEqual([0x0800f400, 0x0800f401]);
	});

	test("a declared op whose bytes never landed is reported", () => {
		const op = { addr: 0x0800f400, bytes: [0x00, 0xbf], note: "probe" };
		const result = verify(stock, stock, patch([op]));
		expect(result.ok).toBe(false);
		expect(result.unaccounted).toEqual([0x0800f400, 0x0800f401]);
	});
});
