import { describe, expect, test } from "bun:test";

import {
  MODE_PAYLOAD_MASK,
  MODES,
  MODE_TABLE,
  OUT_PAYLOAD_BYTES,
  OUT_REPORT_BYTES,
  VENDOR_COMMAND,
  VENDOR_REPORT_ID,
  assertModeReport,
  buildModeReport,
  fitOutputReport,
  modesWithin,
  expectedRateHz,
} from "./index";

describe("buildModeReport", () => {
  test("produces a 33-byte report: report ID 2, command 0xB9, then the mode", () => {
    for (const mode of MODES) {
      const report = buildModeReport(mode);
      expect(report.length).toBe(OUT_REPORT_BYTES);
      expect(report[0]).toBe(VENDOR_REPORT_ID);
      expect(report[1]).toBe(VENDOR_COMMAND);
      expect(report[2]).toBe(mode & MODE_PAYLOAD_MASK);
      expect(OUT_PAYLOAD_BYTES).toBe(report.length - 1);
    }
    // The measured wire length. A 65-byte report passes every mock test and fails WriteFile,
    // because the collection declares out=33.
    expect(OUT_REPORT_BYTES).toBe(33);
    expect(buildModeReport(3)[0]).toBe(2);
  });

  test("trailing bytes are zero for every mode", () => {
    for (const mode of MODES) {
      const report = buildModeReport(mode);
      expect(report.slice(3).every((byte) => byte === 0)).toBe(true);
    }
  });

  test("payload byte stays inside 0..7 for every valid selector", () => {
    for (const mode of MODES) {
      expect(buildModeReport(mode)[2]).toBeGreaterThanOrEqual(0);
      expect(buildModeReport(mode)[2]).toBeLessThanOrEqual(7);
    }
  });

  test("rejects 4 — the selector the RC cave cannot reach", () => {
    expect(() => buildModeReport(4)).toThrow(RangeError);
  });

  test("rejects 8, 256 and -1 — no silent masking of out-of-table input", () => {
    // 8 & 7 === 0 and 256 & 7 === 0. Masking first would silently send mode 0,
    // which is exactly the kind of quiet reinterpretation this app must not do.
    for (const bad of [8, 256, -1]) {
      expect(() => buildModeReport(bad)).toThrow(RangeError);
    }
  });

  test("rejects non-integers and non-numbers", () => {
    for (const bad of [3.5, Number.NaN, Number.POSITIVE_INFINITY, "3", null, undefined]) {
      expect(() => buildModeReport(bad as number)).toThrow(RangeError);
    }
  });

  test("4 and 8 are not in the mode table, so nothing downstream expects them", () => {
    expect(MODES).toEqual([0, 1, 2, 3, 5, 6, 7]);
    expect(Object.keys(MODE_TABLE).map(Number).sort()).toEqual([0, 1, 2, 3, 5, 6, 7]);
  });
});

describe("assertModeReport", () => {
  test("accepts what buildModeReport produced", () => {
    for (const mode of MODES) expect(() => assertModeReport(buildModeReport(mode))).not.toThrow();
  });

  test("rejects a frame with a different command", () => {
    const report = buildModeReport(3);
    report[1] = 0xb0;
    expect(() => assertModeReport(report)).toThrow(/0xB9/);
  });

  test("rejects a frame with a non-mode payload", () => {
    const report = buildModeReport(1);
    report[2] = 4;
    expect(() => assertModeReport(report)).toThrow(/payload byte 2/);
  });
});

describe("fitOutputReport", () => {
  test("trims to the device's declared length (33 for this hardware)", () => {
    const fitted = fitOutputReport(buildModeReport(3), 33);
    expect(fitted.length).toBe(33);
    expect([...fitted.slice(0, 3)]).toEqual([2, 0xb9, 3]);
  });

  test("is a no-op at the contract length", () => {
    const report = buildModeReport(2);
    expect(fitOutputReport(report, report.length)).toBe(report);
  });

  test("pads when a device claims more than the contract frame", () => {
    const fitted = fitOutputReport(buildModeReport(2), 80);
    expect(fitted.length).toBe(80);
    expect(fitted[2]).toBe(2);
  });

  test("refuses a length that cannot hold report ID + command + payload", () => {
    expect(() => fitOutputReport(buildModeReport(2), 2)).toThrow(RangeError);
  });
});

describe("mode table", () => {
  test("carries the contract's expected rates", () => {
    expect(expectedRateHz(0)).toBe(211);
    expect(expectedRateHz(1)).toBe(250);
    expect(expectedRateHz(2)).toBe(500);
    expect(expectedRateHz(3)).toBe(1000);
    expect(expectedRateHz(5)).toBe(250);
    expect(expectedRateHz(6)).toBe(500);
    expect(expectedRateHz(7)).toBe(1000);
  });

  test("extrapolation is a table fact, not a bit test", () => {
    // Mode 0 has bit 2 clear but does not extrapolate; 1..3 have it clear and do.
    expect(MODE_TABLE[0].extrapolation).toBe(false);
    expect(MODE_TABLE[1].extrapolation).toBe(true);
    expect(MODE_TABLE[3].extrapolation).toBe(true);
    expect(MODE_TABLE[5].extrapolation).toBe(false);
    expect(MODE_TABLE[7].extrapolation).toBe(false);
  });

  test("throws for a rate lookup outside the table", () => {
    expect(() => expectedRateHz(4)).toThrow(RangeError);
  });

  test("211 and 250 overlap at ±15 % and separate at ±8 %", () => {
    expect(modesWithin(235, 0.15)).toEqual([0, 1, 5]);
    expect(modesWithin(235, 0.08)).toEqual([1, 5]);
    expect(modesWithin(211, 0.15)).toEqual([0]);
    expect(modesWithin(250, 0.15)).toEqual([1, 5]);
  });
});
