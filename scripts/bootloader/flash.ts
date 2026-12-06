// origin: new — flash geometry and the boot-state store, modelled from the bootloader's own code.
//
// Geometry, each from the instruction named:
//   flash base 0x08000000, 128 KiB            enumerated 0x08000000..0x0801FFFF
//   page 0x400, word 4
//   erase window 111 pages from 0x08003800    0x08002D28 (MOVS R1,#0x6F) into 0x080023F8
//                                             -> last page erased starts 0x0801F000, window ends 0x0801F400
//   program window addr - 0x08003800 <= 0x1C800  0x08002DA8..0x08002DAE (R6 = -0x08003800)
//                                             -> accepted addresses 0x08003800..0x08020000
// The two windows disagree by the last three pages: 0x0801F400..0x0801FFFF can be programmed and
// can never be erased again.
//
// Store, each from the instruction named:
//   base 0x0801C000, records 32 bytes, reader scans 0x400 bytes = 32 slots   0x080026D8 (CMP R6,#0x400)
//   record layout {id@0, data@1..0x1C, len@0x1D, 0xFF@0x1E, sum8@0x1F}       0x080026E2..0x080026F8
//   valid = id matches && byte[0x1E] == 0xFF && sum8(0,31) == byte[0x1F]     0x080025EC, 0x080026D0
//   first valid match wins                                                   0x080026FA (ADDS R6,#0x20)
//   allocator = first slot with byte[0] == 0xFF && byte[0x1E] == 0xFF        0x080026AC
//   second page 0x0801C400 is a journal: replayed into page 1 then erased     0x08002810..0x08002842
// The reader never looks at page 2. The allocator never looks at page 2 either.

export const FLASH_BASE = 0x08000000;
export const FLASH_SIZE = 0x20000;
export const PAGE_SIZE = 0x400;
export const WORD = 4;

export const BOOTLOADER_BASE = 0x08000000;
export const BOOTLOADER_SIZE = 0x3800;
export const APP_BASE = 0x08003800;
export const PROGRAM_LIMIT = 0x08020000;
export const ERASE_START = 0x08003800;
export const ERASE_PAGES = 0x6f;
export const ERASE_END = ERASE_START + ERASE_PAGES * PAGE_SIZE;

export const STORE_BASE = 0x0801c000;
export const STORE_PAGE_SIZE = PAGE_SIZE;
export const STORE_SLOTS = 32;
export const RECORD_SIZE = 32;
export const RECORD_DATA_MAX = 28;
export const RECORD_LEN_AT = 0x1d;
export const RECORD_MARKER_AT = 0x1e;
export const RECORD_MARKER = 0xff;
export const RECORD_SUM_AT = 0x1f;

export type ProgramResult = "ok" | "pgerr" | "wrpterr";

/** 8-bit sum over [from, to), the device's own loop at 0x080025EC. */
export function sum8(bytes: Uint8Array, from = 0, to = bytes.length): number {
	let sum = 0;
	for (let i = from; i < to; i++) sum = (sum + bytes[i]) & 0xff;
	return sum;
}

export interface FlashHooks {
	/** Fires when the controller would raise PGERR (an attempt to drive a bit from 0 back to 1). */
	pgErr?: (address: number) => boolean;
	/** Fires when the page holding `address` is write-protected. */
	wrpErr?: (address: number) => boolean;
	/**
	 * Fires when a page erase fails. The device cannot report this: sub_80023F8 returns 0 on every
	 * path (0x08002422) and command 2 replies without a status byte.
	 */
	eraseFail?: (page: number) => boolean;
}

/**
 * STM32F1-shaped FPEC, which is what the bootloader drives: unlock keys at 0x40022004
 * (0x08000638), CR at 0x40022010 with PG bit 0 and PER bit 1 (0x08000532/0x0800056A), SR at
 * 0x4002200C with BSY bit 0, PGERR bit 2, WRPRTERR bit 4 (0x08000580).
 */
export class FlashModel {
	readonly bytes: Uint8Array;
	readonly hooks: FlashHooks;
	programWords = 0;
	pageErases = 0;
	pgErrCount = 0;
	wrpErrCount = 0;
	eraseFailCount = 0;

	constructor(bytes?: Uint8Array, hooks: FlashHooks = {}) {
		if (bytes && bytes.length !== FLASH_SIZE) throw new Error(`flash image must be ${FLASH_SIZE} bytes`);
		this.bytes = bytes ? bytes.slice() : new Uint8Array(FLASH_SIZE).fill(0xff);
		this.hooks = hooks;
	}

	private offset(address: number): number {
		const off = address - FLASH_BASE;
		if (off < 0 || off >= FLASH_SIZE) throw new RangeError(`0x${address.toString(16)} is outside flash`);
		return off;
	}

	read(address: number, length: number): Uint8Array {
		const off = this.offset(address);
		if (off + length > FLASH_SIZE) throw new RangeError("read crosses the end of flash");
		return this.bytes.slice(off, off + length);
	}

	readWord(address: number): number {
		const off = this.offset(address);
		return (this.bytes[off] | (this.bytes[off + 1] << 8) | (this.bytes[off + 2] << 16) | (this.bytes[off + 3] << 24)) >>> 0;
	}

	/**
	 * One `STR R4,[R5]` in program mode (0x080005F0 at 0x0800061E). Flash can only clear bits, so a
	 * value that needs a 0-to-1 transition raises PGERR and the word is left alone. That detail is a
	 * model choice: PGERR's exact effect on the word is not established offline.
	 */
	programWord(address: number, value: number): ProgramResult {
		if (address % WORD !== 0) throw new Error("unaligned word store would fault at 0x0800061E");
		const off = this.offset(address);
		this.programWords++;
		if (this.hooks.wrpErr?.(address)) {
			this.wrpErrCount++;
			return "wrpterr";
		}
		const old = this.readWord(address);
		if ((value & ~old) >>> 0) {
			this.pgErrCount++;
			if (this.hooks.pgErr?.(address)) return "pgerr";
			return "pgerr";
		}
		const next = (old & value) >>> 0;
		this.bytes[off] = next & 0xff;
		this.bytes[off + 1] = (next >>> 8) & 0xff;
		this.bytes[off + 2] = (next >>> 16) & 0xff;
		this.bytes[off + 3] = (next >>> 24) & 0xff;
		return "ok";
	}

	/** One page erase, 0x0800051C's effect: the page becomes 0xFF. */
	erasePage(address: number): void {
		const page = address - (address % PAGE_SIZE);
		this.pageErases++;
		if (this.hooks.eraseFail?.(page)) {
			this.eraseFailCount++;
			return;
		}
		const off = this.offset(page);
		this.bytes.fill(0xff, off, off + PAGE_SIZE);
	}
}

export interface StoreRecord {
	id: number;
	address: number;
	slot: number;
	data: Uint8Array;
	length: number;
	valid: boolean;
}

function decode(flash: Uint8Array, address: number): StoreRecord {
	const off = address - FLASH_BASE;
	const raw = flash.subarray(off, off + RECORD_SIZE);
	const marker = raw[RECORD_MARKER_AT];
	const valid = marker === RECORD_MARKER && sum8(raw, 0, RECORD_SUM_AT) === raw[RECORD_SUM_AT];
	return {
		id: raw[0],
		address,
		slot: (off - (STORE_BASE - FLASH_BASE)) / RECORD_SIZE,
		data: raw.slice(1, 1 + RECORD_DATA_MAX),
		length: raw[RECORD_LEN_AT],
		valid,
	};
}

/** Every slot of both pages, decoded, whether or not it validates. */
export function readStore(flash: Uint8Array): StoreRecord[] {
	const out: StoreRecord[] = [];
	for (let page = 0; page < 2; page++) {
		for (let slot = 0; slot < STORE_SLOTS; slot++) {
			const address = STORE_BASE + page * STORE_PAGE_SIZE + slot * RECORD_SIZE;
			out.push(decode(flash, address));
		}
	}
	return out;
}

/** A record as the store writer builds it in RAM (0x08002982..0x080029AE). */
export function buildRecord(id: number, data: Uint8Array): Uint8Array {
	if (data.length > RECORD_DATA_MAX) throw new Error(`record data is at most ${RECORD_DATA_MAX} bytes`);
	const rec = new Uint8Array(RECORD_SIZE).fill(0);
	rec[0] = id;
	rec.set(data, 1);
	rec[RECORD_LEN_AT] = data.length;
	rec[RECORD_MARKER_AT] = RECORD_MARKER;
	rec[RECORD_SUM_AT] = sum8(rec, 0, RECORD_SUM_AT);
	return rec;
}

/**
 * The store as the bootloader sees it: page 1 only, first valid match wins. This is the loudest
 * failure surface in the whole settings story — an append does not shadow an older record unless
 * the older record's marker byte was successfully cleared first.
 */
export class SettingsStore {
	constructor(private readonly flash: FlashModel) {}

	private get bytes(): Uint8Array {
		return this.flash.bytes;
	}

	find(id: number): StoreRecord | null {
		for (let slot = 0; slot < STORE_SLOTS; slot++) {
			const rec = decode(this.bytes, STORE_BASE + slot * RECORD_SIZE);
			if (rec.valid && rec.id === id) return rec;
		}
		return null;
	}

	findEmpty(): number | null {
		for (let slot = 0; slot < STORE_SLOTS; slot++) {
			const off = STORE_BASE - FLASH_BASE + slot * RECORD_SIZE;
			if (this.bytes[off] === 0xff && this.bytes[off + RECORD_MARKER_AT] === 0xff) return slot;
		}
		return null;
	}

	/** 0x080027E8: up to 32 passes of find-then-clear-the-marker. */
	invalidate(id: number): number {
		let cleared = 0;
		for (let i = 0; i < STORE_SLOTS; i++) {
			const rec = this.find(id);
			if (!rec) break;
			if (!this.clearMarker(rec.address + RECORD_MARKER_AT)) break;
			cleared++;
		}
		return cleared;
	}

	private clearMarker(address: number): boolean {
		// One byte written as a word, as sub_800243C/sub_80005B0 does: read, clear the byte, store.
		const word = address - (address % WORD);
		const old = this.flash.readWord(word);
		const shift = ((address - word) & 3) * 8;
		const value = (old & ~(0xff << shift)) >>> 0;
		return this.flash.programWord(word, value) === "ok";
	}

	private append(slot: number, record: Uint8Array): void {
		const address = STORE_BASE + slot * RECORD_SIZE;
		for (let i = 0; i < RECORD_SIZE; i += WORD) {
			const value =
				(record[i] | (record[i + 1] << 8) | (record[i + 2] << 16) | (record[i + 3] << 24)) >>> 0;
			const result = this.flash.programWord(address + i, value);
			if (result !== "ok") throw new Error(`store write at 0x${(address + i).toString(16)} returned ${result}`);
		}
	}

	/**
	 * 0x0800292C. Identical data is a no-op (memcmp at 0x08002964); otherwise the old copies are
	 * invalidated, an empty slot is claimed, and the record is written there.
	 */
	write(id: number, data: Uint8Array): { slot: number; invalidated: number } {
		if (id === 0 || id === 0xff) throw new Error("ids 0 and 0xFF are refused at 0x08002934");
		if (data.length > RECORD_DATA_MAX) throw new Error("record data too long");
		const existing = this.find(id);
		if (existing && existing.length === data.length && existing.data.subarray(0, data.length).every((b, i) => b === data[i])) {
			return { slot: existing.slot, invalidated: 0 };
		}
		const invalidated = this.invalidate(id);
		let slot = this.findEmpty();
		if (slot === null) {
			this.compact();
			slot = this.findEmpty();
			if (slot === null) throw new Error("store is full even after compaction");
		}
		this.append(slot, buildRecord(id, data));
		return { slot, invalidated };
	}

	/**
	 * 0x08002854, approximated: valid records are gathered, page 1 is erased and rewritten from slot
	 * 0. The original copies record-by-record into page 2 and then block-copies page 2 over page 1;
	 * the slot numbers it produces are the same, the transient page-2 contents are not modelled.
	 */
	compact(): void {
		const live: Uint8Array[] = [];
		for (let slot = 0; slot < STORE_SLOTS; slot++) {
			const rec = decode(this.bytes, STORE_BASE + slot * RECORD_SIZE);
			if (rec.valid) live.push(this.bytes.slice(STORE_BASE - FLASH_BASE + slot * RECORD_SIZE, STORE_BASE - FLASH_BASE + (slot + 1) * RECORD_SIZE));
		}
		this.flash.erasePage(STORE_BASE);
		for (let i = 0; i < live.length; i++) this.append(i, live[i]);
	}
}
