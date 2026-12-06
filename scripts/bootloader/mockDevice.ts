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
//  4. The decoder dispatches on the first EOF and discards the remainder of that report
//     (0x08002CE8 .. 0x08002E5E), so a report can carry at most one frame's worth of bytes.
//  5. The accumulator index resets only on an unescaped 0x01 (0x08002C96) or when it reaches 1000
//     (0x08002C2E) — never on a completed frame. A frame whose SOF is lost poisons the next one.
//  6. The erase (0x08002D2A, 111 pages from 0x08003800) wipes the boot-state store at 0x0801C000,
//     including the record the same command writes first at 0x08002D22.

import { ACCUMULATOR_LIMIT, EOF, ESC, REPORT_SIZE, SOF, crc16 } from "./protocol";
import {
	APP_BASE,
	ERASE_END,
	ERASE_PAGES,
	ERASE_START,
	FLASH_BASE,
	PAGE_SIZE,
	PROGRAM_LIMIT,
	RECORD_MARKER_AT,
	RECORD_SIZE,
	STORE_BASE,
	SettingsStore,
	sum8,
	type FlashModel,
} from "./flash";

export interface MockStats {
	reportsIn: number;
	reportsDropped: number;
	framesDispatched: number;
	framesRejected: number;
	accumulatorWraps: number;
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
	/** Model state 2 (the 0x08002A12 restore-from-0x08011800 path). Default off: unmodelled. */
	restoreOnState2?: boolean;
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

	/** Buffer at 0x20000DD0: index in the first two bytes, payload from +2. */
	private acc = new Uint8Array(0x420);
	private accIndex = 0;
	private pendingEscape = false;
	/** 0x2000027C, the "saw 0x10" flag; it survives the report boundary. */
	private ring: Uint8Array[] = [];
	private readonly ringDepth: number;
	/** 0x200015A4, the IN buffer. Never cleared by the firmware, so the tail is stale. */
	private tx = new Uint8Array(REPORT_SIZE);
	/** 0x200011BA: u16 length at +0, payload from +2. */
	private staging: number[] = [];
	/** 0x20000270, the 12-byte boot-state record image. */
	bootState = new Uint8Array(12);
	/** 0x2000028C / 0x20000290: the extended address carried between command-3 frames. */
	private extLinear = 0;
	private extSegment = 0;
	private readonly restoreOnState2: boolean;

	constructor(options: MockOptions) {
		this.flash = options.flash;
		this.store = new SettingsStore(options.flash);
		this.ringDepth = options.ringDepth ?? 4;
		this.restoreOnState2 = options.restoreOnState2 ?? false;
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

	/** Push an OUT report into the ring; silently dropped when the ring is full (0x08002B5C). */
	enqueue(report: Uint8Array): void {
		this.stats.reportsIn++;
		if (this.mode !== "boot") return;
		if (this.ring.length >= this.ringDepth) {
			this.stats.reportsDropped++;
			return;
		}
		this.ring.push(report.slice());
	}

	/** One iteration of 0x08002BF0: pop a report, scan up to 64 bytes, maybe dispatch. */
	pump(): void {
		this.lastReply = null;
		if (this.mode !== "boot") return;
		const report = this.ring.shift();
		if (!report) return;
		let i = 0;
		let remaining = REPORT_SIZE;
		while (remaining > 0 && i < report.length) {
			const byte = report[i++];
			remaining--;
			if (this.pendingEscape) {
				this.pendingEscape = false;
				this.storeByte(byte);
				continue;
			}
			if (byte === ESC) {
				this.pendingEscape = true;
				continue;
			}
			if (byte === SOF) {
				this.accIndex = 0; // 0x08002C96
				continue;
			}
			if (byte === EOF) {
				// The index is never reset on a completed frame (0x08002CDE clears the tick counter
				// instead), so the next frame has to carry its own SOF.
				if (this.accIndex >= 3 && this.frameValid()) {
					this.stats.framesDispatched++;
					this.dispatch();
					return; // 0x08002CE8 .. 0x08002E5E: the rest of the report is discarded
				}
				this.stats.framesRejected++;
				continue;
			}
			this.storeByte(byte);
		}
	}

	private storeByte(byte: number): void {
		if (this.accIndex >= ACCUMULATOR_LIMIT) {
			this.accIndex = 0;
			this.stats.accumulatorWraps++;
		}
		this.acc[2 + this.accIndex] = byte;
		this.accIndex = (this.accIndex + 1) & 0xffff;
	}

	private frameValid(): boolean {
		const stored = this.acc[2 + this.accIndex - 2] | (this.acc[2 + this.accIndex - 1] << 8);
		return crc16(this.acc.subarray(2, 2 + this.accIndex - 2)) === stored;
	}

	private payload(): Uint8Array {
		return this.acc.subarray(2, 2 + this.accIndex);
	}

	private dispatch(): void {
		const payload = this.payload();
		const cmd = payload[0];
		this.staging = [];
		switch (cmd) {
			case 1:
				this.cmdInfo();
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

	private cmdInfo(): void {
		// 0x08002D0A: len 3; 0x08002D10 writes 0x0001 over bytes 3..4.
		this.staging = [1, 1, 0];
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
		for (let i = 0; i < ERASE_PAGES; i++) {
			this.flash.erasePage(ERASE_START + i * PAGE_SIZE);
		}
		this.staging = [2]; // 0x08002D1C: R4 = 1, so the byte written at 0x08002D32 is not transmitted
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
			const a = address + i;
			const off = a - FLASH_BASE;
			if (off >= 0 && off < this.flash.bytes.length) {
				out[i] = this.flash.bytes[off];
			} else if (off >= 0) {
				this.stats.readBeyondFlash++;
			}
		}
		return out;
	}

	/** 0x08002D36: the record walker. Its reply is the loop exit, never a write result. */
	private cmdProgram(payload: Uint8Array): void {
		let remaining = this.accIndex - 3; // records occupy payload[1 .. len-2]
		let at = 1;
		// The extended base lives in RAM at 0x2000028C/0x20000290 and survives the frame
		// (0x08002D96 reads it, 0x08002DFE/0x08002E0E write it). A host should not rely on that:
		// one dropped frame and the base is whatever the last accepted frame left behind.
		let extLinear = this.extLinear;
		let extSegment = this.extSegment;
		while (remaining >= 5) {
			const length = payload[at];
			const consumed = length + 5;
			if (sum8(payload, at, at + consumed) !== 0) {
				// 0x08002D7E: silent skip, and the loop carries on.
				this.stats.programSkipsSum++;
				remaining -= consumed;
				at += consumed;
				continue;
			}
			const type = payload[at + 3];
			const data = payload.subarray(at + 4, at + 4 + length);
			if (type === 4) {
				extLinear = ((data[0] << 8) | data[1]) << 16;
				extSegment = 0;
			} else if (type === 2) {
				extSegment = ((data[0] << 8) | data[1]) << 8;
				extLinear = 0;
			} else if (type !== 0) {
				extLinear = 0;
				extSegment = 0;
			} else {
				let address = (extLinear + extSegment + ((payload[at + 1] << 8) | payload[at + 2])) >>> 0;
				let left = length;
				let cursor = 0;
				while (left > 0) {
					if ((address - APP_BASE) >>> 0 > PROGRAM_LIMIT - APP_BASE) {
						// 0x08002DAE: skipped, and the loop still advances four bytes at a time.
						this.stats.programSkipsRange++;
					} else {
						const word = left > 3 ? this.wordAt(data, cursor) : this.tailWord(data, cursor, left);
						// The result is destroyed at 0x08002DDE. Nothing reads it.
						const result = this.flash.programWord(address, word);
						this.stats.programWords++;
						if (result === "pgerr") this.stats.pgErr++;
						if (result === "wrpterr") this.stats.wrpErr++;
					}
					cursor += 4;
					address = (address + 4) >>> 0;
					left = left > 3 ? left - 4 : 0;
				}
			}
			remaining -= consumed;
			at += consumed;
		}
		this.extLinear = extLinear;
		this.extSegment = extSegment;
		// Every exit from the walker, success or skip, reaches 0x08002E3A: len 1, payload {3}, and a
		// status byte at payload[1] that the length never includes.
		this.staging = [3];
	}

	private wordAt(data: Uint8Array, offset: number): number {
		const b0 = data[offset] ?? 0xff;
		const b1 = data[offset + 1] ?? 0xff;
		const b2 = data[offset + 2] ?? 0xff;
		const b3 = data[offset + 3] ?? 0xff;
		return (b0 | (b1 << 8) | (b2 << 16) | (b3 << 24)) >>> 0;
	}

	/**
	 * 0x08002DB6: for 1..3 remaining bytes the firmware copies them onto the stack and programs the
	 * resulting word — the padding is stale stack. Modelled with 0x00, which is the damaging case;
	 * the real padding is whatever the stack held.
	 */
	private tailWord(data: Uint8Array, offset: number, length: number): number {
		this.stats.programTailWords++;
		const bytes = [0, 0, 0, 0];
		for (let i = 0; i < length && i < 4; i++) bytes[i] = data[offset + i] ?? 0xff;
		return (bytes[0] | (bytes[1] << 8) | (bytes[2] << 16) | (bytes[3] << 24)) >>> 0;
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
			this.mode = "app";
			this.ring = [];
		}
		// No reply either way: the staging length was never set, and on a successful jump
		// sub_8002BAC never returns.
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

	/** Power cycle: 0x080029C4 boots from the store, not from RAM. */
	powerCycle(): Mode {
		this.loadBootState();
		this.ring = [];
		this.accIndex = 0;
		this.pendingEscape = false;
		if (this.state === 2 && this.restoreOnState2) {
			const length = Math.min(this.bootState[4] | (this.bootState[5] << 8), 0xe000);
			const src = this.flash.read(APP_BASE + 0xe000, length);
			for (let page = 0; page < length; page += PAGE_SIZE) this.flash.erasePage(APP_BASE + page);
			for (let i = 0; i < length; i += 4) {
				const word = src[i] | (src[i + 1] << 8) | (src[i + 2] << 16) | (src[i + 3] << 24);
				this.flash.programWord(APP_BASE + i, word >>> 0);
			}
		}
		if (this.state === 1 && this.gatePasses()) {
			this.mode = "app";
		} else {
			this.mode = "boot";
		}
		return this.mode;
	}

	private emitReply(cmd: number): void {
		if (this.staging.length === 0) return; // 0x080031A6: CBZ R5, nothing to send
		const body = new Uint8Array(this.staging.length + 2);
		body.set(this.staging, 0);
		const crc = crc16(Uint8Array.from(this.staging));
		body[this.staging.length] = crc & 0xff;
		body[this.staging.length + 1] = (crc >> 8) & 0xff;
		const frame: number[] = [SOF];
		for (const byte of body) {
			if (byte <= 0x10 && ((1 << byte) & 0x10012) !== 0) frame.push(ESC);
			frame.push(byte);
		}
		frame.push(EOF);
		if (frame.length > REPORT_SIZE) throw new Error("reply longer than one report");
		// 0x0800320C clears the staging length again.
		this.staging = [];
		this.tx.set(Uint8Array.from(frame), 0);
		this.stats.replies[String(cmd)] = (this.stats.replies[String(cmd)] ?? 0) + 1;
		this.lastReply = this.tx.slice();
	}

	/** Bytes of the store page 1 that still validate, for tests that reason about preservation. */
	liveRecords(): number {
		let n = 0;
		for (let slot = 0; slot < 32; slot++) {
			const off = STORE_BASE - FLASH_BASE + slot * RECORD_SIZE;
			const rec = this.flash.bytes.subarray(off, off + 32);
			if (rec[RECORD_MARKER_AT] === 0xff && sum8(rec, 0, 31) === rec[31]) n++;
		}
		return n;
	}

	/** Convenience for tests: the address range the erase actually touched. */
	static eraseWindow(): { start: number; end: number; pages: number } {
		return { start: ERASE_START, end: ERASE_END, pages: ERASE_PAGES };
	}
}
