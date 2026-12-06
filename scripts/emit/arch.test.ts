// origin: new — invariants the architectures must hold, checked on real and synthetic input.
//
// These are the properties a firmware change would be rejected for breaking: no report may claim a
// position no sample supports, no predictor may exceed its bound, no emitter may exceed one transfer
// per USB frame, and a lifted pen may never be held as contact indefinitely.

import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { Hold } from "./arch/hold";
import { Hybrid } from "./arch/hybrid";
import { Interp } from "./arch/interp";
import { Predict } from "./arch/predict";
import { Stock } from "./arch/stock";
import { Stamped, claimedMs } from "./arch/stamped";
import { defaults } from "./arch/common";
import { measure } from "./metrics";
import { loadReal, loadSynthetic } from "./streams";
import type { Emitter, Sample } from "./types";
import { UNITS_PER_MM } from "./types";
import { runStream } from "./usb";

const ROOT = join(import.meta.dir, "..", "..");
const real = loadReal(ROOT);
const cadence = real.find((r) => r.id === "real-B")!.samples;
const syn = loadSynthetic(cadence);
const ALL = [...real, ...syn];

const key = (s: { type: number; x: number; y: number; pressure: number; tiltX: number; tiltY: number }): string =>
	`${s.type},${s.x},${s.y},${s.pressure},${s.tiltX},${s.tiltY}`;

function sampleKeys(samples: Sample[]): Set<string> {
	return new Set(samples.map((s) => key({ type: s.type, x: s.x, y: s.y, pressure: s.pressure, tiltX: s.tiltX, tiltY: s.tiltY })));
}

describe("no architecture invents a position it was not given", () => {
	for (const arch of [
		["A-stock", () => new Stock() as Emitter],
		["B-hold", () => new Hold() as Emitter],
	]) {
		test(`${arch[0]} forwards only payloads that appeared in the input`, () => {
			for (const input of ALL) {
				const run = runStream(arch[1](), input.samples);
				const known = sampleKeys(input.samples);
				for (const e of run.emits) {
					if (e.report.type === 0xc0) continue; // an out-of-range report asserts no position
					expect(known.has(key(e.report))).toBe(true);
				}
			}
		});
	}

	test("C-interp never leaves the bracket it interpolates", () => {
		for (const input of ALL) {
			const run = runStream(new Interp(), input.samples);
			const byT = new Map<number, Sample>();
			for (const s of input.samples) byT.set(s.tUs, s);
			let checked = 0;
			for (const e of run.emits) {
				if (e.origin !== "synthetic") continue;
				if (e.report.type === 0xc0) continue;
				const gap = defaults().gapUs;
				// The claim lies between two samples one measured gap apart; find the enclosing pair.
				const lo = lastAtOrBefore(input.samples, e.claimUs);
				const hi = firstAtOrAfter(input.samples, e.claimUs);
				if (!lo || !hi || lo === hi) continue;
				expect(e.report.x).toBeGreaterThanOrEqual(Math.min(lo.x, hi.x) - 1);
				expect(e.report.x).toBeLessThanOrEqual(Math.max(lo.x, hi.x) + 1);
				expect(e.report.y).toBeGreaterThanOrEqual(Math.min(lo.y, hi.y) - 1);
				expect(e.report.y).toBeLessThanOrEqual(Math.max(lo.y, hi.y) + 1);
				checked++;
				expect(gap).toBeGreaterThan(0);
			}
			expect(checked).toBeGreaterThan(0);
		}
	});

	test("D-predict never exceeds its bound from the newest sample", () => {
		const bound = defaults().boundUnits;
		for (const input of ALL) {
			const run = runStream(new Predict(), input.samples);
			const last = new Map<number, Sample>();
			for (const s of input.samples) last.set(s.tUs, s);
			let checked = 0;
			for (const e of run.emits) {
				if (e.claimUs !== e.slotUs + 1000) continue; // not a prediction
				const src = last.get(e.srcUs);
				if (!src) continue;
				expect(Math.abs(e.report.x - src.x)).toBeLessThanOrEqual(bound);
				expect(Math.abs(e.report.y - src.y)).toBeLessThanOrEqual(bound);
				checked++;
			}
			expect(checked).toBeGreaterThan(0);
		}
	});
});

describe("the emitter obeys the endpoint and the lift", () => {
	test("at most one transfer per USB frame, for every architecture", () => {
		for (const make of [() => new Stock(), () => new Hold(), () => new Interp(), () => new Predict(), () => new Hybrid()]) {
			for (const input of ALL) {
				const run = runStream(make() as Emitter, input.samples);
				const slots = new Set<number>();
				for (const e of run.emits) {
					expect(slots.has(e.slotUs)).toBe(false);
					slots.add(e.slotUs);
					expect(e.wireUs).toBe(e.slotUs + 1000);
				}
			}
		}
	});

	test("a hole longer than the stale window produces an out-of-range report, never a held contact", () => {
		const cfg = defaults();
		for (const make of [() => new Hold(), () => new Interp(), () => new Predict(), () => new Hybrid()]) {
			const arch = make() as Emitter;
			const run = runStream(arch, cadence);
			for (const e of run.emits) {
				if (!inputHasHole(cadence, e.wireUs, cfg.staleUs)) continue;
				// Anything emitted while the source has been silent beyond the window must not claim contact.
				if (e.wireUs - e.srcUs > cfg.staleUs) expect(e.report.type).toBe(0xc0);
			}
			expect(run.emits.length).toBeGreaterThan(0);
		}
	});

	test("the busy gate is not the limiter once emission is completion-driven", () => {
		// The only declined slot is the one before the first frame lands. After that every free slot is
		// armed: the emitter is self-clocked by the poll, so no report is ever lost to 0x20000588.
		for (const make of [() => new Interp(), () => new Predict(), () => new Hybrid()]) {
			const run = runStream(make() as Emitter, cadence);
			expect(run.declined).toBeLessThanOrEqual(1);
			expect(run.emits.length).toBeGreaterThan(run.opportunities / 2);
		}
		// B is the exception and it is deliberate: it stops answering while the pen is gone.
		expect(runStream(new Hold(), cadence).declined).toBeGreaterThan(1);
	});

	test("architecture F dates every report it emits", () => {
		for (const input of ALL) {
			const run = runStream(new Stamped(new Hold()), input.samples);
			for (const e of run.emits) expect(claimedMs(e.report.aux)).toBe(Math.floor(e.claimUs / 1000) & 0xffff);
		}
	});
});

describe("R10: the labels survive the arithmetic", () => {
	test("emission rate is never reported as a sample rate", () => {
		for (const input of ALL) {
			const run = runStream(new Interp(), input.samples);
			const m = measure(run.emits, run.fromUs, run.toUs, input.samples.length, run.declined, input.truth, input.samples.at(-1)!.tUs);
			const frameRate = input.samples.length / ((input.samples.at(-1)!.tUs - input.samples[0]!.tUs) / 1e6);
			// Identity: no more distinct payloads than transfers, no more transfers than frames on the bus.
			expect(m.distinct10PerSec).toBeLessThanOrEqual(m.emitPerSec + 1e-9);
			expect(m.emitPerSec).toBeLessThanOrEqual(1000 + 1e-9);
			expect(m.frames).toBe(input.samples.length);
			// The only way to exceed the frame rate in distinct payloads is arithmetic, and arithmetic is
			// labelled. This is the assertion that stops a synthetic cadence being quoted as sampling.
			if (m.distinct10PerSec > frameRate) expect(m.syntheticFrac).toBeGreaterThan(0);
		}
	});

	test("every arithmetic report is labelled synthetic and every copy is labelled real", () => {
		for (const input of ALL) {
			const known = sampleKeys(input.samples);
			for (const make of [() => new Interp(), () => new Predict(), () => new Hybrid()]) {
				const run = runStream(make() as Emitter, input.samples);
				for (const e of run.emits) {
					if (known.has(key(e.report))) continue;
					expect(e.origin).toBe("synthetic");
				}
			}
		}
	});

	test("a coordinate never leaves the transport's 16-bit field", () => {
		for (const input of ALL) {
			for (const make of [() => new Stock(), () => new Hold(), () => new Interp(), () => new Predict(), () => new Hybrid()]) {
				const run = runStream(make() as Emitter, input.samples);
				for (const e of run.emits) {
					expect(e.report.x).toBeGreaterThanOrEqual(0);
					expect(e.report.x).toBeLessThanOrEqual(0xffff);
					expect(e.report.y).toBeGreaterThanOrEqual(0);
					expect(e.report.y).toBeLessThanOrEqual(0xffff);
					expect(Number.isFinite(UNITS_PER_MM)).toBe(true);
				}
			}
		}
	});
});

/** Is the source silent for longer than `windowUs` ending at `wireUs`? */
function inputHasHole(samples: Sample[], wireUs: number, windowUs: number): boolean {
	let lastBefore = -Infinity;
	for (const s of samples) {
		if (s.tUs <= wireUs) lastBefore = s.tUs;
		else break;
	}
	return wireUs - lastBefore > windowUs;
}

function lastAtOrBefore(samples: Sample[], tUs: number): Sample | undefined {
	let found: Sample | undefined;
	for (const s of samples) {
		if (s.tUs <= tUs) found = s;
		else break;
	}
	return found;
}

function firstAtOrAfter(samples: Sample[], tUs: number): Sample | undefined {
	for (const s of samples) if (s.tUs >= tUs) return s;
	return undefined;
}
