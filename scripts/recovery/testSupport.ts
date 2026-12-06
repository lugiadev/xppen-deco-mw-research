// origin: new
import { afterAll, afterEach, expect, test as bunTest } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { APP_BASE, FLASH_BASE, FlashModel, STORE_BASE } from "../bootloader/flash";
import { sha256, STORE_END } from "./artifacts";
import { FaultDevice } from "./faultFixture";
import { Journal } from "./journal";
import { Recovery } from "./recovery";
import { loadFixtures } from "./recoveryInputs";
import matrix from "./failureMatrix.json";

export function makeSuite(group: string) {
	const declared = new Set<string>();
	afterEach(() => {
		for (const path of paths.splice(0)) rmSync(path, { recursive: true, force: true });
	});
	function test(name: string, exercise: () => void) {
		declared.add(name);
		bunTest(name, exercise);
	}
	afterAll(() => {
		const cases = matrix.cases.filter((row) => row.group === group);
		expect([...declared].sort()).toEqual(cases.map((row) => row.test).sort());
	});
	return test;
}
export const { stock, rc, rebuilt } = loadFixtures();
const paths: string[] = [];
export const consent = "image-only";
export const offset = APP_BASE - FLASH_BASE;
export const complete = { status: "complete", fidelity: "image-only" };

export function setup(flash = new FlashModel(stock)) {
	const path = mkdtempSync(join(tmpdir(), "xpd-recovery-"));
	paths.push(path);
	const journal = new Journal(join(path, "journal.sqlite"));
	return { path, journal, engine: new Recovery(stock, rc, journal), device: new FaultDevice(flash) };
}

export function inject(device: FaultDevice, cmd: number, fault: (p: Uint8Array) => Uint8Array[]) {
	device.filter = (payload) => payload[0] === cmd && device.commands[cmd] === 1 ? fault(payload) : [payload];
}

export function stop(engine: Recovery, device: FaultDevice, reason: RegExp, direction: "forward" | "rollback" = "forward") {
	expect(engine.run(device, direction, consent)).toMatchObject({ status: "stopped", reason: expect.stringMatching(reason) });
}

export function stockRestored(device: FaultDevice) {
	const restored = device.flash.bytes.slice();
	restored.set(stock.slice(STORE_BASE - FLASH_BASE, STORE_END - FLASH_BASE), STORE_BASE - FLASH_BASE);
	expect(sha256(restored)).toBe(sha256(stock));
}
