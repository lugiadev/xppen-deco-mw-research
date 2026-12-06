// origin: new — raw HID I/O for the live bootloader transport.
//
// `scripts/acq/hid.ts` is descriptor-only by construction: it opens every handle with
// `dwDesiredAccess = 0` and issues nothing but `HidD_*` / `HidP_*` queries. That property is
// worth keeping, so it is not widened here. This module is the separate, explicitly-named
// writable layer, and it is the only place in the bootloader stack that can put a byte on the
// wire.
//
// Reading is the hard part. A HID read on a quiescent device blocks forever on a synchronous
// handle, so every read here is overlapped with a manual-reset event and a bounded wait:
// timeout means `null`, never an exception, because the bootloader's normal state is silence.

import { dlopen, ptr } from "bun:ffi";

const INVALID_HANDLE = 0xffffffffffffffffn;
const GENERIC_READ = 0x80000000;
const GENERIC_WRITE = 0x40000000;
const FILE_SHARE_READ_WRITE = 0x00000003;
const OPEN_EXISTING = 3;
/** Overlapped so a read can be abandoned on a deadline instead of blocking the process. */
const FILE_FLAG_OVERLAPPED = 0x40000000;
const WAIT_OBJECT_0 = 0x00000000;
const WAIT_TIMEOUT = 0x00000102;
/** OVERLAPPED is 32 bytes on x64; hEvent lives at offset 24. */
const OVERLAPPED_SIZE = 32;
const OVERLAPPED_EVENT_OFFSET = 24;
const MAX_REPORT = 4096;

const k32 = dlopen("kernel32.dll", {
	CreateFileW: { args: ["ptr", "u32", "u32", "ptr", "u32", "u32", "u64"], returns: "u64" },
	CloseHandle: { args: ["u64"], returns: "bool" },
	ReadFile: { args: ["u64", "ptr", "u32", "ptr", "ptr"], returns: "bool" },
	WriteFile: { args: ["u64", "ptr", "u32", "ptr", "ptr"], returns: "bool" },
	CreateEventW: { args: ["ptr", "bool", "bool", "ptr"], returns: "u64" },
	WaitForSingleObject: { args: ["u64", "u32"], returns: "u32" },
	GetOverlappedResult: { args: ["u64", "ptr", "ptr", "bool"], returns: "bool" },
	CancelIoEx: { args: ["u64", "ptr"], returns: "bool" },
	ResetEvent: { args: ["u64"], returns: "bool" },
	GetLastError: { args: [], returns: "u32" },
});

/** A Windows error code with the call that produced it. */
export class Win32Error extends Error {
	constructor(
		readonly call: string,
		readonly code: number,
	) {
		super(`${call} failed: ${code} (0x${code.toString(16)})`);
		this.name = "Win32Error";
	}
}

function check(ok: boolean, call: string): void {
	if (!ok) throw new Win32Error(call, k32.symbols.GetLastError());
}

export interface LiveHandle {
	readonly path: string;
	/** Bytes Windows expects for one output report, report ID included when the device uses IDs. */
	readonly outputReportByteLength: number;
	write(report: Uint8Array): Promise<void>;
	/** Blocking write. Use from synchronous callers; no Promise is awaited. */
	writeSync(report: Uint8Array): void;
	/** Blocking read with a deadline. Null means nothing arrived, not an error. */
	readSync(timeoutMs: number): Uint8Array | null;
	/** One input report, or null when nothing arrived before the deadline. */
	read(timeoutMs: number): Promise<Uint8Array | null>;
	close(): Promise<void>;
}

/**
 * Open a HID collection for real I/O.
 *
 * `desiredAccess` is read+write because the same handle is used for both directions; the
 * transport decides which calls to make, and `LiveBootloaderTransport` makes none until its
 * grant is present.
 */
export function openLive(
	path: string,
	outputReportByteLength: number,
	access: "read" | "readwrite" = "readwrite",
): LiveHandle {
	const encoded = Buffer.from(`${path}\0`, "utf16le");
	const handle = k32.symbols.CreateFileW(
		ptr(encoded),
		access === "read" ? GENERIC_READ : GENERIC_READ | GENERIC_WRITE,
		FILE_SHARE_READ_WRITE,
		0n,
		OPEN_EXISTING,
		FILE_FLAG_OVERLAPPED,
		0n,
	);
	if (handle === INVALID_HANDLE) throw new Win32Error("CreateFileW", k32.symbols.GetLastError());

	const event = k32.symbols.CreateEventW(0n, true, false, 0n);
	if (event === INVALID_HANDLE) {
		k32.symbols.CloseHandle(handle);
		throw new Win32Error("CreateEventW", k32.symbols.GetLastError());
	}

	let closed = false;
	const inBuffer = Buffer.alloc(MAX_REPORT);
	const outBuffer = Buffer.alloc(MAX_REPORT);
	const overlapped = Buffer.alloc(OVERLAPPED_SIZE);
	const transferred = Buffer.alloc(4);

	function writeRaw(bytes: Buffer, length: number): void {
		k32.symbols.ResetEvent(event);
		overlapped.writeBigUInt64LE(event, OVERLAPPED_EVENT_OFFSET);
		bytes.copy(outBuffer);
		const ok = k32.symbols.WriteFile(handle, ptr(outBuffer), length, ptr(transferred), ptr(overlapped));
		const err = k32.symbols.GetLastError();
		// ERROR_IO_PENDING: the write was accepted and completes asynchronously.
		if (!ok && err !== 997) throw new Win32Error("WriteFile", err);
		const wait = k32.symbols.WaitForSingleObject(event, 2000);
		if (wait === WAIT_TIMEOUT) {
			k32.symbols.CancelIoEx(handle, ptr(overlapped));
			throw new Win32Error("WriteFile", 121); // ERROR_SEM_TIMEOUT
		}
		if (wait !== WAIT_OBJECT_0) throw new Win32Error("WriteFile(wait)", wait);
		check(k32.symbols.GetOverlappedResult(handle, ptr(overlapped), ptr(transferred), false), "GetOverlappedResult");
	}

	return {
		path,
		outputReportByteLength,
		writeSync(report: Uint8Array): void {
			// Synchronous by construction: WaitForSingleObject does the blocking, so no Promise is
			// involved and none can be awaited from a spinning caller.
			if (closed) throw new Win32Error("WriteFile", 6);
			if (access === "read") throw new Win32Error("WriteFile", 5);
			writeRaw(Buffer.from(report), report.length);
		},
		readSync(timeoutMs: number): Uint8Array | null {
			if (closed) throw new Win32Error("ReadFile", 6);
			k32.symbols.ResetEvent(event);
			overlapped.writeBigUInt64LE(event, OVERLAPPED_EVENT_OFFSET);
			const ok = k32.symbols.ReadFile(handle, ptr(inBuffer), MAX_REPORT, ptr(transferred), ptr(overlapped));
			const err = k32.symbols.GetLastError();
			if (!ok && err !== 997) throw new Win32Error("ReadFile", err);
			const wait = k32.symbols.WaitForSingleObject(event, Math.max(0, timeoutMs));
			if (wait === WAIT_TIMEOUT) {
				k32.symbols.CancelIoEx(handle, ptr(overlapped));
				return null;
			}
			if (wait !== WAIT_OBJECT_0) throw new Win32Error("ReadFile(wait)", wait);
			check(k32.symbols.GetOverlappedResult(handle, ptr(overlapped), ptr(transferred), false), "GetOverlappedResult");
			const n = transferred.readUInt32LE(0);
			return n === 0 ? null : Uint8Array.from(inBuffer.subarray(0, n));
		},
		async write(report: Uint8Array): Promise<void> {
			if (closed) throw new Win32Error("WriteFile", 6); // ERROR_INVALID_HANDLE
			// A read-only handle must not become a write path by accident.
			if (access === "read") throw new Win32Error("WriteFile", 5); // ERROR_ACCESS_DENIED
			writeRaw(Buffer.from(report), report.length);
		},
		async read(timeoutMs: number): Promise<Uint8Array | null> {
			if (closed) throw new Win32Error("ReadFile", 6);
			k32.symbols.ResetEvent(event);
			overlapped.writeBigUInt64LE(event, OVERLAPPED_EVENT_OFFSET);
			const ok = k32.symbols.ReadFile(handle, ptr(inBuffer), MAX_REPORT, ptr(transferred), ptr(overlapped));
			const err = k32.symbols.GetLastError();
			if (!ok && err !== 997) {
				// 1167 ERROR_DEVICE_NOT_CONNECTED / 6 invalid handle: the device left the bus.
				throw new Win32Error("ReadFile", err);
			}
			const wait = k32.symbols.WaitForSingleObject(event, Math.max(0, timeoutMs));
			if (wait === WAIT_TIMEOUT) {
				k32.symbols.CancelIoEx(handle, ptr(overlapped));
				return null;
			}
			if (wait !== WAIT_OBJECT_0) throw new Win32Error("ReadFile(wait)", wait);
			check(k32.symbols.GetOverlappedResult(handle, ptr(overlapped), ptr(transferred), false), "GetOverlappedResult");
			const n = transferred.readUInt32LE(0);
			if (n === 0) return null;
			return Uint8Array.from(inBuffer.subarray(0, n));
		},
		async close(): Promise<void> {
			if (closed) return;
			closed = true;
			k32.symbols.CloseHandle(handle);
			k32.symbols.CloseHandle(event);
		},
	};
}

/**
 * What Windows wants on the wire versus what the report conceptually is.
 *
 * `HidCaps.outputReportByteLength` already includes the report-ID byte when the device declares
 * report IDs. The bootloader declares In=64 / Out=64 with usage page FF00, which is what a
 * device looks like when it uses **no** report IDs, so the lengths agree and nothing is
 * prepended. This function exists so that decision is made once, visibly, rather than assumed
 * at each call site.
 */
export function reportShape(outputReportByteLength: number, logicalReportLength: number): {
	prependReportId: boolean;
	wireLength: number;
} {
	const withId = logicalReportLength + 1;
	if (outputReportByteLength === withId) return { prependReportId: true, wireLength: withId };
	if (outputReportByteLength === logicalReportLength) return { prependReportId: false, wireLength: logicalReportLength };
	throw new Error(
		`output report length ${outputReportByteLength} matches neither ${logicalReportLength} (no report ID) nor ${withId} (report ID 0)`,
	);
}