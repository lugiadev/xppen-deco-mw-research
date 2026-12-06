// origin: new — shared fixtures for the bootloader protocol tests.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { APP_BASE, FLASH_BASE, FLASH_SIZE, FlashModel } from "./flash";
import { MockBootloader, type MockOptions } from "./mockDevice";
import { buildFrame, parseReport, splitReports } from "./protocol";

export const STOCK = fileURLToPath(
	new URL("../../artifacts/blobs/deco-mw/ic902-main-f6e8eb565043.bin", import.meta.url),
);

/** XA-f6e8eb565043: 128 KiB at 0x08000000, the verified second read. */
export function stockImage(): Uint8Array {
	const bytes = readFileSync(STOCK);
	if (bytes.length !== FLASH_SIZE) throw new Error(`stock image is ${bytes.length} bytes, expected ${FLASH_SIZE}`);
	return new Uint8Array(bytes);
}

export function stockFlash(options: { pgErr?: (a: number) => boolean; wrpErr?: (a: number) => boolean } = {}): FlashModel {
	return new FlashModel(stockImage(), options);
}

export function freshDevice(options: Partial<MockOptions> & { flash?: FlashModel } = {}): MockBootloader {
	return new MockBootloader({ flash: options.flash ?? stockFlash(), ...options });
}

/** The application region of the stock image: 0x08003800 .. 0x0800B000. */
export function stockApp(): Uint8Array {
	const image = stockImage();
	// 0xB000 is the first file offset past the application region in the stock image.
	return image.slice(APP_BASE - FLASH_BASE, 0xb000);
}

/** Send one host frame and return the reply payload, or null for silence. */
export function ask(device: MockBootloader, frame: Uint8Array): Uint8Array | null {
	let reply: Uint8Array | null = null;
	for (const report of splitReports(frame)) {
		const got = device.send(report);
		if (got) reply = parseReport(got) ?? reply;
	}
	return reply;
}

export function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
	if (a.length !== b.length) return false;
	for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
	return true;
}

export function send(device: MockBootloader, payload: Uint8Array): Uint8Array | null {
	return ask(device, buildFrame(payload));
}
