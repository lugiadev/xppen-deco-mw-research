// origin: new — see specs/results/2026-12-08-i1-build-pipeline/README.md
// The patcher: stock image in, experimental image out.
//
// Three invariants, all enforced before a single byte is written:
//   1. the input hashes to the value this pipeline was built against (a different byte is a
//      different artifact, never "close enough");
//   2. every patch byte lands inside the application region or a declared free-flash cave,
//      and never straddles a boundary;
//   3. no two declared patches touch the same byte.
//
// The patcher never writes to artifacts/blobs/ or artifacts/stock/. The CLI hands it an output
// path under artifacts/builds/ and it refuses any other destination.

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { relative, resolve } from "node:path";
import type { Bytes } from "./thumb";

export const IMAGE_BASE = 0x08000000;
export const IMAGE_SIZE = 131072;
export const IMAGE_END = IMAGE_BASE + IMAGE_SIZE;
export const STOCK_PATH = "artifacts/blobs/deco-mw/ic902-main-f6e8eb565043.bin";
export const STOCK_SHA256 = "f6e8eb5650433c5fb9589d985b1989c0181dbd65c37b0250d865e3aaaaf4c850";

export interface Region {
	start: number;
	end: number; // inclusive
	note: string;
}

export const APP_REGION: Region = {
	start: 0x08003800,
	end: 0x0800ab07,
	note: "application region (vector table at 0x08003800, last application byte 0x0800ab07)",
};

// Free flash starts where the boot scatter volume ends, not where the application region ends.
// 52,928 bytes of 0xFF, measured on the stock image and re-proved reference by reference in
// specs/results/2026-12-08-rc-cave-ownership/README.md.
export const FREE_FLASH: Region[] = [
	{ start: 0x0800ed40, end: 0x0801bfff, note: "free flash above the scatter volume, below settings" },
];

// The Keil scatter table at 0x0800A810 has two live entries and both destinations are RAM, so the
// flash side is data the boot code names and never a cave. Entry 0 is an LZ stream at 0x0800A830
// that decodes to 1160 bytes from 721 (measured end 0x0800AB00); its declared length 0x488 reaches
// 0x0800ACB7, over-declaring by 0x1B7 bytes of blank flash. Entry 1 is a zero-fill segment
// (fn 0x0800A4C0, `movs r0,#0` then `stm r1!,{r0}`) whose src field 0x0800AB08 is filler. Both are
// refused as write targets: the measured stream because it is live data, the filler span because
// the table names it and the image does not say it is free.
export const SCATTER_DATA: Region[] = [
	{ start: 0x0800a830, end: 0x0800ab00, note: "scatter entry 0 source: 721-byte LZ stream for 0x20000000" },
	{ start: 0x0800ab08, end: 0x0800ed3f, note: "scatter entry 1 src field: zero-fill segment for 0x20000488" },
];

export const BOOTLOADER_REGION: Region = {
	start: 0x08000000,
	end: 0x08003420,
	note: "bootloader region — must stay byte-identical to stock",
};

export const SETTINGS_REGION: Region = {
	start: 0x0801c000,
	end: 0x0801c7ff,
	note: "settings block — must stay byte-identical to stock",
};

// The vector table the verifier pins. Both values are read from the stock image at 0x08003800.
export const VECTOR_SP = 0x200046c0;
export const VECTOR_RESET = 0x08003985;

export const WRITABLE: Region[] = [APP_REGION, ...FREE_FLASH];

export interface ByteOp {
	addr: number;
	bytes: Bytes;
	/** Named in the manifest; a patch op without a reason is a patch you cannot audit. */
	note: string;
}

export interface Patch {
	id: string;
	title: string;
	description: string;
	ops: ByteOp[];
}

export interface ChangedByte {
	address: number;
	offset: number;
	before: number;
	after: number;
	op: string;
}

export interface ApplyResult {
	image: Uint8Array;
	changes: ChangedByte[];
}

export const sha256 = (data: Uint8Array): string => createHash("sha256").update(data).digest("hex");

export const offsetOf = (address: number): number => {
	const offset = address - IMAGE_BASE;
	if (offset < 0 || offset >= IMAGE_SIZE) throw new Error(`address outside the image: 0x${address.toString(16)}`);
	return offset;
};

export const addressOf = (offset: number): number => IMAGE_BASE + offset;

const regionFor = (address: number): Region | undefined =>
	WRITABLE.find((r) => address >= r.start && address <= r.end);

export function loadStock(path = STOCK_PATH): Uint8Array {
	if (!existsSync(path)) throw new Error(`stock image missing: ${path}`);
	const data = new Uint8Array(readFileSync(path));
	const digest = sha256(data);
	if (digest !== STOCK_SHA256) {
		throw new Error(`stock image hash mismatch: expected ${STOCK_SHA256}, got ${digest}`);
	}
	if (data.length !== IMAGE_SIZE) throw new Error(`stock image size ${data.length}, expected ${IMAGE_SIZE}`);
	return data;
}

/** Validate a patch against the write rules without touching an image. */
export function validatePatch(patch: Patch): void {
	if (!patch.id || !/^[a-z0-9][a-z0-9-]*$/.test(patch.id)) throw new Error(`invalid patch id: ${patch.id}`);
	const claimed = new Map<number, string>();
	for (const op of patch.ops) {
		if (!op.note) throw new Error(`${patch.id}: op at 0x${op.addr.toString(16)} has no note`);
		if (op.bytes.length === 0) throw new Error(`${patch.id}: op at 0x${op.addr.toString(16)} is empty`);
		if (op.addr % 2 !== 0) throw new Error(`${patch.id}: op address not halfword aligned: 0x${op.addr.toString(16)}`);
		const first = regionFor(op.addr);
		if (!first) throw new Error(`${patch.id}: op at 0x${op.addr.toString(16)} is outside the writable regions`);
		const lastAddress = op.addr + op.bytes.length - 1;
		const last = regionFor(lastAddress);
		if (!last || last.start !== first.start) {
			throw new Error(`${patch.id}: op at 0x${op.addr.toString(16)} straddles a region boundary`);
		}
		// A writable region can still be somebody's data volume. The scatter spans are checked
		// per byte so an op cannot sit half in one and half out.
		for (let i = 0; i < op.bytes.length; i++) {
			const a = op.addr + i;
			const owner = SCATTER_DATA.find((r) => a >= r.start && a <= r.end);
			if (owner) {
				throw new Error(`${patch.id}: op at 0x${op.addr.toString(16)} writes into ${owner.note} (0x${a.toString(16)})`);
			}
		}
		for (let i = 0; i < op.bytes.length; i++) {
			const a = op.addr + i;
			const holder = claimed.get(a);
			if (holder) throw new Error(`${patch.id}: overlapping patches at 0x${a.toString(16)} (${holder})`);
			claimed.set(a, patch.id);
			const b = op.bytes[i]!;
			if (!Number.isInteger(b) || b < 0 || b > 0xff) throw new Error(`${patch.id}: byte out of range at 0x${a.toString(16)}`);
		}
	}
}

export function applyPatch(stock: Uint8Array, patch: Patch): ApplyResult {
	if (stock.length !== IMAGE_SIZE) throw new Error(`stock image size ${stock.length}, expected ${IMAGE_SIZE}`);
	validatePatch(patch);
	const image = new Uint8Array(stock);
	const changes: ChangedByte[] = [];
	for (const op of patch.ops) {
		const offset = offsetOf(op.addr);
		for (let i = 0; i < op.bytes.length; i++) {
			const before = stock[offset + i]!;
			const after = op.bytes[i]!;
			if (before !== after) {
				changes.push({ address: op.addr + i, offset: offset + i, before, after, op: op.note });
			}
			image[offset + i] = after;
		}
	}
	changes.sort((a, b) => a.address - b.address);
	return { image, changes };
}

/** Refuse a destination that is not a build output under artifacts/builds/. */
export function assertBuildOutputPath(path: string, root = process.cwd()): void {
	const builds = resolve(root, "artifacts/builds");
	const target = resolve(path);
	const rel = relative(builds, target);
	if (rel.startsWith("..") || rel === "" || rel.includes(":")) {
		throw new Error(`refusing to write outside artifacts/builds: ${target}`);
	}
	const guarded = ["artifacts/blobs", "artifacts/stock", "artifacts/captures"].map((p) => resolve(root, p));
	for (const g of guarded) {
		if (target === g || target.startsWith(`${g}${"/"}`) || target.startsWith(`${g}\\`)) {
			throw new Error(`refusing to write into a read-only artifact tree: ${target}`);
		}
	}
}
