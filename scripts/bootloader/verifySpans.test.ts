// origin: new — the span oracle, with a mock device that answers exactly like the bootloader does.
//
// The mock decodes the request with the same `parseReport` the host uses on replies, so a framing
// mistake fails here rather than on a tablet.

import { describe, expect, test } from "bun:test";
import { crc16, parseReport, rangeCrcRequest } from "./protocol";
import { Session, MockTransport } from "./transport";
import { DEFAULT_SPAN, MAX_SPAN, planSpans, summarise, verifySpans as runVerify, describe as describeVerify } from "./verifySpans";

const BASE = 0x08003800;

function sampleImage(size = 0x20000): Uint8Array {
	const img = new Uint8Array(size);
	for (let i = 0; i < size; i++) img[i] = (i * 31 + 7) & 0xff;
	return img;
}

/**
 * A mock device holding `image`, answering cmd 4 honestly, optionally lying about one span or going
 * silent. It speaks the real wire format: it decodes a 64-byte OUT report and answers with a 64-byte
 * IN report, so a framing mistake fails here rather than on a tablet.
 */
function device(image: Uint8Array, opts: { corruptAt?: number; silent?: boolean } = {}) {
	const seen: { address: number; length: number }[] = [];
	const transport = new MockTransport({
		enumerated: "28BD:FFF1",
		send(report: Uint8Array) {
			if (opts.silent) return null;
			const payload = parseReport(report);
			if (!payload || payload[0] !== 0x04) return null;
			const dv = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
			const address = dv.getUint32(1, true);
			const length = dv.getUint16(5, true);
			seen.push({ address, length });
			const off = address - BASE;
			let crc = crc16(image.subarray(off, off + length));
			if (opts.corruptAt === address) crc ^= 0x0001;
			const reply = Uint8Array.from([0x04, crc & 0xff, (crc >> 8) & 0xff]);
			return mockReport(reply);
		},
	});
	return { session: new Session(transport), seen, ...opts };
}

/** Wrap a payload in a 64-byte IN report the way the device does. */
function mockReport(payload: Uint8Array): Uint8Array {
	const body = new Uint8Array(payload.length + 2);
	body.set(payload, 0);
	const c = crc16(payload);
	body[payload.length] = c & 0xff;
	body[payload.length + 1] = (c >> 8) & 0xff;
	const out = new Uint8Array(64).fill(0);
	let n = 0;
	out[n++] = 0x01;
	for (const b of body) {
		if (b === 0x01 || b === 0x04 || b === 0x10) {
			out[n++] = 0x10;
		}
		out[n++] = b;
	}
	out[n++] = 0x04;
	return out;
}

describe("planSpans", () => {
	test("covers the whole range exactly once, with no gap and no overlap", () => {
		const img = sampleImage();
		const spans = planSpans(img, BASE, img.length, DEFAULT_SPAN);
		expect(spans[0].address).toBe(BASE);
		let cursor = BASE;
		for (const s of spans) {
			expect(s.address).toBe(cursor);
			expect(s.length).toBeGreaterThan(0);
			expect(s.length).toBeLessThanOrEqual(MAX_SPAN);
			cursor += s.length;
		}
		expect(cursor).toBe(BASE + img.length);
	});

	test("a length the 16-bit field cannot carry is refused, never truncated", () => {
		// 0x20000 & 0xffff == 0, and CRC of zero bytes is 0x0000 — the vendor's recorded failure
		expect(0x20000 & 0xffff).toBe(0);
		expect(crc16(new Uint8Array(0))).toBe(0);
		expect(() => planSpans(sampleImage(), BASE, 0x20000, 0x20000)).toThrow(/outside 1\.\.65535|16-bit/);
	});

	test("every span CRC is computed over the bytes that span actually covers", () => {
		const img = sampleImage();
		const spans = planSpans(img, BASE, img.length, 0x4000);
		for (const s of spans) {
			const off = s.address - BASE;
			expect(s.expected).toBe(crc16(img.subarray(off, off + s.length)));
		}
	});
});

describe("verifySpans", () => {
	test("an honest device passes every span", () => {
		const img = sampleImage();
		const d = device(img);
		const summary = summarise(runVerify(d.session, planSpans(img, BASE, img.length)));
		expect(summary.ok).toBe(true);
		expect(summary.failed).toBe(0);
		expect(describeVerify(summary)).toContain("match");
	});

	test("the device is actually asked about every span, not just the first", () => {
		const img = sampleImage();
		const d = device(img);
		const spans = planSpans(img, BASE, img.length);
		runVerify(d.session, spans);
		expect(d.seen.length).toBe(spans.length);
		expect(d.seen.map((s) => s.address)).toEqual(spans.map((s) => s.address));
	});

	test("one flipped bit in the middle fails, and names the span it is in", () => {
		const img = sampleImage();
		const spans = planSpans(img, BASE, img.length);
		const victim = spans[2];
		const summary = summarise(runVerify(device(img, { corruptAt: victim.address }).session, spans));
		expect(summary.ok).toBe(false);
		expect(summary.failed).toBe(1);
		expect(summary.firstFailure!.address).toBe(victim.address);
	});

	test("silence is a failure, not a skip — no reply has never meant the bytes are fine", () => {
		const img = sampleImage();
		const summary = summarise(runVerify(device(img, { silent: true }).session, planSpans(img, BASE, img.length), 0));
		expect(summary.ok).toBe(false);
		expect(summary.failed).toBe(summary.spans);
		expect(summary.firstFailure!.observed).toBe(-1);
	});

	test("a retry re-asks on silence and succeeds when the device comes back", () => {
		const img = sampleImage();
		const spans = planSpans(img, BASE, img.length);
		const inner = device(img);
		let calls = 0;
		const flaky = {
			rangeCrc(address: number, length: number) {
				calls++;
				// drop the very first attempt only
				if (calls === 1) return null;
				return inner.session.rangeCrc(address, length);
			},
		};
		const summary = summarise(runVerify(flaky, spans, 2));
		expect(summary.ok).toBe(true);
		expect(calls).toBe(spans.length + 1);
	});

	test("a mismatched CRC is an answer: it is not retried", () => {
		const img = sampleImage();
		const spans = planSpans(img, BASE, img.length);
		let calls = 0;
		const inner = device(img, { corruptAt: spans[0].address });
		const counted = {
			rangeCrc(address: number, length: number) {
				calls++;
				return inner.session.rangeCrc(address, length);
			},
		};
		summarise(runVerify(counted, spans, 3));
		expect(calls).toBe(spans.length);
	});

	test("the report never claims verified when a span was not", () => {
		const img = sampleImage();
		const spans = planSpans(img, BASE, img.length);
		const text = describeVerify(summarise(runVerify(device(img, { corruptAt: spans[1].address }).session, spans)));
		expect(text).not.toContain("match");
		expect(text).toContain("disagree");
		expect(text).toContain((spans[1].address).toString(16));
	});

	test("the request the host sends is one the device's own decoder accepts", () => {
		// rangeCrcRequest builds a payload; the session frames it. Round-trip it through the same
		// parseReport the mock device uses, so a framing change cannot pass unnoticed.
		const payload = rangeCrcRequest(BASE, 0x4000);
		expect(payload[0]).toBe(0x04);
		const dv = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
		expect(dv.getUint32(1, true)).toBe(BASE);
		expect(dv.getUint16(5, true)).toBe(0x4000);

		// and through a real session against a device that echoes the span it was asked about
		const img = sampleImage();
		const d = device(img);
		expect(d.session.rangeCrc(BASE, 0x4000)).toBe(crc16(img.subarray(0, 0x4000)));
		expect(d.seen).toEqual([{ address: BASE, length: 0x4000 }]);
	});

});
