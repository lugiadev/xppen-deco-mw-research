// origin: new
import { APP_BASE, ERASE_END, FLASH_BASE, FLASH_SIZE, STORE_BASE, STORE_PAGE_SIZE } from "../bootloader/flash";
import { crc16 } from "../bootloader/protocol";
import { STOCK_SHA256 } from "../bootloader/rollback";

export const RC_SHA256 = "e8443d821d314bda1a86e462dff63ec877f4db5c0c98e7a7baabdd39e72ee33c";
export const STORE_END = STORE_BASE + 2 * STORE_PAGE_SIZE;
export const SP_SIZE = 4;
export const spanSize = 4096;

export type Region = { address: number; bytes: Uint8Array };

export function sha256(bytes: Uint8Array): string {
	return new Bun.CryptoHasher("sha256").update(bytes).digest("hex");
}

export function region(image: Uint8Array, start: number, end: number): Region {
	return { address: start, bytes: image.slice(start - FLASH_BASE, end - FLASH_BASE) };
}

export function blank(start: number, end: number): Region {
	return { address: start, bytes: new Uint8Array(end - start).fill(0xff) };
}

export function spans({ address, bytes }: Region, size = spanSize): Region[] {
	const result: Region[] = [];
	for (let at = 0; at < bytes.length; at += size) {
		result.push({ address: address + at, bytes: bytes.subarray(at, at + size) });
	}
	return result;
}

export function validateVector(image: Uint8Array): void {
	const { bytes } = region(image, APP_BASE, APP_BASE + 8);
	const vector = new DataView(bytes.buffer);
	const sp = vector.getUint32(0, true);
	const reset = vector.getUint32(4, true);
	if (sp % 8 || sp < 0x20000008 || sp > 0x20004800 ||
		!(reset & 1) || reset < APP_BASE + 9 || reset >= 0x0800ab08 ||
		image[reset - 1 - FLASH_BASE] === 0xff && image[reset - FLASH_BASE] === 0xff) {
		throw new Error("invalid application vector");
	}
}

export function validateArtifacts(stock: Uint8Array, rc: Uint8Array): void {
	for (const [bytes, expected] of [[stock, STOCK_SHA256], [rc, RC_SHA256]] as const) {
		if (bytes.length !== FLASH_SIZE) throw new Error("incorrect firmware size");
		validateVector(bytes);
		if (sha256(bytes) !== expected) throw new Error("incorrect firmware identity");
	}
}

export function body(image: Uint8Array): Region[] {
	return [
		...spans(region(image, APP_BASE + SP_SIZE, STORE_BASE)),
		...spans(region(image, STORE_END, ERASE_END)),
	];
}

// A two-byte CRC map is invertible for this polynomial and initialization.
// This decoder only takes already-recorded offline evidence.
const pair = new Uint8Array(2);
const inverse = new Uint16Array(0x10000);
const seen = new Set<number>();
for (let value = 0; value < inverse.length; value++) {
	pair[0] = value & 255;
	pair[1] = value >>> 8;
	const crc = crc16(pair);
	seen.add(crc);
	inverse[crc] = value;
}
if (seen.size !== inverse.length) throw new Error("ambiguous two-byte CRC mapping");

export function reconstructStore(crcs: readonly number[]): Uint8Array {
	if (crcs.length !== STORE_PAGE_SIZE) throw new Error("incomplete store transcript");
	const bytes = new Uint8Array(2 * crcs.length);
	const view = new DataView(bytes.buffer);
	for (const [index, crc] of crcs.entries()) {
		if (!Number.isInteger(crc) || crc < 0 || crc > 0xffff) throw new Error("invalid CRC");
		view.setUint16(2 * index, inverse[crc], true);
	}
	return bytes;
}
