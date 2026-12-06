/**
 * Transport factory: the real Win32 HID transport when it can load, the mock
 * when it cannot. The caller is told which one it got and why, because a
 * silent fallback to a simulated device would be the worst kind of lie.
 */

import { VENDOR_ID, BOOTLOADER_PID, RUNTIME_PID } from "../ids";
import { MockTransport, type MockOptions } from "./mock";
import { TransportError, type HidTransport, type RawDevice, type ReportIdConvention, type WriteMethod } from "./types";
import { Win32HidTransport, isWindowsHidAvailable } from "./windowsHid";

export interface TransportFactoryOptions {
  /** `true` forces the mock; default is real-if-possible. */
  preferMock?: boolean;
  mock?: MockOptions;
  reportId?: ReportIdConvention;
  writeMethod?: WriteMethod;
}

export interface TransportChoice {
  transport: HidTransport;
  kind: "windows" | "mock";
  reason: string;
}

export function createMockTransport(options: MockOptions = {}): MockTransport {
  return new MockTransport(options);
}

export function createTransport(options: TransportFactoryOptions = {}): TransportChoice {
  if (options.preferMock) {
    return { transport: new MockTransport(options.mock), kind: "mock", reason: "mock requested" };
  }
  if (!isWindowsHidAvailable()) {
    return {
      transport: new MockTransport(options.mock),
      kind: "mock",
      reason: process.platform === "win32" ? "hid.dll/setupapi.dll could not be loaded" : `platform is ${process.platform}`,
    };
  }
  return {
    transport: new Win32HidTransport({ reportId: options.reportId, writeMethod: options.writeMethod }),
    kind: "windows",
    reason: "hid.dll + setupapi.dll loaded",
  };
}

/** VID/PID match only. The app decides what to do with a match. */
export function matchesDecoMw(device: RawDevice): boolean {
  return device.vendorId === VENDOR_ID && (device.productId === RUNTIME_PID || device.productId === BOOTLOADER_PID);
}

/**
 * Picks the interface to open: the vendor-defined collection when the platform
 * reports usages, otherwise the first matching device.
 */
export function selectInterface(devices: RawDevice[]): RawDevice | null {
  const candidates = devices.filter(matchesDecoMw);
  if (candidates.length === 0) return null;
  const vendor = candidates.find((d) => d.usagePage === 0xff0a || d.path.toLowerCase().includes("mi_02"));
  return vendor ?? candidates[0]!;
}

export function describeTransport(kind: TransportChoice["kind"]): string {
  return kind === "windows" ? "Win32 HID (hid.dll)" : "mock device";
}

export { TransportError };
