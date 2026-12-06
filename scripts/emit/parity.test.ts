// origin: new — proof that the reference C and the TypeScript model are the same emitter.
//
// A simulator that agrees with nothing is a story. This runs the compiled C from
// scripts/emit/reference against the same frames on the same 1 ms schedule and requires every armed
// transfer to match on claim instant, source instant and all twelve bytes. Five architectures, two
// stamping modes, five inputs — including a real capture, which is where the coordinate range goes
// past int16 and the clamps actually bite.
//
// Run: bun test scripts/emit

import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Hold } from "./arch/hold";
import { Hybrid } from "./arch/hybrid";
import { Interp } from "./arch/interp";
import { Predict } from "./arch/predict";
import { Stock } from "./arch/stock";
import { Stamped } from "./arch/stamped";
import { type Sample, i8 } from "./arch/common";
import { loadReal, loadSynthetic } from "./streams";
import type { Emitter } from "./types";
import { runStream } from "./usb";

const HERE = dirname(fileURLToPath(import.meta.url));
const REF_DIR = join(HERE, "reference");
// Built into .scratch/ so no binary ever lands in the tree.
const OUT_DIR = join(HERE, "..", "..", ".scratch");
const REF = join(OUT_DIR, process.platform === "win32" ? "emit_ref.exe" : "emit_ref");

const MAKERS: [string, number, () => Emitter][] = [
	["A-stock", 0, () => new Stock()],
	["B-hold", 1, () => new Hold()],
	["C-interp", 2, () => new Interp()],
	["D-predict", 3, () => new Predict()],
	["E-hybrid", 4, () => new Hybrid()],
];

function build(): void {
	const src = ["emit.c", "aStock.c", "bHold.c", "cInterp.c", "dPredict.c", "eHybrid.c", "host.c"].map((f) => join(REF_DIR, f));
	const { mkdirSync } = require("node:fs") as typeof import("node:fs");
	mkdirSync(OUT_DIR, { recursive: true });
	const r = spawnSync("gcc", ["-O2", "-std=c11", "-DXPD_HOST_BUILD", "-w", "-o", REF, ...src], { encoding: "utf8" });
	if (r.status !== 0) throw new Error(`reference build failed: ${r.stderr || r.error?.message}`);
}

function framesText(samples: Sample[]): string {
	return samples.map((s) => `${s.tUs} ${s.type} ${s.x} ${s.y} ${s.pressure} ${i8(s.tiltX)} ${i8(s.tiltY)}`).join("\n");
}

function tsLines(base: number, makeArch: () => Emitter, samples: Sample[], stamped: boolean): string[] {
	const arch = stamped ? new Stamped(makeArch()) : makeArch();
	const run = runStream(arch, samples);
	return run.emits.map((e) =>
		[
			e.slotUs,
			e.claimUs,
			e.srcUs,
			base,
			e.report.type,
			e.report.x,
			e.report.y,
			e.report.pressure,
			i8(e.report.tiltX),
			i8(e.report.tiltY),
			e.report.aux,
		].join(" "),
	);
}

describe("reference C parity", () => {
	test("builds", () => {
		build();
		expect(existsSync(REF)).toBe(true);
	});

	const real = loadReal(join(HERE, "..", ".."));
	const cadence = real.find((r) => r.id === "real-B")?.samples ?? [];
	// Synthetic first (clean geometry), then a real capture (coordinate range, real gaps, holds).
	const inputs = [
		...loadSynthetic(cadence).filter((i) => ["syn-lineFast", "syn-arc", "syn-reversal", "syn-steps"].includes(i.id)),
		...real.filter((i) => i.id === "real-B" || i.id === "real-C"),
	];

	for (const input of inputs) {
		for (const [label, index, make] of MAKERS) {
			for (const stamped of [false, true]) {
				test(`${input.id} / ${label}${stamped ? "+F" : ""}`, () => {
					if (!existsSync(REF)) build();
					const text = framesText(input.samples);
					const r = spawnSync(REF, [String(index), stamped ? "1" : "0"], { input: text, encoding: "utf8", maxBuffer: 1 << 28 });
					if (r.status !== 0) throw new Error(`emit_ref exited ${r.status}: ${r.stderr}`);
					const got = r.stdout
						.trim()
						.split("\n")
						.map((l) => l.replace(/\r$/, ""))
						.filter(Boolean);
					const want = tsLines(index, make, input.samples, stamped);
					expect(got.length).toBe(want.length);
					// First divergence is more useful than a diff of 12 000 lines.
					for (let i = 0; i < Math.min(got.length, want.length); i++) {
						if (got[i] !== want[i]) throw new Error(`line ${i}\n  ts: ${want[i]}\n  c : ${got[i]}`);
					}
				});
			}
		}
	}
});
