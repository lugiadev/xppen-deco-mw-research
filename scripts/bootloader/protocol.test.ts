// origin: new — tests for the frame layer, checked against the bytes in the artifact.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import {
	ACCUMULATOR_LIMIT,
	CMD,
	EOF,
	ESC,
	REPORT_SIZE,
	SOF,
	buildFrame,
	crc16,
	crc16Reference,
	eraseRequest,
	escapePayload,
	finalizeRequest,
	infoRequest,
	nibbleTable,
	parseEraseReply,
	parseInfoReply,
	parseProgramReply,
	parseRangeCrcReply,
	parseReport,
	programRequest,
	rangeCrcRequest,
	splitReports,
	unescapePayload,
} from "./protocol";

const BLOB = fileURLToPath(new URL("../../artifacts/blobs/deco-mw/ic902-main-f6e8eb565043.bin", import.meta.url));

describe("CRC-16/XMODEM as the bootloader computes it", () => {
	test("the regenerated nibble table equals the 32 bytes at 0x0800324A", () => {
		// The image is mapped at 0x08000000, so file offset = address - base.
		const blob = readFileSync(BLOB);
		const fromImage: number[] = [];
		for (let i = 0; i < 16; i++) fromImage.push(blob.readUInt16LE(0x324a + i * 2));
		expect(fromImage).toEqual([...nibbleTable()]);
	});

	test("the check value is 0x31C3", () => {
		expect(crc16(new TextEncoder().encode("123456789"))).toBe(0x31c3);
	});

	test("the table walk and the bitwise reference agree on arbitrary input", () => {
		let seed = 0x12345678;
		const next = () => {
			seed = (seed * 1103515245 + 12345) & 0x7fffffff;
			return seed;
		};
		for (let round = 0; round < 64; round++) {
			const bytes = new Uint8Array(next() % 200);
			for (let i = 0; i < bytes.length; i++) bytes[i] = next() & 0xff;
			expect(crc16(bytes)).toBe(crc16Reference(bytes));
		}
	});

	test("an empty range hashes to zero, which is why a truncated command 4 answers 0x0000", () => {
		expect(crc16(new Uint8Array(0))).toBe(0);
	});
});

describe("escaping", () => {
	test("0x01, 0x04 and 0x10 are escaped with 0x10; 0x00, 0x02 and 0xFF are not", () => {
		const input = Uint8Array.of(0x00, 0x01, 0x02, 0x04, 0x0f, 0x10, 0x11, 0xff);
		expect([...escapePayload(input)]).toEqual([
			0x00, 0x10, 0x01, 0x02, 0x10, 0x04, 0x0f, 0x10, 0x10, 0x11, 0xff,
		]);
	});

	test("unescape restores the input and carries a pending escape across a chunk boundary", () => {
		const input = Uint8Array.of(0x01, 0x04, 0x10, 0x00, 0xff);
		const escaped = escapePayload(input);
		const whole = unescapePayload(escaped);
		expect([...whole.bytes]).toEqual([...input]);
		expect(whole.pending).toBe(false);

		const cut = escaped.length - 2;
		const first = unescapePayload(escaped.subarray(0, cut));
		const second = unescapePayload(escaped.subarray(cut), first.pending);
		expect([...first.bytes, ...second.bytes]).toEqual([...input]);
	});
});

describe("frames", () => {
	test("a frame is SOF, escaped payload+crc, EOF — and parses back", () => {
		const payload = Uint8Array.of(CMD.rangeCrc, 0x10, 0x01, 0x04, 0x00, 0xff, 0xff);
		const frame = buildFrame(payload);
		expect(frame[0]).toBe(SOF);
		expect(frame[frame.length - 1]).toBe(EOF);
		const report = splitReports(frame)[0];
		expect(report.length).toBe(REPORT_SIZE);
		const parsed = parseReport(report);
		expect(parsed && [...parsed]).toEqual([...payload]);
	});

	test("a payload byte that equals the terminator does not end the frame", () => {
		const payload = Uint8Array.of(CMD.program, 0x04, 0x04, 0x04, 0x04);
		const parsed = parseReport(splitReports(buildFrame(payload))[0]);
		expect(parsed && [...parsed]).toEqual([...payload]);
	});

	test("a corrupted byte is rejected, never dispatched", () => {
		const frame = buildFrame(infoRequest());
		frame[2] ^= 0x01;
		expect(parseReport(splitReports(frame)[0])).toBeNull();
	});

	test("trailing stale bytes after the terminator are ignored", () => {
		const report = new Uint8Array(REPORT_SIZE).fill(0xff);
		report.set(buildFrame(eraseRequest()), 0);
		expect([...parseReport(report)!]).toEqual([CMD.erase]);
	});

	test("the encoder refuses a payload the accumulator would wrap, and allows the exact ceiling", () => {
		// The reset at 0x08002C2E happens before a byte is stored, so 1000 accumulated bytes still
		// complete and the 1001st is the one that corrupts the frame.
		expect(() => buildFrame(new Uint8Array(ACCUMULATOR_LIMIT - 2))).not.toThrow(); // body = 1000
		expect(() => buildFrame(new Uint8Array(ACCUMULATOR_LIMIT - 1))).toThrow(); // body = 1001
	});

	test("reports are 64 bytes and cover the frame exactly", () => {
		const payload = new Uint8Array(200);
		const frame = buildFrame(payload);
		const reports = splitReports(frame);
		expect(reports.length).toBe(Math.ceil(frame.length / REPORT_SIZE));
		for (const report of reports) expect(report.length).toBe(REPORT_SIZE);
	});

	test("a frame split across reports parses when the host reassembles", () => {
		const payload = new Uint8Array(180).fill(0x41);
		const frame = buildFrame(payload);
		const reports = splitReports(frame);
		expect(reports.length).toBeGreaterThan(1);
		// The device keeps its accumulator across reports; the host does the same for a reply that
		// arrives split, which this mirrors by concatenating the report bodies.
		const joined = new Uint8Array(reports.length * REPORT_SIZE);
		reports.forEach((r, i) => joined.set(r, i * REPORT_SIZE));
		const parsed = parseReport(joined);
		expect(parsed?.length).toBe(180);
	});
});

describe("payloads", () => {
	test("command 4 carries a 32-bit address and a 16-bit length, little-endian", () => {
		const payload = rangeCrcRequest(0x0801c000, 0x400);
		expect([...payload]).toEqual([4, 0x00, 0xc0, 0x01, 0x08, 0x00, 0x04]);
	});

	test("a 128 KiB request is refused by the host instead of truncating on the device", () => {
		expect(() => rangeCrcRequest(0x08000000, 0x20000)).toThrow();
	});

	test("replies are parsed with their real widths", () => {
		expect(parseInfoReply(Uint8Array.of(1, 1, 0))).toEqual({ cmd: 1, status: 1, state: 0 });
		expect(parseRangeCrcReply(Uint8Array.of(4, 0x34, 0x12))).toBe(0x1234);
		expect(() => parseEraseReply(Uint8Array.of(2))).not.toThrow();
		expect(() => parseProgramReply(Uint8Array.of(3))).not.toThrow();
	});

	test("a reply with a status byte where there is none is rejected", () => {
		// The byte the firmware writes at payload[1] for commands 2, 3 and 5 is outside the length
		// (0x08002D1C sets R4 = 1), so a two-byte payload is a protocol error and must not be
		// silently accepted as {cmd, status}.
		expect(() => parseEraseReply(Uint8Array.of(2, 2))).toThrow();
		expect(() => parseProgramReply(Uint8Array.of(3, 3))).toThrow();
	});

	test("command builders emit exactly one command byte", () => {
		expect([...infoRequest()]).toEqual([1]);
		expect([...eraseRequest()]).toEqual([2]);
		expect([...finalizeRequest()]).toEqual([5]);
		expect([...programRequest(Uint8Array.of(0xaa, 0xbb))]).toEqual([3, 0xaa, 0xbb]);
	});

	test("the escape byte itself is in the escape set", () => {
		expect([...escapePayload(Uint8Array.of(ESC))]).toEqual([ESC, ESC]);
	});
});
