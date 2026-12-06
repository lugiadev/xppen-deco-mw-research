// origin: new — shared emit-path state: the two-sample window, the latch and the freshness policy.
//
// Every architecture in this directory keeps the same 3-slot sample history so that RAM and cycle
// differences are attributable to the estimator and not to the buffer. The C in reference/emit.c
// keeps the identical struct.

import type { Report } from "../capture";
import { NOMINAL_GAP_US, SLOT_US, clamp, mulDiv, type Emit, type Sample } from "../types";

export { clamp, mulDiv };

export interface History {
	/** Oldest of the three kept samples. */
	s0: Sample | null;
	s1: Sample | null;
	/** Newest complete frame. */
	s2: Sample | null;
}

export function push(h: History, s: Sample): void {
	h.s0 = h.s1;
	h.s1 = h.s2;
	h.s2 = s;
}

export function count(h: History): number {
	return h.s2 === null ? (h.s1 === null ? (h.s0 === null ? 0 : 1) : 2) : 3;
}

/** The report a sample becomes when it is forwarded verbatim. `origin: real`. */
export function reportOf(s: Sample): Report {
	return { type: s.type, x: s.x, y: s.y, pressure: s.pressure, tiltX: s.tiltX, tiltY: s.tiltY, aux: 0 };
}

export function copyEmit(slotUs: number, s: Sample, origin: "real" | "synthetic" = "real"): Emit {
	return { slotUs, wireUs: slotUs + SLOT_US, report: reportOf(s), claimUs: s.tUs, srcUs: s.tUs, origin };
}

/**
 * The stale-hover guard. A pencil that lifts stops sending; a hold architecture that keeps
 * forwarding the last in-range report turns a lift into a stuck cursor. After `staleUs` with no new
 * frame the emitter must stop claiming contact. Coordinates are preserved so a receiver that
 * ignores the type byte does not teleport to the origin.
 */
export function staleGuard(slotUs: number, last: Sample, staleUs: number): Emit | null {
	const wire = slotUs + SLOT_US;
	if (wire - last.tUs <= staleUs) return null;
	return {
		slotUs,
		wireUs: wire,
		report: { type: 0xc0, x: last.x, y: last.y, pressure: 0, tiltX: last.tiltX, tiltY: last.tiltY, aux: 0 },
		claimUs: wire,
		srcUs: last.tUs,
		origin: "synthetic",
	};
}

/** Signed 8-bit tilt, the width the endpoint carries in bytes 8 and 9. */
export function i8(v: number): number {
	const x = v & 0xff;
	return x > 127 ? x - 256 : x;
}

export function u8(v: number): number {
	return v & 0xff;
}

/** The pressure field is 13 bits; the top three are status and travel with the newest frame. */
export const PRESSURE_MASK = 0x1fff;

export function defaults() {
	return {
		/** Bound on the prediction correction, raw units. 200 = 1.0 mm. */
		boundUnits: 800,
		/** No new frame for this long → stop claiming contact. 20 ms ≈ 4.2 frame periods. */
		staleUs: 20_000,
		/** Never extrapolate across a hole longer than this. */
		maxHorizonUs: 8_000,
		/** One digitiser frame; used as the interpolation delay and the turn-hold window. */
		gapUs: NOMINAL_GAP_US,
	};
}

/**
 * Label by payload, not by code path. A predictor whose velocity is zero produces a byte-identical
 * copy of the sample; calling that synthetic inflates the synthetic share and hides the real one.
 * REAL means the twelve bytes equal the newest frame's; SYNTHETIC means arithmetic moved them.
 */
export function originOf(report: Report, s: Sample): "real" | "synthetic" {
	return report.type === s.type &&
		report.x === s.x &&
		report.y === s.y &&
		report.pressure === s.pressure &&
		report.tiltX === s.tiltX &&
		report.tiltY === s.tiltY
		? "real"
		: "synthetic";
}
