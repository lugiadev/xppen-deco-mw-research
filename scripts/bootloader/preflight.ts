// origin: new — the checks that need no device: everything a host can know before it speaks.
//
// Three of these are hard requirements of the device and one is a decision about recoverability:
//
//   * word alignment (0x0800061E stores a word) and a 4-byte record length (0x08002DB6 pads a short
//     tail from the stack);
//   * the program window from 0x08002DA8 — `address - 0x08003800 <= 0x1C800`, which is checked
//     against the record's start address only, never against the end of the data;
//   * the erase window from 0x08002D28 — 111 pages from 0x08003800, ending 0x0801F400. Anything
//     above it can be programmed and can never be erased again, so a re-flash of that region will
//     fail silently (PGERR at 0x08000614, result discarded at 0x08002DDE);
//   * the vector table at 0x08003800: the stack pointer decides whether the gate at 0x08002710 can
//     ever be taken, and the reset vector decides what happens after it is.

import { APP_BASE, ERASE_END, PROGRAM_LIMIT } from "./flash";
import type { DeployPlan, StepResult } from "./deployment";

/** Checks that need no device at all, run before a single frame is sent. */
export function preflight(plan: DeployPlan): StepResult[] {
	const steps: StepResult[] = [];
	const { start, image } = plan;
	const end = start + image.length;

	const push = (name: string, ok: boolean, detail: string) => steps.push({ name, ok, detail });

	push("aligned-start", start % 4 === 0, `start 0x${start.toString(16)} must be 4-aligned (word stores at 0x0800061E)`);
	push(
		"aligned-length",
		image.length % 4 === 0,
		`length ${image.length} must be a multiple of 4 (tail words are padded from the stack at 0x08002DB6)`,
	);
	push(
		"inside-program-window",
		start >= APP_BASE && end <= PROGRAM_LIMIT,
		`0x${start.toString(16)}..0x${end.toString(16)} must sit inside 0x${APP_BASE.toString(16)}..0x${PROGRAM_LIMIT.toString(16)} (0x08002DA8)`,
	);
	if (plan.requireErasable) {
		push(
			"inside-erase-window",
			end <= ERASE_END,
			`0x${end.toString(16)} must not exceed 0x${ERASE_END.toString(16)}: above it flash can be written and never erased again (0x08002D28)`,
		);
	}
	if (start === APP_BASE && image.length >= 8) {
		const view = new DataView(image.buffer, image.byteOffset, image.byteLength);
		const sp = view.getUint32(0, true);
		const reset = view.getUint32(4, true);
		push(
			"stack-pointer-gate",
			(sp & 0x2ffe0000) >>> 0 === 0x20000000,
			`initial SP 0x${sp.toString(16)} ${(sp & 0x2ffe0000) >>> 0 === 0x20000000 ? "passes" : "fails"} the gate at 0x08002716`,
		);
		push(
			"reset-vector",
			(reset & 1) === 1 && reset >= APP_BASE && reset < PROGRAM_LIMIT,
			`reset vector 0x${reset.toString(16)} must be odd and inside the application window; a passing gate with a bad vector is the one-way door`,
		);
	}
	return steps;
}
