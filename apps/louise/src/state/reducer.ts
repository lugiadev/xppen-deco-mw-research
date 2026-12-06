/**
 * `AppState` reducer. Pure: actions in, state out, no device, no disk, no
 * clock. Everything that observes the world lives in `app/`.
 *
 * ## The invariant
 *
 * `confirmed` has exactly one producer in this file: the `measured` arm, and
 * only when every one of these holds:
 *
 *   1. the action carries `verdict === "confirmed"` (produced by
 *      `RateMeter.verdict()`, which reads timestamps and nothing else),
 *   2. the measured mode equals `requested.mode` — a stale or unrelated
 *      measurement cannot confirm a request it does not match,
 *   3. the reported rate is a positive finite number,
 *   4. the link is `runtime` and compat is not `stock-firmware`.
 *
 * Every other action either leaves `confirmed` alone or clears it. `sent` — the
 * action for "the write returned without throwing" — clears nothing and sets
 * nothing; it is deliberately inert. `measured` with any verdict other than
 * `confirmed` clears it, because a conflicting reading falsifies an older one.
 */

import { isMode } from "../protocol/modes";
import { BOOTLOADER_PID } from "../ids";
import type { Verdict } from "../measure/rateMeter";
import {
  requestedFromPreferences,
  type AppState,
  type Compat,
  type DeviceInfo,
  type Link,
  type Preferences,
  type RateSample,
} from "./types";

export type Action =
  | { type: "hydrated"; prefs: Preferences }
  | { type: "prefs"; patch: Partial<Preferences> }
  /** A device appeared. `link` is derived from its PID by the app layer. */
  | { type: "attached"; device: DeviceInfo; link: Extract<Link, "runtime" | "bootloader" | "unknown">; firmware?: string | null }
  | { type: "detached" }
  | { type: "compat"; compat: Compat }
  /** User intent: set this mode. Blocked unless `canSetMode`. */
  | { type: "attempt"; mode: number }
  /** The write returned without error. Not evidence of anything. */
  | { type: "sent" }
  /** A compat probe started. */
  | { type: "checking" }
  /** Measurement window closed with no verdict (busy clears, no confirmation). */
  | { type: "settle" }
  /** Continuous observation, no verdict attached. Cannot touch `confirmed`. */
  | { type: "observed"; sample: RateSample }
  /** A verdict from `RateMeter.verdict()` for `mode`. */
  | {
      type: "measured";
      mode: number;
      verdict: Verdict;
      hz: number | null;
      windowMs: number;
      count: number;
      atMs: number;
    }
  | { type: "fail"; code: string; message: string }
  | { type: "clearError" };

/** Mode changes are allowed on a runtime link that is not known-stock. */
export function canSetMode(state: AppState): boolean {
  if (state.link !== "runtime") return false;
  if (state.device === null) return false;
  if (state.compat === "stock-firmware" || state.compat === "unsupported") return false;
  if (state.busy) return false;
  return true;
}

function blocked(state: AppState, mode: number): AppState {
  const why =
    state.link === "bootloader"
      ? "the device is in bootloader mode and offers no mode change"
      : state.link !== "runtime"
        ? "no runtime device is connected"
        : state.compat === "stock-firmware"
          ? "firmware does not claim command 0xB9 (stock)"
          : state.compat === "unsupported"
            ? "device is not supported"
            : "another operation is in flight";
  return {
    ...state,
    lastError: { code: "mode-change-blocked", message: `cannot select mode ${mode}: ${why}` },
  };
}

export function reduce(state: AppState, action: Action): AppState {
  switch (action.type) {
    case "hydrated":
      return {
        ...state,
        prefs: action.prefs,
        requested: requestedFromPreferences(action.prefs),
        confirmed: null,
        verdict: null,
      };

    case "prefs": {
      const patch = { ...action.patch };
      // A mode the firmware would reject must never reach the file or the state.
      if (patch.lastMode !== undefined && !isMode(patch.lastMode)) delete patch.lastMode;
      const prefs: Preferences = { ...state.prefs, ...patch };
      const requested = patch.lastMode !== undefined ? { mode: patch.lastMode } : state.requested;
      // Saving a different last-mode changes what is being *asked for*. An old
      // confirmation described the previous request, so it cannot outlive it.
      const changedRequest = requested?.mode !== state.requested?.mode;
      if (!changedRequest) return { ...state, prefs, requested };
      return { ...state, prefs, requested, confirmed: null, verdict: null };
    }

    case "attached": {
      // A fresh link is not evidence for anything the last link was told.
      return {
        ...state,
        link: action.link,
        device: action.device,
        firmware: action.firmware ?? null,
        bootloaderPid: action.device.productId === BOOTLOADER_PID ? BOOTLOADER_PID : state.bootloaderPid,
        compat: "unknown",
        confirmed: null,
        verdict: null,
        observed: null,
        busy: false,
        lastError: null,
      };
    }

    case "detached":
      // `requested` survives — the user's intent outlives the cable. `confirmed`
      // does not: a confirmation after a disconnect is a lie about a device
      // that is no longer there.
      return {
        ...state,
        link: "absent",
        device: null,
        compat: "unknown",
        firmware: null,
        confirmed: null,
        verdict: null,
        observed: null,
        busy: false,
      };

    case "compat":
      return {
        ...state,
        compat: action.compat,
        confirmed: action.compat === "stock-firmware" || action.compat === "unsupported" ? null : state.confirmed,
        verdict:
          action.compat === "stock-firmware" || action.compat === "unsupported" ? null : state.verdict,
        busy: false,
      };

    case "attempt": {
      if (!canSetMode(state)) return blocked(state, action.mode);
      if (!isMode(action.mode)) {
        return {
          ...state,
          lastError: { code: "invalid-mode", message: `mode ${action.mode} is not a valid selector` },
        };
      }
      return {
        ...state,
        requested: { mode: action.mode },
        confirmed: null,
        verdict: null,
        busy: true,
        lastError: null,
      };
    }

    case "sent":
      // Nothing. A write that returned is not a measured rate.
      return state;

    case "checking":
      return state.link === "runtime" ? { ...state, busy: true, lastError: null } : state;

    case "settle":
      return { ...state, busy: false };

    case "observed":
      return { ...state, observed: action.sample };

    case "measured": {
      const sample: RateSample = {
        atMs: action.atMs,
        count: action.count,
        hz: action.hz,
        windowMs: action.windowMs,
      };
      const agrees =
        action.verdict === "confirmed" &&
        state.requested !== null &&
        state.requested.mode === action.mode &&
        action.hz !== null &&
        Number.isFinite(action.hz) &&
        action.hz > 0 &&
        state.link === "runtime" &&
        state.compat !== "stock-firmware" &&
        state.compat !== "unsupported";
      const confirmed = agrees
        ? { mode: action.mode, hz: action.hz as number, windowMs: action.windowMs }
        : null;
      // A caller can report `confirmed` for a measurement this state cannot honour:
      // the wrong mode, a link that is no longer runtime, stock firmware. Storing
      // `verdict: "confirmed"` next to `confirmed: null` is a green dot over nothing,
      // so the verdict degrades with the confirmation it depended on.
      const verdict = agrees ? "confirmed" : action.verdict === "confirmed" ? null : action.verdict;
      return { ...state, observed: sample, confirmed, verdict, busy: false };
    }

    case "fail":
      return {
        ...state,
        busy: false,
        lastError: { code: action.code, message: action.message },
        confirmed: null,
        verdict: null,
      };

    case "clearError":
      return state.lastError === null ? state : { ...state, lastError: null };

    default: {
      const unreachable: never = action;
      return unreachable;
    }
  }
}

/**
 * Structural invariants. Used by tests and by the app layer's debug assertions;
 * returns a list of violations so a failure is legible.
 */
export function checkInvariants(state: AppState): string[] {
  const problems: string[] = [];
  if (state.confirmed !== null) {
    if (state.requested === null) problems.push("confirmed set with no request");
    else if (state.requested.mode !== state.confirmed.mode) {
      problems.push(`confirmed mode ${state.confirmed.mode} does not match requested ${state.requested.mode}`);
    }
    if (!(state.confirmed.hz > 0) || !Number.isFinite(state.confirmed.hz)) {
      problems.push("confirmed carries a non-positive rate");
    }
    if (state.link !== "runtime") problems.push(`confirmed set while link is ${state.link}`);
    if (state.compat === "stock-firmware") problems.push("confirmed set on stock firmware");
  }
  // The verdict and the confirmation must move together. `verdict: "confirmed"` with no
  // measurement behind it would paint the UI green over nothing, and that is the one lie
  // this reducer exists to prevent.
  if (state.verdict === "confirmed" && state.confirmed === null) {
    problems.push("verdict is confirmed with no measurement behind it");
  }
  if (state.confirmed !== null && state.verdict !== "confirmed") {
    problems.push(`confirmed measurement carries verdict ${String(state.verdict)}`);
  }
  if (state.link === "absent" && state.device !== null) problems.push("absent link with a device attached");
  if (state.link !== "absent" && state.device === null) problems.push("non-absent link with no device");
  return problems;
}
