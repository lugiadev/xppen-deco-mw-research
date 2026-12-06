// origin: new
import { expect } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { APP_BASE, FLASH_BASE, FlashModel, PAGE_SIZE, STORE_BASE } from "../bootloader/flash";
import { buildFrame, crc16, splitReports } from "../bootloader/protocol";
import { reconstructStore, sha256, STORE_END } from "./artifacts";
import { changeFirstRecord, FaultDevice, SimulatedTermination } from "./faultFixture";
import { Recovery } from "./recovery";
import inputs from "../../specs/results/2026-12-09-recovery-fortress/inputs.json";
import { complete, consent, inject, makeSuite, offset, rc, rebuilt, setup, stock, stockRestored, stop } from "./testSupport";

const test = makeSuite("requested");

test("silent-erase-failure", () => {
	const { engine, device } = setup(new FlashModel(stock, { eraseFail: (page) => page === APP_BASE + PAGE_SIZE }));
	stop(engine, device, /CRC mismatch/);
	stop(engine, device, /CRC mismatch/);
	expect(device.commands[2]).toBe(1);
	expect(device.commands[3]).toBe(0);
	expect(engine.run(device, "rollback", consent).status).toBe("stopped");
});

test("silent-programming-failure", () => {
	const { engine, device } = setup(new FlashModel(stock, { wrpErr: (address) => address === APP_BASE + 4 }));
	stop(engine, device, /CRC mismatch/);
	expect(device.gatePasses()).toBe(false);
	expect(device.commands[5]).toBe(0);
});

for (const fault of ["skipped-record", "corrupted-record", "duplicated-record", "truncated-record", "rejected-record"]) {
	test(fault, () => {
		const { engine, device } = setup();
		inject(device, 3, (p) => [changeFirstRecord(p, fault)]);
		if (fault === "duplicated-record") {
			expect(engine.run(device, "forward", consent)).toEqual(complete);
		} else {
			stop(engine, device, /CRC mismatch/);
			expect(device.gatePasses()).toBe(false);
			expect(device.commands[5]).toBe(0);
		}
	});
}

test("partial-application-programming", () => {
	const { engine, device } = setup();
	device.filter = (p) => p[0] === 3 && device.commands[3] > 1 ? [] : [p];
	stop(engine, device, /CRC mismatch/);
	expect(device.gatePasses()).toBe(false);
	device.filter = (p) => [p];
	expect(engine.run(device, "rollback", consent)).toEqual(complete);
	stockRestored(device);
});

test("invalid-reset-vector", () => {
	const { engine, device } = setup();
	inject(device, 3, (p) => [changeFirstRecord(p, "corrupted-record")]);
	stop(engine, device, /CRC mismatch/);
	expect(device.flash.readWord(APP_BASE + 4) & 1).toBe(0);
	expect(device.gatePasses()).toBe(false);
});

test("plausible-sp-with-corrupted-application", () => {
	const { engine, device } = setup();
	device.after = (p) => {
		if (p[0] === 3 && device.gatePasses()) device.flash.bytes[offset + 0x184] ^= 1;
	};
	stop(engine, device, /CRC mismatch/);
	expect(device.gatePasses()).toBe(true);
	expect(engine.run(device, "rollback", consent).status).toBe("stopped");
	expect(device.commands[5]).toBe(0);
});

test("crc-mismatch", () => {
	const { engine, device } = setup();
	device.reply = (p, answer) => p[0] === 4 && device.commands[2] === 1
		? splitReports(buildFrame(Uint8Array.of(4, 0, 0)))[0] : answer;
	stop(engine, device, /CRC mismatch/);
	expect(device.commands[3]).toBe(0);
});

test("verification-timeout", () => {
	const { engine, device } = setup();
	const before: number[] = [];
	device.filter = (p) => {
		if (p[0] !== 4 || device.commands[2] === 0) return [p];
		before.push(device.commands[4]);
		return [];
	};
	stop(engine, device, /timeout/);
	expect(before).toHaveLength(3);
	expect(device.commands[2]).toBe(1);
});

test("usb-disconnection", () => {
	const { engine, device } = setup();
	device.after = (p) => { if (p[0] === 2) device.overrideIdentity = ""; };
	device.filter = (p) => device.overrideIdentity === "" ? [] : [p];
	stop(engine, device, /timeout/);
	stop(engine, device, /bootloader inaccessible/);
	device.overrideIdentity = null;
	expect(engine.run(device, "forward", consent)).toEqual(complete);
	expect(device.commands[2]).toBe(1);
});

test("power-interruption", () => {
	const { engine, device } = setup();
	inject(device, 2, () => {
		device.flash.erasePage(APP_BASE);
		device.powerCycle();
		return [];
	});
	stop(engine, device, /CRC mismatch/);
	expect(device.gatePasses()).toBe(false);
	expect(engine.run(device, "rollback", consent)).toEqual(complete);
	stockRestored(device);
});

test("host-process-termination", () => {
	const { path, journal } = setup();
	const child = Bun.spawnSync([process.execPath, "scripts/recovery/crashFixture.ts", path]);
	expect(child.exitCode).toBe(83);
	const fixtureId = readFileSync(join(path, "fixtureId"), "utf8");
	const restarted = new FaultDevice(new FlashModel(readFileSync(join(path, "flash.bin"))), fixtureId);
	expect(new Recovery(stock, rc, journal).run(restarted, "forward", consent)).toEqual(complete);
	expect(restarted.commands[2]).toBe(0);
});

test("interrupted-programming-verification", () => {
	const { engine, device } = setup();
	device.after = (p) => {
		if (p[0] === 4 && p[5] === 0 && p[6] === 0x10 && device.commands[3] > 0) throw new SimulatedTermination();
	};
	expect(() => engine.run(device, "forward", consent)).toThrow(SimulatedTermination);
	device.after = () => {};
	expect(engine.run(device, "forward", consent)).toEqual(complete);
	expect(device.commands[2]).toBe(1);
});

test("interrupted-rollback", () => {
	const { engine, device } = setup();
	inject(device, 3, () => []);
	stop(engine, device, /CRC mismatch/);
	device.after = (p) => { if (p[0] === 2) throw new SimulatedTermination(); };
	expect(() => engine.run(device, "rollback", consent)).toThrow(SimulatedTermination);
	device.after = () => {};
	expect(engine.run(device, "rollback", consent)).toEqual(complete);
	expect(device.commands[2]).toBe(2);
	stockRestored(device);
});

test("incorrect-firmware-identity", () => {
	const { journal } = setup();
	for (const [index, image] of [stock, rc].entries()) {
		const entry = inputs.inputs[index];
		expect(image.length).toBe(entry.bytes);
		expect(sha256(image)).toBe(entry.sha256);
		expect(readFileSync(entry.manifest, "utf8")).toContain(entry.sha256);
	}
	expect(sha256(rebuilt)).toBe(inputs.inputs[1].sha256);
	const altered = stock.slice();
	altered[offset + 0x100] ^= 1;
	expect(() => new Recovery(altered, rc, journal)).toThrow("incorrect firmware identity");
	expect(() => new Recovery(stock, altered, journal)).toThrow("incorrect firmware identity");
});

test("wrong-device-identity", () => {
	const { engine, device } = setup();
	device.overrideIdentity = "28BD:0999";
	stop(engine, device, /wrong device/);
	expect(device.commands[2]).toBe(0);
	device.overrideIdentity = null;
	device.reply = (p, answer) => p[0] === 1 ? splitReports(buildFrame(Uint8Array.of(1, 1, 3)))[0] : answer;
	stop(engine, device, /unknown bootloader info/);
	expect(device.commands[2]).toBe(0);
	device.reply = (_, answer) => answer;
	device.after = (p) => { if (p[0] === 2) throw new SimulatedTermination(); };
	expect(() => engine.run(device, "forward", consent)).toThrow(SimulatedTermination);
	const different = new FaultDevice(new FlashModel(device.flash.bytes));
	stop(engine, different, /invalid journal transition/);
	expect(different.commands[2]).toBe(0);
});

test("settings-store-loss", () => {
	const { engine, device, journal } = setup();
	expect(engine.run(device, "forward", "byte-exact")).toMatchObject({ status: "stopped" });
	expect(device.commands[2]).toBe(0);
	expect(engine.run(device, "forward", consent)).toEqual(complete);
	const store = stock.slice(STORE_BASE - FLASH_BASE, STORE_END - FLASH_BASE);
	const transcript = Array.from({ length: store.length / 2 }, (_, i) => crc16(store.subarray(2 * i, 2 * i + 2)));
	expect(reconstructStore(transcript)).toEqual(store);
	expect(() => reconstructStore(transcript.slice(1))).toThrow("incomplete");
	expect(device.flash.read(STORE_BASE, store.length)).not.toEqual(store);
	journal.exclusive((events) => {
		const pages = [store.slice(0, PAGE_SIZE), store.slice(PAGE_SIZE)];
		expect(events[1]).toEqual({ kind: "fingerprint", value: pages.map((p) => crc16(p).toString(16).padStart(4, "0")).join(":") });
	});
});

test("loss-of-application-enumeration", () => {
	const { engine, device } = setup();
	device.after = (p) => { if (p[0] === 5) device.overrideIdentity = ""; };
	stop(engine, device, /enumeration absent/);
	stop(engine, device, /bootloader inaccessible/);
	expect(device.commands[5]).toBe(1);
});

test("loss-of-bootloader-accessibility", () => {
	const { engine, device } = setup();
	inject(device, 3, () => []);
	stop(engine, device, /CRC mismatch/);
	device.overrideIdentity = "";
	expect(engine.run(device, "rollback", consent).status).toBe("stopped");
	expect(device.commands[2]).toBe(1);
});

test("repeated-failures-during-recovery", () => {
	const { engine, device } = setup();
	device.filter = (p) => p[0] === 3 ? [] : [p];
	stop(engine, device, /CRC mismatch/);
	expect(engine.run(device, "rollback", consent).status).toBe("stopped");
	const sends = device.commands[3];
	expect(engine.run(device, "rollback", consent).status).toBe("stopped");
	expect(device.commands[3]).toBe(sends);
	expect(device.commands[2]).toBe(2);
	expect(device.commands[5]).toBe(0);
});
