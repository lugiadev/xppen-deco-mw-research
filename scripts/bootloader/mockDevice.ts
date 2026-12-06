// origin: new — a mock of the AT32F415 HID bootloader, built from the image, not from a datasheet.
//
// The parts that matter are the parts that lie. This mock reproduces, in order of how much damage
// they do:
//
//  1. Command 3 never reports a write result. The word program's return value is destroyed at
//     0x08002DDE and the only reply is the loop-exit path at 0x08002E3A, reached on *every* exit
//     from the record walker, success or skip. A bad record sum (0x08002D7E) and an out-of-range
//     address (0x08002DAE) both land on that same reply.
//  2. Command 2's reply is one byte and carries no status (0x08002D1C sets the length to 1; the
//     second byte written at 0x08002D32 is outside the length and never transmitted).
//  3. Command 4 is the only verification instrument on the device, and its length field is 16 bits
//     wide (0x08002E1E) — a 128 KiB request becomes a zero-byte request and answers 0x0000.
//  4. Command 5 answers nothing either way: on a passing gate sub_8002BAC never returns, and on a
//     failing one the reply length was never set.
//  5. The erase (0x08002D2A, 111 pages from 0x08003800) wipes the boot-state store at 0x0801C000,
//     including the record the same command writes first at 0x08002D22.
//
// The receive state machine lives in decoder.ts; this file is the command layer.

import {
	APP_BASE,
	ERASE_END,
	ERASE_PAGES,
	ERASE_START,
	FLASH_BASE,
	PAGE_SIZE,
	RECORD_MARKER_AT,
	RECORD_SIZE,
	STORE_BASE,
	SettingsStore,
	sum8,
	type FlashModel,
} from "./flash";
import { FrameDecoder, type DecoderStats } from "./decoder";
import { walkProgramPayload } from "./program";
import { crc16 } from "./protocol";

export interface MockStats extends DecoderStats {
	programWords: number;
	programSkipsSum: number;
	programSkipsRange: number;
	programTailWords: number;
	pgErr: number;
	wrpErr: number;
	replies: Record<string, number>;
	readBeyondFlash: number;
}

export interface MockOptions {
	flash: FlashModel;
	/**
	 * Depth of the OUT report ring at 0x20000224. NOT ESTABLISHED offline: the ring's initialiser was
	 * not located in the image. Four is a guess, used only to make queue overflow testable.
	 */
	ringDepth?: number;
	/**
	 * State of the GPIO the boot path reads twice (0x080029F8 and 0x08002A2E, GPIOB bit 15 via
	 * 0x40010800). NOT MEASURED: which signal it is and which way round it reads. "idle" is the
	 * normal case — the device boots the application when the latch says so — and "asserted" models
	 * a strap that holds it in DFU.
	 */
	strap?: "idle" | "asserted";
	/** Model state 2 (the 0x08002A12 restore-from-0x08011800 path). Default off: unmodelled. */
	restoreOnState2?: boolean;
	/**
	 * Whether the application re-arms the latch when it starts. The stock store holds an id-1 record
	 * with state 1 (0x0801C240), and the bootloader itself only ever writes 0 (0x08002BAC) or 3
	 * (0x08002D1E) — so something else writes 1, and the only other code on the device is the
	 * application, which carries its own copy of the store routines at 0x08007284 and 0x0800772C.
	 */
	appRearmsLatch?: boolean;
}

export type Mode = "boot" | "app";

export class MockBootloader {
	readonly flash: FlashModel;
	readonly store: SettingsStore;
	mode: Mode = "boot";
	stats: MockStats = {
		reportsIn: 0,
		reportsDropped: 0,
		framesDispatched: 0,
		framesRejected: 0,
		accumulatorWraps: 0,
		programWords: 0,
		programSkipsSum: 0,
		programSkipsRange: 0,
		programTailWords: 0,
		pgErr: 0,
		wrpErr: 0,
		replies: {},
		readBeyondFlash: 0,
	};

	/** 0x200015A4, the IN buffer. Never cleared by the firmware, so the tail is stale. */
	private tx = new Uint8Array(64);
	/** 0x200011BA: u16 length at +0, payload from +2. */
	private staging: number[] = [];
	/** 0x20000270, the 12-byte boot-state record image. */
	bootState = new Uint8Array(12);
	/** 0x2000028C / 0x20000290: the extended address carried between command-3 frames. */
	private ext = { linear: 0, segment: 0 };
	private readonly decoder: FrameDecoder;
	private readonly strap: "idle" | "asserted";
	private readonly restoreOnState2: boolean;
	private readonly appRearmsLatch: boolean;

	constructor(options: MockOptions) {
		this.flash = options.flash;
		this.store = new SettingsStore(options.flash);
		this.strap = options.strap ?? "idle";
		this.restoreOnState2 = options.restoreOnState2 ?? false;
		this.appRearmsLatch = options.appRearmsLatch ?? true;
		this.decoder = new FrameDecoder(this.stats, options.ringDepth ?? 4);
		this.loadBootState();
	}

	/** 0x080029C4's read: a valid id-1 record seeds the RAM image, otherwise the RAM is zeroed. */
	private loadBootState(): void {
		const rec = this.store.find(1);
		this.bootState = new Uint8Array(12);
		if (rec) this.bootState.set(rec.data.subarray(0, 12));
	}

	get state(): number {
		return this.bootState[0];
	}

	/** Host-visible identity: the device answers commands only while in the bootloader. */
	get enumerated(): string {
		return this.mode === "boot" ? "28BD:FFF1" : "28BD:0936";
	}

	/** Host side of the link: one 64-byte OUT report, then one main-loop iteration. */
	send(report: Uint8Array): Uint8Array | null {
		this.enqueue(report);
		this.pump();
		return this.lastReply;
	}

	private lastReply: Uint8Array | null = null;

	enqueue(report: Uint8Array): void {
		if (this.mode !== "boot") return;
		this.decoder.enqueue(report);
	}

	pump(): void {
		this.lastReply = null;
		if (this.mode !== "boot") return;
		const payload = this.decoder.pump();
		if (payload) this.dispatch(payload);
	}

	private dispatch(payload: Uint8Array): void {
		const cmd = payload[0];
		this.staging = [];
		switch (cmd) {
			case 1:
				this.staging = [1, 1, 0]; // 0x08002D0A: len 3, 0x08002D10 writes 0x0001 at bytes 3..4
				break;
			case 2:
				this.cmdErase();
				break;
			case 3:
				this.cmdProgram(payload);
				break;
			case 4:
				this.cmdRangeCrc(payload);
				break;
			case 5:
				this.cmdFinalize();
				break;
			default:
				// 0x08002E44 with nothing staged: the encoder returns 0 and no report is sent.
				return;
		}
		this.emitReply(cmd);
	}

	private cmdErase(): void {
		// 0x08002D18: the RAM boot state becomes 3, and a record is written *before* the erase that
		// will destroy it (0x08002D22 then 0x08002D2A).
		this.bootState[0] = 3;
		try {
			this.store.write(1, this.bootState);
		} catch {
			// sub_800292C returns 1 either way; a store failure is not reported to the host.
		}
		for (let i = 0; i < ERASE_PAGES; i++) this.flash.erasePage(ERASE_START + i * PAGE_SIZE);
		this.staging = [2]; // 0x08002D1C sets the length to 1; 0x08002D32 writes outside it
	}

	private cmdRangeCrc(payload: Uint8Array): void {
		if (payload.length < 7) {
			// The device reads the fields unconditionally; a short payload yields whatever follows
			// the frame. Model that as a zero-length read at address 0.
			this.staging = [4, 0, 0];
			return;
		}
		const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
		const address = view.getUint32(1, true);
		const length = view.getUint16(5, true); // 0x08002E1E: LDRH.W, so 0x20000 arrives as 0
		const crc = crc16(this.readMaybe(address, length));
		this.staging = [4, crc & 0xff, (crc >> 8) & 0xff];
	}

	private readMaybe(address: number, length: number): Uint8Array {
		const out = new Uint8Array(length).fill(0xff);
		for (let i = 0; i < length; i++) {
			const off = address + i - FLASH_BASE;
			if (off >= 0 && off < this.flash.bytes.length) out[i] = this.flash.bytes[off];
			else if (off >= 0) this.stats.readBeyondFlash++;
		}
		return out;
	}

	/** 0x08002D36: the walker lives in program.ts; its reply is the loop exit, not a write result. */
	private cmdProgram(payload: Uint8Array): void {
		walkProgramPayload(payload, this.flash, this.stats, this.ext);
		// 0x08002E3A: len 1, payload {3}, on every exit from the walker.
		this.staging = [3];
	}

	/** 0x08002BAC: persist boot state 0, then take the gate at 0x08002710. */
	private cmdFinalize(): void {
		this.bootState[0] = 0;
		try {
			this.store.write(1, this.bootState);
		} catch {
			// as above: nothing propagates
		}
		if (this.gatePasses()) {
			this.jumpToApp();
		}
		// No reply either way: the staging length was never set, and on a successful jump
		// sub_8002BAC never returns.
	}

	/** Test hook: the extended address the walker carries between frames. */
	get extendedAddress(): { linear: number; segment: number } {
		return this.ext;
	}

	private jumpToApp(): void {
		this.mode = "app";
		this.decoder.reset();
		if (!this.appRearmsLatch) return;
		// The application's own store code (0x08007284) re-arms the latch, which is how the stock
		// record ended up holding state 1 while this bootloader only writes 0 or 3.
		const armed = this.bootState.slice();
		armed[0] = 1;
		const counter = (armed[2] | (armed[3] << 8)) + 1;
		armed[2] = counter & 0xff;
		armed[3] = (counter >> 8) & 0xff;
		try {
			this.store.write(1, armed);
		} catch {
			// nothing propagates
		}
	}

	/** (SP & 0x2FFE0000) == 0x20000000 at 0x08002716..0x0800271C. */
	gatePasses(): boolean {
		let sp: number;
		try {
			sp = this.flash.readWord(APP_BASE);
		} catch {
			return false;
		}
		return (sp & 0x2ffe0000) >>> 0 === 0x20000000;
	}

	/**
	 * Power cycle: 0x080029C4 boots from the store, not from RAM.
	 *
	 * With the strap idle, only state 1 auto-boots, and it does so from the main loop's
	 * `state == 1` test at 0x08002AB4 rather than from the boot path. State 0, 2 and 3 leave the
	 * bootloader up. With the strap asserted the boot path at 0x080029F4 holds states 1 and 3 in
	 * DFU and sends 0 and 2 straight to the gate.
	 */
	powerCycle(): Mode {
		this.loadBootState();
		this.decoder.reset();
		if (this.restoreOnState2 && this.state === 2) {
			const length = Math.min(this.bootState[4] | (this.bootState[5] << 8), 0xe000);
			const src = this.flash.read(APP_BASE + 0xe000, length);
			for (let page = 0; page < length; page += PAGE_SIZE) this.flash.erasePage(APP_BASE + page);
			for (let i = 0; i + 3 < length; i += 4) {
				const word = src[i] | (src[i + 1] << 8) | (src[i + 2] << 16) | (src[i + 3] << 24);
				this.flash.programWord(APP_BASE + i, word >>> 0);
			}
		}
		const boots =
			this.strap === "idle"
				? this.state === 1 && this.gatePasses()
				: this.state !== 1 && this.state !== 3 && this.gatePasses();
		this.mode = boots ? "app" : "boot";
		return this.mode;
	}

	private emitReply(cmd: number): void {
		if (this.staging.length === 0) return; // 0x080031A6: CBZ R5, nothing to send
		const body = new Uint8Array(this.staging.length + 2);
		body.set(this.staging, 0);
		const crc = crc16(Uint8Array.from(this.staging));
		body[this.staging.length] = crc & 0xff;
		body[this.staging.length + 1] = (crc >> 8) & 0xff;
		const frame: number[] = [0x01];
		for (const byte of body) {
			if (byte <= 0x10 && ((1 << byte) & 0x10012) !== 0) frame.push(0x10);
			frame.push(byte);
		}
		frame.push(0x04);
		if (frame.length > 64) throw new Error("reply longer than one report");
		this.staging = []; // 0x0800320C clears the staging length again
		this.tx.set(Uint8Array.from(frame), 0);
		this.stats.replies[String(cmd)] = (this.stats.replies[String(cmd)] ?? 0) + 1;
		this.lastReply = this.tx.slice();
	}

	/** Bytes of the store page 1 that still validate, for tests that reason about preservation. */
	liveRecords(): number {
		let n = 0;
		for (let slot = 0; slot < 32; slot++) {
			const off = STORE_BASE - FLASH_BASE + slot * RECORD_SIZE;
			const rec = this.flash.bytes.subarray(off, off + RECORD_SIZE);
			if (rec[RECORD_MARKER_AT] === 0xff && sum8(rec, 0, 31) === rec[31]) n++;
		}
		return n;
	}

	/** Convenience for tests and reports: the range the erase actually touched. */
	static eraseWindow(): { start: number; end: number; pages: number } {
		return { start: ERASE_START, end: ERASE_END, pages: ERASE_PAGES };
	}
}
