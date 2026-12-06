/**
 * Session: the only place where device events, the reducer and the renderer
 * meet. Everything upstream of this file is pure or transport-only.
 *
 * ## Where a confirmation can come from
 *
 * `#setMode` writes, then waits a full measurement window with the meter reset,
 * then asks `RateMeter.detail()`. The verdict goes into `measured`, and that is
 * the only action carrying a verdict. A write that returns is `sent`, which the
 * reducer ignores on purpose.
 *
 * ## What a confirmation proves
 *
 * It proves the cadence on the wire. It does *not* prove that 0xB9 caused the
 * cadence — a device could already have been streaming at that rate. The
 * compat inference below therefore only claims `compatible` when the measured
 * rate is the one that was asked for, and only claims `stock-firmware` on the
 * narrower, stronger signal: asked for a non-stock cadence, wire stayed at the
 * stock ~211 Hz.
 */

import { decodePenReport, isPenType } from "../protocol/report";
import { buildModeReport, fitOutputReport } from "../protocol/frame";
import { isMode } from "../protocol/modes";
import type { RateMeter, VerdictDetail } from "../measure/rateMeter";
import { DEFAULT_WINDOW_MS, RateMeter as Meter } from "../measure/rateMeter";
import { canSetMode, reduce, type Action } from "../state/reducer";
import { initialState } from "../state/types";
import { loadPrefs, savePrefs } from "../state/prefs";
import type { AppState, Compat, DeviceInfo, Preferences, RateSample } from "../state/types";
import { linkForProductId } from "../ids";
import { createTransport, selectInterface, type MockOptions, type TransportChoice } from "../device/factory";
import { TransportError, type HidHandle, type HidTransport, type RawDevice } from "../device/types";
import { createLogger, type Logger } from "./log";

export interface SessionClock {
  now(): number;
  sleep(ms: number): Promise<void>;
}

export const realClock: SessionClock = {
  now: () => performance.now(),
  sleep: (ms) => Bun.sleep(ms),
};

export const DISCOVERY_POLL_MS = 500;
export const READ_TIMEOUT_MS = 50;
export const OBSERVE_INTERVAL_MS = 200;

export type Intent =
  | { type: "set-mode"; mode: number }
  | { type: "check-compat" }
  | { type: "refresh" }
  | { type: "dismiss-error" }
  | { type: "set-advanced"; enabled: boolean }
  | { type: "set-bounds"; bounds: Preferences["windowBounds"] };

export interface SessionOptions {
  transport?: HidTransport;
  choice?: TransportChoice;
  clock?: SessionClock;
  log?: Logger;
  meter?: RateMeter;
  /** Directory holding `tablet-control.json`. Defaults to `%APPDATA%/Louise`. */
  prefsDir?: string;
  /** How long to observe after a write before judging. */
  measureWindowMs?: number;
  mock?: MockOptions;
}

type StateListener = (state: AppState) => void;

export class Session {
  readonly clock: SessionClock;
  readonly log: Logger;
  readonly meter: RateMeter;
  readonly transport: HidTransport;
  readonly transportKind: "windows" | "mock";
  readonly transportReason: string;
  readonly measureWindowMs: number;

  #state: AppState;
  #handle: HidHandle | null = null;
  #listeners = new Set<StateListener>();
  #prefsDir: string | undefined;
  #stopped = false;
  #readErrorCount = 0;
  #lastObservedAt = -Infinity;

  constructor(options: SessionOptions = {}) {
    const choice = options.transport ? null : (options.choice ?? createTransport({ mock: options.mock }));
    this.transport = options.transport ?? choice!.transport;
    this.transportKind = choice?.kind ?? "mock";
    this.transportReason = choice?.reason ?? "injected transport";
    this.clock = options.clock ?? realClock;
    this.log = options.log ?? createLogger();
    this.meter = options.meter ?? new Meter();
    this.measureWindowMs = options.measureWindowMs ?? DEFAULT_WINDOW_MS;
    this.#prefsDir = options.prefsDir;
    this.#state = initialState(loadPrefs(options.prefsDir));
    if (this.#state.requested) {
      this.log("info", `restored request: mode ${this.#state.requested.mode} (not re-sent automatically)`);
    }
  }

  get state(): AppState {
    return this.#state;
  }

  subscribe(listener: StateListener): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** Starts the reader pump and the discovery loop. Idempotent. */
  start(): void {
    this.#stopped = false;
    void this.#pump();
    void this.#discoverLoop();
  }

  async stop(): Promise<void> {
    this.#stopped = true;
    const wasConnected = this.#state.link !== "absent";
    await this.#detachHandle();
    // No handle is held after this, so the state must not claim a device.
    if (wasConnected) this.dispatch({ type: "detached" });
  }

  dispatch(action: Action): void {
    const next = reduce(this.#state, action);
    if (next === this.#state) return;
    this.#state = next;
    if (action.type === "prefs") this.#persist(next.prefs);
    for (const listener of this.#listeners) listener(next);
  }

  async handleIntent(intent: Intent): Promise<void> {
    switch (intent.type) {
      case "set-mode":
        await this.setMode(intent.mode);
        return;
      case "check-compat":
        await this.checkCompat();
        return;
      case "refresh":
        await this.poll();
        return;
      case "dismiss-error":
        this.dispatch({ type: "clearError" });
        return;
      case "set-advanced":
        this.dispatch({ type: "prefs", patch: { showAdvanced: intent.enabled } });
        return;
      case "set-bounds":
        this.dispatch({ type: "prefs", patch: { windowBounds: intent.bounds } });
        return;
      default: {
        const unreachable: never = intent;
        void unreachable;
      }
    }
  }

  /** Enumerate once and reconcile the link. Safe to call at any time. */
  async poll(): Promise<void> {
    if (this.#stopped) return;
    let devices: RawDevice[];
    try {
      devices = await this.transport.list();
    } catch (error) {
      this.dispatch({ type: "fail", code: "enumerate-failed", message: messageOf(error) });
      return;
    }
    const match = selectInterface(devices);
    if (match === null) {
      if (this.#state.link !== "absent") {
        this.log("info", "device absent");
        await this.#detachHandle();
        this.dispatch({ type: "detached" });
      }
      return;
    }
    const link = linkForProductId(match.productId);
    if (this.#handle !== null && this.#state.device?.path === match.path) return;
    await this.#detachHandle();
    try {
      this.#handle = await this.transport.open(match.path);
    } catch (error) {
      this.dispatch({ type: "fail", code: "open-failed", message: messageOf(error) });
      return;
    }
    this.meter.reset();
    this.log("info", `attached ${match.product || match.path} as ${link}`);
    this.dispatch({ type: "attached", device: toDeviceInfo(match), link, firmware: firmwareFrom(match) });
    if (link === "bootloader") {
      this.dispatch({ type: "fail", code: "bootloader", message: "device is in bootloader mode; no mode change is offered" });
    }
  }

  async setMode(mode: number): Promise<void> {
    if (!isMode(mode)) {
      this.dispatch({ type: "fail", code: "invalid-mode", message: `mode ${mode} is not a valid selector` });
      return;
    }
    if (this.#handle === null) {
      this.dispatch({ type: "fail", code: "no-device", message: "no device is open" });
      return;
    }
    if (!canSetMode(this.#state)) {
      this.dispatch({ type: "attempt", mode });
      return;
    }
    const handle = this.#handle;
    this.dispatch({ type: "attempt", mode });
    if (!this.#state.busy) return;

    // Evidence must post-date the write: clear the meter before it goes out.
    this.meter.reset();
    try {
      const frame = fitOutputReport(buildModeReport(mode), handle.outputReportByteLength);
      await handle.write(frame);
      this.dispatch({ type: "sent" });
      this.dispatch({ type: "prefs", patch: { lastMode: mode } });
    } catch (error) {
      this.dispatch({ type: "fail", code: codeOf(error, "write-failed"), message: messageOf(error) });
      return;
    }

    await this.clock.sleep(this.measureWindowMs);
    const detail = this.meter.detail(mode);
    this.dispatch({
      type: "measured",
      mode,
      verdict: detail.verdict,
      hz: detail.measuredHz,
      windowMs: detail.windowMs,
      count: detail.count,
      atMs: this.clock.now(),
    });
    this.log(
      detail.verdict === "confirmed" ? "info" : "warn",
      `mode ${mode}: ${detail.verdict}${detail.measuredHz === null ? "" : ` at ${detail.measuredHz.toFixed(1)} Hz`}`,
    );
    const compat = this.#deriveCompat(detail);
    if (compat !== null) this.dispatch({ type: "compat", compat });
  }

  /**
   * Asks for the fastest cadence and reads the wire. This is the only honest
   * compat check available: there is no read-back command.
   */
  async checkCompat(): Promise<void> {
    if (this.#state.link !== "runtime") {
      this.dispatch({ type: "fail", code: "no-device", message: "no runtime device to check" });
      return;
    }
    this.dispatch({ type: "checking" });
    await this.setMode(3);
  }

  async #discoverLoop(): Promise<void> {
    while (!this.#stopped) {
      await this.poll();
      await this.clock.sleep(DISCOVERY_POLL_MS);
    }
  }

  async #pump(): Promise<void> {
    while (!this.#stopped) {
      const handle = this.#handle;
      if (handle === null) {
        await this.clock.sleep(READ_TIMEOUT_MS);
        continue;
      }
      let bytes: Uint8Array | null;
      try {
        bytes = await handle.read(READ_TIMEOUT_MS);
        this.#readErrorCount = 0;
      } catch (error) {
        this.#readErrorCount += 1;
        if (this.#readErrorCount === 1) {
          this.log("warn", `read failed: ${messageOf(error)}`);
        }
        if (codeOf(error, "read-failed") === "device-disconnected" || this.#readErrorCount > 8) {
          await this.#detachHandle();
          this.dispatch({ type: "detached" });
        } else {
          await this.clock.sleep(READ_TIMEOUT_MS);
        }
        continue;
      }
      if (bytes === null) continue;
      const report = decodePenReport(bytes);
      if (report === null || !isPenType(report.type)) continue;
      const now = this.clock.now();
      this.meter.addSample(now);
      if (now - this.#lastObservedAt >= OBSERVE_INTERVAL_MS) {
        this.#lastObservedAt = now;
        const window = this.meter.rate(this.meter.windowMs, now);
        const sample: RateSample = {
          atMs: now,
          count: window?.count ?? 0,
          hz: window?.hz ?? null,
          windowMs: window?.windowMs ?? 0,
        };
        this.dispatch({ type: "observed", sample });
      }
    }
  }

  #deriveCompat(detail: VerdictDetail): Compat | null {
    if (detail.verdict === "confirmed") return "compatible";
    if (detail.verdict !== "conflict" || detail.measuredHz === null) return null;
    const nearest = this.meter.nearestMode(detail.measuredHz);
    // Asked for a non-stock cadence, wire stayed at the stock one: the command
    // is being ignored. That is the one conflict that identifies stock code.
    if (nearest === 0 && detail.requestedMode !== 0) return "stock-firmware";
    return null;
  }

  async #detachHandle(): Promise<void> {
    const handle = this.#handle;
    this.#handle = null;
    if (handle === null) return;
    try {
      await handle.close();
    } catch {
      // Closing an already-gone handle is not interesting.
    }
  }

  #persist(prefs: Preferences): void {
    try {
      savePrefs(prefs, this.#prefsDir);
    } catch (error) {
      this.log("warn", `could not save preferences: ${messageOf(error)}`);
    }
  }
}

export function toDeviceInfo(device: RawDevice): DeviceInfo {
  return {
    path: device.path,
    vendorId: device.vendorId,
    productId: device.productId,
    product: device.product || "unknown device",
    manufacturer: device.manufacturer || "unknown",
  };
}

/**
 * The firmware string lives in the USB serial as `_YYYYMMDD(xxxxxx)`. It is not
 * readable as a HID product string and is not required, so this only extracts a
 * version when the product string happens to carry one.
 */
export function firmwareFrom(device: RawDevice): string | null {
  const match = /(?:v|_)(\d+(?:\.\d+){1,3})/.exec(device.product);
  return match?.[1] ?? null;
}

function messageOf(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

function codeOf(error: unknown, fallback: string): string {
  if (error instanceof TransportError) return error.code;
  if (error instanceof Error && "code" in error && typeof (error as { code: unknown }).code === "string") {
    return (error as { code: string }).code;
  }
  return fallback;
}
