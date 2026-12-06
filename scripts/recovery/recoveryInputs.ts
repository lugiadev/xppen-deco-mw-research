// origin: new
import { existsSync, readFileSync } from "node:fs";
import { applyPatch } from "../build/patch";
import { getPatch } from "../build/patches";
import inputs from "../../specs/results/2026-12-09-recovery-fortress/inputs.json";

export function loadFixtures() {
	const [stockEntry, rcEntry] = inputs.inputs;
	const stock = new Uint8Array(readFileSync(stockEntry.path));
	const rebuilt = applyPatch(stock, getPatch("rc")).image;
	const rc = existsSync(rcEntry.path) ? new Uint8Array(readFileSync(rcEntry.path)) : rebuilt;
	return { stock, rc, rebuilt };
}
