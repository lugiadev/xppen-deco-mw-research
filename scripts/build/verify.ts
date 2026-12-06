// Structural validation of a built image.
//
// The verifier does not care what a patch was trying to do. It answers five questions with
// bytes: is the image the right size, does the vector table still point where boot expects,
// is the bootloader untouched, is the settings block untouched, and is every changed byte one
// a declared patch asked for. CRC-16/CCITT-FALSE is reported for both images so two builds can
// be compared without diffing 128 KiB by eye.

import { readWord } from "./asm";
import {
	APP_REGION,
	BOOTLOADER_REGION,
	type ChangedByte,
	IMAGE_SIZE,
	type Patch,
	SETTINGS_REGION,
	STOCK_SHA256,
	VECTOR_RESET,
	VECTOR_SP,
	WRITABLE,
	sha256,
} from "./patch";

export interface CheckResult {
	name: string;
	ok: boolean;
	detail: string;
}

export interface VerifyResult {
	ok: boolean;
	checks: CheckResult[];
	byteDiff: ChangedByte[];
	unaccounted: number[];
	crc: { image: number; stock: number; algorithm: string };
	vector: { sp: number; reset: number; spExpected: number; resetExpected: number; patched: boolean };
}

/** CRC-16/CCITT-FALSE: poly 0x1021, init 0xFFFF, no reflection, no final XOR. */
export function crc16ccitt(data: Uint8Array): number {
	let crc = 0xffff;
	for (const byte of data) {
		crc ^= byte << 8;
		for (let bit = 0; bit < 8; bit++) {
			crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
		}
	}
	return crc;
}

const sameRange = (a: Uint8Array, b: Uint8Array, start: number, end: number): number => {
	for (let i = start; i <= end; i++) if (a[i] !== b[i]) return i;
	return -1;
};

const hex = (v: number): string => `0x${v.toString(16).padStart(8, "0")}`;

export function verify(image: Uint8Array, stock: Uint8Array, patch: Patch): VerifyResult {
	const checks: CheckResult[] = [];

	// Address -> byte the patch declared, so both directions can be checked: an image byte not
	// declared, and a declared byte the image did not receive.
	const declared = new Map<number, number>();
	for (const op of patch.ops) {
		for (let i = 0; i < op.bytes.length; i++) declared.set(op.addr + i, op.bytes[i]!);
	}

	checks.push({
		name: "size",
		ok: image.length === IMAGE_SIZE,
		detail: `${image.length} bytes (expected ${IMAGE_SIZE})`,
	});

	const sp = image.length >= 0x3804 ? readWord(image, 0x3800) : 0;
	const reset = image.length >= 0x3808 ? readWord(image, 0x3804) : 0;
	const vectorDeclared =
		(sp === VECTOR_SP || declared.get(0x08003800) !== undefined || declared.get(0x08003801) !== undefined) &&
		(reset === VECTOR_RESET || declared.get(0x08003804) !== undefined || declared.get(0x08003805) !== undefined);
	const patched = sp !== VECTOR_SP || reset !== VECTOR_RESET;
	checks.push({
		name: "vector-table",
		ok: vectorDeclared,
		detail: `SP=${hex(sp)} reset=${hex(reset)}${patched ? " (differs from stock; must be declared)" : " (stock values)"}`,
	});

	const bootDiff = sameRange(image, stock, 0, BOOTLOADER_REGION.end - 0x08000000);
	checks.push({
		name: "bootloader-identical",
		ok: bootDiff < 0,
		detail:
			bootDiff < 0
				? `0x08000000..0x${BOOTLOADER_REGION.end.toString(16)} identical`
				: `first difference at 0x${(0x08000000 + bootDiff).toString(16)}`,
	});

	const settingsStart = SETTINGS_REGION.start - 0x08000000;
	const settingsEnd = SETTINGS_REGION.end - 0x08000000;
	const settingsDiff = sameRange(image, stock, settingsStart, settingsEnd);
	checks.push({
		name: "settings-identical",
		ok: settingsDiff < 0,
		detail:
			settingsDiff < 0
				? `0x${SETTINGS_REGION.start.toString(16)}..0x${SETTINGS_REGION.end.toString(16)} identical`
				: `first difference at 0x${(0x08000000 + settingsDiff).toString(16)}`,
	});

	const byteDiff: ChangedByte[] = [];
	const unaccounted: number[] = [];
	for (let i = 0; i < Math.min(image.length, stock.length); i++) {
		if (image[i] === stock[i]) continue;
		const want = declared.get(0x08000000 + i);
		if (want === undefined || want !== image[i]) unaccounted.push(0x08000000 + i);
		byteDiff.push({ address: 0x08000000 + i, offset: i, before: stock[i]!, after: image[i]!, op: patch.id });
	}
	for (const [address, want] of declared) {
		const offset = address - 0x08000000;
		if (offset < 0 || offset >= image.length || image[offset] !== want) unaccounted.push(address);
	}
	const uniqueUnaccounted = [...new Set(unaccounted)].sort((a, b) => a - b);
	checks.push({
		name: "changed-bytes-accounted",
		ok: uniqueUnaccounted.length === 0,
		detail:
			uniqueUnaccounted.length === 0
				? `${byteDiff.length} changed byte(s), all declared by patch ${patch.id}`
				: `${uniqueUnaccounted.length} undeclared change(s), first at 0x${uniqueUnaccounted[0]!.toString(16)}`,
	});

	const outOfRegion = byteDiff.filter((c) => !WRITABLE.some((r) => c.address >= r.start && c.address <= r.end));
	checks.push({
		name: "writable-region",
		ok: outOfRegion.length === 0,
		detail:
			outOfRegion.length === 0
				? `all writes inside 0x${APP_REGION.start.toString(16)}..0x${APP_REGION.end.toString(16)} or a declared cave`
				: `${outOfRegion.length} write(s) outside the writable regions, first at 0x${outOfRegion[0]!.address.toString(16)}`,
	});

	const stockCrc = crc16ccitt(stock);
	const imageCrc = crc16ccitt(image);
	checks.push({
		name: "stock-identity",
		ok: sha256(stock) === STOCK_SHA256,
		detail: `stock sha256 ${sha256(stock)}, crc16/ccitt-false 0x${stockCrc.toString(16).padStart(4, "0")}`,
	});

	return {
		ok: checks.every((c) => c.ok),
		checks,
		byteDiff,
		unaccounted: uniqueUnaccounted,
		crc: { image: imageCrc, stock: stockCrc, algorithm: "CRC-16/CCITT-FALSE" },
		vector: { sp, reset, spExpected: VECTOR_SP, resetExpected: VECTOR_RESET, patched },
	};
}
