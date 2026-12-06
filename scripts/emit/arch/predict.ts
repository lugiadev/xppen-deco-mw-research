// origin: new — architecture D: bounded causal prediction with a turn gate that is too late to help.
//
// The estimator is `s + v·(T − t_s)`, first-order, integer, with the correction hard-clamped to
// ±B raw units per axis. The clamp is the safety mechanism: it converts an unbounded extrapolation
// into a bounded error, and it does so without needing to know that a turn is happening.
//
// The turn gate is kept because the brief asks what it detects. It detects a reversal one frame
// after the fact — a local extremum of a sampled path is only visible in the delta that comes after
// it — so its detection latency equals the frame interval and the prediction has already been
// wrong for one frame by the time it fires. The measurement is in the dossier.

import type { Emitter, Emit, Sample } from "../types";
import { type History, clamp, copyEmit, defaults, mulDiv, push, staleGuard , originOf } from "./common";

export class Predict implements Emitter {
	readonly id = "D-predict";
	readonly ramBytes = 112;

	constructor(boundUnits = 800, maxHorizonUs = 8000) {
		this.cfg = { ...defaults(), boundUnits, maxHorizonUs };
	}

	private h: History = { s0: null, s1: null, s2: null };
	private cfg: ReturnType<typeof defaults>;
	/** Velocity in 1/1024 raw units per microsecond, per axis. */
	private vx = 0;
	private vy = 0;
	private turnUntilUs = -1;
	/** Every moment the gate fired, for the lateness measurement. */
	readonly turnMarksUs: number[] = [];
	/** Reports that carried a clamped correction. */
	clamped = 0;
	held = 0;

	onSample(s: Sample): void {
		const prev = this.h.s2;
		if (prev !== null && s.tUs > prev.tUs) {
			this.vx = mulDiv(s.x - prev.x, 1024, s.tUs - prev.tUs);
			this.vy = mulDiv(s.y - prev.y, 1024, s.tUs - prev.tUs);
			const older = this.h.s1;
			if (older !== null) {
				// Dot product of consecutive deltas. Negative means the path turned more than 90°.
				const dot = (prev.x - older.x) * (s.x - prev.x) + (prev.y - older.y) * (s.y - prev.y);
				if (dot < 0) {
					this.turnUntilUs = s.tUs + this.cfg.gapUs;
					this.turnMarksUs.push(s.tUs);
				}
			}
		}
		push(this.h, s);
	}

	onOpportunity(slotUs: number): Emit | null {
		const s = this.h.s2;
		if (s === null) return null;
		// A hole is not an extrapolation opportunity. Without this guard the predictor happily
		// extrapolates a 40 ms-old sample across a lift, which the bench found before the device did.
		const stale = staleGuard(slotUs, s, this.cfg.staleUs);
		if (stale) return stale;
		if (this.h.s1 === null) return copyEmit(slotUs, s);

		const horizon = slotUs + 1000 - s.tUs;
		if (horizon <= 0 || horizon > this.cfg.maxHorizonUs || slotUs < this.turnUntilUs) {
			this.held++;
			return copyEmit(slotUs, s);
		}

		const cx = mulDiv(this.vx, horizon, 1024);
		const cy = mulDiv(this.vy, horizon, 1024);
		const bx = clamp(cx, -this.cfg.boundUnits, this.cfg.boundUnits);
		const by = clamp(cy, -this.cfg.boundUnits, this.cfg.boundUnits);
		if (bx !== cx || by !== cy) this.clamped++;

		const report = {
			type: s.type,
			x: clamp(s.x + bx, 0, 0xffff),
			y: clamp(s.y + by, 0, 0xffff),
			pressure: s.pressure,
			tiltX: s.tiltX,
			tiltY: s.tiltY,
			aux: 0,
		};
		return {
			slotUs,
			wireUs: slotUs + 1000,
			report,
			claimUs: slotUs + 1000,
			srcUs: s.tUs,
			origin: originOf(report, s),
		};
	}
}
