// origin: new — entering the bootloader, as one gated step.
//
// The transition is a single `HidD_GetIndexedString(handle, 0xC8, …)` on the MI_00 collection,
// with the handle opened at `dwDesiredAccess = 0` exactly as the vendor tool does. It reports
// failure (Win32 error 31, ERROR_GEN_FAILURE) on success: the call is a signal to the firmware,
// and the firmware answers by leaving the bus rather than by answering the query.
//
// So success is decided by **enumeration**, not by the return value: the transition worked if and
// only if `28BD:FFF1` appears and `28BD:0936` goes away. Nothing else counts, and a device that
// neither returns nor re-enumerates is an ambiguous state that is reported rather than retried.

import { dlopen, ptr } from "bun:ffi";

import { describeDevices } from "../acq/hid";
import { BOOTLOADER_ID, DeviceWriteGrant, RUNTIME_ID, TARGET_VID } from "./liveTransport";

const DFU_INDEX = 0xc8;
/** Win32 codes the vendor tool treats as a delivered signal. 31 is the one observed live. */
const ACCEPTED_ERRORS = new Set([0, 2, 6, 31]);

const hid = dlopen("hid.dll", {
	HidD_GetIndexedString: { args: ["u64", "u32", "ptr", "u32"], returns: "bool" },
});
const k32 = dlopen("kernel32.dll", {
	CreateFileW: { args: ["ptr", "u32", "u32", "ptr", "u32", "u32", "u64"], returns: "u64" },
	CloseHandle: { args: ["u64"], returns: "bool" },
	GetLastError: { args: [], returns: "u32" },
});

const INVALID_HANDLE = 0xffffffffffffffffn;

export interface TransitionResult {
	ok: boolean;
	/** The Win32 code the call produced. 31 is the expected success. */
	callError: number;
	/** What the bus showed before and after. */
	before: string;
	after: string;
	/** Bootloader collection path, when one is present. */
	bootloaderPath: string | null;
	bootloaderReportLength: number | null;
	detail: string;
}

function sleep(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Send the transition and wait for the bootloader to appear.
 *
 * `grant` is required and is not decorative: this is a device write. There is no variant of this
 * function that runs without one.
 */
export async function enterBootloader(
	grant: DeviceWriteGrant,
	options: { timeoutMs?: number; pollMs?: number } = {},
): Promise<TransitionResult> {
	const timeoutMs = options.timeoutMs ?? 30_000;
	const pollMs = options.pollMs ?? 250;

	if (!grant.isGranted) {
		throw new Error("enterBootloader requires a device-write grant");
	}

	const before = describeDevices(TARGET_VID, 0x0936).length > 0 ? RUNTIME_ID : "";
	const result: TransitionResult = {
		ok: false,
		callError: -1,
		before,
		after: before,
		bootloaderPath: null,
		bootloaderReportLength: null,
		detail: "",
	};

	if (before !== RUNTIME_ID) {
		result.detail = `runtime device is not present (saw ${before || "nothing"}); nothing was sent`;
		return result;
	}

	const runtime = describeDevices(TARGET_VID, 0x0936);
	// MI_00 is usage page 0x0001; the vendor tool targets that collection.
	const mi00 = runtime.find((d) => d.caps.usagePage === 1 && d.caps.usage === 2) ?? runtime.find((d) => d.caps.usagePage === 1);
	if (!mi00) {
		result.detail = "no usage-page 0x0001 collection on the runtime device; nothing was sent";
		return result;
	}

	const handle = k32.symbols.CreateFileW(
		ptr(Buffer.from(`${mi00.path}\0`, "utf16le")),
		0, // dwDesiredAccess = 0: the vendor tool's own access pattern
		3, // share read+write
		0n,
		3, // OPEN_EXISTING
		0,
		0n,
	);
	if (handle === INVALID_HANDLE) {
		result.callError = k32.symbols.GetLastError();
		result.detail = `could not open MI_00 (err ${result.callError}); nothing was sent`;
		return result;
	}

	const buf = Buffer.alloc(128);
	const returned = hid.symbols.HidD_GetIndexedString(handle, DFU_INDEX, ptr(buf), buf.length);
	result.callError = returned ? 0 : k32.symbols.GetLastError();
	k32.symbols.CloseHandle(handle);

	if (!ACCEPTED_ERRORS.has(result.callError)) {
		result.detail = `unexpected error ${result.callError} from the transition call; treating as not sent`;
		return result;
	}

	// Success is the bus changing, not the call returning.
	const deadline = Date.now() + timeoutMs;
	let bootloaderReportLength: number | null = null;
	let bootloaderPath: string | null = null;
	while (Date.now() < deadline) {
		const boot = describeDevices(TARGET_VID, 0xfff1);
		if (boot.length > 0) {
			// Prefer the vendor collection; the bootloader exposes FF00:0001 with 64-byte reports.
			const vendor = boot.find((d) => d.caps.usagePage === 0xff00) ?? boot[0]!;
			bootloaderPath = vendor.path;
			bootloaderReportLength = vendor.caps.outputReportByteLength;
			break;
		}
		await sleep(pollMs);
	}

	const runtimeGone = describeDevices(TARGET_VID, 0x0936).length === 0;
	result.after = bootloaderPath ? BOOTLOADER_ID : runtimeGone ? "" : RUNTIME_ID;
	result.bootloaderPath = bootloaderPath;
	result.bootloaderReportLength = bootloaderReportLength;

	if (bootloaderPath) {
		result.ok = true;
		result.detail = `bootloader enumerated after ${result.callError === 31 ? "the expected error 31" : `error ${result.callError}`}`;
	} else if (runtimeGone) {
		result.detail = "runtime device left the bus but no bootloader appeared: ambiguous, not retried";
	} else {
		result.detail = `transition call returned error ${result.callError} and the runtime device is still present: not delivered`;
	}
	return result;
}