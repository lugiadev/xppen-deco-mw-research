/**
 * A faithful stand-in for the tablet.
 *
 * It models the four things the app can meet — nothing plugged in, the
 * bootloader, stock firmware that ignores 0xB9, and the patched RC that obeys
 * it — plus the three failure shapes that matter for honesty: a device that
 * disappears mid-operation, a device that accepts the write and changes
 * nothing, and a device that streams at the wrong rate for the mode it was
 * asked for.
 *
 * Time is virtual (`VirtualClock`), so a 1000 Hz stream costs microseconds of
 * real time and every timestamp is exactly reproducible. Tests drive it with
 * `await clock.advance(ms)`.
 */

import { syntheticPenReport } from "../protocol/report";
import { expectedRateHz, isMode } from "../protocol/modes";
import {
  TransportError,
  type HidHandle,
  type HidTransport,
  type RawDevice,
} from "./types";

export type MockScenario = "absent" | "bootloader" | "stock-firmware" | "compatible";

export const MOCK_RUNTIME_PATH = "\\\\?\\hid#vid_28bd&pid_0936&mi_02#mock";
export const MOCK_BOOTLOADER_PATH = "\\\\?\\hid#vid_28bd&pid_fff1&mi_02#mock";
export const MOCK_PRODUCT = "XP-Pen Deco MW";
export const MOCK_MANUFACTURER = "XP-PEN";
/** Declared output report length, report ID included (see windowsHid.ts). */
export const MOCK_OUTPUT_REPORT_BYTE_LENGTH = 33;

interface Timer {
  at: number;
  seq: number;
  resolve: () => void;
}

async function drain(): Promise<void> {
  for (let i = 0; i < 12; i += 1) await null;
}

/** Virtual time. `advanceTo` fires timers in order and lets their handlers run. */
/**
 * Every clock that currently holds a parked sleeper.
 *
 * A test that ends with a reader still parked leaves the bun process waiting on a
 * timer no one will advance. Tracking them here lets a test file release the lot in
 * `afterEach` and exit deterministically, instead of reporting passes and then hanging.
 */
const LIVE_CLOCKS = new Set<VirtualClock>();

/** Resolve every parked sleeper on every live clock. Safe to call between tests. */
export function releaseAllClocks(): void {
  for (const clock of [...LIVE_CLOCKS]) clock.release();
  LIVE_CLOCKS.clear();
}

export class VirtualClock {
  #t: number;
  #seq = 0;
  #timers: Timer[] = [];

  constructor(startMs = 0) {
    this.#t = startMs;
  }

  now(): number {
    return this.#t;
  }

  sleep(ms: number): Promise<void> {
    if (!(ms > 0)) return Promise.resolve();
    return new Promise<void>((resolve) => {
      LIVE_CLOCKS.add(this);
      this.#timers.push({ at: this.#t + ms, seq: this.#seq, resolve });
      this.#seq += 1;
    });
  }

  advance(ms: number): Promise<void> {
    return this.advanceTo(this.#t + Math.max(0, ms));
  }

  async advanceTo(target: number): Promise<void> {
    // Drain first so work queued by the caller before any timer exists still
    // runs (e.g. an async write that has not registered its sleep yet).
    await drain();
    for (;;) {
      const next = this.#earliest(target);
      if (next === null) break;
      if (next.at > this.#t) this.#t = next.at;
      this.#timers.splice(this.#timers.indexOf(next), 1);
      next.resolve();
      await drain();
    }
    if (target > this.#t) this.#t = target;
    await drain();
  }

  /** Pending sleepers; a leak shows up as a stuck test rather than a hang. */
  get pending(): number {
    return this.#timers.length;
  }

  /**
   * Resolve every pending sleeper now.
   *
   * A reader parked on a `sleep()` is waiting for a clock that only moves when a test
   * advances it. If the handle closes first, that promise can never settle and the
   * process outlives the test. Closing a real endpoint unblocks its reader; this does
   * the same for the virtual one.
   */
  release(): void {
    const timers = this.#timers;
    this.#timers = [];
    LIVE_CLOCKS.delete(this);
    for (const timer of timers) timer.resolve();
  }

  #earliest(target: number): Timer | null {
    let best: Timer | null = null;
    for (const timer of this.#timers) {
      if (timer.at > target) continue;
      if (best === null || timer.at < best.at || (timer.at === best.at && timer.seq < best.seq)) best = timer;
    }
    return best;
  }
}

export interface MockOptions {
  scenario?: MockScenario;
  clock?: VirtualClock;
  /** Mode the device streams before any command. Stock default is 0. */
  initialMode?: number;
  /** Always stream at this mode, whatever is asked — the conflict path. */
  stuckMode?: number | null;
  /** Accept 0xB9 and change nothing — the silent-ignore path. */
  ignoreVendorCommand?: boolean;
  /** Runtime device whose wire is dead: no reports at all. */
  silent?: boolean;
  product?: string;
}

class MockHidHandle implements HidHandle {
  readonly path: string;
  readonly outputReportByteLength = MOCK_OUTPUT_REPORT_BYTE_LENGTH;

  #transport: MockTransport;
  #due: number;
  #interval: number;
  #closed = false;

  constructor(transport: MockTransport, path: string) {
    this.#transport = transport;
    this.path = path;
    this.#interval = transport.intervalMs();
    this.#due = transport.clock.now() + this.#interval;
  }

  async write(report: Uint8Array): Promise<void> {
    if (this.#closed) throw new TransportError("closed", "mock handle is closed");
    this.#transport.recordWrite(report);
  }

  async read(timeoutMs: number): Promise<Uint8Array | null> {
    if (this.#closed) throw new TransportError("closed", "mock handle is closed");
    const clock = this.#transport.clock;
    const deadline = clock.now() + Math.max(0, timeoutMs);

    for (;;) {
      // A closed handle must stop reading even if it was parked on the clock when it
      // closed. Without this, waking the sleeper just re-parks it on a new timer that
      // nothing will ever advance, and the process outlives the test.
      if (this.#closed) {
        throw new TransportError("closed", "mock handle is closed");
      }
      if (this.#transport.scenario === "absent") {
        throw new TransportError("device-disconnected", "mock device was disconnected");
      }
      if (!this.#transport.isStreaming()) {
        const left = deadline - clock.now();
        if (left > 0) await clock.sleep(left);
        if (this.#transport.scenario === "absent") {
          throw new TransportError("device-disconnected", "mock device was disconnected");
        }
        return null;
      }
      const now = clock.now();
      const interval = this.#transport.intervalMs();
      if (interval !== this.#interval) {
        // The device switched cadence: the next report follows the new one.
        this.#interval = interval;
        this.#due = now + interval;
      }
      if (now >= this.#due) {
        // Nobody was reading for a while: a real endpoint drops the backlog
        // rather than replaying it, so re-sync instead of emitting a burst.
        let due = this.#due;
        if (now - due > interval * 4) due = now;
        this.#due = due + interval;
        return syntheticPenReport(0x60);
      }
      const wait = Math.min(this.#due - now, deadline - now);
      if (wait <= 0) return null;
      await clock.sleep(wait);
    }
  }

  async close(): Promise<void> {
    this.#closed = true;
    // Unblock a reader that is parked on the virtual clock.
    this.#transport.clock.release();
  }
}

export class MockTransport implements HidTransport {
  readonly clock: VirtualClock;
  readonly writes: Uint8Array[] = [];

  #scenario: MockScenario;
  #mode: number;
  #stuckMode: number | null;
  #ignores: boolean;
  #silent: boolean;
  #product: string;
  #handle: MockHidHandle | null = null;
  #opened = 0;

  constructor(options: MockOptions = {}) {
    this.clock = options.clock ?? new VirtualClock();
    this.#scenario = options.scenario ?? "compatible";
    this.#mode = isMode(options.initialMode) ? options.initialMode : 0;
    this.#stuckMode = options.stuckMode !== undefined && isMode(options.stuckMode) ? options.stuckMode : null;
    this.#ignores = options.ignoreVendorCommand ?? false;
    this.#silent = options.silent ?? false;
    this.#product = options.product ?? MOCK_PRODUCT;
  }

  get scenario(): MockScenario {
    return this.#scenario;
  }

  /** The mode the device is actually streaming at right now. */
  get reportedMode(): number {
    if (this.#stuckMode !== null) return this.#stuckMode;
    // Stock firmware never applies a write, so `#mode` simply never moves.
    return this.#mode;
  }

  get openCount(): number {
    return this.#opened;
  }

  isStreaming(): boolean {
    if (this.#silent) return false;
    return this.#scenario === "compatible" || this.#scenario === "stock-firmware";
  }

  /** Test control: the wire goes quiet without the device disappearing. */
  setSilent(silent: boolean): void {
    this.#silent = silent;
  }

  intervalMs(): number {
    return 1000 / expectedRateHz(this.reportedMode);
  }

  async list(): Promise<RawDevice[]> {
    if (this.#scenario === "absent") return [];
    const bootloader = this.#scenario === "bootloader";
    return [
      {
        path: bootloader ? MOCK_BOOTLOADER_PATH : MOCK_RUNTIME_PATH,
        vendorId: 0x28bd,
        productId: bootloader ? 0xfff1 : 0x0936,
        product: bootloader ? "Deco MW bootloader" : this.#product,
        manufacturer: MOCK_MANUFACTURER,
        usagePage: bootloader ? 0x0001 : 0xff0a,
        usage: bootloader ? 0x0002 : 0x0002,
        outputReportByteLength: bootloader ? null : MOCK_OUTPUT_REPORT_BYTE_LENGTH,
        inputReportByteLength: bootloader ? null : 12,
      },
    ];
  }

  async open(path: string): Promise<HidHandle> {
    const devices = await this.list();
    if (devices.length === 0) {
      throw new TransportError("device-not-found", `no device at ${path}`);
    }
    if (!devices.some((device) => device.path === path)) {
      throw new TransportError("device-not-found", `${path} is not present`);
    }
    this.#opened += 1;
    this.#handle = new MockHidHandle(this, path);
    return this.#handle;
  }

  /** Test control: unplug, or plug a different device in. */
  setScenario(scenario: MockScenario): void {
    this.#scenario = scenario;
  }

  /** Test control: the cable is pulled while an operation is in flight. */
  disconnect(): void {
    this.#scenario = "absent";
  }

  /** Test control: force the stream to a mode without a command. */
  setReportedMode(mode: number): void {
    if (!isMode(mode)) throw new RangeError(`mode ${mode} is not in the mode table`);
    this.#mode = mode;
    this.#stuckMode = null;
  }

  recordWrite(report: Uint8Array): void {
    if (this.#scenario === "absent") {
      throw new TransportError("device-disconnected", "write to a device that is gone");
    }
    this.writes.push(report.slice());
    if (this.#scenario !== "compatible") return;
    if (this.#ignores) return;
    if (report.length < 3) return;
    if (report[1] !== 0xb9) return;
    const mode = report[2] & 0x07;
    if (isMode(mode)) this.#mode = mode;
  }
}
