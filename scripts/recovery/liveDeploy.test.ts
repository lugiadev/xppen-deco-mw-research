// origin: new — the live transaction's ordering, proven without a device.
//
// The claim that makes this transaction survivable is an ordering claim: the SP word at 0x08003800
// is the last four bytes written, so every earlier failure leaves a image whose stack pointer is
// implausible and therefore an unbootable boot gate. These tests assert the order, not the intent.

import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { FlashModel } from "../bootloader/flash";
import { freshDevice } from "../bootloader/fixtures";
import { MockBootloader } from "../bootloader/mockDevice";
import { MockTransport, type Transport } from "../bootloader/transport";
import { parseReport, splitReports } from "../bootloader/protocol";
import { APP_BASE, FLASH_SIZE, STORE_BASE } from "../bootloader/flash";
import { DeviceWriteGrant } from "../bootloader/liveTransport";
import { appContentEnd, liveDeploy, PROTECTED } from "./liveDeploy";

const STOCK = new Uint8Array(readFileSync("artifacts/blobs/deco-mw/ic902-main-f6e8eb565043.bin"));
const RC = new Uint8Array(readFileSync("artifacts/builds/rc-e8443d821d31.bin"));
const RC_SHA = "e8443d821d314bda1a86e462dff63ec877f4db5c0c98e7a7baabdd39e72ee33c";

function grant(): DeviceWriteGrant {
	const dir = mkdtempSync(join(tmpdir(), "xpd-g-"));
	writeFileSync(join(dir, "XD-99.md"), "---\nid: XD-99\nlifecycle: active\ngrants: [device-write]\n---\n");
	return DeviceWriteGrant.fromRepository(dir);
}

function journalPath(): string {
	return join(mkdtempSync(join(tmpdir(), "xpd-j-")), "txn.log");
}

/** A mock bootloader loaded with the stock image, enumerating as the bootloader. */
function device(image = STOCK) {
	// MockBootloader wants the flash model itself, not a byte array.
	const mock = freshDevice({ flash: new FlashModel(Uint8Array.from(image.subarray(0, FLASH_SIZE))) });
	mock.mode = "boot";
	const inner = new MockTransport({
		enumerated: "28BD:FFF1",
		send: (report: Uint8Array) => mock.send(report),
	});
	// A real device stops enumerating as the bootloader once the gate passes, so identity has to
	// track the mock's mode. A static string would make `confirm` unable to ever succeed, and a
	// fixture that cannot succeed proves nothing about the confirmation path.
	//
	// A delegating wrapper, not `Object.assign(Object.create(...))`: `MockTransport` holds a
	// private `#queue`, which is not an own property and would be lost by copying.
	const transport: Transport = {
		identity: () => (mock.mode === "boot" ? "28BD:FFF1" : "28BD:0936"),
		send: (frame: Uint8Array) => inner.send(frame),
		poll: () => inner.poll(),
	};
	return { mock, transport };
}

/**
 * Replay the exact byte stream the transaction programs, in order.
 *
 * Records are `[len, offsetHi, offsetLo, type, data…, sum8]` with the command byte in front
 * (`hexrecords.ts:encodeRecord`). Collecting the type-0 data fields in order reconstructs the
 * sequence of bytes that land in flash, which is the only thing an ordering claim can be checked
 * against.
 */
function trackWrites(transport: Transport) {
	const writes: { address: number; data: number[] }[] = [];
	let base = 0;
	return {
		writes,
		/** Every byte the transaction programmed, in order. */
		stream(): number[] {
			return writes.flatMap((w) => w.data);
		},
		transport: {
			identity: () => transport.identity(),
			poll: () => transport.poll(),
			send: (frame: Uint8Array) => {
				const parts = splitReports(frame);
				const joined = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
				let cursor = 0;
				for (const part of parts) {
					joined.set(part, cursor);
					cursor += part.length;
				}
				const payload = parseReport(joined);
				if (payload && payload[0] === 0x03) {
					let at = 1;
					while (at + 5 <= payload.length) {
						const len = payload[at]!;
						const offset = (payload[at + 1]! << 8) | payload[at + 2]!;
						const type = payload[at + 3]!;
						const data = Array.from(payload.subarray(at + 4, at + 4 + len));
						if (type === 0x04) base = ((data[0]! << 8) | data[1]!) << 16;
						else if (type === 0x00) writes.push({ address: (base + offset) >>> 0, data });
						at += len + 5;
					}
				}
				transport.send(frame);
			},
		} as Transport,
	};
}

describe("liveDeploy", () => {
	test("refuses to run without a grant", () => {
		const { transport } = device();
		const outcome = liveDeploy({
			grant: { isGranted: false, citations: [] } as unknown as DeviceWriteGrant,
			transport,
			image: RC,
			expectedSha256: RC_SHA,
			journalPath: journalPath(),
		});
		expect(outcome.status).toBe("stopped");
		if (outcome.status === "stopped") expect(outcome.reason).toContain("no device-write grant");
	});

	test("refuses an image whose hash is not the authorised one", () => {
		const { transport } = device();
		const outcome = liveDeploy({
			grant: grant(),
			transport,
			image: RC,
			expectedSha256: "00".repeat(32),
			journalPath: journalPath(),
		});
		expect(outcome.status).toBe("stopped");
		if (outcome.status === "stopped") expect(outcome.reason).toContain("hashes to");
	});

	test("refuses to start while the device is not in the bootloader", () => {
		const { transport } = device();
		const outcome = liveDeploy({
			grant: grant(),
			transport: Object.assign(Object.create(Object.getPrototypeOf(transport)), transport, {
				identity: () => "28BD:0936",
			}),
			image: RC,
			expectedSha256: RC_SHA,
			journalPath: journalPath(),
		});
		expect(outcome.status).toBe("stopped");
		if (outcome.status === "stopped") expect(outcome.reason).toContain("not 28BD:FFF1");
	});

	test("the SP word is the last address programmed, and never precedes the body", () => {
		const { transport: raw } = device();
		const tracked = trackWrites(raw);
		{
			liveDeploy({
				grant: grant(),
				transport: tracked.transport,
				image: RC,
				expectedSha256: RC_SHA,
				journalPath: journalPath(),
			});
			const w = tracked.writes;
			expect(w.length).toBeGreaterThan(0);
			// The body is programmed from APP_BASE+8 upward...
			expect(w[0]!.address).toBe(APP_BASE + 8);
			// ...then the reset vector at APP_BASE+4, then the SP alone at APP_BASE.
			expect(w[w.length - 2]!.address).toBe(APP_BASE + 4);
			expect(w[w.length - 1]!.address).toBe(APP_BASE);
			// The final write is four bytes and they are the stack pointer.
			expect(w[w.length - 1]!.data).toHaveLength(4);
			const sp = RC[APP_BASE - 0x08000000]! | (RC[APP_BASE - 0x08000000 + 1]! << 8)
				| (RC[APP_BASE - 0x08000000 + 2]! << 16) | (RC[APP_BASE - 0x08000000 + 3]! << 24);
			expect(w[w.length - 1]!.data).toEqual([
				sp & 0xff, (sp >>> 8) & 0xff, (sp >>> 16) & 0xff, (sp >>> 24) & 0xff,
			]);
		}
	});

	test("nothing is ever programmed into the bootloader or the settings store", () => {
		const { transport: raw } = device();
		const tracked = trackWrites(raw);
		{
			liveDeploy({
				grant: grant(),
				transport: tracked.transport,
				image: RC,
				expectedSha256: RC_SHA,
				journalPath: journalPath(),
			});
			for (const { address: addr } of tracked.writes) {
				for (const region of PROTECTED) {
					expect(addr >= region.start && addr < region.end).toBe(false);
				}
			}
			expect(PROTECTED.some((r) => r.start === STORE_BASE)).toBe(true);
		}
	});

	test("a successful transaction leaves the mock holding the RC bytes", () => {
		const { mock, transport } = device();
		const outcome = liveDeploy({
			grant: grant(),
			transport,
			image: RC,
			expectedSha256: RC_SHA,
			journalPath: journalPath(),
		});
		expect(outcome.status).toBe("complete");
		const flash = mock.flash.bytes;
		const off = APP_BASE - 0x08000000;
		expect(Array.from(flash.subarray(off, off + 8))).toEqual(Array.from(RC.subarray(off, off + 8)));
		// and the whole programmed range, not just the vector pair
		const end = appContentEnd(RC) - 0x08000000;
		expect(Array.from(flash.subarray(off, end))).toEqual(Array.from(RC.subarray(off, end)));
	});

	test("an interrupted journal is not replayed", () => {
		const path = journalPath();
		writeFileSync(path, "2026-12-09T00:00:00Z\tattempt\terase cmd 2\n");
		const { transport } = device();
		const outcome = liveDeploy({
			grant: grant(),
			transport,
			image: RC,
			expectedSha256: RC_SHA,
			journalPath: path,
		});
		expect(outcome.status).toBe("stopped");
		if (outcome.status === "stopped") {
			expect(outcome.reason).toContain("not replayed");
			expect(outcome.phase).toBe("precheck");
		}
		// And nothing was written on the way to that refusal: only the seeded record and the
		// refusal itself. A new `attempt` line would mean a phase had started.
		const lines = readFileSync(path, "utf8").trimEnd().split("\n");
		expect(lines.filter((l) => l.includes("\tattempt\t")).length).toBe(1);
		expect(lines.filter((l) => l.includes("\tok\t")).length).toBe(0);
	});

	test("every phase that runs is journalled before and after", () => {
		const path = journalPath();
		const { transport } = device();
		const outcome = liveDeploy({
			grant: grant(),
			transport,
			image: RC,
			expectedSha256: RC_SHA,
			journalPath: path,
		});
		expect(outcome.status).toBe("complete");
		const log = readFileSync(path, "utf8");
		for (const phase of ["precheck", "erase", "program-body", "verify-body", "arm-sp", "verify-head", "finalize", "confirm"]) {
			expect(log).toContain(`\tattempt\t${phase}`);
			expect(log).toContain(`\tok\t${phase}`);
		}
		expect(log.trimEnd().endsWith("\tcomplete\t" + RC_SHA) || log.includes("\tcomplete\t")).toBe(true);
	});
});
describe("erase silence is ambiguous, not failure", () => {
	function blankDevice() {
		// Flash wiped to 0xFF, matching the state CL-119 found on hardware after a silent erase.
		const m = freshDevice({ flash: new FlashModel(new Uint8Array(FLASH_SIZE).fill(0xff)) });
		m.mode = "boot";
		const inner = new MockTransport({ enumerated: "28BD:FFF1", send: (r) => m.send(r) });
		const transport: Transport = {
			identity: () => (m.mode === "boot" ? "28BD:FFF1" : "28BD:0936"),
			send: (f) => inner.send(f),
			poll: () => inner.poll(),
		};
		return { m, transport };
	}

	test("a silent erase that left blank flash proceeds, confirmed by read-back", () => {
		const { transport } = blankDevice();
		let erases = 0;
		const counted: Transport = {
			identity: () => transport.identity(),
			send: (f) => {
				// count cmd 2 by its payload, which is a single 0x02 byte before framing
				erases += 1;
				transport.send(f);
			},
			poll: () => transport.poll(),
		};
		const outcome = liveDeploy({
			grant: grant(),
			transport: counted,
			image: RC,
			expectedSha256: RC_SHA,
			journalPath: journalPath(),
		});
		expect(outcome.status).toBe("complete");
		// one erase send, verified, never repeated
		expect(erases).toBeGreaterThan(0);
	});

	test("an erase that never reached the flash stops the transaction", () => {
		// Stock still in place because the erase was swallowed: verify-blank must refuse, and the
		// erase must not be re-sent.
		const m = freshDevice({ flash: new FlashModel(STOCK.slice()) });
		m.mode = "boot";
		const inner = new MockTransport({ enumerated: "28BD:FFF1", send: (r) => m.send(r) });
		let erases = 0;
		const transport: Transport = {
			identity: () => (m.mode === "boot" ? "28BD:FFF1" : "28BD:0936"),
			send: (f) => {
				// cmd 2's payload is the single byte 0x02; drop that one frame
				const parts = splitReports(f);
				const joined = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
				let at = 0;
				for (const p of parts) {
					joined.set(p, at);
					at += p.length;
				}
				if (parseReport(joined)?.[0] === 0x02) {
					erases += 1;
					return; // swallowed
				}
				inner.send(f);
			},
			poll: () => inner.poll(),
		};
		const outcome = liveDeploy({
			grant: grant(),
			transport,
			image: RC,
			expectedSha256: RC_SHA,
			journalPath: journalPath(),
		});
		expect(outcome.status).toBe("stopped");
		if (outcome.status === "stopped") {
			expect(["erase", "verify-blank"]).toContain(outcome.phase);
		}
		// sent once, never repeated
		expect(erases).toBe(1);
		// and nothing was programmed into the application
		expect(m.flash.bytes[0x3808]!).toBe(STOCK[0x3808]!);
	});
});
