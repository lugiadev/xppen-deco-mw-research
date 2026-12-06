// origin: new — firmware acquisition harness for XHW-01
/**
 * Windows HID descriptor helpers for XHW-01 (XP-Pen Deco MW, 0x28BD:0x0936).
 *
 * Every function here is descriptor-only: handles are opened with `dwDesiredAccess = 0`
 * and only `HidD_*` / `HidP_*` queries are issued. Nothing in this module can write a
 * HID report, feature report or output report.
 */

import { dlopen, ptr } from "bun:ffi";

export const TARGET_VID = 0x28bd;
export const TARGET_PID = 0x0936;
export const HIDP_STATUS_SUCCESS = 0x00110000;

const INVALID_HANDLE = 0xffffffffffffffffn;

export const HID_GUID = Buffer.from([
  0xb2, 0x55, 0x1e, 0x4d, 0x6f, 0xf1, 0xcf, 0x11, 0x88, 0xcb, 0x00, 0x11, 0x11, 0x00, 0x00, 0x30,
]);

const hid = dlopen("hid.dll", {
  HidD_GetPreparsedData: { args: ["u64", "ptr"], returns: "bool" },
  HidD_FreePreparsedData: { args: ["u64"], returns: "bool" },
  HidP_GetCaps: { args: ["u64", "ptr"], returns: "i32" },
  HidD_GetProductString: { args: ["u64", "ptr", "u32"], returns: "bool" },
  HidD_GetManufacturerString: { args: ["u64", "ptr", "u32"], returns: "bool" },
  HidD_GetSerialNumberString: { args: ["u64", "ptr", "u32"], returns: "bool" },
  HidD_GetAttributes: { args: ["u64", "ptr"], returns: "bool" },
});

const k32 = dlopen("kernel32.dll", {
  CreateFileW: { args: ["ptr", "u32", "u32", "ptr", "u32", "u32", "u64"], returns: "u64" },
  CloseHandle: { args: ["u64"], returns: "bool" },
});

const setupapi = dlopen("setupapi.dll", {
  SetupDiGetClassDevsW: { args: ["ptr", "ptr", "u64", "u32"], returns: "u64" },
  SetupDiEnumDeviceInterfaces: { args: ["u64", "ptr", "ptr", "u32", "ptr"], returns: "i32" },
  SetupDiGetDeviceInterfaceDetailW: {
    args: ["u64", "ptr", "ptr", "u32", "ptr", "ptr"],
    returns: "i32",
  },
  SetupDiDestroyDeviceInfoList: { args: ["u64"], returns: "bool" },
});

const FILE_SHARE_READ_WRITE = 0x00000003;
const OPEN_EXISTING = 3;
const DIGCF_PRESENT_DEVICEINTERFACE = 0x02 | 0x10;

export interface HidCaps {
  usagePage: number;
  usage: number;
  inputReportByteLength: number;
  outputReportByteLength: number;
  featureReportByteLength: number;
  numberInputValueCaps: number;
  numberOutputValueCaps: number;
  numberFeatureValueCaps: number;
}

export interface HidInterface {
  path: string;
  vid: number;
  pid: number;
  versionNumber: number;
  manufacturer: string;
  product: string;
  serialPresent: boolean;
  caps: HidCaps;
}

function utf16leToString(buf: Buffer, byteLength: number): string {
  let end = 0;
  while (end + 1 < byteLength) {
    if (buf[end] === 0 && buf[end + 1] === 0) break;
    end += 2;
  }
  return buf.subarray(0, end).toString("utf16le");
}

function openHidPath(path: string, desiredAccess: number): bigint | null {
  const encoded = Buffer.from(`${path}\0`, "utf16le");
  const handle = k32.symbols.CreateFileW(
    ptr(encoded),
    desiredAccess,
    FILE_SHARE_READ_WRITE,
    0n,
    OPEN_EXISTING,
    0,
    0n,
  );
  return handle === INVALID_HANDLE ? null : handle;
}

function parseCaps(handle: bigint): HidCaps {
  const preparsed = Buffer.alloc(8);
  if (!hid.symbols.HidD_GetPreparsedData(handle, ptr(preparsed))) {
    throw new Error("HidD_GetPreparsedData failed");
  }
  const pp = preparsed.readBigUInt64LE(0);
  try {
    // HIDP_CAPS: 5 u16, then u16[17] reserved, then 13 u16.
    const buf = Buffer.alloc(128);
    const status = hid.symbols.HidP_GetCaps(pp, ptr(buf));
    if (status !== HIDP_STATUS_SUCCESS) {
      throw new Error(`HidP_GetCaps status=0x${(status >>> 0).toString(16)}`);
    }
    const at = (i: number) => buf.readUInt16LE(i * 2);
    const afterReserved = 5 + 17;
    return {
      usage: at(0),
      usagePage: at(1),
      inputReportByteLength: at(2),
      outputReportByteLength: at(3),
      featureReportByteLength: at(4),
      numberInputValueCaps: at(afterReserved + 2),
      numberOutputValueCaps: at(afterReserved + 6),
      numberFeatureValueCaps: at(afterReserved + 10),
    };
  } finally {
    hid.symbols.HidD_FreePreparsedData(pp);
  }
}

function readWideString(
  handle: bigint,
  fn: (h: bigint, b: ReturnType<typeof ptr>, n: number) => boolean,
): string {
  const buf = Buffer.alloc(1024);
  return fn(handle, ptr(buf), buf.length) ? utf16leToString(buf, buf.length) : "";
}

export function describeInterface(path: string): HidInterface | null {
  const handle = openHidPath(path, 0);
  if (handle === null) return null;
  try {
    const attrs = Buffer.alloc(12);
    attrs.writeUInt32LE(12, 0);
    if (!hid.symbols.HidD_GetAttributes(handle, ptr(attrs))) return null;
    const serial = readWideString(handle, (h, b, n) =>
      hid.symbols.HidD_GetSerialNumberString(h, b, n),
    );
    return {
      path,
      vid: attrs.readUInt16LE(4),
      pid: attrs.readUInt16LE(6),
      versionNumber: attrs.readUInt16LE(8),
      manufacturer: readWideString(handle, (h, b, n) =>
        hid.symbols.HidD_GetManufacturerString(h, b, n),
      ),
      product: readWideString(handle, (h, b, n) => hid.symbols.HidD_GetProductString(h, b, n)),
      serialPresent: serial.length > 0,
      caps: parseCaps(handle),
    };
  } finally {
    k32.symbols.CloseHandle(handle);
  }
}

export function enumerateHidPaths(): string[] {
  const set = setupapi.symbols.SetupDiGetClassDevsW(
    ptr(HID_GUID),
    0n,
    0n,
    DIGCF_PRESENT_DEVICEINTERFACE,
  );
  if (set === INVALID_HANDLE) throw new Error("SetupDiGetClassDevsW failed");

  const paths: string[] = [];
  try {
    const iface = Buffer.alloc(32);
    for (let index = 0; ; index += 1) {
      iface.writeUInt32LE(32, 0);
      if (
        setupapi.symbols.SetupDiEnumDeviceInterfaces(set, 0n, ptr(HID_GUID), index, ptr(iface)) === 0
      ) {
        break;
      }
      const required = Buffer.alloc(4);
      setupapi.symbols.SetupDiGetDeviceInterfaceDetailW(set, ptr(iface), 0n, 0, ptr(required), 0n);
      const needed = required.readUInt32LE(0);
      if (needed === 0) continue;

      const detail = Buffer.alloc(needed);
      detail.writeUInt32LE(8, 0); // SP_DEVICE_INTERFACE_DETAIL_DATA_W.cbSize on x64
      if (
        setupapi.symbols.SetupDiGetDeviceInterfaceDetailW(
          set,
          ptr(iface),
          ptr(detail),
          needed,
          ptr(required),
          0n,
        ) === 0
      ) {
        continue;
      }
      let end = 4;
      while (end + 1 < detail.length) {
        if (detail[end] === 0 && detail[end + 1] === 0) break;
        end += 2;
      }
      paths.push(detail.subarray(4, end).toString("utf16le"));
    }
  } finally {
    setupapi.symbols.SetupDiDestroyDeviceInfoList(set);
  }
  return paths;
}

/** Every HID interface whose VID:PID matches, described read-only. */
export function describeDevices(vid: number, pid: number): HidInterface[] {
  const found: HidInterface[] = [];
  for (const path of enumerateHidPaths()) {
    const described = describeInterface(path);
    if (described && described.vid === vid && described.pid === pid) found.push(described);
  }
  return found;
}

/** Poll until a matching HID interface appears, or the budget expires. */
export async function waitForDevice(
  vid: number,
  pid: number,
  timeoutMs: number,
  intervalMs = 250,
): Promise<HidInterface[] | null> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const found = describeDevices(vid, pid);
    if (found.length > 0) return found;
    await Bun.sleep(intervalMs);
  }
  return null;
}

/** Poll until no matching HID interface remains. */
export async function waitForAbsence(vid: number, pid: number, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (describeDevices(vid, pid).length === 0) return true;
    await Bun.sleep(250);
  }
  return false;
}

export function hex(value: number, width = 4): string {
  return `0x${value.toString(16).padStart(width, "0")}`;
}
