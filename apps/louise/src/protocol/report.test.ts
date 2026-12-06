import { describe, expect, test } from "bun:test";

import {
  PEN_REPORT_BYTES,
  PEN_REPORT_ID,
  decodePenReport,
  isPenReport,
  isPenType,
  syntheticPenReport,
} from "./index";

describe("decodePenReport", () => {
  test("accepts a 12-byte report with report ID 2", () => {
    const report = syntheticPenReport(0x60);
    expect(report.length).toBe(PEN_REPORT_BYTES);
    const header = decodePenReport(report);
    expect(header).not.toBeNull();
    expect(header!.reportId).toBe(PEN_REPORT_ID);
    expect(header!.type).toBe(0x60);
  });

  test("reads the type byte from index 1, not 0", () => {
    const report = syntheticPenReport(0xa9);
    expect(decodePenReport(report)!.type).toBe(0xa9);
  });

  test("rejects a report whose ID is not 2", () => {
    const report = syntheticPenReport();
    report[0] = 7;
    expect(decodePenReport(report)).toBeNull();
    expect(isPenReport(report)).toBe(false);
  });

  test("rejects a stripped 11-byte payload rather than counting it", () => {
    // A handle that drops the report ID (11 bytes) is a configuration error,
    // and silence is safer than a fabricated arrival.
    const stripped = syntheticPenReport().subarray(1);
    expect(stripped.length).toBe(11);
    expect(decodePenReport(stripped)).toBeNull();
  });

  test("rejects a truncated buffer", () => {
    expect(decodePenReport(new Uint8Array([2, 0x60]))).toBeNull();
    expect(decodePenReport(new Uint8Array(0))).toBeNull();
  });

  test("accepts a longer buffer without inventing fields", () => {
    const long = new Uint8Array(64);
    long[0] = 2;
    long[1] = 0x60;
    expect(decodePenReport(long)!.length).toBe(64);
  });
});

describe("isPenType", () => {
  test("0x00 is idle, every observed type is a pen frame", () => {
    expect(isPenType(0x00)).toBe(false);
    for (const type of [0x60, 0x61, 0xa8, 0xa9, 0xe0, 0xe1]) {
      expect(isPenType(type)).toBe(true);
    }
  });
});
