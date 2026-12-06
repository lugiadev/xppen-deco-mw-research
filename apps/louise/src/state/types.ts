/**
 * The state contract from `apps/louise/CONTRACT.md`, verbatim. Nothing here
 * touches the device or the disk; `reducer.ts` is pure and `prefs.ts` owns I/O.
 */

import { isMode } from "../protocol/modes";
import { BOOTLOADER_PID, RUNTIME_PID, VENDOR_ID } from "../ids";

export type Link = "absent" | "runtime" | "bootloader" | "unknown";
export type Compat = "compatible" | "stock-firmware" | "unsupported" | "unknown";

export interface DeviceInfo {
  path: string;
  /** 0x28BD */
  vendorId: number;
  /** 0x0936 runtime, 0xFFF1 bootloader */
  productId: number;
  product: string;
  manufacturer: string;
}

export interface RateSample {
  atMs: number;
  count: number;
  /** null until there are enough samples for a stable estimate. */
  hz: number | null;
  windowMs: number;
}

export interface Preferences {
  /**
   * What the user last asked for. Persisted; mode 0 when absent or invalid.
   * Mode 0 is also the "nothing requested yet" value — see
   * `requestedFromPreferences`.
   */
  lastMode: number;
  showAdvanced: boolean;
  windowBounds: { x: number; y: number; w: number; h: number } | null;
}

export interface AppState {
  link: Link;
  compat: Compat;
  device: DeviceInfo | null;
  /** 0xFFF1 once a bootloader instance has been seen, 0 before that. */
  bootloaderPid: number;
  /** From the identity string, when readable. */
  firmware: string | null;
  requested: { mode: number } | null;
  /**
   * Only ever set from `measure.verdict() === "confirmed"` against a matching
   * request. A successful write is not evidence and never lands here.
   */
  confirmed: { mode: number; hz: number; windowMs: number } | null;
  observed: RateSample | null;
  lastError: { code: string; message: string } | null;
  busy: boolean;
  prefs: Preferences;
}

export const HARDWARE = Object.freeze({ vendorId: VENDOR_ID, runtimePid: RUNTIME_PID, bootloaderPid: BOOTLOADER_PID });

export const DEFAULT_PREFERENCES: Preferences = Object.freeze({
  lastMode: 0,
  showAdvanced: false,
  windowBounds: null,
});

/**
 * A restored preference is only treated as a live request when it names a
 * non-stock mode. Mode 0 is the device's boot default: replaying it as a
 * "request" on startup would invent an intent the user may never have had.
 */
export function requestedFromPreferences(prefs: Preferences): { mode: number } | null {
  return isMode(prefs.lastMode) && prefs.lastMode !== 0 ? { mode: prefs.lastMode } : null;
}

export function initialState(prefs: Preferences = DEFAULT_PREFERENCES): AppState {
  return {
    link: "absent",
    compat: "unknown",
    device: null,
    bootloaderPid: 0,
    firmware: null,
    requested: requestedFromPreferences(prefs),
    confirmed: null,
    observed: null,
    lastError: null,
    busy: false,
    prefs,
  };
}
