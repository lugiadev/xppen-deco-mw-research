/**
 * Arrival timestamps -> rate -> verdict.
 *
 * The firmware sends no acknowledgement for 0xB9, so the only evidence that a
 * mode changed is the cadence of arriving reports. This module is the whole of
 * that evidence path; nothing else in the app is allowed to invent a
 * confirmation.
 *
 * ## The 211 / 250 problem
 *
 * Mode 0 sits at ~211 Hz and mode 1 at 250 Hz — 17.0 % apart. The default
 * tolerance of ±15 % puts mode 0's acceptance band at [179.4, 242.7] and mode
 * 1's at [212.5, 287.5]; the bands overlap between 212.5 and 242.7 Hz. A
 * measurement inside that overlap is consistent with both modes, so ordering
 * decides which one it "confirms": `verdict()` checks the requested mode first
 * and reports `confirmed` for it. The consequence is real and is why the
 * overlap is called out here rather than smoothed over:
 *
 *   - a 211 Hz stream sits only 1.5 Hz below mode 1's lower bound, so with the
 *     default tolerance a single noisy window can confirm mode 1 on a device
 *     that never left mode 0. The UI must therefore treat mode 0/1 as "weak"
 *     confirmation and never as proof of extrapolation.
 *   - separating 0 from 1 reliably needs a tolerance below ~8.4 % (the point
 *     where the two bands stop overlapping), which in turn needs a longer
 *     window to keep the estimate stable. `TIGHT_TOLERANCE` below is that
 *     number, and callers may pass it for 0-vs-1 questions.
 *
 * Modes 2 and 3 (500 / 1000 Hz) are 2x apart and have no such problem.
 */

import { MODE_TABLE, expectedRateHz, isMode, modesWithin, type Mode } from "../protocol/modes";

export const DEFAULT_WINDOW_MS = 500;
export const DEFAULT_TOLERANCE = 0.15;
/** Below the 211/250 overlap: bands are disjoint at <= 8.4 %. */
export const TIGHT_TOLERANCE = 0.08;
export const DEFAULT_MIN_SAMPLES = 64;

export interface RateWindow {
  /** Inter-arrival rate in Hz over the measured span. */
  hz: number;
  /** Samples inside the window, endpoints included. */
  count: number;
  /** Actual span from oldest to newest sample inside the window, in ms. */
  windowMs: number;
}

export type Verdict = "confirmed" | "conflict" | "no-traffic" | "insufficient";

export interface MeterOptions {
  /** Default window for `rate()` and `verdict()`. */
  windowMs?: number;
  /** Default tolerance as a fraction (0.15 = ±15 %). */
  tolerance?: number;
  /** Fewer samples than this in the window -> `insufficient`. */
  minSamples?: number;
  /** Ring capacity; oldest timestamps are dropped past this. */
  capacity?: number;
}

export interface VerdictDetail {
  verdict: Verdict;
  requestedMode: number;
  requestedHz: number | null;
  measuredHz: number | null;
  windowMs: number;
  count: number;
  tolerance: number;
  /** Known modes the measurement is consistent with. Empty when nothing fits. */
  matches: Mode[];
}

function isFinitePositive(n: unknown): n is number {
  return typeof n === "number" && Number.isFinite(n) && n > 0;
}

/**
 * A bounded ring of arrival timestamps in milliseconds, monotonic.
 *
 * Duplicate and out-of-order timestamps are dropped rather than folded in: a
 * repeated timestamp is a buffering artefact, not a sample, and counting it
 * would inflate the rate.
 */
export class RateMeter {
  readonly windowMs: number;
  readonly tolerance: number;
  readonly minSamples: number;
  readonly capacity: number;

  #stamps: Float64Array;
  #head = 0;
  #size = 0;
  #dropped = 0;

  constructor(options: MeterOptions = {}) {
    this.windowMs = isFinitePositive(options.windowMs) ? options.windowMs : DEFAULT_WINDOW_MS;
    this.tolerance =
      typeof options.tolerance === "number" && options.tolerance > 0 && options.tolerance < 1
        ? options.tolerance
        : DEFAULT_TOLERANCE;
    this.minSamples = isFinitePositive(options.minSamples) ? options.minSamples : DEFAULT_MIN_SAMPLES;
    this.capacity = isFinitePositive(options.capacity) ? Math.floor(options.capacity) : 8192;
    this.#stamps = new Float64Array(this.capacity);
  }

  get sampleCount(): number {
    return this.#size;
  }

  /** Samples that fell out of the ring — evidence of a gap, not an error. */
  get droppedCount(): number {
    return this.#dropped;
  }

  get newest(): number | null {
    return this.#size === 0 ? null : this.#stamps[(this.#head + this.#size - 1) % this.capacity]!;
  }

  addSample(atMs: number): void {
    if (!Number.isFinite(atMs)) return;
    const last = this.newest;
    if (last !== null && atMs <= last) {
      // Non-increasing: the clock went backwards or the report was already
      // counted. Drop it; never let it pull the estimate.
      this.#dropped += 1;
      return;
    }
    if (this.#size === this.capacity) {
      this.#head = (this.#head + 1) % this.capacity;
      this.#size -= 1;
      this.#dropped += 1;
    }
    this.#stamps[(this.#head + this.#size) % this.capacity] = atMs;
    this.#size += 1;
  }

  /** Drops every sample. Used when evidence must post-date a write. */
  reset(): void {
    this.#head = 0;
    this.#size = 0;
    this.#dropped = 0;
  }

  /** Newest sample time, or the supplied fallback when the meter is empty. */
  now(fallback: number): number {
    return this.newest ?? fallback;
  }

  /**
   * Rate over the trailing `windowMs`. Returns `null` when there is nothing to
   * measure — one sample is not a rate.
   *
   * `windowMs` in the result is the actual span covered, which is what the
   * number was computed from. It is never larger than the requested window.
   *
   * Pass `nowMs` to make a dead wire detectable: if the newest sample is older
   * than the window there is no current traffic and the answer is `null`, not a
   * stale figure from whenever the pen last moved.
   */
  rate(windowMs: number = this.windowMs, nowMs?: number): RateWindow | null {
    if (!isFinitePositive(windowMs)) return null;
    if (this.#size < 2) return null;
    const newest = this.newest!;
    if (nowMs !== undefined && Number.isFinite(nowMs) && nowMs - newest > windowMs) return null;
    const cutoff = newest - windowMs;
    let count = 0;
    let oldest = newest;
    for (let i = 0; i < this.#size; i += 1) {
      const at = this.#stamps[(this.#head + this.#size - 1 - i) % this.capacity]!;
      if (at < cutoff) break;
      oldest = at;
      count += 1;
    }
    const span = newest - oldest;
    if (count < 2 || span <= 0) return null;
    return { hz: ((count - 1) * 1000) / span, count, windowMs: span };
  }

  /**
   * The honesty gate. `confirmed` is the only value that may ever populate
   * `AppState.confirmed`, and this method is the only thing that produces it.
   */
  verdict(requestedMode: number, toleranceHz: number = this.tolerance): Verdict {
    return this.detail(requestedMode, toleranceHz).verdict;
  }

  detail(requestedMode: number, toleranceHz: number = this.tolerance): VerdictDetail {
    if (!isMode(requestedMode)) {
      throw new RangeError(`mode ${String(requestedMode)} is not in the mode table`);
    }
    const tolerance =
      typeof toleranceHz === "number" && toleranceHz > 0 && toleranceHz < 1 ? toleranceHz : this.tolerance;
    const requestedHz = expectedRateHz(requestedMode);
    const measured = this.rate(this.windowMs);
    const base: VerdictDetail = {
      verdict: "no-traffic",
      requestedMode,
      requestedHz,
      measuredHz: null,
      windowMs: 0,
      count: 0,
      tolerance,
      matches: [],
    };
    if (this.#size === 0) return base;
    if (measured === null) return { ...base, verdict: "insufficient", count: this.#size };
    const matches = modesWithin(measured.hz, tolerance);
    const fits = matches.includes(requestedMode);
    if (measured.count < this.minSamples || measured.windowMs < this.windowMs * 0.5) {
      return {
        verdict: "insufficient",
        requestedMode,
        requestedHz,
        measuredHz: measured.hz,
        windowMs: measured.windowMs,
        count: measured.count,
        tolerance,
        matches,
      };
    }
    return {
      verdict: fits ? "confirmed" : "conflict",
      requestedMode,
      requestedHz,
      measuredHz: measured.hz,
      windowMs: measured.windowMs,
      count: measured.count,
      tolerance,
      matches,
    };
  }

  /** Display-only: the mode the wire looks like, ignoring what was asked. */
  nearestMode(hz: number, tolerance: number = this.tolerance): Mode | null {
    const matches = modesWithin(hz, tolerance);
    if (matches.length === 0) return null;
    return matches.reduce((best, mode) =>
      Math.abs(MODE_TABLE[mode].rateHz - hz) < Math.abs(MODE_TABLE[best].rateHz - hz) ? mode : best,
    );
  }
}
