/**
 * Windows HID transport: enumerate every HID interface, open one by path.
 *
 * ## Report ID convention (the decision this file exists to record)
 *
 * The device declares report IDs. Evidence, from a read-only capture of the
 * host HID stack (`artifacts/manifests/XA-376a67bc9faf`, decoded in
 * `specs/results/2026-12-08-a4-cleanroom-feasibility/README.md` §2):
 *
 *   MI_02, usage page 0xff0a, EP 0x83 IN, 12 bytes, report ID 2;
 *   32-byte output report on EP 0x03 OUT, bInterval 20;
 *   the wire layout starts `[0]=2`.
 *
 * Two independent consequences:
 *
 *  1. `HidP_GetCaps().OutputReportByteLength` is 33 (32 payload + report ID),
 *     not the 64 the contract's "HID OUT report, 64 bytes" implies. 64 is the
 *     endpoint's `wMaxPacketSize`. Windows validates the declared length, so
 *     writes go out at the declared length — the firmware cave only reads
 *     payload bytes 0..2, so nothing about the command changes.
 *  2. Because the report ID is declared, the kernel expects it prepended at
 *     `buffer[0]`. `WriteFile`/`HidD_SetOutputReport` take the full report
 *     including the ID; the kernel does not add it. That also matches what the
 *     firmware sees: `payload[0] == 2`.
 *
 * Confidence: high on (1), high on (2) — both follow from a captured
 * descriptor, not from inference. What is *not* proven is which kernel call the
 * firmware's cave actually consumes: `sub_800A29C` sits on a class-request path
 * while the interrupt OUT endpoint exists separately. So both are implemented
 * and the default follows the contract's wording ("one HID OUT report" =
 * `WriteFile` on the output report, i.e. the interrupt OUT endpoint).
 * Untested against hardware; see the report.
 */

import { ptr } from "bun:ffi";

import {
  TransportError,
  type HidHandle,
  type HidTransport,
  type RawDevice,
  type ReportIdConvention,
  type WriteMethod,
} from "./types";
import { Win32HidHandle, isInvalid } from "./windowsHandle";
import {
  CAPS_INPUT_REPORT_BYTE_LENGTH_OFFSET,
  CAPS_OUTPUT_REPORT_BYTE_LENGTH_OFFSET,
  DIGCF_DEVICEINTERFACE,
  DIGCF_PRESENT,
  ERROR_NO_MORE_ITEMS,
  FILE_FLAG_OVERLAPPED,
  FILE_SHARE_READ,
  FILE_SHARE_WRITE,
  GENERIC_READ,
  GENERIC_WRITE,
  HIDD_ATTRIBUTES_BYTES,
  HIDP_CAPS_BYTES,
  HID_DEVICE_GUID,
  OPEN_EXISTING,
  jsToWide,
  loadWin32,
  readU16,
  readU32,
  wideToJs,
  writeU32,
} from "./win32";

const STRING_BYTES = 256;
/** `SP_DEVICE_INTERFACE_DATA` size on x64. */
const INTERFACE_DATA_BYTES = 32;
/** `sizeof(SP_DEVICE_INTERFACE_DETAIL_DATA_W)` on x64 — cbSize must be 8. */
const DETAIL_HEADER_BYTES = 8;
const DETAIL_PATH_OFFSET = 4;

interface Caps {
  vendorId: number;
  productId: number;
  product: string;
  manufacturer: string;
  usagePage: number;
  usage: number;
  inputReportByteLength: number;
  outputReportByteLength: number;
}

function wideStringToString(handle: bigint, which: "product" | "manufacturer"): string {
  const { hid } = loadWin32();
  const buffer = new Uint8Array(STRING_BYTES);
  const call = which === "product" ? hid.HidD_GetProductString : hid.HidD_GetManufacturerString;
  const ok = Number(call(handle, ptr(buffer), STRING_BYTES));
  if (ok === 0) return "";
  return wideToJs(buffer);
}

/** HIDP_STATUS_SUCCESS. Anything else means the capsule was not filled. */
const HIDP_STATUS_SUCCESS = 0x00110000;

function queryCaps(handle: bigint): Pick<Caps, "inputReportByteLength" | "outputReportByteLength" | "usagePage" | "usage"> {
  const { hid } = loadWin32();
  const fallback = { inputReportByteLength: 12, outputReportByteLength: 33, usagePage: 0, usage: 0 };
  const prepased = new Uint8Array(8);
  if (Number(hid.HidD_GetPreparsedData(handle, ptr(prepased))) === 0) return fallback;
  const value = new DataView(prepased.buffer).getBigUint64(0, true);
  const caps = new Uint8Array(HIDP_CAPS_BYTES);
  try {
    if (Number(hid.HidP_GetCaps(value, ptr(caps))) !== HIDP_STATUS_SUCCESS) return fallback;
    return {
      usagePage: readU16(caps.buffer, 2),
      usage: readU16(caps.buffer, 0),
      inputReportByteLength: readU16(caps.buffer, CAPS_INPUT_REPORT_BYTE_LENGTH_OFFSET),
      outputReportByteLength: readU16(caps.buffer, CAPS_OUTPUT_REPORT_BYTE_LENGTH_OFFSET),
    };
  } finally {
    hid.HidD_FreePreparsedData(value);
  }
}

/** Opens with zero access: attributes and caps only, no I/O possible. */
function describe(path: string): Caps | null {
  const { k32, hid } = loadWin32();
  const handle = k32.CreateFileW(ptr(jsToWide(path)), 0, FILE_SHARE_READ | FILE_SHARE_WRITE, null, OPEN_EXISTING, 0, null);
  if (isInvalid(handle as bigint | number)) return null;
  const h = BigInt(handle as bigint);
  try {
    const attributes = new Uint8Array(HIDD_ATTRIBUTES_BYTES);
    writeU32(attributes.buffer, 0, HIDD_ATTRIBUTES_BYTES);
    if (Number(hid.HidD_GetAttributes(h, ptr(attributes))) === 0) return null;
    const caps = queryCaps(h);
    return {
      vendorId: readU16(attributes.buffer, 4),
      productId: readU16(attributes.buffer, 6),
      product: wideStringToString(h, "product"),
      manufacturer: wideStringToString(h, "manufacturer"),
      ...caps,
    };
  } finally {
    k32.CloseHandle(h);
  }
}

export interface Win32TransportOptions {
  /** See the header comment. Default `prepended`. */
  reportId?: ReportIdConvention;
  /** Default `output-report` (interrupt OUT endpoint). */
  writeMethod?: WriteMethod;
}

export class Win32HidTransport implements HidTransport {
  readonly reportId: ReportIdConvention;
  readonly writeMethod: WriteMethod;

  constructor(options: Win32TransportOptions = {}) {
    this.reportId = options.reportId ?? "prepended";
    this.writeMethod = options.writeMethod ?? "output-report";
  }

  /** Every HID interface on the box. Filtering is the app's job. */
  async list(): Promise<RawDevice[]> {
    const { setupApi, k32 } = loadWin32();
    const guid = ptr(HID_DEVICE_GUID);
    const set = setupApi.SetupDiGetClassDevsW(guid, null, null, DIGCF_PRESENT | DIGCF_DEVICEINTERFACE);
    if (isInvalid(set as bigint | number)) {
      throw new TransportError("open-failed", `SetupDiGetClassDevsW failed (${k32.GetLastError()})`);
    }
    const deviceSet = BigInt(set as bigint);
    const devices: RawDevice[] = [];
    try {
      const iface = new Uint8Array(INTERFACE_DATA_BYTES);
      const required = new Uint8Array(4);
      for (let index = 0; index < 512; index += 1) {
        writeU32(iface.buffer, 0, INTERFACE_DATA_BYTES);
        const ok = Number(setupApi.SetupDiEnumDeviceInterfaces(deviceSet, null, guid, index, ptr(iface)));
        if (ok === 0) {
          const error = Number(k32.GetLastError());
          if (error === ERROR_NO_MORE_ITEMS || error === 0) break;
          throw new TransportError("open-failed", `SetupDiEnumDeviceInterfaces failed (${error})`);
        }
        const size = this.#interfacePath(deviceSet, iface, required);
        if (size === null) continue;
        const caps = describe(size);
        if (caps === null) continue;
        devices.push({ path: size, ...caps });
      }
    } finally {
      setupApi.SetupDiDestroyDeviceInfoList(deviceSet);
    }
    return devices;
  }

  async open(path: string): Promise<HidHandle> {
    const { k32 } = loadWin32();
    const wide = ptr(jsToWide(path));
    let handle = k32.CreateFileW(
      wide,
      GENERIC_READ | GENERIC_WRITE,
      FILE_SHARE_READ | FILE_SHARE_WRITE,
      null,
      OPEN_EXISTING,
      FILE_FLAG_OVERLAPPED,
      null,
    );
    if (isInvalid(handle as bigint | number)) {
      const writeError = Number(k32.GetLastError());
      // A read-only open still lets the app observe the wire; it just cannot
      // send the mode frame, which the first write will then report.
      handle = k32.CreateFileW(wide, GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE, null, OPEN_EXISTING, FILE_FLAG_OVERLAPPED, null);
      if (isInvalid(handle as bigint | number)) {
        throw new TransportError("open-failed", `CreateFileW failed for ${path} (${writeError})`);
      }
    }
    const h = BigInt(handle as bigint);
    const caps = queryCaps(h);
    const outputReportByteLength = this.reportId === "prepended" ? caps.outputReportByteLength : caps.outputReportByteLength - 1;
    return new Win32HidHandle({
      path,
      handle: h,
      inputReportByteLength: caps.inputReportByteLength || 12,
      outputReportByteLength: Math.max(outputReportByteLength, 3),
      reportId: this.reportId,
      writeMethod: this.writeMethod,
    });
  }

  #interfacePath(deviceSet: bigint, iface: Uint8Array, required: Uint8Array): string | null {
    const { setupApi } = loadWin32();
    setupApi.SetupDiGetDeviceInterfaceDetailW(deviceSet, ptr(iface), null, 0, ptr(required), null);
    const size = readU32(required.buffer, 0);
    if (size < DETAIL_HEADER_BYTES + 4) return null;
    const detail = new Uint8Array(size);
    writeU32(detail.buffer, 0, DETAIL_HEADER_BYTES);
    const ok = Number(
      setupApi.SetupDiGetDeviceInterfaceDetailW(deviceSet, ptr(iface), ptr(detail), size, ptr(required), null),
    );
    if (ok === 0) return null;
    const path = wideToJs(detail.subarray(DETAIL_PATH_OFFSET));
    return path.length > 0 ? path : null;
  }
}

/** True when the FFI tables loaded, which is the only thing needed up front. */
export function isWindowsHidAvailable(): boolean {
  try {
    loadWin32();
    return true;
  } catch {
    return false;
  }
}
