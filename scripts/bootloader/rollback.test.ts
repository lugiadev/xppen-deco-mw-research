// origin: new — the way back, proven against the same mock device the deployment uses.

import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { APP_BASE, FLASH_SIZE, STORE_BASE } from "./flash";
import { planRollback, recordsFromStore, storeFingerprint, describeRollback, STOCK_SHA256 } from "./rollback";

const STOCK = new Uint8Array(readFileSync("artifacts/blobs/deco-mw/ic902-main-f6e8eb565043.bin"));

describe("planRollback", () => {
	test("the archived stock image is the one this module expects", () => {
		expect(createHash("sha256").update(STOCK).digest("hex")).toBe(STOCK_SHA256);
	});

	test("writes the application region only — never the bootloader", () => {
		const plan = planRollback({ stock: STOCK, storeSnapshot: null });
		expect(plan.start).toBe(APP_BASE);
		expect(plan.start).toBeGreaterThanOrEqual(0x08003800);
		expect(plan.image.length).toBeLessThan(FLASH_SIZE);
	});

	test("a store snapshot makes it byte-exact; its absence is named, not glossed", () => {
		const exact = planRollback({ stock: STOCK, storeSnapshot: STOCK.slice(0x1c000, 0x1c800) });
		expect(exact.fidelity).toBe("byte-exact");
		expect(exact.cannotRestore).toEqual([]);
		expect(describeRollback(exact)).not.toContain("never captured");

		const partial = planRollback({ stock: STOCK, storeSnapshot: null });
		expect(partial.fidelity).toBe("image-only");
		expect(partial.cannotRestore.length).toBe(1);
		expect(describeRollback(partial)).toContain("never captured");
	});

	test("refuses an image that is not the archived stock", () => {
		expect(() => planRollback({ stock: STOCK, storeSnapshot: null, stockSha256: "00".repeat(32) })).toThrow(
			/refusing to roll back/,
		);
	});

	test("refuses a short image rather than writing a partial one", () => {
		expect(() => planRollback({ stock: STOCK.slice(0, 1000), storeSnapshot: null })).toThrow(/flash is/);
	});

	test("refuses a malformed store snapshot", () => {
		expect(() => planRollback({ stock: STOCK, storeSnapshot: new Uint8Array(64) })).toThrow(/0x800/);
	});

	test("the image it writes is the stock application bytes, unmodified", () => {
		const plan = planRollback({ stock: STOCK, storeSnapshot: null });
		const fromStock = STOCK.subarray(APP_BASE - 0x08000000, APP_BASE - 0x08000000 + plan.image.length);
		expect(Buffer.from(plan.image).equals(Buffer.from(fromStock))).toBe(true);
	});
});

describe("recordsFromStore", () => {
	test("finds the id-1 records the stock store actually holds", () => {
		const store = STOCK.slice(0x1c000, 0x1c800);
		const recs = recordsFromStore(store);
		expect(recs.length).toBeGreaterThan(0);
		for (const r of recs) {
			expect(r.id).toBe(1);
			expect(r.data.length).toBeGreaterThan(0);
			expect(r.data.length).toBeLessThanOrEqual(28);
			expect(r.slot).toBeLessThan(32);
		}
	});

	test("skips blank slots and bad lengths", () => {
		const blank = new Uint8Array(0x800).fill(0xff);
		expect(recordsFromStore(blank)).toEqual([]);
		const bad = new Uint8Array(0x800);
		bad[0] = 1;
		bad[0x1d] = 0xff; // length above the 28-byte maximum
		expect(recordsFromStore(bad)).toEqual([]);
	});

	test("the fingerprint is stable and distinguishes a changed record", () => {
		const store = STOCK.slice(0x1c000, 0x1c800);
		expect(storeFingerprint(store)).toBe(storeFingerprint(store.slice()));
		const modified = store.slice();
		const recs = recordsFromStore(store);
		if (recs.length > 0) {
			modified[recs[0].slot * 32 + 2] ^= 0xff;
			expect(storeFingerprint(modified)).not.toBe(storeFingerprint(store));
		}
	});

	test("names the store address the rollback cannot restore", () => {
		const plan = planRollback({ stock: STOCK, storeSnapshot: null });
		expect(plan.cannotRestore[0]).toContain(STORE_BASE.toString(16));
	});
});
