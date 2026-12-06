// origin: new — the live side of the bootloader transport, and the gate that guards it.
//
// The Recovery Fortress engine refuses anything that is not a mock:
//
//     requireState(device instanceof RecoveryDevice, "offline mock required");
//
// That check is correct and stays. It is not removed, relaxed, or parameterised away here.
// Instead the two worlds are separated by *type*, and the live world is reachable only through a
// value that cannot be constructed without an active decision granting `device-write`:
//
//     const grant = DeviceWriteGrant.fromRepository();   // throws when no decision grants it
//     const live  = new LiveBootloaderTransport({ grant, ... });
//
// so a caller cannot reach a write by passing `captureReplay: false` or by deleting a `if`. The
// grant is a constructor prerequisite, and `send()` re-checks it on every call.
//
// Reads are a separate type with no grant requirement, because reading the pen interface is not
// a device write and a preflight that could not read would be useless.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describeDevices } from "../acq/hid";
import { parseReport, REPORT_SIZE, splitReports } from "./protocol";
import type { Transport } from "./transport";
import { openLive, type LiveHandle, reportShape } from "./liveHid";

export const RUNTIME_ID = "28BD:0936";
export const BOOTLOADER_ID = "28BD:FFF1";
export const TARGET_VID = 0x28bd;

export type LinkIdentity = typeof RUNTIME_ID | typeof BOOTLOADER_ID | "";

/** A decision file that is active and lists `device-write` in its grants. */
export interface GrantRecord {
	decision: string;
	path: string;
}

export class MissingGrantError extends Error {
	constructor(readonly detail: string) {
		super(`device-write is not granted: ${detail}`);
		this.name = "MissingGrantError";
	}
}

/**
 * Capability token for a device write.
 *
 * Possession is proof that an active decision grants `device-write`. There is deliberately no
 * public constructor and no `unsafe()`, `force()`, or environment-variable escape: adding one
 * would restore exactly the bypass this type exists to prevent. The only way to get one is to
 * change the governance record, which is an owner action.
 */
export class DeviceWriteGrant {
	private constructor(readonly records: GrantRecord[]) {
		// TypeScript's `private` is erased at runtime, so a plain `new DeviceWriteGrant()` from
		// JavaScript would otherwise produce a token-shaped object with no decision behind it.
		// Refuse here instead.
		if (!Array.isArray(records) || records.length === 0) {
			throw new MissingGrantError("a grant must cite at least one active decision");
		}
	}

	static fromRepository(decisionsDir = "specs/decisions"): DeviceWriteGrant {
		if (!existsSync(decisionsDir)) {
			throw new MissingGrantError(`no decisions directory at ${decisionsDir}`);
		}
		const active: GrantRecord[] = [];
		for (const name of readdirSync(decisionsDir)) {
			if (!name.endsWith(".md")) continue;
			const path = join(decisionsDir, name);
			const text = readFileSync(path, "utf8");
			const lifecycle = /^lifecycle:\s*(\S+)/m.exec(text)?.[1];
			if (lifecycle !== "active") continue;
			const grants = /^grants:\s*\[([^\]]*)\]/m.exec(text)?.[1] ?? "";
			const listed = grants
				.split(",")
				.map((s) => s.trim().replace(/^["']|["']$/g, ""))
				.filter(Boolean);
			if (listed.includes("device-write")) active.push({ decision: name.replace(/\.md$/, ""), path });
		}
		if (active.length === 0) {
			throw new MissingGrantError(
				"no active decision lists device-write in its grants; R4 forbids flashing, DFU, bootloader " +
					"entry, vendor updater, config and clock writes without one",
			);
		}
		return new DeviceWriteGrant(active);
	}

	get isGranted(): boolean {
		return this.records.length > 0;
	}

	get citations(): string[] {
		return this.records.map((r) => r.decision);
	}
}

/** What the connected device is enumerating as right now, decided by descriptors alone. */
export function liveIdentity(vid = TARGET_VID): LinkIdentity {
	if (describeDevices(vid, 0xfff1).length > 0) return BOOTLOADER_ID;
	if (describeDevices(vid, 0x0936).length > 0) return RUNTIME_ID;
	return "";
}

export interface LiveOptions {
	grant: DeviceWriteGrant;
	/** Bootloader HID collection path, from a prior `describeDevices` sweep. */
	path: string;
	outputReportByteLength: number;
	/** Report size the framed protocol uses. 64 for the bootloader's FF00:0001 collection. */
	logicalReportSize?: number;
	/** Per-read wait. The bootloader is silent most of the time; a timeout is normal. */
	pollTimeoutMs?: number;
	/**
	 * Report ID to prepend, when the collection declares one.
	 *
	 * There is no default and no inference. A collection that declares
	 * `out = logical + 1` uses report IDs, and which ID is a fact about the device that has to
	 * be measured — `scripts/recovery/probeReportId.ts` does that and records the evidence. A
	 * guessed ID sits in front of a flash command, so the constructor refuses without one.
	 */
	reportId?: number;
}

/**
 * The live bootloader transport.
 *
 * `identity()` is re-derived from descriptors on every call rather than cached, because the
 * device leaving the bootloader is the single most important event in a programming transaction
 * and a stale answer there would be worse than no answer.
 */
export class LiveBootloaderTransport implements Transport {
	readonly #open: LiveHandle;
	readonly #grant: DeviceWriteGrant;
	readonly #shape: { prependReportId: boolean; wireLength: number };
	readonly #pollTimeoutMs: number;
	readonly #reportId: number | null = null;
	#bytesSent = 0;

	constructor(options: LiveOptions) {
		// Re-assert the gate at construction: a token that exists but was not granted is not a
		// token. This also keeps the failure mode honest when someone hand-constructs the class.
		if (!options.grant.isGranted) {
			throw new MissingGrantError("the supplied grant carries no active decision");
		}
		const logical = options.logicalReportSize ?? REPORT_SIZE;
		this.#shape = reportShape(options.outputReportByteLength, logical);
		// The framed protocol was reconstructed against a collection that declares no report ID:
		// every reconstructed payload starts at byte 0 with the command. If the descriptor says
		// an ID is present, the reconstruction does not describe this collection and guessing an
		// ID would put a wrong byte in front of a flash command.
		if (this.#shape.prependReportId) {
			if (options.reportId === undefined) {
				throw new Error(
					`the bootloader collection declares a report ID (out=${options.outputReportByteLength}, logical=${logical}); ` +
						"the framed protocol has no report-ID byte, so this transport will not guess one. " +
						"Measure it with scripts/recovery/probeReportId.ts and pass it explicitly.",
				);
			}
			if (!Number.isInteger(options.reportId) || options.reportId < 0 || options.reportId > 0xff) {
				throw new Error(`reportId ${options.reportId} is not a byte`);
			}
			this.#reportId = options.reportId;
		} else if (options.reportId !== undefined) {
			throw new Error("a reportId was supplied but the collection declares none");
		}
		this.#grant = options.grant;
		this.#pollTimeoutMs = options.pollTimeoutMs ?? 400;
		this.#open = openLive(options.path, options.outputReportByteLength, "readwrite");
	}

	get bytesSent(): number {
		return this.#bytesSent;
	}

	get citations(): string[] {
		return this.#grant.citations;
	}

	send(frame: Uint8Array): void {
		if (!this.#grant.isGranted) throw new MissingGrantError("grant lost between construction and send");
		for (const report of splitReports(frame)) {
			// Block until the write is on the wire. `void promise` here would let `poll()` run
			// against a device that had not yet received the report, which reads as a silent
			// timeout and would be indistinguishable from a device that ignored the command.
			this.#writeBlocking(this.#reportId === null ? report : withId(report, this.#reportId));
		}
	}

	#writeBlocking(wire: Uint8Array): void {
		let done = false;
		let failure: unknown = null;
		void this.#open.write(wire).then(
			() => {
				done = true;
			},
			(error: unknown) => {
				failure = error;
				done = true;
			},
		);
		const deadline = Date.now() + 2000;
		while (!done && Date.now() < deadline) Bun.sleepSync(1);
		if (!done) throw new Error("HID write did not complete within 2 s");
		if (failure) throw failure instanceof Error ? failure : new Error(String(failure));
		this.#bytesSent += wire.length;
	}

	poll(): Uint8Array | null {
		// Synchronous signature the `Transport` interface expects; the handle is overlapped, so a
		// bounded wait is used rather than a blocking read.
		const report = this.#readBlocking(this.#pollTimeoutMs);
		return report ? parseReport(report) : null;
	}

	#readBlocking(timeoutMs: number): Uint8Array | null {
		let out: Uint8Array | null = null;
		let done = false;
		void this.#open.read(timeoutMs).then(
			(r) => {
				out = r;
				done = true;
			},
			() => {
				done = true;
			},
		);
		const deadline = Date.now() + timeoutMs + 250;
		while (!done && Date.now() < deadline) {
			// The FFI read resolves on the event; spin with a short yield until it lands.
			Bun.sleepSync(1);
		}
		return out;
	}

	identity(): LinkIdentity {
		return liveIdentity();
	}

	async close(): Promise<void> {
		await this.#open.close();
	}
}

/**
 * Report ID of the vendor command collection.
 *
 * `MI_02` declares `out=33`, so one byte of that is a report ID. The firmware says which: the
 * dispatcher at `0x0800A29C` begins `LDRB R0,[R0] ; CMP R0,#2 ; BNE default`, so a vendor command
 * arrives with the report ID **2** in front of it. The runtime application reads `payload[1]` as
 * the command byte and `payload[2]` as its argument, which is exactly `02 B9 <mode>` on the wire.
 */
export const VENDOR_REPORT_ID = 2;
/** Logical length of the vendor OUT payload: the 32 bytes the firmware indexes into. */
export const VENDOR_LOGICAL_REPORT = 32;
/** Wire length Windows expects for a vendor OUT write on MI_02: report ID plus payload. */
export const VENDOR_WIRE_LENGTH = VENDOR_LOGICAL_REPORT + 1;

/** Prepend a measured report ID. */
export function withId(report: Uint8Array, id: number): Uint8Array {
	const out = new Uint8Array(report.length + 1);
	out[0] = id & 0xff;
	out.set(report, 1);
	return out;
}

/** Read-only handle on a 12-byte pen interface, for measurement. Carries no write path at all. */
export interface PenReader {
	readonly path: string;
	read(timeoutMs: number): Promise<Uint8Array | null>;
	close(): Promise<void>;
}

export function openPenReader(): PenReader | null {
	const pen = describeDevices(TARGET_VID, 0x0936).find((d) => d.caps.inputReportByteLength === 12);
	if (!pen) return null;
	const handle = openLive(pen.path, pen.caps.outputReportByteLength, "read");
	return {
		path: pen.path,
		read: (ms) => handle.read(ms),
		close: () => handle.close(),
	};
}