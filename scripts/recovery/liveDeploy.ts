// origin: new — the live deployment transaction, with the one ordering that makes it survivable.
//
// The bootloader verifies nothing. `cmd 3` loop-exits and answers `{03}` for a record it wrote and
// a record it skipped; the plugin result is never read (CL-111). So the only thing standing between
// a half-written image and a tablet that boots into erased flash is **the order the bytes go in**.
//
// The boot gate `sub_8002710` tests SP plausibility alone. An image whose first two words are
// absent or `0xFFFFFFFF` fails that gate, so the bootloader stays put and the device remains
// reachable. Therefore:
//
//   phase 1  erase
//   phase 2  program the image from 0x08003808 upward — everything except the reset vector pair
//   phase 3  verify phase 2 with cmd 4, span by span, until every span matches
//   phase 4  program the 8 bytes at 0x08003800: reset vector first, SP second
//   phase 5  verify from 0x08003800 again
//   phase 6  finalize
//
// The SP is the **last 4 bytes written in the entire transaction**. Until they land the gate cannot
// pass, so every failure in phases 1–4 leaves a device that still enumerates as `28BD:FFF1`.
//
// What this does not fix, stated plainly: it does not detect corruption that happens *after* the SP
// lands, and it does not make `cmd 5`'s silence unambiguous. Both stop the transaction rather than
// being retried, and neither has a recovery without physical access.

import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";

import {
	crc16,
	eraseRequest,
	finalizeRequest,
	infoRequest,
	parseEraseReply,
	parseInfoReply,
	parseProgramReply,
	rangeCrcRequest,
	parseRangeCrcReply,
} from "../bootloader/protocol";
import { APP_BASE, BOOTLOADER_SIZE, FLASH_SIZE, STORE_BASE } from "../bootloader/flash";
import { Session, type Transport } from "../bootloader/transport";
import { programFrames } from "../bootloader/deployment";
import { DeviceWriteGrant } from "../bootloader/liveTransport";

/** Byte offsets this transaction must never program: the bootloader and the settings store. */
export const PROTECTED = [
	{ start: 0x08000000, end: 0x08000000 + BOOTLOADER_SIZE, why: "bootloader" },
	{ start: STORE_BASE, end: STORE_BASE + 0x800, why: "settings store" },
] as const;

export type Phase =
	| "precheck"
	| "erase"
	| "program-body"
	| "verify-body"
	| "arm-sp"
	| "verify-head"
	| "finalize"
	| "confirm";

export type Outcome =
	| { status: "complete"; sha256: string; journalPath: string }
	| { status: "stopped"; phase: Phase; reason: string; journalPath: string };

export interface LiveDeployOptions {
	grant: DeviceWriteGrant;
	transport: Transport;
	image: Uint8Array;
	expectedSha256: string;
	journalPath: string;
	/** Span size for cmd 4. Must fit the 16-bit length field. */
	spanBytes?: number;
	/** Info poll attempts after finalize, before the outcome is declared ambiguous. */
	confirmPolls?: number;
	/** How long the device is given to finish erasing before the blank read-back starts. */
	eraseSettleMs?: number;
}

const RECORD_CHUNK = 32;
/** Span used for blank verification. One erase page. */
const BLANK_SPAN = 0x400;
const FRAME_BUDGET = 900;

function sha256(bytes: Uint8Array): string {
	return createHash("sha256").update(bytes).digest("hex");
}

class Stop extends Error {
	constructor(
		readonly phase: Phase,
		message: string,
	) {
		super(message);
	}
}

/**
 * Run one forward transaction.
 *
 * Every step is journalled before it is attempted and again after it lands, so an interrupted run
 * leaves a record of what was in flight. An open `attempt` with no matching `ok` is treated as
 * ambiguous and never replayed by this function: it stops and says so.
 */
export function liveDeploy(options: LiveDeployOptions): Outcome {
	const { grant, transport, image, expectedSha256, journalPath } = options;
	const span = options.spanBytes ?? 0x4000;
	const confirmPolls = options.confirmPolls ?? 40;

	mkdirSync(dirname(journalPath), { recursive: true });
	const journal = (event: string, detail: string): void => {
		appendFileSync(journalPath, `${new Date().toISOString()}\t${event}\t${detail}\n`);
	};

	let phase: Phase = "precheck";
	const step = <T>(name: Phase, body: () => T): T => {
		phase = name;
		journal("attempt", `${name} ${detailFor(name)}`);
		const value = body();
		journal("ok", name);
		return value;
	};

	try {
		// An interrupted transaction must not be silently restarted, and the audit has to read the
		// journal *before* this run appends anything to it — otherwise a brand-new journal already
		// looks like it holds an unfinished step.
		if (existsSync(journalPath)) {
			const prior = readFileSync(journalPath, "utf8");
			const lines = prior.split("\n");
			const attempts = lines.filter((line) => line.includes("\tattempt\t")).length;
			const oks = lines.filter((line) => line.includes("\tok\t")).length;
			const completed = prior.includes("\tcomplete\t");
			if (attempts > oks && !completed) {
				throw new Stop(
					"precheck",
					`journal ${journalPath} holds ${attempts - oks} uncompleted step(s); an interrupted transaction is not replayed`,
				);
			}
		}

		// ---- precheck: nothing is written until every one of these holds -------------------
		journal("attempt", "precheck grant, hash, journal, identity");
		if (!grant.isGranted) throw new Stop("precheck", "no device-write grant");
		// Only the application and its caves. The image is a whole 128 KiB flash, most of which is
		// 0xFF above the caves and a settings store below that this must never write: `cmd 3` has
		// no range check, so an over-long stream would program straight through 0x0801C000.
		const bodyStart = APP_BASE + 8;
		const bodyEnd = appContentEnd(image);
		if (bodyEnd <= bodyStart) throw new Stop("precheck", "application content is empty");
		if (bodyEnd > STORE_BASE) throw new Stop("precheck", `application content ends at 0x${bodyEnd.toString(16)}, past the store`);
		assertNotProtected(bodyStart, bodyEnd - bodyStart);
		if (image.length !== FLASH_SIZE) throw new Stop("precheck", `image is ${image.length} bytes`);
		const actual = sha256(image);
		if (actual !== expectedSha256) {
			throw new Stop("precheck", `image hashes to ${actual}, expected ${expectedSha256}`);
		}
		// The interrupted-journal audit has already run above, before this run appended anything.
		if (transport.identity() !== "28BD:FFF1") {
			throw new Stop("precheck", `device enumerates as ${transport.identity() || "nothing"}, not 28BD:FFF1`);
		}
		journal("ok", "precheck");
		journal("bound", `image ${actual} on ${transport.identity()}`);

		// `Session` frames a payload and parses the reply report, which is what the `Transport`
		// contract expects on both sides. Hand-rolling it here would get the framing wrong.
		const session = new Session(transport);

		// ---- erase -------------------------------------------------------------------------
		// CL-119: `cmd 2` does not reply. The erase completes and stays silent, so the absence of
		// a response is *ambiguous* — it is neither proof of success nor proof of failure. The
		// erase is therefore sent exactly once and its result is established by reading the flash
		// back, never by waiting for an acknowledgement and never by sending it again.
		step("erase", () => {
			const reply = session.request(eraseRequest());
			journal("erase-reply", reply ? `[${[...reply].join(",")}]` : "none (expected: cmd 2 is silent)");
			if (reply) parseEraseReply(reply);
		});

		// ---- independent confirmation that the erase happened -------------------------------
		// The erase runs while the device is unresponsive, so the read-back is retried. Only the
		// read is retried: the erase itself was sent once and is never re-sent.
		Bun.sleepSync(options.eraseSettleMs ?? 4000);

		step("verify-blank", () => {
			const blank = crc16(new Uint8Array(BLANK_SPAN).fill(0xff));
			// The program range must be blank, and so must the settings page: a wiped store is
			// the one unambiguous side effect of an erase that reached 0x0801F400.
			const ranges = [
				{ at: APP_BASE, len: bodyEnd - APP_BASE },
				{ at: STORE_BASE, len: BLANK_SPAN },
			];
			for (const r of ranges) {
				for (let off = 0; off < r.len; off += BLANK_SPAN) {
					const len = Math.min(BLANK_SPAN, r.len - off);
					const expected = len === BLANK_SPAN ? blank : crc16(new Uint8Array(len).fill(0xff));
					let rep: Uint8Array | null = null;
					for (let attempt = 0; attempt < 4 && !rep; attempt++) rep = session.request(rangeCrcRequest(r.at + off, len));
					if (!rep) {
						throw new Stop("verify-blank", `no reply reading 0x${(r.at + off).toString(16)}: erase result unknown, not repeating it`);
					}
					const got = parseRangeCrcReply(rep);
					if (got !== expected) {
						throw new Stop(
							"verify-blank",
							`0x${(r.at + off).toString(16)} is not blank (0x${got.toString(16)}): the erase did not reach it, and it is not repeated`,
						);
					}
				}
			}
			journal("ok", "verify-blank erase confirmed by read-back");
		});

		// ---- program everything except the first 8 bytes ----------------------------------
		step("program-body", () => {
			const bytes = image.subarray(bodyStart - 0x08000000, bodyEnd - 0x08000000);
			programRange(session, bodyStart, bytes, journal);
		});

		// ---- verify the body before anything makes the gate pass --------------------------
		step("verify-body", () => {
			const bytes = image.subarray(bodyStart - 0x08000000, bodyEnd - 0x08000000);
			verifyRange(session, bodyStart, bytes, span, "verify-body");
		});

		// ---- arm: reset vector, then SP. The last four bytes written in the transaction. ---
		step("arm-sp", () => {
			const head = image.subarray(APP_BASE - 0x08000000, APP_BASE - 0x08000000 + 8);
			// Reset vector first, at APP_BASE+4, pointing into code that is already verified.
			// Writing it at APP_BASE would put the vector where the SP belongs and leave the
			// vector word erased.
			programRange(session, APP_BASE + 4, head.subarray(4, 8), journal);
			// Then the SP alone, at APP_BASE: the final four bytes of the whole operation.
			programRange(session, APP_BASE, head.subarray(0, 4), journal);
		});

		step("verify-head", () => {
			verifyRange(session, APP_BASE, image.subarray(APP_BASE - 0x08000000, APP_BASE - 0x08000000 + 8), span, "verify-head");
		});

		// ---- finalize. Silence is expected and is not success. ----------------------------
		step("finalize", () => {
			// cmd 5 never replies on a passing gate (0x08002BAC does not return), so a reply of
			// any kind means the gate refused. Do not read it as confirmation.
			const reply = session.request(finalizeRequest());
			if (reply) throw new Stop("finalize", `cmd 5 replied where silence was expected: ${[...reply].join(",")}`);
		});

		// ---- confirm by enumeration, not by faith ----------------------------------------
		step("confirm", () => {
			for (let i = 0; i < confirmPolls; i++) {
				const now = transport.identity();
				if (now === "28BD:0936") return;
				if (now === "" ) throw new Stop("confirm", "device left the bus after finalize: outcome ambiguous");
			}
			throw new Stop("confirm", `device still enumerates as ${transport.identity()} after ${confirmPolls} polls`);
		});

		journal("complete", actual);
		return { status: "complete", sha256: actual, journalPath };
	} catch (error) {
		if (error instanceof Stop) {
			journal("stopped", `${error.phase} ${error.message}`);
			return { status: "stopped", phase: error.phase, reason: error.message, journalPath };
		}
		const message = error instanceof Error ? error.message : String(error);
		journal("error", `${phase} ${message}`);
		return { status: "stopped", phase, reason: message, journalPath };
	}
}

function detailFor(phase: Phase): string {
	const detail: Record<Phase, string> = {
		precheck: "grant, hash, journal, identity",
		erase: "cmd 2 over 0x08003800..0x0801F3FF",
		"program-body": "cmd 3 from 0x08003808",
		"verify-body": "cmd 4 spans",
		"arm-sp": "reset vector then SP",
		"verify-head": "cmd 4 on the vector pair",
		finalize: "cmd 5",
		confirm: "re-enumerate as 28BD:0936",
	};
	return detail[phase];
}

/**
 * Highest address the application actually occupies, rounded up to a word.
 *
 * The bootloader has no notion of image length: it programs whatever records arrive, wherever they
 * say. The bound therefore has to come from the image, and it must stop short of the settings store
 * because `cmd 2` erases 111 pages and `cmd 3` writes with no range check at all.
 */
export function appContentEnd(image: Uint8Array): number {
	const stockBlank = 0xff;
	for (let i = STORE_BASE - 0x08000000 - 1; i >= APP_BASE - 0x08000000; i--) {
		if (image[i] !== stockBlank) return 0x08000000 + ((i + 4) & ~3);
	}
	return APP_BASE;
}

function assertNotProtected(start: number, length: number): void {
	for (const region of PROTECTED) {
		if (start < region.end && start + length > region.start) {
			throw new Stop("precheck", `write of 0x${start.toString(16)}+0x${length.toString(16)} touches the ${region.why}`);
		}
	}
}

function programRange(
	session: { request(p: Uint8Array): Uint8Array | null },
	start: number,
	bytes: Uint8Array,
	journal: (e: string, d: string) => void,
): void {
	// Frames must be split on record boundaries. Slicing the byte stream at a fixed offset cuts a
	// record in half, and the device's walker drops a partial record without saying so — the reply
	// is `{03}` either way, so the loss only surfaces as a failed span later.
	const frames = programFrames(start, bytes, { recordChunk: RECORD_CHUNK, frameBudget: FRAME_BUDGET });
	for (let i = 0; i < frames.length; i++) {
		const reply = session.request(frames[i]!);
		if (!reply) throw new Stop("program-body", `no reply to cmd 3 frame ${i}/${frames.length}: outcome unknown`);
		parseProgramReply(reply);
		journal("programmed", `frame ${i + 1}/${frames.length}`);
	}
}

function verifyRange(
	session: { request(p: Uint8Array): Uint8Array | null },
	start: number,
	bytes: Uint8Array,
	span: number,
	phase: Phase,
): void {
	if (span <= 0 || span > 0xffff) throw new Stop(phase, `span ${span} does not fit the 16-bit length field`);
	for (let off = 0; off < bytes.length; off += span) {
		const length = Math.min(span, bytes.length - off);
		const expected = crc16(bytes.subarray(off, off + length));
		const reply = session.request(rangeCrcRequest(start + off, length));
		if (!reply) throw new Stop(phase, `no reply to cmd 4 at 0x${(start + off).toString(16)}`);
		const observed = parseRangeCrcReply(reply);
		if (observed !== expected) {
			throw new Stop(
				phase,
				`span 0x${(start + off).toString(16)} len 0x${length.toString(16)} expected 0x${expected.toString(16)} got 0x${observed.toString(16)}`,
			);
		}
	}
}

