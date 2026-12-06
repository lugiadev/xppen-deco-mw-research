/**
 * Inbound 12-byte pen reports on the vendor interface (EP 0x83, MI_02).
 *
 * Wire layout, from the host captures (`specs/results/2026-12-06-p5-pressure-resolution`,
 * `specs/results/2026-12-08-a4-cleanroom-feasibility` §2):
 *
 *   [0]     report ID, constant 0x02
 *   [1]     type / kind byte
 *   [2..3]  X
 *   [4..5]  Y
 *   [6..7]  pressure (13-bit panel value + 0x2000 bias)
 *   [8..9]  tilt
 *   [10..11] zero padding
 *
 * `measure/` only needs "was this an arrival of a pen report", so this module
 * stops at the header. It deliberately does not decode position: an offset
 * guessed wrong would be a silent lie, and nothing downstream needs it.
 */

export const PEN_REPORT_ID = 0x02;
/** Total bytes on the wire, report ID included. */
export const PEN_REPORT_BYTES = 12;
/** Bytes after the report ID. */
export const PEN_PAYLOAD_BYTES = 11;

/**
 * Type bytes seen in the captures. Mode 4 remaps some of them (0x60/0xE0 ->
 * 0xA8, 0x61/0xE1 -> 0xA9) — that is a firmware-side transform and not
 * something this host reads back.
 */
export const OBSERVED_PEN_TYPES: readonly number[] = Object.freeze([
  0x60, 0x61, 0xe0, 0xe1, 0xa8, 0xa9,
]);

export interface PenReportHeader {
  /** 0x02 on every observed report. */
  reportId: number;
  /** Byte 1: the parser's kind/type, the only field rate measurement touches. */
  type: number;
  length: number;
}

/**
 * Returns the header when the buffer is a pen report, `null` otherwise.
 *
 * Windows `ReadFile` on a report-ID device returns the report ID in byte 0, so
 * a 12-byte read is `[0x02, type, ...]`. A handle that strips the ID would
 * deliver 11 bytes and be rejected here rather than silently counted — that is
 * the intended failure direction (no evidence beats false evidence).
 */
export function decodePenReport(bytes: Uint8Array): PenReportHeader | null {
  if (bytes.length < PEN_REPORT_BYTES) return null;
  if (bytes[0] !== PEN_REPORT_ID) return null;
  return { reportId: bytes[0], type: bytes[1]!, length: bytes.length };
}

export function isPenReport(bytes: Uint8Array): boolean {
  return decodePenReport(bytes) !== null;
}

/**
 * Whether a type byte looks like a pen frame rather than an idle/padding
 * frame. 0x00 never carries a pen; every observed type is non-zero. Anything
 * else is accepted, because the parser's kind space is not fully enumerated
 * and rejecting an unknown-but-real type would undercount arrivals.
 */
export function isPenType(type: number): boolean {
  return type !== 0x00;
}

/** Builds a synthetic pen report. Test/diagnostic use only. */
export function syntheticPenReport(type = 0x60): Uint8Array {
  return new Uint8Array([PEN_REPORT_ID, type, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
}
