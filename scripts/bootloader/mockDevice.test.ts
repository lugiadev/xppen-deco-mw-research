// origin: new — tests for the mock, each one pinned to the instruction it reproduces.
import { describe, expect, test } from "bun:test";

import {
	APP_BASE,
	ERASE_END,
	ERASE_PAGES,
	ERASE_START,
	FLASH_BASE,
	FlashModel,
	PAGE_SIZE,
	readStore,
} from "./flash";
import { encodeRange } from "./hexrecords";
import {
	buildFrame,
	crc16,
	eraseRequest,
	finalizeRequest,
	infoRequest,
	parseReport,
	programRequest,
	rangeCrcRequest,
	splitReports,
} from "./protocol";
import { ask, bytesEqual, freshDevice, send, stockApp, stockFlash, stockImage } from "./fixtures";

describe("command 1", () => {
	test("replies {1, 1, 0} — three bytes, status and state", () => {
		const device = freshDevice();
		const reply = send(device, infoRequest());
		expect(reply && [...reply]).toEqual([1, 1, 0]);
	});
});

describe("command 2", () => {
	test("replies a single byte 0x02 — the status byte at 0x08002D32 is never transmitted", () => {
		const device = freshDevice();
		const reply = send(device, eraseRequest());
		expect(reply && [...reply]).toEqual([2]);
	});

	test("erases exactly 111 pages from 0x08003800, ending at 0x0801F400", () => {
		const device = freshDevice();
		send(device, eraseRequest());
		for (let page = 0; page < ERASE_PAGES; page++) {
			const at = ERASE_START + page * PAGE_SIZE;
			expect(device.flash.read(at, 0x40).every((b) => b === 0xff)).toBe(true);
		}
		// The three pages above the window keep whatever they held: writable, never erasable again.
		expect(ERASE_END).toBe(0x0801f400);
		const above = device.flash.read(ERASE_END, PAGE_SIZE);
		expect(above.length).toBe(PAGE_SIZE);
	});

	test("wipes the boot-state store, including the record the same command just wrote", () => {
		const device = freshDevice();
		expect(readStore(device.flash.bytes).some((r) => r.valid && r.id === 1)).toBe(true);
		send(device, eraseRequest());
		expect(readStore(device.flash.bytes).filter((r) => r.valid)).toEqual([]);
		expect(device.store.find(1)).toBeNull();
	});

	test("keeps the bootloader and drops the application", () => {
		const device = freshDevice();
		send(device, eraseRequest());
		expect(bytesEqual(device.flash.read(FLASH_BASE, 0x40), stockFlash().read(FLASH_BASE, 0x40))).toBe(true);
		expect(device.flash.read(APP_BASE, 8).every((b) => b === 0xff)).toBe(true);
	});
});

describe("command 3", () => {
	test("writes a record stream word by word and answers {3}", () => {
		const device = freshDevice();
		const image = stockApp().subarray(0, 64);
		const encoded = encodeRange(APP_BASE, image, { chunk: 32 });
		const reply = send(device, programRequest(encoded.bytes));
		expect(reply && [...reply]).toEqual([3]);
		expect(bytesEqual(device.flash.read(APP_BASE, image.length), image)).toBe(true);
		expect(device.stats.programWords).toBe(image.length / 4);
	});

	test("a record whose sum8 is wrong is skipped, and the reply is still {3}", () => {
		const device = freshDevice();
		send(device, eraseRequest());
		const encoded = encodeRange(APP_BASE, new Uint8Array(64).fill(0x5a), { chunk: 32 });
		const broken = encoded.bytes.slice();
		const firstLength = broken[0] + 5; // the type-4 record
		broken[firstLength + broken[firstLength] + 4] ^= 0x01; // corrupt the second record's sum
		const reply = send(device, programRequest(broken));
		expect(reply && [...reply]).toEqual([3]);
		expect(device.stats.programSkipsSum).toBe(1);
		expect(device.flash.read(APP_BASE, 32).every((b) => b === 0xff)).toBe(true);
		expect(device.flash.read(APP_BASE + 32, 32).every((b) => b === 0x5a)).toBe(true);
	});

	test("a record addressing outside 0x08003800..0x08020000 is skipped and the reply is still {3}", () => {
		const device = freshDevice();
		const encoded = encodeRange(0x08000000, new Uint8Array(32).fill(0x5a), { chunk: 32 });
		const reply = send(device, programRequest(encoded.bytes));
		expect(reply && [...reply]).toEqual([3]);
		expect(device.stats.programSkipsRange).toBe(8);
		expect(bytesEqual(device.flash.read(0x08000000, 32), stockImage().subarray(0, 32))).toBe(true);
	});

	test("programming over non-blank flash raises PGERR, changes nothing, still answers {3}", () => {
		const device = freshDevice();
		const before = device.flash.read(APP_BASE, 32);
		// Complement the live bytes: every bit needs a 0-to-1 transition, so every word raises PGERR.
		const image = new Uint8Array(before.length);
		for (let i = 0; i < before.length; i++) image[i] = ~before[i] & 0xff;
		const encoded = encodeRange(APP_BASE, image, { chunk: 32 });
		const reply = send(device, programRequest(encoded.bytes));
		expect(reply && [...reply]).toEqual([3]);
		expect(device.stats.pgErr).toBe(8);
		expect(bytesEqual(device.flash.read(APP_BASE, 32), before)).toBe(true);
	});

	test("a record length that is not a multiple of four is padded from the stack", () => {
		const device = freshDevice();
		send(device, eraseRequest());
		const prefix = encodeRange(APP_BASE, new Uint8Array(4), { chunk: 32 }).bytes;
		const record = Uint8Array.of(2, 0x38, 0x04, 0x00, 0xaa, 0xbb, 0x00);
		record[6] = (0x100 - (record.subarray(0, 6).reduce((a, b) => (a + b) & 0xff, 0) & 0xff)) & 0xff;
		const stream = new Uint8Array(prefix.length + record.length);
		stream.set(prefix, 0);
		stream.set(record, prefix.length);
		send(device, programRequest(stream));
		expect(device.stats.programTailWords).toBe(1);
		// The tail of the word is stack residue, not 0xFF: the write cannot be trusted past `len`.
		expect([...device.flash.read(APP_BASE + 4, 4)]).toEqual([0xaa, 0xbb, 0x00, 0x00]);
	});
});

describe("command 4", () => {
	test("answers with the CRC of live flash, little-endian", () => {
		const device = freshDevice();
		const bytes = device.flash.read(APP_BASE, 0x100);
		const reply = send(device, rangeCrcRequest(APP_BASE, 0x100));
		const crc = crc16(bytes);
		expect(reply && [...reply]).toEqual([4, crc & 0xff, (crc >> 8) & 0xff]);
	});

	test("a 0x20000-byte request truncates to zero bytes and answers 0x0000", () => {
		const device = freshDevice();
		// The host builder refuses it, so the frame is assembled by hand exactly as the vendor tool
		// must have: address 0x08000000, length field truncated to 0 by the 16-bit read at 0x08002E1E.
		const payload = new Uint8Array(7);
		payload[0] = 4;
		new DataView(payload.buffer).setUint32(1, FLASH_BASE, true);
		new DataView(payload.buffer).setUint16(5, 0x20000 & 0xffff, true);
		const reply = send(device, payload);
		expect(reply && [...reply]).toEqual([4, 0, 0]);
	});
});

describe("command 5", () => {
	test("a valid vector table is silent and hands the device to the application", () => {
		const device = freshDevice();
		expect(send(device, finalizeRequest())).toBeNull();
		expect(device.mode).toBe("app");
		expect(device.enumerated).toBe("28BD:0936");
	});

	test("an erased application is silent too — silence is not evidence of a jump", () => {
		const device = freshDevice();
		send(device, eraseRequest());
		expect(send(device, finalizeRequest())).toBeNull();
		expect(device.mode).toBe("boot");
		expect(device.enumerated).toBe("28BD:FFF1");
	});

	test("a passing gate with a wild reset vector is the one-way door", () => {
		const device = freshDevice();
		device.flash.erasePage(APP_BASE);
		device.flash.programWord(APP_BASE, 0x200046c0); // plausible SP
		device.flash.programWord(APP_BASE + 4, 0x08000000); // even, unmapped, nonsense
		expect(device.gatePasses()).toBe(true);
		expect(send(device, finalizeRequest())).toBeNull();
		expect(device.mode).toBe("app");
	});
});

describe("the decoder", () => {
	test("an unknown command produces no reply at all", () => {
		const device = freshDevice();
		expect(send(device, Uint8Array.of(9))).toBeNull();
		expect(device.stats.replies["9"]).toBeUndefined();
	});

	test("the index is never cleared by a completed frame, so every frame needs its SOF", () => {
		const device = freshDevice();
		const report = (frame: Uint8Array, pad: number) => {
			const r = new Uint8Array(64).fill(pad);
			r.set(frame, 0);
			return r;
		};
		const frame = buildFrame(infoRequest());
		expect(parseReport(device.send(report(frame, 0xff))!)).not.toBeNull();
		// Same frame without its SOF: appended to the completed frame's bytes, CRC cannot match.
		expect(device.send(report(frame.subarray(1), 0xff))).toBeNull();
		expect(device.stats.framesRejected).toBe(1);
		// With its SOF the accumulator restarts and the frame is accepted again.
		expect(parseReport(device.send(report(frame, 0xff))!)).not.toBeNull();
	});

	test("one report carries at most one frame: the rest is discarded after dispatch", () => {
		const device = freshDevice();
		const a = buildFrame(infoRequest());
		const b = buildFrame(rangeCrcRequest(APP_BASE, 0x10));
		const report = new Uint8Array(64).fill(0x01);
		report.set(a, 0);
		report.set(b, a.length);
		const reply = device.send(report);
		const parsed = reply ? parseReport(reply) : null;
		expect(parsed && [...parsed]).toEqual([1, 1, 0]);
		expect(device.stats.framesDispatched).toBe(1);
		expect(device.stats.replies["4"]).toBeUndefined();
	});

	test("the accumulator wraps at 1000 bytes and the frame is rejected, not dispatched", () => {
		const device = freshDevice();
		// buildFrame refuses this on the host side, so the oversized body is assembled by hand.
		const body = new Uint8Array(1400).fill(0x41);
		body[0] = 1;
		const crc = crc16(body.subarray(0, 1200));
		body[1200] = crc & 0xff;
		body[1201] = (crc >> 8) & 0xff;
		const framed = new Uint8Array(1204);
		framed[0] = 0x01;
		framed.set(body.subarray(0, 1202), 1);
		framed[1203] = 0x04;
		for (const report of splitReports(framed)) device.send(report);
		expect(device.stats.accumulatorWraps).toBeGreaterThan(0);
		expect(device.stats.framesDispatched).toBe(0);
	});

	test("the TX buffer is not cleared, so a short reply rides behind a longer one", () => {
		const device = freshDevice();
		expect(send(device, infoRequest())?.length).toBe(3);
		const erase = device.send(splitReports(buildFrame(eraseRequest()))[0])!;
		const tail = erase.subarray(5);
		expect(tail.some((b) => b !== 0x01)).toBe(true);
		expect([...parseReport(erase)!]).toEqual([2]);
	});

	test("a full OUT ring drops reports without telling anyone", () => {
		const device = freshDevice({ ringDepth: 2 });
		const report = splitReports(buildFrame(infoRequest()))[0];
		device.enqueue(report);
		device.enqueue(report);
		device.enqueue(report);
		expect(device.stats.reportsDropped).toBe(1);
		device.pump();
		expect(device.stats.framesDispatched).toBe(1);
	});
});

describe("the boot state", () => {
	test("a power cycle with a valid state-1 record and a passable gate boots the app", () => {
		expect(freshDevice().powerCycle()).toBe("app");
	});

	test("an erased store means state 0 and the bootloader stays up", () => {
		const device = freshDevice();
		send(device, eraseRequest());
		device.mode = "app";
		expect(device.powerCycle()).toBe("boot");
		expect(device.enumerated).toBe("28BD:FFF1");
	});

	test("an older record wins when the newer one's marker could not be cleared", () => {
		// The live id-1 record sits at page 1 slot 18 (0x0801C240); its marker byte is the last byte
		// of the word at 0x0801C25C. Write-protect that word: the delete half of the write fails, the
		// append succeeds, and sub_80026D0 still returns the OLD record because it returns the first
		// valid match.
		const markerWord = 0x0801c25c;
		const flash = new FlashModel(stockImage(), { wrpErr: (a) => a === markerWord });
		const device = freshDevice({ flash });
		const empty = device.store.findEmpty();
		expect(empty).toBe(20);
		const fresh = new Uint8Array(12);
		fresh[0] = 1;
		const written = device.store.write(1, fresh);
		expect(written.invalidated).toBe(0);
		expect(written.slot).toBe(20);
		expect(device.store.find(1)?.slot).toBe(18);
	});
});
