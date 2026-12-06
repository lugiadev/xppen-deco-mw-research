#!/usr/bin/env bun
// origin: new — see specs/results/2026-12-08-i1-build-pipeline/README.md
// Experimental-firmware build CLI.
//
//   bun run scripts/build/build.ts <patch-id> [--out-dir artifacts/builds] [--stock <path>]
//
// Reads the stock image (hash-checked), applies the named patch to a copy, verifies the result,
// and writes two files: the image and its manifest. Never writes to artifacts/blobs/,
// artifacts/stock/ or artifacts/captures/. Exits 1 if verification fails.

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { getPatch } from "./patches";
import {
	IMAGE_SIZE,
	STOCK_PATH,
	assertBuildOutputPath,
	applyPatch,
	loadStock,
	sha256,
} from "./patch";
import { crc16ccitt, verify } from "./verify";

const HERE = import.meta.dir;

interface Manifest {
	schema: "xpd/build-manifest/1";
	patch: { id: string; title: string; description: string; ops: { addr: string; bytes: string; note: string }[] };
	input: { path: string; sha256: string; size: number; crc16ccitt: string };
	output: { path: string; sha256: string; size: number; crc16ccitt: string; byteIdenticalToStock: boolean };
	byteDiff: { address: string; offset: number; before: string; after: string }[];
	verification: {
		ok: boolean;
		checks: { name: string; ok: boolean; detail: string }[];
		vector: { sp: string; reset: string };
		unaccounted: string[];
	};
	build: {
		timestamp: string;
		tool: string;
		runtime: { bun: string; platform: string; arch: string };
		sources: Record<string, string>;
	};
}

const args = process.argv.slice(2);
const flags = new Map<string, string>();
const positional: string[] = [];
for (let i = 0; i < args.length; i++) {
	const a = args[i]!;
	if (a.startsWith("--")) {
		const value = args[i + 1];
		if (value === undefined) throw new Error(`flag ${a} needs a value`);
		flags.set(a.slice(2), value);
		i++;
	} else positional.push(a);
}
const patchId = positional[0];
if (!patchId) {
	process.stderr.write("usage: bun run scripts/build/build.ts <patch-id> [--out-dir <dir>] [--stock <path>]\n");
	process.exit(1);
}

const root = process.cwd();
const stockPath = flags.get("stock") ?? STOCK_PATH;
const outDir = resolve(root, flags.get("out-dir") ?? "artifacts/builds");

const patch = getPatch(patchId);
const stock = loadStock(stockPath);
const { image, changes } = applyPatch(stock, patch);
const result = verify(image, stock, patch);

const outputSha = sha256(image);
const outBase = `${patch.id}-${outputSha.slice(0, 12)}`;
const binPath = join(outDir, `${outBase}.bin`);
const manifestPath = join(outDir, `${outBase}.manifest.json`);
assertBuildOutputPath(binPath, root);
assertBuildOutputPath(manifestPath, root);
if (!existsSync(outDir)) mkdirSync(outDir, { recursive: true });

const hex = (v: number, width = 2): string => `0x${v.toString(16).padStart(width, "0")}`;
const byteHex = (b: number): string => b.toString(16).padStart(2, "0");
const repoPath = (p: string): string => relative(root, p).split("\\").join("/");

const sourceHash = (name: string): string => {
	const path = join(HERE, name);
	return createHash("sha256").update(readFileSync(path)).digest("hex");
};

const manifest: Manifest = {
	schema: "xpd/build-manifest/1",
	patch: {
		id: patch.id,
		title: patch.title,
		description: patch.description,
		ops: patch.ops.map((op) => ({
			addr: hex(op.addr, 8),
			bytes: op.bytes.map(byteHex).join(" "),
			note: op.note,
		})),
	},
	input: {
		path: stockPath.split("\\").join("/"),
		sha256: sha256(stock),
		size: stock.length,
		crc16ccitt: hex(crc16ccitt(stock), 4),
	},
	output: {
		path: repoPath(binPath),
		sha256: outputSha,
		size: image.length,
		crc16ccitt: hex(result.crc.image, 4),
		byteIdenticalToStock: outputSha === sha256(stock),
	},
	byteDiff: result.byteDiff.map((c) => ({
		address: hex(c.address, 8),
		offset: c.offset,
		before: byteHex(c.before),
		after: byteHex(c.after),
	})),
	verification: {
		ok: result.ok,
		checks: result.checks,
		vector: { sp: hex(result.vector.sp, 8), reset: hex(result.vector.reset, 8) },
		unaccounted: result.unaccounted.map((a) => hex(a, 8)),
	},
	build: {
		timestamp: new Date().toISOString(),
		tool: "scripts/build/build.ts",
		runtime: { bun: Bun.version, platform: process.platform, arch: process.arch },
		sources: Object.fromEntries(
			["thumb.ts", "asm.ts", "patch.ts", "verify.ts", "build.ts", "patches.ts"].map((f) => [f, sourceHash(f)]),
		),
	},
};

writeFileSync(binPath, image);
writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);

const lines: string[] = [];
lines.push(`patch        ${patch.id}  ${patch.title}`);
lines.push(`input        ${stockPath}`);
lines.push(`             sha256 ${sha256(stock)}  ${stock.length} bytes  crc ${hex(crc16ccitt(stock), 4)}`);
lines.push(`output       ${repoPath(binPath)}`);
lines.push(`             sha256 ${outputSha}  ${IMAGE_SIZE} bytes  crc ${hex(result.crc.image, 4)}`);
lines.push(`manifest     ${repoPath(manifestPath)}`);
lines.push(`changed      ${changes.length} byte(s)`);
for (const c of changes.slice(0, 32)) {
	lines.push(`  ${hex(c.address, 8)}  ${byteHex(c.before)} -> ${byteHex(c.after)}  ${c.op}`);
}
if (changes.length > 32) lines.push(`  … ${changes.length - 32} more in the manifest`);
for (const check of result.checks) lines.push(`${check.ok ? "ok  " : "FAIL"} ${check.name.padEnd(26)} ${check.detail}`);
lines.push(result.ok ? "verification ok" : "verification FAILED");
process.stdout.write(`${lines.join("\n")}\n`);
process.exit(result.ok ? 0 : 1);
