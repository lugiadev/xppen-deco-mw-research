// origin: new
import { expect } from "bun:test";
import { join } from "node:path";
import { APP_BASE, ERASE_END, FlashModel } from "../bootloader/flash";
import { encodeRecord, RECORD } from "../bootloader/hexrecords";
import { MockBootloader } from "../bootloader/mockDevice";
import { crc16 } from "../bootloader/protocol";
import { FaultDevice, SimulatedTermination } from "./faultFixture";
import { Journal, type Event } from "./journal";
import { Recovery } from "./recovery";
import { complete, consent, inject, makeSuite, offset, rc, setup, stock, stockRestored, stop } from "./testSupport";

const test = makeSuite("combination-or-regression");

test("power-plus-corruption-after-sp", () => {
	const { engine, device } = setup();
	device.after = (p) => {
		if (p[0] !== 3 || !device.gatePasses()) return;
		device.flash.bytes[offset + 0x184] ^= 1;
		device.after = () => {};
		throw new SimulatedTermination();
	};
	expect(() => engine.run(device, "forward", consent)).toThrow(SimulatedTermination);
	// An asserted strap and empty store take the vulnerable gate on this model.
	const reset = new FaultDevice(new FlashModel(device.flash.bytes), device.fixtureId);
	const unsafe = new MockBootloader({ flash: reset.flash, strap: "asserted", appRearmsLatch: false });
	expect(unsafe.powerCycle()).toBe("app");
	reset.overrideIdentity = ""; // Corrupted execution produces no usable enumeration.
	expect(engine.run(reset, "rollback", consent).status).toBe("stopped");
	expect(reset.commands[2]).toBe(0);
});

test("span-crc-collision-plus-silent-corruption", () => {
	const { engine, device } = setup();
	let changed = false;
	device.filter = (p) => {
		if (p[0] !== 4 || device.commands[3] === 0 || changed ||
			new DataView(p.buffer, p.byteOffset).getUint16(5, true) !== 4096) return [p];
		const at = offset + 0x184;
		const span = device.flash.bytes.subarray(offset + 4, offset + 4 + 4096);
		const original = crc16(span);
		[1, 0x10, 0x21].forEach((mask, i) => { device.flash.bytes[at + i] ^= mask; });
		expect(crc16(span)).toBe(original);
		changed = true;
		return [p];
	};
	stop(engine, device, /CRC mismatch/);
	expect(changed).toBe(true);
	expect(device.gatePasses()).toBe(false);
});

test("finalize-intent-is-never-replayed", () => {
	const { engine, device } = setup();
	inject(device, 5, () => []);
	device.after = (p) => { if (p[0] === 5) throw new SimulatedTermination(); };
	expect(() => engine.run(device, "forward", consent)).toThrow(SimulatedTermination);
	device.after = () => {};
	stop(engine, device, /finalization outcome ambiguous/);
	expect(device.commands[5]).toBe(1);
	expect(engine.run(device, "rollback", consent)).toEqual(complete);
});

test("journal-rejects-a-second-writer", () => {
	const { engine, device, journal } = setup();
	journal.exclusive((_events, append) => {
		expect(() => engine.run(device, "forward", consent)).toThrow(/locked/);
		expect(device.commands[2]).toBe(0);
		append({ kind: "unrecognized", value: "unknown" });
	});
	stop(engine, device, /invalid journal transition/);
});









function interruptBeforeMutation(path: string, kind: "intent" | "dispatch", step = "erase"): Recovery {
	class InterruptJournal extends Journal {
		override exclusive<T>(run: (events: Event[], append: (event: Event) => void) => T): T {
			return super.exclusive((events, append) => run(events, (event) => {
				append(event);
				if (event.kind === kind && event.value === step) throw new SimulatedTermination();
			}));
		}
	}
	return new Recovery(stock, rc, new InterruptJournal(join(path, "journal.sqlite")));
}

test("interruption-before-erase-dispatch", () => {
	const { journal, device, engine, path } = setup();
	const interrupted = interruptBeforeMutation(path, "dispatch");
	expect(() => interrupted.run(device, "forward", consent)).toThrow(SimulatedTermination);
	expect(device.commands[2]).toBe(0);
	stop(engine, device, /CRC mismatch/);
	expect(engine.run(device, "rollback", consent)).toEqual(complete);
	expect(device.commands[2]).toBe(0);
	expect(device.commands[3]).toBe(0);
	expect(device.commands[5]).toBe(1);
	stockRestored(device);
	journal.exclusive((events) => expect(events).toContainEqual({ kind: "rollback", value: "retain-stock" }));
});

test("completed-journal-is-historical", () => {
	const { engine, device } = setup();
	expect(engine.run(device, "forward", consent)).toEqual(complete);
	device.flash.bytes[offset + 0x184] ^= 1;
	expect(engine.run(device, "forward", consent)).toEqual({ status: "recorded", fidelity: "image-only" });
	expect(device.commands[5]).toBe(1);
});

test("program-record-reaches-unerasable-tail", () => {
	const { engine, device } = setup();
	inject(device, 3, (p) => [p, Uint8Array.of(3,
		...encodeRecord(RECORD.extLinear, 0, Uint8Array.of(8, 1)),
		...encodeRecord(RECORD.data, 0xf400, Uint8Array.of(0, 0, 0, 0)),
	)]);
	stop(engine, device, /CRC mismatch at 0x801f400/);
	expect(device.flash.readWord(ERASE_END)).toBe(0);
	expect(device.gatePasses()).toBe(false);
	stop(engine, device, /CRC mismatch at 0x801f400/, "rollback");
	expect(device.commands[2]).toBe(1);
	expect(device.commands[5]).toBe(0);
});

test("first-erase-page-fails-and-reset-bypasses-host", () => {
	const { engine, device } = setup(new FlashModel(stock, { eraseFail: (page) => page === APP_BASE }));
	device.after = (p) => {
		if (p[0] !== 2) return;
		const reset = new MockBootloader({ flash: device.flash, strap: "asserted", appRearmsLatch: false });
		expect(reset.powerCycle()).toBe("app");
		device.overrideIdentity = "";
	};
	device.filter = (p) => device.overrideIdentity === "" ? [] : [p];
	stop(engine, device, /timeout/);
	expect(device.gatePasses()).toBe(true);
	expect(device.flash.readWord(APP_BASE + 0x400)).toBe(0xffffffff);
	stop(engine, device, /bootloader inaccessible/, "rollback");
	expect(device.commands[2]).toBe(1);
	expect(device.commands[5]).toBe(0);
});

test("rollback-erase-intent-without-dispatch-is-resumable", () => {
	const { engine, device, path } = setup();
	inject(device, 3, () => []);
	stop(engine, device, /CRC mismatch/);
	expect(() => interruptBeforeMutation(path, "intent").run(device, "rollback", consent)).toThrow(SimulatedTermination);
	expect(device.commands[2]).toBe(1);
	expect(engine.run(device, "rollback", consent)).toEqual(complete);
	expect(device.commands[2]).toBe(2);
	stockRestored(device);
});

test("rollback-erase-dispatch-ambiguity-stops", () => {
	const { engine, device, path } = setup();
	inject(device, 3, () => []);
	stop(engine, device, /CRC mismatch/);
	expect(() => interruptBeforeMutation(path, "dispatch").run(device, "rollback", consent)).toThrow(SimulatedTermination);
	expect(device.commands[2]).toBe(1);
	stop(engine, device, /CRC mismatch/, "rollback");
	expect(device.commands[2]).toBe(1);
	expect(device.commands[5]).toBe(0);
});

test("enumeration-alone-cannot-prove-finalize", () => {
	const { engine, device } = setup();
	inject(device, 5, () => []);
	device.after = (p) => { if (p[0] === 5) device.overrideIdentity = "28BD:0936"; };
	stop(engine, device, /enumeration absent or ambiguous/);
	expect(device.mode).toBe("boot");
	expect(device.commands[5]).toBe(1);
});

test("retain-stock-finalize-dispatch-ambiguity-stops", () => {
	const { engine, device, path } = setup();
	expect(() => interruptBeforeMutation(path, "dispatch").run(device, "forward", consent)).toThrow(SimulatedTermination);
	expect(() => interruptBeforeMutation(path, "dispatch", "finalize").run(device, "rollback", consent))
		.toThrow(SimulatedTermination);
	stop(engine, device, /finalization outcome ambiguous/, "rollback");
	expect(device.commands[2]).toBe(0);
	expect(device.commands[3]).toBe(0);
	expect(device.commands[5]).toBe(0);
	expect(device.mode).toBe("boot");
	stockRestored(device);
});

test("application-corruption-during-finalize", () => {
	const { engine, device } = setup();
	device.after = (p) => { if (p[0] === 5) device.flash.bytes[offset + 0x184] ^= 1; };
	stop(engine, device, /model flash changed during finalize/);
	expect(device.mode).toBe("app");
	expect(device.commands[5]).toBe(1);
	stop(engine, device, /bootloader inaccessible/);
	expect(device.commands[5]).toBe(1);
});
