// origin: new — see specs/results/2026-12-08-i1-build-pipeline/README.md
// Patcher rules. Each test asserts a refusal, because a patcher that writes when it should have
// stopped is the only failure mode that matters.

import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	APP_REGION,
	FREE_FLASH,
	type Patch,
	SCATTER_DATA,
	STOCK_SHA256,
	applyPatch,
	assertBuildOutputPath,
	loadStock,
	offsetOf,
	sha256,
	validatePatch,
} from "./patch";

const stock = loadStock();
const tmp = mkdtempSync(join(tmpdir(), "xpd-patch-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

const patch = (ops: Patch["ops"]): Patch => ({ id: "t", title: "t", description: "t", ops });

describe("stock image", () => {
	test("hashes to the pinned value and is 131072 bytes", () => {
		expect(sha256(stock)).toBe(STOCK_SHA256);
		expect(stock.length).toBe(131072);
	});

	test("a single flipped byte is rejected on load", () => {
		const tampered = new Uint8Array(stock);
		tampered[0x100] ^= 0xff;
		const path = join(tmp, "tampered.bin");
		writeFileSync(path, tampered);
		expect(() => loadStock(path)).toThrow(/hash mismatch/);
	});

	test("a missing input is rejected, not invented", () => {
		expect(() => loadStock(join(tmp, "absent.bin"))).toThrow(/missing/);
	});
});

describe("write rules", () => {
	test("identity ops produce a byte-identical image", () => {
		const { image, changes } = applyPatch(stock, patch([]));
		expect(changes.length).toBe(0);
		expect(sha256(image)).toBe(sha256(stock));
	});

	test("an op in the bootloader region is refused", () => {
		expect(() => validatePatch(patch([{ addr: 0x08003400, bytes: [0, 0], note: "bootloader" }]))).toThrow(
			/outside the writable regions/,
		);
	});

	test("an op in the settings block is refused", () => {
		expect(() => validatePatch(patch([{ addr: 0x0801c000, bytes: [0, 0], note: "settings" }]))).toThrow(
			/outside the writable regions/,
		);
	});

	test("an op past the end of the image is refused", () => {
		expect(() => validatePatch(patch([{ addr: 0x08020000, bytes: [0, 0], note: "past end" }]))).toThrow(
			/outside the writable regions/,
		);
	});

	test("an op straddling the application/cave boundary is refused", () => {
		expect(() =>
			validatePatch(patch([{ addr: APP_REGION.end - 1, bytes: [0xaa, 0xbb, 0xcc, 0xdd], note: "straddle" }])),
		).toThrow(/halfword aligned|straddles/);
	});

	test("an op at the last halfword of the application region is allowed", () => {
		expect(() => validatePatch(patch([{ addr: APP_REGION.end - 1, bytes: [0xaa, 0xbb], note: "last halfword" }]))).not.toThrow();
	});

	test("overlapping ops are refused", () => {
		expect(() =>
			validatePatch(
				patch([
					{ addr: 0x0800f400, bytes: [1, 2, 3, 4], note: "a" },
					{ addr: 0x0800f402, bytes: [9, 9], note: "b" },
				]),
			),
		).toThrow(/overlapping/);
	});

	test("adjacent ops are allowed", () => {
		expect(() =>
			validatePatch(
				patch([
					{ addr: 0x0800f400, bytes: [1, 2], note: "a" },
					{ addr: 0x0800f402, bytes: [3, 4], note: "b" },
				]),
			),
		).not.toThrow();
	});

	test("an op without a note is refused", () => {
		expect(() => validatePatch(patch([{ addr: 0x0800f400, bytes: [1, 2], note: "" }]))).toThrow(/no note/);
	});

	test("an op inside the boot scatter volume is refused, writable region or not", () => {
		// 0x0800A900 and 0x0800AA00 are inside the entry 0 stream, which is inside the application
		// region — only the scatter span stands between them and a write.
		for (const addr of [0x0800a900, 0x0800aa00]) {
			expect(() => validatePatch(patch([{ addr, bytes: [1, 2], note: "scatter" }]))).toThrow(/scatter/);
		}
		// 0x0800AB08, the src field of entry 1, is refused twice over: above the application region
		// and inside a declared span.
		expect(() => validatePatch(patch([{ addr: 0x0800ab08, bytes: [1, 2], note: "old cave" }]))).toThrow(
			/outside the writable regions|scatter/,
		);
	});

	test("the free-flash region opens above the scatter volume and closes below settings", () => {
		const [free] = FREE_FLASH;
		expect(free!.start).toBe(0x0800ed40);
		expect(free!.end).toBe(0x0801bfff);
		expect(SCATTER_DATA.every((r) => r.end < free!.start || r.start > free!.end)).toBe(true);
	});

	test("an odd address is refused", () => {
		expect(() => validatePatch(patch([{ addr: 0x0800f401, bytes: [1, 2], note: "odd" }]))).toThrow(/aligned/);
	});

	test("a declared write reports before/after per byte", () => {
		const { changes } = applyPatch(stock, patch([{ addr: 0x0800f400, bytes: [0x00, 0x01], note: "probe" }]));
		expect(changes.length).toBe(2);
		expect(changes[0]).toMatchObject({ address: 0x0800f400, offset: 0xf400, before: 0xff, after: 0x00 });
		expect(changes[1]).toMatchObject({ address: 0x0800f401, before: 0xff, after: 0x01 });
	});

	test("a write of the existing byte reports no change", () => {
		const { changes } = applyPatch(stock, patch([{ addr: 0x0800f400, bytes: [0xff, 0xff], note: "noop write" }]));
		expect(changes.length).toBe(0);
	});

	test("offsetOf rejects an address outside the image", () => {
		expect(() => offsetOf(0x07000000)).toThrow(/outside the image/);
	});
});

describe("output destination", () => {
	test("a path under artifacts/builds is allowed", () => {
		expect(() => assertBuildOutputPath("artifacts/builds/identity-abc.bin")).not.toThrow();
	});

	test("a path in artifacts/blobs is refused", () => {
		expect(() => assertBuildOutputPath("artifacts/blobs/deco-mw/x.bin")).toThrow(/outside artifacts\/builds/);
	});

	test("a path in artifacts/stock is refused", () => {
		expect(() => assertBuildOutputPath("artifacts/stock/mirrors/x.bin")).toThrow(/outside artifacts\/builds/);
	});

	test("an absolute path outside the repo is refused", () => {
		expect(() => assertBuildOutputPath(join(tmp, "x.bin"))).toThrow(/outside artifacts\/builds/);
	});
});
