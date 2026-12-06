// origin: new — the non-destructive live preflight.
//
// Everything here either reads files or reads descriptors. Not one call in this module can put a
// byte on the wire, and that is enforced by construction rather than by intention: the only
// handles it opens are read-only (`openPenReader`), and it never constructs a
// `LiveBootloaderTransport`, which is the sole write path and requires a `DeviceWriteGrant`.
//
// The point of the module is to answer, before anything destructive is considered:
//
//   1. is the artifact the one that was audited?
//   2. is the stock image intact, and is there a copy that survives this disk?
//   3. what is actually on the other end of the cable?
//   4. does the wire disagree with the simulator anywhere?

import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";

import { describeDevices } from "../acq/hid";
import { APP_BASE, FLASH_SIZE, FLASH_BASE, STORE_BASE, STORE_PAGE_SIZE } from "../bootloader/flash";
import { REPORT_SIZE } from "../bootloader/protocol";
import { STOCK_SHA256 } from "../bootloader/rollback";
import {
	BOOTLOADER_ID,
	liveIdentity,
	MissingGrantError,
	TARGET_VID,
	VENDOR_LOGICAL_REPORT,
	VENDOR_REPORT_ID,
	VENDOR_WIRE_LENGTH,
} from "../bootloader/liveTransport";
import { reportShape } from "../bootloader/liveHid";
import { DeviceWriteGrant } from "../bootloader/liveTransport";

export type CheckLevel = "pass" | "fail" | "blocked" | "note";

export interface Check {
	id: string;
	level: CheckLevel;
	detail: string;
}

export interface PreflightReport {
	checks: Check[];
	/** True only when no check is `fail` or `blocked`. */
	cleared: boolean;
	identity: string;
	destination: "none" | "runtime" | "bootloader";
}

export const RC_PATH = "artifacts/builds/rc-e8443d821d31.bin";
export const RC_SHA256 = "e8443d821d314bda1a86e462dff63ec877f4db5c0c98e7a7baabdd39e72ee33c";
export const STOCK_PATH = "artifacts/blobs/deco-mw/ic902-main-f6e8eb565043.bin";

function sha256(bytes: Uint8Array): string {
	return createHash("sha256").update(bytes).digest("hex");
}

export function checkArtifact(): Check {
	if (!existsSync(RC_PATH)) return { id: "artifact", level: "fail", detail: `${RC_PATH} is missing` };
	const bytes = readFileSync(RC_PATH);
	if (bytes.length !== FLASH_SIZE) {
		return { id: "artifact", level: "fail", detail: `${RC_PATH} is ${bytes.length} bytes, flash is ${FLASH_SIZE}` };
	}
	const actual = sha256(bytes);
	return actual === RC_SHA256
		? { id: "artifact", level: "pass", detail: `${RC_PATH} sha256 ${actual}` }
		: { id: "artifact", level: "fail", detail: `${RC_PATH} hashes to ${actual}, expected ${RC_SHA256}` };
}

export function checkStock(): Check[] {
	const checks: Check[] = [];
	if (!existsSync(STOCK_PATH)) {
		checks.push({ id: "stock", level: "fail", detail: `${STOCK_PATH} is missing` });
		return checks;
	}
	const bytes = readFileSync(STOCK_PATH);
	const actual = sha256(bytes);
	checks.push(
		actual === STOCK_SHA256
			? { id: "stock", level: "pass", detail: `${STOCK_PATH} sha256 ${actual}` }
			: { id: "stock", level: "fail", detail: `${STOCK_PATH} hashes to ${actual}, expected ${STOCK_SHA256}` },
	);

	// The stock store page: the only part a rollback cannot reconstruct (CL-116 row 9).
	const store = bytes.subarray(STORE_BASE - FLASH_BASE, STORE_BASE - FLASH_BASE + STORE_PAGE_SIZE);
	checks.push({
		id: "stock-store",
		level: "note",
		detail:
			`store page 0x${STORE_BASE.toString(16)} is present in the archive (${store.length} bytes) and is ` +
			`inside the erase window, so a rollback restores it only from this image, not from the device`,
	});

	// Off-machine copies. Every candidate here lives on the same disk as the original, so the
	// honest answer is that no surviving copy is known to exist.
	checks.push({
		id: "stock-offmachine",
		level: "blocked",
		detail:
			"no copy of the stock image exists off this machine: every mirror is under artifacts/, on the same " +
			"disk. This is owner work and cannot be discharged from here",
	});
	return checks;
}

export function checkDevice(): { checks: Check[]; identity: string } {
	const checks: Check[] = [];
	const identity = liveIdentity();
	checks.push({
		id: "device-identity",
		level: identity ? "pass" : "fail",
		detail: identity ? `enumerating as ${identity}` : "no XP-Pen device on the bus",
	});

	const boot = describeDevices(TARGET_VID, 0xfff1);
	const run = describeDevices(TARGET_VID, 0x0936);
	checks.push({
		id: "bootloader-present",
		level: boot.length > 0 ? "note" : "note",
		detail:
			boot.length > 0
				? `${BOOTLOADER_ID} is enumerating (${boot.length} collection(s)) — the device is in recovery`
				: `${BOOTLOADER_ID} is absent, which is the normal state while the application runs`,
	});

	const pen = run.find((d) => d.caps.inputReportByteLength === 12);
	if (pen) {
		checks.push({
			id: "pen-interface",
			level: "pass",
			detail:
				`12-byte pen collection at usage ${pen.caps.usagePage.toString(16)}:${pen.caps.usage.toString(16)}, ` +
				`in=${pen.caps.inputReportByteLength} out=${pen.caps.outputReportByteLength}`,
		});
	} else if (run.length > 0) {
		checks.push({ id: "pen-interface", level: "fail", detail: "runtime device present but no 12-byte pen collection" });
	}

	return { checks, identity };
}

/**
 * Compare the descriptor-reported report lengths against what the code assumes.
 *
 * This is the check that would have caught the 64-versus-33 mistake before it reached hardware:
 * the vendor OUT report is 32 bytes plus a report ID, because `MI_02` declares `out=33`, while the
 * bootloader's framed protocol collection declares `out=64` and uses no report ID at all.
 */
export function checkReportShape(): Check[] {
	const checks: Check[] = [];
	const run = describeDevices(TARGET_VID, 0x0936);
	const mi02 = run.find((d) => d.caps.outputReportByteLength > 0);
	if (mi02) {
		try {
			reportShape(mi02.caps.outputReportByteLength, VENDOR_LOGICAL_REPORT);
			checks.push({
				id: "vendor-report-shape",
				level: "pass",
				detail:
					`vendor OUT is ${VENDOR_LOGICAL_REPORT} bytes plus report ID ${VENDOR_REPORT_ID}, wire length ` +
					`${VENDOR_WIRE_LENGTH} (descriptor says out=${mi02.caps.outputReportByteLength}) — not 64; ` +
					"a 64-byte write to this collection would be rejected by WriteFile",
			});
		} catch (error) {
			checks.push({ id: "vendor-report-shape", level: "fail", detail: String((error as Error).message) });
		}
	}
	try {
		const shape = reportShape(64, REPORT_SIZE);
		checks.push({
			id: "framed-report-shape",
			level: "pass",
			detail: `bootloader framed protocol: ${REPORT_SIZE}-byte reports, ${shape.prependReportId ? "with" : "without"} report ID`,
		});
	} catch (error) {
		checks.push({ id: "framed-report-shape", level: "fail", detail: String((error as Error).message) });
	}
	return checks;
}

export function checkGate(): Check[] {
	const checks: Check[] = [];
	try {
		const grant: DeviceWriteGrant = DeviceWriteGrant.fromRepository();
		checks.push({ id: "device-write-grant", level: "pass", detail: `granted by ${grant.citations.join(", ")}` });
	} catch (error) {
		checks.push({
			id: "device-write-grant",
			level: "blocked",
			detail: error instanceof MissingGrantError ? error.message : String(error),
		});
	}

	// The recovery engine is mock-only, and that is not the thing to change.
	checks.push({
		id: "recovery-engine-binding",
		level: "note",
		detail:
			"Recovery.run() guards on `device instanceof RecoveryDevice` (\"offline mock required\"). The guard is " +
			"retained deliberately: LiveBootloaderTransport is a separate type behind DeviceWriteGrant, and the " +
			"two are not interchangeable",
	});
	return checks;
}

export function runPreflight(): PreflightReport {
	const checks: Check[] = [checkArtifact(), ...checkStock()];
	const device = checkDevice();
	checks.push(...device.checks, ...checkReportShape(), ...checkGate());
	const blocking = checks.filter((c) => c.level === "fail" || c.level === "blocked");
	return {
		checks,
		cleared: blocking.length === 0,
		identity: device.identity,
		destination: device.identity === "" ? "none" : device.identity === BOOTLOADER_ID ? "bootloader" : "runtime",
	};
}

/** One human-readable line per check, blocking ones marked. */
export function renderPreflight(report: PreflightReport): string {
	const mark: Record<CheckLevel, string> = { pass: "ok  ", fail: "FAIL", blocked: "BLOCK", note: "note" };
	const lines = report.checks.map((c) => `  [${mark[c.level]}] ${c.id}: ${c.detail}`);
	lines.push("");
	lines.push(report.cleared ? "PREFLIGHT CLEARED" : `PREFLIGHT BLOCKED (${report.checks.filter((c) => c.level === "fail" || c.level === "blocked").length} blocking)`);
	return lines.join("\n");
}

export function fileBytes(path: string): Uint8Array {
	return new Uint8Array(readFileSync(path));
}

export function fileSize(path: string): number {
	return existsSync(path) ? statSync(path).size : 0;
}

void APP_BASE;