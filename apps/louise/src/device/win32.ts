/**
 * Minimal Win32 bindings for HID enumeration and report I/O, via `bun:ffi`.
 *
 * Everything here is loaded lazily and only on Windows. On any other platform
 * `loadWin32()` throws `TransportError("unsupported-platform")`, which the
 * transport factory turns into "use the mock".
 *
 * No struct definitions: every structure is a byte buffer with documented
 * offsets, because Bun's FFI has no cdef convenience and a wrong field order in
 * a hand-rolled struct is harder to spot than a named offset.
 */

import { dlopen, ptr, toArrayBuffer } from "bun:ffi";

import { TransportError } from "./types";

type Encoding = "ptr" | "u32" | "i32";

interface SymbolDef {
  args: readonly Encoding[];
  returns: Encoding;
}

const KERNEL32: Record<string, SymbolDef> = {
  CreateFileW: { args: ["ptr", "u32", "u32", "ptr", "u32", "u32", "ptr"], returns: "ptr" },
  ReadFile: { args: ["ptr", "ptr", "u32", "ptr", "ptr"], returns: "i32" },
  WriteFile: { args: ["ptr", "ptr", "u32", "ptr", "ptr"], returns: "i32" },
  CloseHandle: { args: ["ptr"], returns: "i32" },
  GetLastError: { args: [], returns: "u32" },
  CreateEventW: { args: ["ptr", "i32", "i32", "ptr"], returns: "ptr" },
  WaitForSingleObject: { args: ["ptr", "u32"], returns: "u32" },
  ResetEvent: { args: ["ptr"], returns: "i32" },
  CancelIoEx: { args: ["ptr", "ptr"], returns: "i32" },
  GetOverlappedResult: { args: ["ptr", "ptr", "ptr", "i32"], returns: "i32" },
};

const HID: Record<string, SymbolDef> = {
  HidD_GetAttributes: { args: ["ptr", "ptr"], returns: "i32" },
  HidD_GetProductString: { args: ["ptr", "ptr", "u32"], returns: "i32" },
  HidD_GetManufacturerString: { args: ["ptr", "ptr", "u32"], returns: "i32" },
  HidD_GetPreparsedData: { args: ["ptr", "ptr"], returns: "i32" },
  HidD_FreePreparsedData: { args: ["ptr"], returns: "i32" },
  HidP_GetCaps: { args: ["ptr", "ptr"], returns: "i32" },
  HidD_SetOutputReport: { args: ["ptr", "ptr", "u32"], returns: "i32" },
};

const SETUPAPI: Record<string, SymbolDef> = {
  SetupDiGetClassDevsW: { args: ["ptr", "ptr", "ptr", "u32"], returns: "ptr" },
  SetupDiEnumDeviceInterfaces: { args: ["ptr", "ptr", "ptr", "u32", "ptr"], returns: "i32" },
  SetupDiGetDeviceInterfaceDetailW: { args: ["ptr", "ptr", "ptr", "u32", "ptr", "ptr"], returns: "i32" },
  SetupDiDestroyDeviceInfoList: { args: ["ptr"], returns: "i32" },
};

export const INVALID_HANDLE_VALUE = 0xffffffffffffffffn;
export const INVALID_HANDLE = 0xffffffffffffffffn;

export const OPEN_EXISTING = 3;
export const GENERIC_READ = 0x80000000;
export const GENERIC_WRITE = 0x40000000;
export const FILE_SHARE_READ = 0x00000001;
export const FILE_SHARE_WRITE = 0x00000002;
export const FILE_FLAG_OVERLAPPED = 0x40000000;

export const DIGCF_PRESENT = 0x00000002;
export const DIGCF_DEVICEINTERFACE = 0x00000010;

export const ERROR_NO_MORE_ITEMS = 259;
export const ERROR_IO_PENDING = 997;
export const WAIT_OBJECT_0 = 0;
export const WAIT_TIMEOUT = 258;

/** {4D1E55B2-F16F-11CF-88CB-001111000030} in GUID byte order. */
export const HID_DEVICE_GUID = new Uint8Array([
  0xb2, 0x55, 0x1e, 0x4d, 0x6f, 0xf1, 0xcf, 0x11, 0x88, 0xcb, 0x00, 0x11, 0x11, 0x00, 0x00, 0x30,
]);

/** `HIDD_ATTRIBUTES`: Size, VendorID, ProductID, VersionNumber (all u32 except Size). */
export const HIDD_ATTRIBUTES_BYTES = 12;
/** `HIDP_CAPS` is 60 bytes on x64; we only read the first few u16 fields. */
export const HIDP_CAPS_BYTES = 64;
export const CAPS_OUTPUT_REPORT_BYTE_LENGTH_OFFSET = 6;
export const CAPS_INPUT_REPORT_BYTE_LENGTH_OFFSET = 4;

/** `OVERLAPPED.hEvent` sits at offset 24 on x64. */
export const OVERLAPPED_BYTES = 32;
export const OVERLAPPED_EVENT_OFFSET = 24;

export interface Win32 {
  readonly k32: ReturnType<typeof openKernel32>;
  readonly hid: ReturnType<typeof openHid>;
  readonly setupApi: ReturnType<typeof openSetupApi>;
}

function openKernel32() {
  return dlopen("kernel32.dll", KERNEL32 as never).symbols as unknown as Record<
    keyof typeof KERNEL32,
    (...args: unknown[]) => bigint | number
  >;
}

function openHid() {
  return dlopen("hid.dll", HID as never).symbols as unknown as Record<
    keyof typeof HID,
    (...args: unknown[]) => bigint | number
  >;
}

function openSetupApi() {
  return dlopen("setupapi.dll", SETUPAPI as never).symbols as unknown as Record<
    keyof typeof SETUPAPI,
    (...args: unknown[]) => bigint | number
  >;
}

let cached: Win32 | null = null;

export function loadWin32(): Win32 {
  if (cached) return cached;
  if (process.platform !== "win32") {
    throw new TransportError("unsupported-platform", `HID transport needs Windows, this is ${process.platform}`);
  }
  try {
    cached = { k32: openKernel32(), hid: openHid(), setupApi: openSetupApi() };
    return cached;
  } catch (error) {
    throw new TransportError(
      "transport-unavailable",
      `could not load hid.dll / setupapi.dll / kernel32.dll: ${(error as Error).message}`,
    );
  }
}

/** Test/CI seam: force a reload after a simulated failure. */
export function resetWin32Cache(): void {
  cached = null;
}

// ---------------------------------------------------------------------------
// Buffer helpers
// ---------------------------------------------------------------------------

export function readU16(buffer: ArrayBufferLike, offset: number): number {
  return new DataView(buffer).getUint16(offset, true);
}

export function readU32(buffer: ArrayBufferLike, offset: number): number {
  return new DataView(buffer).getUint32(offset, true);
}

export function writeU32(buffer: ArrayBufferLike, offset: number, value: number): void {
  new DataView(buffer).setUint32(offset, value, true);
}

export function writeU64(buffer: ArrayBufferLike, offset: number, value: bigint): void {
  new DataView(buffer).setBigUint64(offset, BigInt.asUintN(64, value), true);
}

/** NUL-terminated UTF-16LE -> string. */
export function wideToJs(bytes: Uint8Array): string {
  let end = bytes.length;
  for (let i = 0; i + 1 < bytes.length; i += 2) {
    if (bytes[i] === 0 && bytes[i + 1] === 0) {
      end = i;
      break;
    }
  }
  return new TextDecoder("utf-16le").decode(bytes.subarray(0, end));
}

/** string -> NUL-terminated UTF-16LE. */
export function jsToWide(value: string): Uint8Array {
  const out = new Uint8Array((value.length + 1) * 2);
  const view = new DataView(out.buffer);
  for (let i = 0; i < value.length; i += 1) view.setUint16(i * 2, value.charCodeAt(i), true);
  return out;
}

/** Views a Bun pointer as a byte Uint8Array without copying. */
export function bytesAt(address: unknown, length: number): Uint8Array {
  const view = toArrayBuffer(address as never, 0, length);
  return new Uint8Array(view);
}

export function pointer(buffer: Uint8Array | ArrayBuffer): never {
  return ptr(buffer) as never;
}
