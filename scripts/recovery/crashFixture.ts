// origin: new
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { FlashModel } from "../bootloader/flash";
import { FaultDevice } from "./faultFixture";
import { Journal } from "./journal";
import { Recovery } from "./recovery";
import { loadFixtures } from "./recoveryInputs";

if (import.meta.main) {
	const path = process.argv[2];
	if (!path) throw new Error("test fixture requires a temporary directory");
	const { stock, rc } = loadFixtures();
	const device = new FaultDevice(new FlashModel(stock));
	device.after = (p) => {
		if (p[0] !== 2) return;
		writeFileSync(join(path, "fixtureId"), device.fixtureId);
		writeFileSync(join(path, "flash.bin"), device.flash.bytes, { flag: "wx" });
		process.exit(83);
	};
	new Recovery(stock, rc, new Journal(join(path, "journal.sqlite"))).run(device, "forward", "image-only");
	throw new Error("simulation did not reach the interruption boundary");
}
