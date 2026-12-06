// origin: new — architecture E: predictive while the correction has headroom, hold when it does not,
// interpolate only where a bracket is closed and the hole is already behind us.
//
// The three modes answer three different questions and none of them is a fallback for laziness:
//   predict — the pen is moving and the correction is inside the bound; the report is about now.
//   hold    — the correction saturated or the velocity estimate is inconsistent; the bound has no
//             headroom left, so correcting further is guessing. Send the sample unmodified.
//   interp  — a hole closed: two frames landed with a gap between them, and the chord across that
//             gap describes the pen's position *during* the hole better than either endpoint does.
//             This is the only causal use of interpolation, and without a timestamp on the wire it
//             is also uninterpretable downstream — which is what architecture F exists to fix.
//
// `predict` is disabled at reversals by the same one-frame-late detector D uses. E's advantage is
// not better detection; it is that saturation is treated as a stop sign instead of a wall.

import type { Emitter, Emit, Sample } from "../types";
import { type History, PRESSURE_MASK, clamp, copyEmit, defaults, i8, mulDiv, push, staleGuard, u8 , originOf } from "./common";

type Mode = "predict" | "hold" | "interp";

export class Hybrid implements Emitter {
	readonly id = "E-hybrid";
	readonly ramBytes = 144;

	constructor(boundUnits = 800, maxHorizonUs = 8000) {
		this.cfg = { ...defaults(), boundUnits, maxHorizonUs };
	}

	private h: History = { s0: null, s1: null, s2: null };
	private cfg: ReturnType<typeof defaults>;
	private vx = 0;
	private vy = 0;
	private prevVx = 0;
	private prevVy = 0;
	private turnUntilUs = -1;
	private holePending = false;
	readonly modes: Record<Mode, number> = { predict: 0, hold: 0, interp: 0 };

	onSample(s: Sample): void {
		const prev = this.h.s2;
		if (prev !== null && s.tUs > prev.tUs) {
			this.prevVx = this.vx;
			this.prevVy = this.vy;
			this.vx = mulDiv(s.x - prev.x, 1024, s.tUs - prev.tUs);
			this.vy = mulDiv(s.y - prev.y, 1024, s.tUs - prev.tUs);
			if (s.tUs - prev.tUs > (this.cfg.gapUs * 3) / 2) this.holePending = true;
			const older = this.h.s1;
			if (older !== null) {
				const dot = (prev.x - older.x) * (s.x - prev.x) + (prev.y - older.y) * (s.y - prev.y);
				if (dot < 0) this.turnUntilUs = s.tUs + this.cfg.gapUs;
			}
		}
		push(this.h, s);
	}

	onOpportunity(slotUs: number): Emit | null {
		const s2 = this.h.s2;
		if (s2 === null) return null;
		const stale = staleGuard(slotUs, s2, this.cfg.staleUs);
		if (stale) return stale;
		const s1 = this.h.s1;
		const s0 = this.h.s0;
		if (s1 === null) return copyEmit(slotUs, s2);

		// Hole retro-fill: one report, describing the middle of the gap, then back to normal. The
		// claim is in the past, which is exactly why it needs a timestamp to be worth anything.
		if (this.holePending && s0 !== null && s2.tUs > s1.tUs) {
			this.holePending = false;
			this.modes.interp++;
			const target = s1.tUs + Math.trunc((s2.tUs - s1.tUs) / 2);
			const dt = s2.tUs - s1.tUs;
			const f = target - s1.tUs;
			const lerp = (a: number, b: number): number => a + mulDiv(b - a, f, dt);
			const report = {
				type: s2.type,
				x: clamp(lerp(s1.x, s2.x), 0, 0xffff),
				y: clamp(lerp(s1.y, s2.y), 0, 0xffff),
				pressure:
					(s2.pressure & ~PRESSURE_MASK) |
					clamp(lerp(s1.pressure & PRESSURE_MASK, s2.pressure & PRESSURE_MASK), 0, PRESSURE_MASK),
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

		const horizon = slotUs + 1000 - s2.tUs;
		// Velocity consistency: a 50 % swing between the last two estimates is a corner, not a line.
		const unstable =
			Math.abs(this.vx - this.prevVx) + Math.abs(this.vy - this.prevVy) > Math.trunc((Math.abs(this.vx) + Math.abs(this.vy)) / 2);
		if (horizon <= 0 || horizon > this.cfg.maxHorizonUs || slotUs < this.turnUntilUs || unstable) {
			this.modes.hold++;
			return copyEmit(slotUs, s2);
		}

		const cx = mulDiv(this.vx, horizon, 1024);
		const cy = mulDiv(this.vy, horizon, 1024);
		if (cx <= -this.cfg.boundUnits || cx >= this.cfg.boundUnits || cy <= -this.cfg.boundUnits || cy >= this.cfg.boundUnits) {
			this.modes.hold++;
			return copyEmit(slotUs, s2);
		}

		this.modes.predict++;
		const report = {
			type: s2.type,
			x: clamp(s2.x + cx, 0, 0xffff),
			y: clamp(s2.y + cy, 0, 0xffff),
			pressure: s2.pressure,
			tiltX: s2.tiltX,
			tiltY: s2.tiltY,
			aux: 0,
		};
		return {
			slotUs,
			wireUs: slotUs + 1000,
			report,
			claimUs: slotUs + 1000,
			srcUs: s2.tUs,
			origin: originOf(report, s2),
		};
	}
}
