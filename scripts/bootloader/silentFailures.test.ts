// origin: new — the silent-failure matrix, executable.
//
// Each test here is one row of the table in
// specs/results/2026-12-08-tb1-framed-protocol/README.md. Every row has the same shape:
//
//   a host that sends the frames and ignores the replies believes the flash worked;
//   the device is in a different state than the host believes;
//   a host that reads command 4 over the span either sees it or does not.
//
// The "naive" host below is deliberately the best-behaved host that still trusts the protocol: it
// checks nothing, keeps no state, and treats silence as transport noise. That is what the vendor CLI
// must be doing, because the protocol gives it nothing else to check.

import { describe, expect, test } from "bun:test";

import { APP_BASE, FlashModel, readStore } from "./flash";
import { blankCrc, deploy, programFrames, type DeployPlan } from "./deployment";
import { MockTransport } from "./transport";
import {
	buildFrame,
	eraseRequest,
	finalizeRequest,
	programRequest,
	parseRangeCrcReply,
	parseReport,
	rangeCrcRequest,
} from "./protocol";
import { freshDevice, send, stockApp, stockImage } from "./fixtures";
import { RECORD, encodeRange, encodeRecord } from "./hexrecords";

interface NaiveResult {
	framesSent: number;
	repliesSeen: number;
}

/** What a host does when it believes the acknowledgements. It never reads a CRC. */
function naiveDeploy(device: ReturnType<typeof freshDevice>, plan: DeployPlan): NaiveResult {
	const transport = new MockTransport(device);
	const push = (payload: Uint8Array): boolean => {
		transport.send(buildFrame(payload));
		return transport.poll() !== null;
	};
	let framesSent = 0;
	let repliesSeen = 0;
	if (plan.erase) {
		framesSent++;
		if (push(eraseRequest())) repliesSeen++;
	}
	for (const frame of programFrames(plan.start, plan.image)) {
		framesSent++;
		if (push(frame)) repliesSeen++;
	}
	framesSent++;
	push(finalizeRequest());
	return { framesSent, repliesSeen };
}

function plan(overrides: Partial<DeployPlan> = {}): DeployPlan {
	return { start: APP_BASE, image: stockApp(), erase: true, ...overrides };
}

describe("row 1 — a record whose sum8 is wrong is skipped and the frame still acknowledges", () => {
	test("the host sees {3}, the device has a hole, and only a CRC read finds it", () => {
		const device = freshDevice();
		const image = stockApp();
		const transport = new MockTransport(device);
		transport.send(buildFrame(eraseRequest()));
		transport.poll();

		const frames = programFrames(APP_BASE, image);
		for (let i = 0; i < frames.length; i++) {
			const payload = i === 5 ? flipLastDataChecksum(frames[i]) : frames[i];
			transport.send(buildFrame(payload));
			expect(parseReport(transport.poll()!)?.[0]).toBe(3); // acknowledged, every frame
		}
		expect(device.stats.programSkipsSum).toBe(1);
		expect(findDifference(device.flash.read(APP_BASE, image.length), image)).toBeGreaterThan(0);
		expect(device.gatePasses()).toBe(true); // the vector page rode in frame 0
	});
});

/** Flip the trailing checksum of the last type-0 record in a command-3 payload. */
function flipLastDataChecksum(payload: Uint8Array): Uint8Array {
	const copy = payload.slice();
	let at = 1;
	let last = -1;
	while (at + 5 <= copy.length) {
		const total = copy[at] + 5;
		if (at + total > copy.length) break;
		if (copy[at + 3] === 0) last = at + total - 1;
		at += total;
	}
	if (last < 0) throw new Error("no data record in this payload");
	copy[last] ^= 0x01;
	return copy;
}

function findDifference(got: Uint8Array, want: Uint8Array): number {
	for (let i = 0; i < want.length; i++) if (got[i] !== want[i]) return i;
	return -1;
}

describe("row 2 — an address below the program window is skipped and acknowledged", () => {
	test("a record aimed at 0x08003000 writes nothing and the reply is still {3}", () => {
		const device = freshDevice();
		const before = device.flash.read(0x08003000, 32);
		const stream = encodeRange(0x08003000, new Uint8Array(32).fill(0x11), { chunk: 32 });
		expect(send(device, programRequest(stream.bytes))?.[0]).toBe(3);
		expect(device.stats.programSkipsRange).toBe(8);
		expect(device.flash.read(0x08003000, 32)).toEqual(before);
	});
});

describe("row 3 — programming without an erase raises PGERR everywhere and is acknowledged", () => {
	test("the device keeps the old bytes frame after frame, and says {3} frame after frame", () => {
		const device = freshDevice();
		const image = stockApp();
		for (let i = 8; i < image.length; i++) image[i] = ~image[i] & 0xff;
		const before = device.flash.read(APP_BASE, image.length);
		const naive = naiveDeploy(device, plan({ image, erase: false }));
		expect(naive.repliesSeen).toBe(naive.framesSent - 1); // every program frame acknowledged; finalize is silent
		expect(device.stats.pgErr).toBeGreaterThan(0);
		// Every word that held a value raised PGERR and kept it; only already-blank words moved.
		const after = device.flash.read(APP_BASE, image.length);
		for (let i = 0; i < after.length; i++) {
			if (before[i] !== after[i]) expect(before[i]).toBe(0xff);
		}
	});
});

describe("row 4 — a dropped OUT report is silence, and silence is the normal reply", () => {
	test("a lost frame leaves a hole; command 3 cannot tell, command 4 can", () => {
		const device = freshDevice();
		const transport = new MockTransport(device);
		transport.send(buildFrame(eraseRequest()));
		transport.poll();
		const frames = programFrames(APP_BASE, stockApp());
		let sent = 0;
		let acknowledged = 0;
		for (let i = 0; i < frames.length; i++) {
			if (i === 3) continue; // the report never reaches the device
			transport.send(buildFrame(frames[i]));
			sent++;
			if (transport.poll()) acknowledged++;
		}
		expect(sent).toBe(frames.length - 1);
		expect(acknowledged).toBe(sent); // the loss is invisible to the ack path
		const image = stockApp();
		expect(findDifference(device.flash.read(APP_BASE, image.length), image)).toBeGreaterThan(0);
	});
});

describe("row 5 — the one-way door: a passing gate, a hole in the vectors, nothing objected", () => {
	test("a skipped record below the stack pointer boots a device that cannot run", () => {
		const device = freshDevice();
		const image = stockApp();
		const stock = stockImage();
		const sp = stock.subarray(0x3800, 0x3804);
		const base = encodeRecord(RECORD.extLinear, 0, Uint8Array.of(0x08, 0x00));
		const spRecord = encodeRecord(RECORD.data, 0x3800, sp.slice());
		const hole = encodeRecord(RECORD.data, 0x3804, image.subarray(4, 36));
		hole[hole.length - 1] ^= 0x01; // this record is skipped whole
		const rest = encodeRecord(RECORD.data, 0x3824, image.subarray(36, 68));
		const stream = Uint8Array.from([...base, ...spRecord, ...hole, ...rest]);

		expect(send(device, eraseRequest())?.[0]).toBe(2);
		expect(send(device, programRequest(stream))?.[0]).toBe(3); // acknowledged
		expect(device.stats.programSkipsSum).toBe(1);
		// Stack pointer intact, every vector above it is 0xFF.
		expect(device.flash.readWord(APP_BASE)).toBe(0x200046c0);
		expect(device.flash.readWord(APP_BASE + 4)).toBe(0xffffffff);
		expect(device.gatePasses()).toBe(true);
		expect(send(device, finalizeRequest())).toBeNull();
		expect(device.mode).toBe("app");
	});
});

describe("row 6 — finalize is silent whether it jumped or not", () => {
	test("a refused jump and a taken jump look identical on the wire", () => {
		const taken = freshDevice();
		expect(send(taken, finalizeRequest())).toBeNull();
		expect(taken.mode).toBe("app");

		const refused = freshDevice();
		send(refused, eraseRequest());
		expect(send(refused, finalizeRequest())).toBeNull();
		expect(refused.mode).toBe("boot");

		// The only difference a host can observe is what the device enumerates as afterwards.
		expect(taken.enumerated).not.toBe(refused.enumerated);
	});
});

describe("row 7 — an erase that fails is acknowledged like one that worked", () => {
	test("the reply is {2} and only a blank-page CRC separates the two outcomes", () => {
		const device = freshDevice();
		const stuck = new FlashModel(stockImage(), { eraseFail: (page) => page === APP_BASE });
		const failing = freshDevice({ flash: stuck });
		expect(send(failing, eraseRequest())?.[0]).toBe(2);
		expect(stuck.eraseFailCount).toBe(1);
		expect(failing.flash.read(APP_BASE, 8).every((b) => b === 0xff)).toBe(false);

		const blank = freshDevice();
		expect(send(blank, eraseRequest())?.[0]).toBe(2);
		expect(blank.flash.read(APP_BASE, 8).every((b) => b === 0xff)).toBe(true);
		// The transaction's blank check is what separates them.
		const result = deploy(plan({ erase: true, image: stockApp().subarray(0, 0x100) }), new MockTransport(failing));
		expect(result.stoppedAt).toBe("erase-blank-check");
	});
});

describe("row 8 — a truncated range query answers the same thing for a blank and a full device", () => {
	test("0x0000 over 0x20000 bytes says nothing about either", () => {
		const ask = (device: ReturnType<typeof freshDevice>) => {
			const payload = new Uint8Array(7);
			payload[0] = 4;
			new DataView(payload.buffer).setUint32(1, 0x08000000, true);
			new DataView(payload.buffer).setUint16(5, 0x0000, true);
			const reply = send(device, payload)!;
			return parseRangeCrcReply(reply);
		};
		expect(ask(freshDevice())).toBe(0);
		expect(ask(freshDevice({ flash: new FlashModel(new Uint8Array(0x20000).fill(0xff)) }))).toBe(0);
	});
});

describe("row 9 — the store the erase destroys cannot be read back", () => {
	test("before the erase the page has records; after it, the CRCs differ and no byte can be recovered", () => {
		const device = freshDevice();
		const live = readStore(device.flash.bytes).filter((r) => r.valid).map((r) => r.id);
		expect(live).toEqual([4, 3, 2, 1, 6]);
		send(device, eraseRequest());
		const transport = new MockTransport(device);
		transport.send(buildFrame(rangeCrcRequest(APP_BASE, 0x4000)));
		const blank = parseRangeCrcReply(parseReport(transport.poll()!)!);
		expect(blank).toBe(blankCrc(0x4000));
		// The protocol has no read command: the only way back to the bytes is a CRC bisection.
		});
});
