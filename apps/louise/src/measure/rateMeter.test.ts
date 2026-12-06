import { describe, expect, test } from "bun:test";

import { DEFAULT_TOLERANCE, RateMeter, TIGHT_TOLERANCE } from "./index";

/** Feeds `durationMs` of arrivals at a steady rate, starting at `startMs`. */
function feed(meter: RateMeter, hz: number, durationMs: number, startMs = 0): number {
  const interval = 1000 / hz;
  const count = Math.floor(durationMs / interval) + 1;
  for (let i = 0; i < count; i += 1) meter.addSample(startMs + i * interval);
  return count;
}

describe("rate estimation", () => {
  for (const hz of [211, 250, 500, 1000]) {
    test(`estimates ${hz} Hz from synthetic timestamps`, () => {
      const meter = new RateMeter();
      feed(meter, hz, 600);
      const window = meter.rate(500);
      expect(window).not.toBeNull();
      expect(Math.abs(window!.hz - hz)).toBeLessThan(0.5);
      expect(window!.windowMs).toBeLessThanOrEqual(500);
      expect(window!.count).toBeGreaterThan(2);
    });
  }

  test("returns null for zero or one sample — a sample is not a rate", () => {
    const meter = new RateMeter();
    expect(meter.rate()).toBeNull();
    meter.addSample(10);
    expect(meter.rate()).toBeNull();
  });

  test("measures only the trailing window", () => {
    const meter = new RateMeter();
    feed(meter, 1000, 1000);
    const short = meter.rate(100);
    expect(short).not.toBeNull();
    expect(short!.windowMs).toBeLessThanOrEqual(100);
    expect(short!.count).toBeLessThanOrEqual(102);
    expect(Math.abs(short!.hz - 1000)).toBeLessThan(1);
  });

  test("a dead wire is null once the clock is supplied", () => {
    const meter = new RateMeter();
    feed(meter, 1000, 100);
    expect(meter.rate(100)).not.toBeNull();
    // Newest sample is at ~99 ms; a second later there is no current traffic.
    expect(meter.rate(100, 1000)).toBeNull();
  });

  test("duplicate timestamps are dropped, not counted twice", () => {
    const meter = new RateMeter();
    meter.addSample(0);
    meter.addSample(0);
    meter.addSample(1);
    expect(meter.sampleCount).toBe(2);
    expect(meter.droppedCount).toBe(1);
    expect(meter.rate(100)!.hz).toBe(1000);
  });

  test("out-of-order timestamps are dropped", () => {
    const meter = new RateMeter();
    meter.addSample(10);
    meter.addSample(5);
    expect(meter.sampleCount).toBe(1);
    expect(meter.droppedCount).toBe(1);
  });

  test("the ring bounds memory and reports the drops", () => {
    const meter = new RateMeter({ capacity: 16 });
    for (let i = 0; i < 100; i += 1) meter.addSample(i);
    expect(meter.sampleCount).toBe(16);
    expect(meter.droppedCount).toBe(84);
    expect(meter.newest).toBe(99);
  });

  test("reset clears every sample", () => {
    const meter = new RateMeter();
    feed(meter, 1000, 200);
    meter.reset();
    expect(meter.sampleCount).toBe(0);
    expect(meter.rate()).toBeNull();
    expect(meter.verdict(3)).toBe("no-traffic");
  });
});

describe("verdict — the honesty gate", () => {
  test("no traffic at all is no-traffic, never confirmed", () => {
    const meter = new RateMeter();
    expect(meter.verdict(3)).toBe("no-traffic");
    expect(meter.detail(3).measuredHz).toBeNull();
  });

  test("two samples are insufficient, not a rate", () => {
    const meter = new RateMeter();
    meter.addSample(0);
    meter.addSample(1);
    expect(meter.verdict(3)).toBe("insufficient");
  });

  test("plenty of samples over too short a span is insufficient", () => {
    const meter = new RateMeter();
    feed(meter, 1000, 100);
    const detail = meter.detail(3);
    expect(detail.verdict).toBe("insufficient");
    expect(detail.count).toBeGreaterThan(64);
    expect(detail.windowMs).toBeLessThan(250);
  });

  test("too few samples over a full span is insufficient", () => {
    const meter = new RateMeter({ minSamples: 200 });
    feed(meter, 211, 500);
    expect(meter.verdict(0)).toBe("insufficient");
  });

  for (const [mode, hz] of [
    [0, 211],
    [1, 250],
    [2, 500],
    [3, 1000],
    [5, 250],
    [6, 500],
    [7, 1000],
  ] as const) {
    test(`mode ${mode} is confirmed by a ${hz} Hz wire`, () => {
      const meter = new RateMeter();
      feed(meter, hz, 700);
      const detail = meter.detail(mode);
      expect(detail.verdict).toBe("confirmed");
      expect(Math.abs(detail.measuredHz! - hz)).toBeLessThan(1);
    });
  }

  test("a device running a different known mode is a conflict", () => {
    const meter = new RateMeter();
    feed(meter, 500, 700);
    const detail = meter.detail(3);
    expect(detail.verdict).toBe("conflict");
    expect(detail.matches).toEqual([2, 6]);
  });

  test("conflict is its own outcome, not a rounded success", () => {
    const meter = new RateMeter();
    feed(meter, 211, 700);
    expect(meter.verdict(3)).toBe("conflict");
    expect(meter.verdict(3)).not.toBe("confirmed");
  });

  test("a rate matching no known mode is also a conflict", () => {
    const meter = new RateMeter();
    feed(meter, 133, 700);
    const detail = meter.detail(3);
    expect(detail.verdict).toBe("conflict");
    expect(detail.matches).toEqual([]);
  });

  test("211 and 250 cannot be separated at the default tolerance", () => {
    const quiet = new RateMeter();
    feed(quiet, 235, 700);
    // 235 Hz sits inside the bands of mode 0 (211), mode 1 (250) and mode 5 (250 with
    // extrapolation off). 1 and 5 are indistinguishable on the wire — they differ only
    // in reported values, not timing — so the match set is three wide, not two.
    expect(quiet.detail(0).verdict).toBe("confirmed");
    expect(quiet.detail(1).verdict).toBe("confirmed");
    expect(quiet.detail(0).matches).toEqual([0, 1, 5]);

    // At TIGHT_TOLERANCE the 211 band is excluded but 1 and 5 still both claim it, so
    // the meter cannot name a cadence. That ambiguity is the honest answer, and it is
    // exactly why mode 1 and mode 5 can never be told apart from timing alone.
    const tight = new RateMeter({ tolerance: TIGHT_TOLERANCE });
    feed(tight, 235, 700);
    expect(tight.detail(1).matches).toEqual([1, 5]);
    expect(tight.detail(0).verdict).toBe("conflict");
    // 0.05 is narrow enough to exclude both, which is the only setting that separates
    // 235 Hz from every mode — and it is too tight to survive real jitter.
    const narrow = new RateMeter({ tolerance: 0.05 });
    feed(narrow, 235, 700);
    expect(narrow.detail(1).matches).toEqual([]);
  });

  test("a real 211 Hz wire is not claimed by mode 1 at the default tolerance", () => {
    const meter = new RateMeter();
    feed(meter, 211, 700);
    expect(meter.detail(1).verdict).toBe("conflict");
    expect(meter.detail(0).verdict).toBe("confirmed");
  });

  test("tolerance defaults are used when the argument is nonsense", () => {
    const meter = new RateMeter();
    feed(meter, 1000, 700);
    expect(meter.detail(3, 0).tolerance).toBe(DEFAULT_TOLERANCE);
    expect(meter.detail(3, 5).tolerance).toBe(DEFAULT_TOLERANCE);
    expect(meter.detail(3, 0.05).tolerance).toBe(0.05);
  });

  test("an unknown requested mode throws rather than guessing", () => {
    const meter = new RateMeter();
    expect(() => meter.verdict(4)).toThrow(RangeError);
    expect(() => meter.detail(8)).toThrow(RangeError);
  });

  test("nearestMode names the wire, not the request", () => {
    const meter = new RateMeter();
    feed(meter, 1000, 700);
    expect(meter.nearestMode(1000)).toBe(3);
    expect(meter.nearestMode(211)).toBe(0);
    expect(meter.nearestMode(133)).toBeNull();
  });
});
