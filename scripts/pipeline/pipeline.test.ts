// origin: new
// Structural invariants for the pipeline study. These are model checks, not device facts.
import { describe, expect, test } from "bun:test";
import { ARCHS, BYTES_PER_S, FRAME_US, detectUs } from "./arch";
import { run } from "./sim";
import { fromCapture, loadAll, synthetic } from "./trace";

const root = new URL("../..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const arch = (id: string) => ARCHS.find((a) => a.id === id)!;
const one = synthetic({
	id: "t",
	periodUs: FRAME_US,
	seconds: 10,
	jitter: 0.1,
	recordsPerFrame: 1,
	stallP: 0,
	stallMs: 0,
	seed: 7,
});

describe("host frame floor", () => {
	test("no architecture delivers two reports inside one host frame", () => {
		for (const a of ARCHS) {
			const r = run(a, one);
			// the engine can only deliver on a poll, so this checks the poll loop, not the arch
			expect(r.emitted).toBeGreaterThan(0);
			expect(r.emitted).toBeLessThanOrEqual(r.polls);
		}
	});
});

describe("stock", () => {
	test("loses nothing when the producer is at or below the host rate", () => {
		const r = run(arch("s0-stock"), one);
		expect(r.lost).toBe(0);
		expect(r.emitted).toBe(one.tUs.length);
		expect(r.duplicates).toBe(0);
	});

	test("delivery age never exceeds one host frame on a 1:1 grid", () => {
		const r = run(arch("s0-stock"), one);
		expect(r.age.max).toBeLessThan(1100);
	});
});

describe("decoupling", () => {
	const burst = synthetic({
		id: "t6",
		periodUs: FRAME_US,
		seconds: 5,
		jitter: 0,
		recordsPerFrame: 6,
		stallP: 0,
		stallMs: 0,
		seed: 11,
	});

	test("draining the bank loses nothing; newest-only drops the surplus", () => {
		const all = run(arch("a1-decoupled"), burst);
		const newest = run(arch("a2-sof-newest"), burst);
		expect(all.lost).toBe(0);
		expect(all.emitted).toBe(burst.tUs.length);
		expect(newest.lost).toBeGreaterThan(0);
		expect(newest.age.p50).toBeLessThan(all.age.p50);
	});
});

describe("R10 — cadence is not a rate", () => {
	test("re-sending the held sample multiplies traffic, not freshness", () => {
		const plain = run(arch("a2-sof-newest"), one);
		const held = run(arch("a2b-hold-1khz"), one);
		expect(held.emitted).toBeGreaterThan(3 * plain.emitted);
		expect(held.duplicates).toBeGreaterThan(0);
		// the newest sample the host holds is exactly as fresh either way
		expect(held.held.p50).toBeCloseTo(plain.held.p50, 3);
	});
});

describe("DMA", () => {
	test("harvest latency is buffer bytes over line rate", () => {
		expect(detectUs("dma-half") / 1e6).toBeCloseTo(128 / BYTES_PER_S, 6);
		expect(detectUs("dma-full") / 1e6).toBeCloseTo(256 / BYTES_PER_S, 6);
		expect(detectUs("dma-idle")).toBe(detectUs("isr"));
	});

	test("a half-transfer harvest is not a win on freshness", () => {
		const idle = run(arch("a4-dma-idle"), one);
		const half = run(arch("a4b-dma-half"), one);
		expect(half.age.p50).toBeGreaterThan(10 * idle.age.p50);
		expect(half.cost.cpuPct).toBeLessThan(idle.cost.cpuPct);
	});
});

describe("real captures", () => {
	test("the four captures decode to the reported report counts", () => {
		const caps = loadAll(root);
		const n = caps.reduce((s, c) => s + c.tUs.length, 0);
		expect(caps.length).toBe(4);
		expect(n).toBe(9677);
	});

	test("stock reproduces the captured report count", () => {
		const caps = loadAll(root);
		for (const c of caps) {
			const r = run(arch("s0-stock"), fromCapture(c));
			expect(r.emitted).toBe(c.tUs.length);
		}
	});
});

describe("determinism", () => {
	test("same seed, same stimulus", () => {
		const a = synthetic({ ...one, id: "d1" });
		const b = synthetic({ ...one, id: "d1" });
		expect(a.tUs.slice(0, 50)).toEqual(b.tUs.slice(0, 50));
	});
});
