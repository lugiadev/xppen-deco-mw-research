// origin: new — architecture C: bracketed linear interpolation, one frame behind.
//
// Interpolation is not causal. A value at instant `t` needs a sample on both sides of `t`, so a
// report describing the present cannot be built until the next frame lands. A C architecture that
// refuses to lie about its sample time therefore emits at a fixed delay of one frame interval and
// its added latency is exactly that interval: ~4.7 ms, not "half a frame".
//
// What it buys is accuracy *at its own declared instant*: the chord of a smooth path is closer to
// the path than a held sample is to the present. What it costs is everything else.

import type { Emitter, Emit, Sample } from "../types";
import { type History, PRESSURE_MASK, clamp, copyEmit, defaults, i8, mulDiv, push, staleGuard, u8 , originOf } from "./common";

export class Interp implements Emitter {
	readonly id = "C-interp";
	readonly ramBytes = 112;

	private h: History = { s0: null, s1: null, s2: null };
	private cfg = defaults();
	/** The delay is measured from the last two frame timestamps, not assumed. */
	private delayUs = 0;

	onSample(s: Sample): void {
		if (this.h.s2 !== null) {
			const gap = s.tUs - this.h.s2.tUs;
			// One-pole smoothing on the delay: a single long gap must not move the target a whole frame.
			this.delayUs = this.delayUs === 0 ? gap : this.delayUs + Math.trunc((gap - this.delayUs) / 4);
		}
		push(this.h, s);
	}

	onOpportunity(slotUs: number): Emit | null {
		const s2 = this.h.s2;
		if (s2 === null) return null;
		const stale = staleGuard(slotUs, s2, this.cfg.staleUs);
		if (stale) return stale;
		const s1 = this.h.s1;
		if (s1 === null || this.delayUs === 0) return copyEmit(slotUs, s2);

		const target = slotUs + 1000 - this.delayUs;
		// The bracket that contains the target. With a delay of one measured gap this is normally
		// [s1, s2]; if the target fell before s1 the chord is not available and the emitter holds.
		if (target > s2.tUs) return copyEmit(slotUs, s2);
		if (target < s1.tUs) return copyEmit(slotUs, s1);

		const dt = s2.tUs - s1.tUs;
		const f = target - s1.tUs;
		const lerp = (a: number, b: number): number => a + mulDiv(b - a, f, dt);
		const pressureNew = s2.pressure & PRESSURE_MASK;
		const pressureOld = s1.pressure & PRESSURE_MASK;
		const pressure = clamp(lerp(pressureOld, pressureNew), 0, PRESSURE_MASK);

		const report = {
			type: s2.type,
			x: clamp(lerp(s1.x, s2.x), 0, 0xffff),
			y: clamp(lerp(s1.y, s2.y), 0, 0xffff),
			// Pressure is interpolated; the status bits (hover flag included) come from the newer
			// frame, because they are a state and not a quantity.
			pressure: (s2.pressure & ~PRESSURE_MASK) | pressure,
			tiltX: u8(clamp(lerp(i8(s1.tiltX), i8(s2.tiltX)), -128, 127)),
			tiltY: u8(clamp(lerp(i8(s1.tiltY), i8(s2.tiltY)), -128, 127)),
			aux: 0,
		};
		return {
			slotUs,
			wireUs: slotUs + 1000,
			report,
			claimUs: target,
			srcUs: s2.tUs,
			origin: originOf(report, s2),
		};
	}
}
