/**
 * The 0xB9 frame.
 *
 * Contract (verified against `rc-e8443d821d31.bin`):
 *
 *   [0]      = 0x02   report ID
 *   [1]      = 0xB9   vendor command
 *   [2]      = mode   0..3 or 5..7; bit 2 = extrapolation OFF
 *   [3..63]  = 0x00
 *
 * Nothing else is implemented here, and nothing else should be: there is no
 * read-back command, no acknowledgement and no reply to wait on.
 */

import { MODE_PAYLOAD_MASK, VENDOR_COMMAND, VENDOR_REPORT_ID, isMode } from "./modes";

/** Report ID byte plus 64 payload bytes, as the contract specifies. */
export const OUT_REPORT_BYTES = 65;

/** Contract payload size (bytes after the report ID). */
export const OUT_PAYLOAD_BYTES = 64;

/**
 * 0xB9 must not be able to carry anything but a masked selector. This is the
 * single write the application is allowed to perform.
 */
export function buildModeReport(mode: number): Uint8Array {
  if (typeof mode !== "number" || !Number.isInteger(mode)) {
    throw new RangeError(`mode must be an integer, got ${String(mode)}`);
  }
  if (!isMode(mode)) {
    throw new RangeError(`mode ${mode} is not a valid selector (allowed: 0,1,2,3,5,6,7)`);
  }
  const report = new Uint8Array(OUT_REPORT_BYTES);
  report[0] = VENDOR_REPORT_ID;
  report[1] = VENDOR_COMMAND;
  report[2] = mode & MODE_PAYLOAD_MASK;
  return report;
}

/**
 * Windows enforces the declared output report length. The contract says "64
 * bytes"; the device's own descriptor (MI_02, usage page 0xff0a, decoded in
 * `specs/results/2026-12-08-a4-cleanroom-feasibility/README.md`) declares a
 * **32-byte** output report, so `HidP_GetCaps().OutputReportByteLength` is
 * 33 (32 + report ID). The endpoint's `wMaxPacketSize` is 64, which is
 * probably where the contract's "64" comes from.
 *
 * The firmware cave only reads payload bytes 0..2, so the difference is
 * invisible to the device — but it is not invisible to Windows, which rejects a
 * 65-byte `WriteFile` with ERROR_INVALID_PARAMETER when the descriptor says 33.
 *
 * So: `buildModeReport` produces the contract frame, and the transport trims it
 * to whatever the open handle reports. Confidence: high that the descriptor is
 * 32 bytes (captured from the host HID stack, not inferred); medium that a
 * stock Windows build will accept 65 — untested against hardware, see report.
 */
export function fitOutputReport(report: Uint8Array, outputReportByteLength: number): Uint8Array {
  if (!Number.isInteger(outputReportByteLength) || outputReportByteLength < 3) {
    throw new RangeError(`outputReportByteLength must be an integer >= 3, got ${outputReportByteLength}`);
  }
  if (outputReportByteLength === report.length) return report;
  if (outputReportByteLength < report.length) return report.slice(0, outputReportByteLength);
  const padded = new Uint8Array(outputReportByteLength);
  padded.set(report);
  return padded;
}

/** Structural check used by the transport before it writes anything. */
export function assertModeReport(report: Uint8Array): void {
  if (report.length < 3) throw new RangeError("report is too short to be a vendor frame");
  if (report[0] !== VENDOR_REPORT_ID) throw new RangeError(`report ID is ${report[0]}, expected 2`);
  if (report[1] !== VENDOR_COMMAND) {
    throw new RangeError(`command is 0x${report[1]!.toString(16)}, expected 0xB9`);
  }
  if (!isMode(report[2])) throw new RangeError(`payload byte 2 is ${report[2]}, not a valid mode`);
}
