// origin: new — see specs/results/2026-12-08-i1-build-pipeline/README.md
// End-to-end: the CLI produces a binary and a manifest, and the identity patch is
// deterministic. The output goes under artifacts/builds/.test-<pid>/ so it obeys the same
// destination rule as a real build, then is removed.

import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { STOCK_PATH, STOCK_SHA256, loadStock, sha256 } from "./patch";

const root = resolve(import.meta.dir, "../..");
const outDir = `artifacts/builds/.test-${process.pid}`;
afterAll(() => rmSync(join(root, outDir), { recursive: true, force: true }));

const run = (patch: string, extra: string[] = []) => {
	const proc = Bun.spawnSync({
		cmd: ["bun", "run", "scripts/build/build.ts", patch, "--out-dir", outDir, ...extra],
		cwd: root,
		stdout: "pipe",
		stderr: "pipe",
	});
	return { code: proc.exitCode, out: proc.stdout.toString(), err: proc.stderr.toString() };
};

describe("build CLI", () => {
	test("identity build exits 0 and reports verification ok", () => {
		const { code, out, err } = run("identity");
		expect(err).toBe("");
		expect(code).toBe(0);
		expect(out).toContain("verification ok");
		expect(out).toContain("changed      0 byte(s)");
	});

	test("produces a binary and a manifest with the pinned hashes", () => {
		const sha = loadStockSha();
		const base = join(root, outDir, `identity-${sha.slice(0, 12)}`);
		expect(existsSync(`${base}.bin`)).toBe(true);
		expect(existsSync(`${base}.manifest.json`)).toBe(true);
		const manifest = JSON.parse(readFileSync(`${base}.manifest.json`, "utf8"));
		expect(manifest.schema).toBe("xpd/build-manifest/1");
		expect(manifest.input.sha256).toBe(STOCK_SHA256);
		expect(manifest.output.sha256).toBe(STOCK_SHA256);
		expect(manifest.output.byteIdenticalToStock).toBe(true);
		expect(manifest.byteDiff).toEqual([]);
		expect(manifest.verification.ok).toBe(true);
		expect(manifest.build.sources["thumb.ts"]).toMatch(/^[0-9a-f]{64}$/);
	});

	test("is deterministic: a second run writes the same bytes", () => {
		const sha = loadStockSha();
		const base = join(root, outDir, `identity-${sha.slice(0, 12)}.bin`);
		const first = sha256(new Uint8Array(readFileSync(base)));
		const second = run("identity");
		expect(second.code).toBe(0);
		const again = sha256(new Uint8Array(readFileSync(base)));
		expect(again).toBe(first);
	});

	test("an unknown patch exits non-zero and names the registry", () => {
		const { code, err } = run("does-not-exist");
		expect(code).not.toBe(0);
		expect(err).toContain("unknown patch");
	});

	test("refuses an output directory outside artifacts/builds", () => {
		const { code, err } = run("identity", ["--out-dir", "artifacts/stock/mirrors"]);
		expect(code).not.toBe(0);
		expect(err).toContain("refusing to write");
	});

	test("the stock image is untouched by the build", () => {
		expect(sha256(loadStock())).toBe(STOCK_SHA256);
		const onDisk = sha256(new Uint8Array(readFileSync(join(root, STOCK_PATH))));
		expect(onDisk).toBe(STOCK_SHA256);
	});
});

function loadStockSha(): string {
	return sha256(loadStock());
}
