// origin: new — the way back.
//
// The rollback target is not a backup: it is the stock image, whose sha256 is the identity of this
// device's firmware (f6e8eb565043…). Restoring it puts the tablet back to the bytes it shipped with.
//
// Two facts shape this module:
//
//   1. `deploy` already verifies every span with cmd 4 before and after programming, so a rollback
//      is checkable even though the bootloader verifies nothing itself.
//   2. The erase clears the boot-state store, and the store page is inside the erase window. So the
//      rollback has to put the store back, and the only way it can is if it was captured first.
//      Without the capture the device still boots — `sub_8002710` falls through to the application
//      when no valid record exists — but any settings that lived there are gone.
//
// The rollback therefore has three states, and this module refuses to blur them.

import { createHash } from "node:crypto";
import { crc16 } from "./protocol";
import type { DeployPlan } from "./deployment";
import { APP_BASE, FLASH_SIZE, STORE_BASE } from "./flash";

export const STOCK_SHA256 = "f6e8eb5650433c5fb9589d985b1989c0181dbd65c37b0250d865e3aaaaf4c850";
export const APP_END = APP_BASE + (FLASH_SIZE - (APP_BASE - 0x08000000));

export type RollbackFidelity =
	| "byte-exact"          // image + store captured and restored: stock, entirely
	| "image-only"          // image restored, store gone: boots, settings lost
	| "unverifiable";       // no fingerprint to compare against: refused

export interface RollbackPlan extends DeployPlan {
	fidelity: RollbackFidelity;
	/** What this rollback cannot restore, named rather than implied. */
	cannotRestore: string[];
}

export interface RollbackInput {
	/** The stock image, 128 KiB, exactly as archived. */
	stock: Uint8Array;
	/** The store page as read before the forward flash, or null when it was never captured. */
	storeSnapshot: Uint8Array | null;
	/**
	 * Optional caller-supplied sha256. It can only ADD a check: the bytes are hashed here
	 * unconditionally, so omitting this never skips verification.
	 */
	stockSha256?: string;
}

/**
 * Build the plan that returns the device to stock.
 *
 * Refuses when the image is not the archived stock: rolling back to something that merely looks
 * like stock is worse than not rolling back, because it silently changes the device's identity.
 */
export function planRollback(input: RollbackInput): RollbackPlan {
	const { stock, storeSnapshot } = input;

	if (stock.length !== FLASH_SIZE) {
		throw new Error(`stock image is ${stock.length} bytes; this device's flash is ${FLASH_SIZE}`);
	}

	// Hash the bytes that will actually be written, always. An earlier version trusted a
	// caller-supplied hash and skipped verification entirely when none was given, which is
	// the exact "looks like stock" failure this function exists to prevent: rolling back to
	// a near-identical image silently changes the device's identity.
	const actual = createHash("sha256").update(stock).digest("hex");
	if (actual !== STOCK_SHA256) {
		throw new Error(
			`refusing to roll back: the supplied image hashes to ${actual}, the archived stock image is ${STOCK_SHA256}`,
		);
	}
	if (input.stockSha256 && input.stockSha256.toLowerCase() !== STOCK_SHA256) {
		throw new Error(
			`refusing to roll back to sha256 ${input.stockSha256}: the archived stock image is ${STOCK_SHA256}`,
		);
	}

	// Only the application region is written. The bootloader is never a write target, and the
	// store is handled by restoreRecords rather than as image bytes so its own record format runs.
	const appLength = APP_END - APP_BASE;
	const image = stock.subarray(APP_BASE - 0x08000000, APP_BASE - 0x08000000 + appLength);

	let fidelity: RollbackFidelity;
	const cannotRestore: string[] = [];
	if (storeSnapshot === null) {
		fidelity = "image-only";
		cannotRestore.push(
			`the boot-state store at 0x${STORE_BASE.toString(16)} was never captured, so its records cannot be restored`,
		);
	} else if (storeSnapshot.length !== 0x800) {
		throw new Error(`store snapshot is ${storeSnapshot.length} bytes; the store page is 0x800`);
	} else {
		// "byte-exact" is a claim about what can be put back, so it is earned: the snapshot
		// must parse, and every slot that holds data the device would read must have been
		// reconstructed. A snapshot that parses to nothing is not a restore, it is an erase
		// with extra steps.
		const records = recordsFromStore(storeSnapshot);
		const occupied = occupiedSlots(storeSnapshot);
		if (records.length === 0) {
			fidelity = "image-only";
			cannotRestore.push(
				"the store snapshot holds no restorable id-1 record, so replaying it would not restore the store",
			);
		} else if (records.length < occupied) {
			fidelity = "image-only";
			cannotRestore.push(
				`the store snapshot holds ${occupied} occupied slot(s) but only ${records.length} can be replayed`,
			);
		} else {
			fidelity = "byte-exact";
		}
	}

	return {
		start: APP_BASE,
		image,
		erase: true,
		requireErasable: true,
		restoreRecords: storeSnapshot ? recordsFromStore(storeSnapshot) : [],
		fidelity,
		cannotRestore,
	};
}

/**
 * Pull the valid id-1 records out of a store snapshot.
 *
 * `sub_80026D0` scans 32 slots of page 1 and returns the FIRST valid match, so restoring in reverse
 * order would put the oldest record last — where it would then be shadowed by a later append. The
 * records are therefore emitted newest-first, which is the order that makes the first match the one
 * the device was actually using.
 */
export function recordsFromStore(snapshot: Uint8Array): { id: number; data: Uint8Array; slot: number }[] {
	const out: { id: number; data: Uint8Array; slot: number }[] = [];
	for (let slot = 0; slot < 32; slot++) {
		const at = slot * 32;
		const len = snapshot[at + 0x1d];
		if (len === 0 || len > 28) continue;
		const id = snapshot[at] | (snapshot[at + 1] << 8);
		if (id !== 1) continue;
		out.push({ id, data: snapshot.slice(at + 2, at + 2 + len), slot });
	}
	return out;
}

/** Slots whose length byte says they hold something, whether or not it is replayable. */
export function occupiedSlots(snapshot: Uint8Array): number {
	let n = 0;
	for (let slot = 0; slot < 32; slot++) {
		const len = snapshot[slot * 32 + 0x1d]!;
		if (len > 0 && len <= 28) n++;
	}
	return n;
}

/** A fingerprint of the store, for the before/after comparison in the deployment log. */
export function storeFingerprint(snapshot: Uint8Array): number {
	return crc16(snapshot);
}

/** One line, and it never says "rolled back" when something was not restored. */
export function describeRollback(plan: RollbackPlan): string {
	const head = `rollback to stock at 0x${plan.start.toString(16)}, ${plan.image.length} bytes, ${plan.fidelity}`;
	return plan.cannotRestore.length === 0 ? head : `${head} — ${plan.cannotRestore.join("; ")}`;
}
