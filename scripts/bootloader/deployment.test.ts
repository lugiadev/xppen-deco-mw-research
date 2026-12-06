// origin: new — tests for the deployment transaction against the mock.
import { describe, expect, test } from "bun:test";

import { APP_BASE, ERASE_END, STORE_BASE, readStore } from "./flash";
import { encodeRange } from "./hexrecords";
import { blankCrc, deploy, preflight, type DeployPlan } from "./deployment";
import { MockTransport, type Transport } from "./transport";
import { buildFrame, crc16, parseReport, programRequest } from "./protocol";
import { freshDevice, stockApp } from "./fixtures";

function plan(overrides: Partial<DeployPlan> = {}): DeployPlan {
	return { start: APP_BASE, image: stockApp(), erase: true, requireErasable: true, ...overrides };
}

describe("preflight", () => {
	test("the stock application passes every offline check", () => {
		expect(preflight(plan()).every((s) => s.ok)).toBe(true);
	});

	test("an unaligned length is refused", () => {
		const steps = preflight(plan({ image: stockApp().subarray(0, 30) }));
		expect(steps.find((s) => s.name === "aligned-length")?.ok).toBe(false);
	});

	test("an image that reaches above the erase window is refused", () => {
		const steps = preflight(plan({ start: 0x0801e000, image: new Uint8Array(0x2000) }));
		expect(steps.find((s) => s.name === "inside-erase-window")?.ok).toBe(false);
	});

	test("a stack pointer that fails the gate is refused before anything is sent", () => {
		const image = stockApp();
		new DataView(image.buffer, image.byteOffset, 8).setUint32(0, 0x10000000, true);
		const steps = preflight(plan({ image }));
		expect(steps.find((s) => s.name === "stack-pointer-gate")?.ok).toBe(false);
	});

	test("a reset vector outside the image is refused", () => {
		const image = stockApp();
		new DataView(image.buffer, image.byteOffset, 8).setUint32(4, 0x08000001, true);
		const steps = preflight(plan({ image }));
		expect(steps.find((s) => s.name === "reset-vector")?.ok).toBe(false);
	});
});

describe("the transaction", () => {
	test("erase, program, verify, finalize ends with the application running", () => {
		const device = freshDevice();
		const result = deploy(plan(), new MockTransport(device));
		expect(result.steps.filter((s) => !s.ok)).toEqual([]);
		expect(result.ok).toBe(true);
		expect(device.mode).toBe("app");
		// The image is byte-exact, which only the CRC comparison can say — not the {3} acknowledgements.
		expect(device.flash.read(APP_BASE, plan().image.length)).toEqual(plan().image);
	});

	test("the store page is fingerprinted before the erase, and the fingerprint is not a backup", () => {
		const device = freshDevice();
		const before = device.flash.read(STORE_BASE, 0x400);
		const result = deploy(plan(), new MockTransport(device));
		expect(result.storeCrcBefore).toBe(crc16(before));
		const after = device.flash.read(STORE_BASE, 0x400);
		expect(crc16(after)).not.toBe(result.storeCrcBefore!);
		// The stock slots are blank; what is left is command 5's own record plus the one the modelled
		// application writes when it arms the latch.
		const live = readStore(device.flash.bytes).filter((r) => r.valid && r.slot < 32);
		expect(live.map((r) => r.id)).toEqual([1]);
		expect(live[0].data[0]).toBe(1);
		expect(after.subarray(0x80).every((b) => b === 0xff)).toBe(true);
	});

	test("the erase is verified against the CRC of a blank page", () => {
		const device = freshDevice();
		const result = deploy(plan({ image: stockApp().subarray(0, 0x4000) }), new MockTransport(device));
		expect(result.steps.some((s) => s.name === "erase-blank-check" && s.ok)).toBe(true);
		expect(blankCrc(0x4000)).toBe(crc16(new Uint8Array(0x4000).fill(0xff)));
	});

	test("programming without an erase is caught at the first verify", () => {
		const device = freshDevice();
		// Same vector table, different body: the gate still passes, every word needs 0-to-1.
		const image = stockApp();
		for (let i = 8; i < image.length; i++) image[i] = ~image[i] & 0xff;
		const result = deploy(plan({ image, erase: false }), new MockTransport(device));
		expect(result.ok).toBe(false);
		expect(result.stoppedAt).toBe("verify-span");
		expect(device.stats.pgErr).toBeGreaterThan(0);
	});

	test("a device that is not in the bootloader is refused before a frame is sent", () => {
		const device = freshDevice();
		device.mode = "app";
		const result = deploy(plan(), new MockTransport(device));
		expect(result.stoppedAt).toBe("bootloader-present");
		expect(device.stats.reportsIn).toBe(0);
	});

	test("a dropped OUT report costs the frame and the transaction stops at it", () => {
		class DropNth implements Transport {
			private inner: MockTransport;
			private seen = 0;
			constructor(device: ReturnType<typeof freshDevice>, private readonly dropAt: number) {
				this.inner = new MockTransport(device);
			}
			send(frame: Uint8Array): void {
				this.seen++;
				if (this.seen === this.dropAt) return;
				this.inner.send(frame);
			}
			poll(): Uint8Array | null {
				return this.inner.poll();
			}
			identity(): string {
				return this.inner.identity();
			}
		}
		const device = freshDevice();
		const result = deploy(plan(), new DropNth(device, 12));
		expect(result.ok).toBe(false);
		expect(result.stoppedAt).toBe("program");
	});

	test("finalize is silent whether or not it jumped, so only re-enumeration is evidence", () => {
		const device = freshDevice();
		const result = deploy(plan({ erase: true, image: new Uint8Array(0) }), new MockTransport(device));
		expect(result.ok).toBe(false);
		expect(result.stoppedAt).toBe("finalize");
		expect(result.steps.at(-1)?.detail).toContain("still enumerating");
	});

	test("a record can be restored into a blank slot and read back by CRC (id 5, no competition)", () => {
		const device = freshDevice({ appRearmsLatch: false });
		deploy(plan({ image: stockApp().subarray(0, 0x1000) }), new MockTransport(device));
		expect(device.powerCycle()).toBe("boot");
		const record = new Uint8Array(12);
		record[0] = 1;
		const result = deploy(
			plan({
				image: stockApp().subarray(0, 0x1000),
				erase: false,
				restoreRecords: [{ id: 5, data: record, slot: 18 }],
			}),
			new MockTransport(device),
		);
		expect(result.steps.filter((s) => !s.ok)).toEqual([]);
		expect(device.store.find(5)?.slot).toBe(18);
	});

	test("restoring id 1 into a high slot is shadowed by the record command 5 appends", () => {
		const device = freshDevice({ appRearmsLatch: false });
		deploy(plan({ image: stockApp().subarray(0, 0x1000) }), new MockTransport(device));
		expect(device.powerCycle()).toBe("boot");
		const record = new Uint8Array(12);
		record[0] = 1;
		const result = deploy(
			plan({
				image: stockApp().subarray(0, 0x1000),
				erase: false,
				restoreRecords: [{ id: 1, data: record, slot: 18 }],
			}),
			new MockTransport(device),
		);
		expect(result.ok).toBe(true);
		// The restore wrote 0x0801C240 and read it back by CRC, and the reader still returns slot 0:
		// command 5 appended its own id-1 record at the first empty slot afterwards, and the reader
		// takes the first valid match (0x080026FA).
		expect(result.steps.some((s) => s.name === "restore-record" && s.ok)).toBe(true);
		expect(device.store.find(1)?.slot).toBe(0);
		expect(readStore(device.flash.bytes).find((r) => r.slot === 18 && r.valid)).toBeDefined();
	});

	test("restoring into a slot that is not blank is refused", () => {
		const device = freshDevice();
		const record = new Uint8Array(12);
		record[0] = 1;
		const result = deploy(
			plan({ erase: false, image: stockApp().subarray(0, 0x1000), restoreRecords: [{ id: 1, data: record, slot: 18 }] }),
			new MockTransport(device),
		);
		expect(result.stoppedAt).toBe("restore-record");
		expect(result.steps.at(-1)?.detail).toContain("not blank");
	});

	test("a 0x20000-byte range query answers 0x0000 — the vendor tool's recorded failure", () => {
		const device = freshDevice();
		const transport = new MockTransport(device);
		const payload = new Uint8Array(7);
		payload[0] = 4;
		new DataView(payload.buffer).setUint32(1, 0x08000000, true);
		new DataView(payload.buffer).setUint16(5, 0x20000 & 0xffff, true);
		transport.send(buildFrame(payload));
		const reply = parseReport(transport.poll()!);
		// A zero-length CRC is 0x0000 — exactly what XA-e9f12ebab458 recorded as
		// "Device range CRC: 0x0000" for the whole 128 KiB.
		expect(reply && [...reply]).toEqual([4, 0, 0]);
	});

	test("the raw ack for a program frame is {3} and carries no write result", () => {
		const device = freshDevice();
		const encoded = encodeRange(APP_BASE, stockApp().subarray(0, 64), { chunk: 32 });
		const transport = new MockTransport(device);
		transport.send(buildFrame(programRequest(encoded.bytes)));
		expect(transport.poll()).not.toBeNull();
		expect(device.stats.replies["3"]).toBe(1);
	});

	test("a whole-image frame is refused by the host before it can wrap the decoder", () => {
		const stream = encodeRange(APP_BASE, stockApp(), { chunk: 32 });
		expect(() => buildFrame(programRequest(stream.bytes))).toThrow();
		// The transaction never builds one: it cuts on record boundaries under the frame budget.
		const firstFrame = stream.parts.slice(0, 24).map((p) => p.bytes);
		const size = firstFrame.reduce((n, p) => n + p.length, 0);
		expect(size).toBeLessThan(1000);
	});

	test("erase covers the store: the stock records are gone and nothing on the wire brings them back", () => {
		const device = freshDevice();
		const ids = [4, 2, 1];
		expect(ids.map((id) => device.store.find(id)?.slot)).toEqual([5, 9, 18]);
		const result = deploy(plan({ image: stockApp().subarray(0, 0x1000) }), new MockTransport(device));
		expect(result.ok).toBe(true);
		// The version record (id 4) and the calibration record (id 2) were erased. Command 5 wrote a
		// state-0 record at slot 0; the modelled application then re-armed the latch at slot 1 (which
		// is what invalidates slot 0), so the reader returns slot 1 with state 1.
		expect(device.store.find(4)).toBeNull();
		expect(device.store.find(2)).toBeNull();
		const latch = device.store.find(1)!;
		expect(latch.slot).toBe(1);
		expect(latch.data[0]).toBe(1);
		expect(ERASE_END).toBeGreaterThan(STORE_BASE);
	});
});
