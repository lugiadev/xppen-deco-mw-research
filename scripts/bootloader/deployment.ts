// origin: new — the deployment transaction: what to send, in what order, and what stops it.
//
// The device offers one instrument — command 4, a 16-bit CRC over a range of flash — and one
// statement of identity, command 1. Everything else is an assertion the host cannot check. So the
// transaction is built around the instrument:
//
//   * every program frame is followed by a command-4 read of the span it wrote, and that read is
//     both the verification and the flow-control barrier (the device processes commands in order, so
//     its reply proves the preceding frames were consumed, not merely queued);
//   * the erase is verified the same way, against the CRC of a blank page, because "erased" has a
//     known content;
//   * command 5 is the one step with no acknowledgement at all: a successful jump and a refused
//     jump are both silence (0x08002BAC: the reply is only staged after it returns, and it does not
//     return when the gate passes).
//
// Nothing here reads a byte back. The device has no read command; a byte-exact backup is a CRC
// bisection, which is why the vendor tool takes minutes for 128 KiB.

import { RECORD, encodeRange, encodeRecord } from "./hexrecords";
import {
	APP_BASE,
	ERASE_END,
	FLASH_BASE,
	PAGE_SIZE,
	PROGRAM_LIMIT,
	STORE_BASE,
	STORE_PAGE_SIZE,
	buildRecord,
} from "./flash";
import {
	buildFrame,
	crc16,
	eraseRequest,
	finalizeRequest,
	infoRequest,
	parseEraseReply,
	parseInfoReply,
	parseProgramReply,
	parseRangeCrcReply,
	parseReport,
	programRequest,
	rangeCrcRequest,
	splitReports,
	type InfoReply,
} from "./protocol";

export interface Transport {
	/** Send one frame; the transport is responsible for its own 64-byte report splitting. */
	send(frame: Uint8Array): void;
	/** Next IN report, or null when the device has said nothing. */
	poll(): Uint8Array | null;
	/** What the device is enumerating as right now: "28BD:FFF1", "28BD:0936", or "". */
	identity(): string;
}

export class MockTransport implements Transport {
	private queue: Uint8Array[] = [];

	constructor(private readonly device: { send(report: Uint8Array): Uint8Array | null; enumerated: string }) {}

	send(frame: Uint8Array): void {
		for (const report of splitReports(frame)) {
			const reply = this.device.send(report);
			if (reply) this.queue.push(reply);
		}
	}

	poll(): Uint8Array | null {
		return this.queue.shift() ?? null;
	}

	identity(): string {
		return this.device.enumerated;
	}
}

export interface StepResult {
	name: string;
	ok: boolean;
	detail: string;
}

export interface DeployPlan {
	/** Start address of the image. Must be 4-aligned. */
	start: number;
	image: Uint8Array;
	/** Erase before writing. Without it, programming into non-blank flash fails silently. */
	erase: boolean;
	/** Refuse an image whose tail lies above the erase window and so can never be erased again. */
	requireErasable?: boolean;
	/** Records to replay after the erase (the boot-state store, if the caller has a snapshot). */
	restoreRecords?: { id: number; data: Uint8Array; slot: number }[];
	/** Data bytes per type-0 record; multiple of 4. */
	recordChunk?: number;
	/** Bytes of record stream per command-3 frame. Keeps the decoder accumulator under 1000. */
	frameBudget?: number;
	/** Bytes of image verified per command-4 request; must stay <= 0xFFFF. */
	verifySpan?: number;
}

export interface DeployResult {
	ok: boolean;
	steps: StepResult[];
	stoppedAt?: string;
	/** The store page's CRC before the erase: a fingerprint, not a backup. */
	storeCrcBefore?: number;
	info?: InfoReply;
}

export const DEFAULTS = {
	recordChunk: 32,
	frameBudget: 900,
	verifySpan: 0x4000,
} as const;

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

function concat(parts: Uint8Array[]): Uint8Array {
	const total = parts.reduce((n, p) => n + p.length, 0);
	const out = new Uint8Array(total);
	let at = 0;
	for (const p of parts) {
		out.set(p, at);
		at += p.length;
	}
	return out;
}

function crcOfBlank(length: number): number {
	return crc16(new Uint8Array(length).fill(0xff));
}

class Session {
	constructor(private readonly transport: Transport) {}

	/** Send a frame and wait for its reply; null means the device said nothing. */
	request(payload: Uint8Array): Uint8Array | null {
		this.transport.send(buildFrame(payload));
		const report = this.transport.poll();
		if (!report) return null;
		return parseReport(report);
	}

	info(): InfoReply | null {
		const reply = this.request(infoRequest());
		return reply ? parseInfoReply(reply) : null;
	}

	rangeCrc(address: number, length: number): number | null {
		const reply = this.request(rangeCrcRequest(address, length));
		return reply ? parseRangeCrcReply(reply) : null;
	}
}


/**
 * Cut a byte range into command-3 payloads.
 *
 * Two constraints, both from the walker at 0x08002D36:
 *   - records are whole within a frame (the walker restarts at payload[1] and keeps no record
 *     state, so a split record is parsed as garbage);
 *   - each frame carries its own extended-address record (the base is RAM state at 0x2000028C, so
 *     without it a dropped frame would leave the rest of the span pointing at 0x0000xxxx).
 */
export function programFrames(
	address: number,
	span: Uint8Array,
	options: { recordChunk?: number; frameBudget?: number } = {},
): Uint8Array[] {
	const recordChunk = options.recordChunk ?? DEFAULTS.recordChunk;
	const frameBudget = options.frameBudget ?? DEFAULTS.frameBudget;
	const encoded = encodeRange(address, span, { chunk: recordChunk });
	const frames: Uint8Array[] = [];
	let cursor = 0;
	while (cursor < encoded.parts.length) {
		const chunk: Uint8Array[] = [];
		let size = 0;
		while (cursor < encoded.parts.length && size + encoded.parts[cursor].bytes.length <= frameBudget) {
			size += encoded.parts[cursor].bytes.length;
			chunk.push(encoded.parts[cursor].bytes);
			cursor++;
		}
		if (chunk.length === 0) throw new Error(`a ${encoded.parts[cursor].bytes.length}-byte record exceeds the frame budget`);
		const base = encoded.parts[cursor - chunk.length].address & 0xffff0000;
		const prelude = encodeRecord(RECORD.extLinear, 0, Uint8Array.of((base >>> 24) & 0xff, (base >>> 16) & 0xff));
		frames.push(programRequest(concat([prelude, ...chunk])));
	}
	return frames;
}

/** Run the whole transaction. Stops at the first step that cannot be confirmed. */
export function deploy(plan: DeployPlan, transport: Transport): DeployResult {
	const steps: StepResult[] = [];
	const result: DeployResult = { ok: false, steps };
	const session = new Session(transport);
	const frameBudget = plan.frameBudget ?? DEFAULTS.frameBudget;
	const verifySpan = plan.verifySpan ?? DEFAULTS.verifySpan;
	const recordChunk = plan.recordChunk ?? DEFAULTS.recordChunk;

	for (const step of preflight(plan)) {		steps.push(step);
		if (!step.ok) {
			result.stoppedAt = `preflight:${step.name}`;
			return result;
		}
	}

	if (transport.identity() !== "28BD:FFF1") {
		steps.push({ name: "bootloader-present", ok: false, detail: `device enumerates as ${transport.identity() || "nothing"}` });
		result.stoppedAt = "bootloader-present";
		return result;
	}

	const info = session.info();
	if (!info) {
		steps.push({ name: "info", ok: false, detail: "no reply to command 1: the device is not answering" });
		result.stoppedAt = "info";
		return result;
	}
	result.info = info;
	steps.push({ name: "info", ok: true, detail: `status ${info.status}, state ${info.state}` });

	const storeCrcBefore = session.rangeCrc(STORE_BASE, STORE_PAGE_SIZE);
	if (storeCrcBefore === null) {
		steps.push({ name: "store-snapshot", ok: false, detail: "no reply to command 4 on the store page" });
		result.stoppedAt = "store-snapshot";
		return result;
	}
	result.storeCrcBefore = storeCrcBefore;
	steps.push({
		name: "store-snapshot",
		ok: true,
		detail: `store page CRC 0x${storeCrcBefore.toString(16).padStart(4, "0")} — a fingerprint, not a backup: the device cannot read bytes back`,
	});

	if (plan.erase) {
		const reply = session.request(eraseRequest());
		if (!reply) {
			steps.push({ name: "erase", ok: false, detail: "no reply to command 2" });
			result.stoppedAt = "erase";
			return result;
		}
		try {
			parseEraseReply(reply);
		} catch (error) {
			steps.push({ name: "erase", ok: false, detail: String(error) });
			result.stoppedAt = "erase";
			return result;
		}
		steps.push({ name: "erase", ok: true, detail: "reply {02}; the reply is sent after the 111 pages are erased" });

		const window = ERASE_END - plan.start;
		for (let at = 0; at < window; at += verifySpan) {
			const length = Math.min(verifySpan, window - at);
			const got = session.rangeCrc(plan.start + at, length);
			const want = crcOfBlank(length);
			if (got !== want) {
				steps.push({
					name: "erase-blank-check",
					ok: false,
					detail: `0x${(plan.start + at).toString(16)}..+${length}: got ${got === null ? "silence" : `0x${got.toString(16)}`}, blank is 0x${want.toString(16)}`,
				});
				result.stoppedAt = "erase-blank-check";
				return result;
			}
		}
		steps.push({ name: "erase-blank-check", ok: true, detail: `blank confirmed over 0x${plan.start.toString(16)}..0x${ERASE_END.toString(16)}` });
	}

	for (let at = 0; at < plan.image.length; at += verifySpan) {
		const length = Math.min(verifySpan, plan.image.length - at);
		const address = plan.start + at;
		const span = plan.image.subarray(at, at + length);
		const frames = programFrames(address, span, { recordChunk, frameBudget });
		for (let i = 0; i < frames.length; i++) {
			const reply = session.request(frames[i]);
			if (!reply) {
				steps.push({ name: "program", ok: false, detail: `no reply for frame ${i + 1}/${frames.length} of 0x${address.toString(16)}` });
				result.stoppedAt = "program";
				return result;
			}
			try {
				parseProgramReply(reply);
			} catch (error) {
				steps.push({ name: "program", ok: false, detail: String(error) });
				result.stoppedAt = "program";
				return result;
			}
		}
		const got = session.rangeCrc(address, length);
		const want = crc16(span);
		if (got !== want) {
			steps.push({
				name: "verify-span",
				ok: false,
				detail: `0x${address.toString(16)}..+${length}: device 0x${(got ?? 0).toString(16)}, image 0x${want.toString(16)}${got === null ? " (no reply)" : ""}`,
			});
			result.stoppedAt = "verify-span";
			return result;
		}
		steps.push({ name: "verify-span", ok: true, detail: `0x${address.toString(16)}..+${length} matches 0x${want.toString(16)}` });
	}

	for (const record of plan.restoreRecords ?? []) {
		// The host cannot ask the store to allocate (that needs code on the device), so the slot is
		// supplied. It must be blank: flash can only clear bits, and a stale marker byte is exactly
		// what makes the reader at 0x080026D0 return an older record instead of this one.
		const address = STORE_BASE + record.slot * 32;
		if (record.slot < 0 || record.slot >= 32) {
			steps.push({ name: "restore-record", ok: false, detail: `slot ${record.slot} is outside the readable page` });
			result.stoppedAt = "restore-record";
			return result;
		}
		const blank = session.rangeCrc(address, 32);
		if (blank !== blankCrc(32)) {
			steps.push({
				name: "restore-record",
				ok: false,
				detail: `slot ${record.slot} at 0x${address.toString(16)} is not blank (crc ${blank === null ? "silence" : `0x${blank.toString(16)}`})`,
			});
			result.stoppedAt = "restore-record";
			return result;
		}
		const encoded = encodeRange(address, buildRecord(record.id, record.data), { chunk: recordChunk });
		if (encoded.bytes.length > frameBudget) {
			steps.push({ name: "restore-record", ok: false, detail: "record stream does not fit one frame" });
			result.stoppedAt = "restore-record";
			return result;
		}
		if (!session.request(programRequest(encoded.bytes))) {
			steps.push({ name: "restore-record", ok: false, detail: `no reply writing id ${record.id}` });
			result.stoppedAt = "restore-record";
			return result;
		}
		const after = session.rangeCrc(address, 32);
		const want = crc16(buildRecord(record.id, record.data));
		if (after !== want) {
			steps.push({ name: "restore-record", ok: false, detail: `slot ${record.slot}: device ${after === null ? "silence" : `0x${after.toString(16)}`}, record 0x${want.toString(16)}` });
			result.stoppedAt = "restore-record";
			return result;
		}
		steps.push({ name: "restore-record", ok: true, detail: `id ${record.id} written at 0x${address.toString(16)} and read back by CRC` });
	}

	session.request(finalizeRequest());
	const after = transport.identity();
	steps.push({
		name: "finalize",
		ok: after !== "28BD:FFF1",
		detail:
			after === "28BD:FFF1"
				? "still enumerating as the bootloader: the gate refused, or the device is still there — command 5 answers nothing either way"
				: `enumerating as ${after}: the only positive evidence a jump happened`,
	});
	result.ok = steps.every((s) => s.ok);
	if (!result.ok) result.stoppedAt ??= "finalize";
	return result;
}

/** A blank-page CRC, exported so tests and reports agree with the transaction. */
export function blankCrc(length: number): number {
	return crcOfBlank(length);
}

