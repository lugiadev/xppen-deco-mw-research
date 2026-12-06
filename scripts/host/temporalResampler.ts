// origin: derived-upstream (shmkle/TemporalResampler v1.5.1, GPL-3.0)
// Exact discrete-time port of TemporalResampler + optional HoverBridge extension for offline eval.
import { Kalman1D } from "./kalman2d.ts";
import { AsyncRangeTracker, DECO_MW_SPEC, type OtdFilter, type PipelineSample, type TabletSpec, type Vec2 } from "./otdTypes.ts";

export interface TemporalResamplerOptions {
	id?: string;
	label?: string;
	frequencyHz?: number;
	frameShift?: number;
	followRadiusMm?: number;
	latencyMs?: number;
	reverseSmoothing?: number;
	extraFrames?: boolean;
	hoverBridge?: boolean;
	bridgeDecayMs?: number;
	bridgeMaxMs?: number;
	spec?: TabletSpec;
}

export class TemporalResamplerFilter implements OtdFilter {
	readonly id: string;
	readonly label: string;
	readonly position = "pre" as const;
	readonly isAsync = true;
	readonly frequencyHz: number;
	private readonly frameShift: number;
	private readonly followRadiusMm: number;
	private readonly latencyMs: number;
	private readonly reverseSmoothing: number;
	private readonly extraFrames: boolean;
	private readonly hoverBridge: boolean;
	private readonly bridgeDecayMs: number;
	private readonly bridgeMaxMs: number;
	private readonly upmm: number;

	private kfX: Kalman1D | null = null;
	private kfY: Kalman1D | null = null;
	private smoothedPoints: Vec2[] = [];
	private stablePoints: { pos: Vec2; pressure: number }[] = [];
	private bE: Vec2 = { x: 0, y: 0 };
	private bP: Vec2 = { x: 0, y: 0 };
	private sC: Vec2 = { x: 0, y: 0 };
	private sPressure = 0;
	private rpsAvg = 200;
	private tOffset = 0;
	private latestReportMs = 0;
	private lastConsumeMs = -1e9;
	private prevDelta1 = 1;
	private prevDelta2 = 1;
	private haveEmit = false;
	private lastEmitPos: Vec2 = { x: 0, y: 0 };
	private lastEmitMs = -1e9;
	private arcFloor = Number.NaN;
	private arcV1: Vec2 = { x: 0, y: 0 };
	private arcV2: Vec2 = { x: 0, y: 0 };
	private arcV3: Vec2 = { x: 0, y: 0 };
	private arcTar = 0;
	private readonly arcArr = new Float64Array(256);
	private readonly range = new AsyncRangeTracker();

	constructor(opts: TemporalResamplerOptions = {}) {
		this.id = opts.id ?? `temporal-resampler-pr${(opts.frameShift ?? 0.5).toFixed(2)}`;
		this.label = opts.label ?? `Temporal Resampler (PR=${opts.frameShift ?? 0.5})`;
		this.frequencyHz = opts.frequencyHz ?? 1000;
		this.frameShift = Math.min(1, Math.max(0, opts.frameShift ?? 0.5));
		this.followRadiusMm = Math.max(0, opts.followRadiusMm ?? 0);
		this.latencyMs = Math.max(0, opts.latencyMs ?? 0);
		this.reverseSmoothing = Math.min(1, Math.max(0.001, opts.reverseSmoothing ?? 1));
		this.extraFrames = opts.extraFrames ?? true;
		this.hoverBridge = opts.hoverBridge ?? false;
		this.bridgeDecayMs = Math.max(1, opts.bridgeDecayMs ?? 30);
		this.bridgeMaxMs = Math.max(0, opts.bridgeMaxMs ?? 60);
		const spec = opts.spec ?? DECO_MW_SPEC;
		this.upmm = spec.maxX / spec.widthMm;
	}

	reset(): void {
		this.kfX = null;
		this.kfY = null;
		this.smoothedPoints = [];
		this.stablePoints = [];
		this.rpsAvg = 200;
		this.tOffset = 0;
		this.latestReportMs = 0;
		this.lastConsumeMs = -1e9;
		this.prevDelta1 = 1;
		this.prevDelta2 = 1;
		this.haveEmit = false;
		this.arcFloor = Number.NaN;
		this.range.reset();
	}

	private resetValues(tMs: number, p0: Vec2, pressure: number): void {
		this.kfX = new Kalman1D(p0.x);
		this.kfY = new Kalman1D(p0.y);
		this.smoothedPoints = [{ ...p0 }, { ...p0 }, { ...p0 }];
		this.stablePoints = [
			{ pos: { ...p0 }, pressure },
			{ pos: { ...p0 }, pressure },
			{ pos: { ...p0 }, pressure },
		];
		this.latestReportMs = tMs;
		this.tOffset = 0;
		this.bE = { ...p0 };
		this.bP = { ...p0 };
		this.sC = { ...p0 };
		this.sPressure = pressure;
	}

	private penIsInRange(tMs: number): boolean {
		return this.range.inRange(tMs);
	}

	consume(tMs: number, pos: Vec2, pressure: number): PipelineSample | null {
		this.range.onConsume(tMs);
		const consumeDelta = (tMs - this.lastConsumeMs) / 1000;
		this.lastConsumeMs = tMs;
		if (!this.kfX || consumeDelta > 0.03 || consumeDelta < 0.0001) {
			this.resetValues(tMs, pos, pressure);
			return null;
		}
		this.prevDelta2 = this.prevDelta1;
		this.prevDelta1 = consumeDelta;
		this.rpsAvg += (1 / consumeDelta - this.rpsAvg) * (1 - Math.exp(-2 * consumeDelta));
		const secAvg = 1 / this.rpsAvg;
		const msAvg = 1000 * secAvg;

		let smoothed = { ...pos };
		if (this.reverseSmoothing < 1) {
			smoothed = {
				x: this.bE.x + (smoothed.x - this.bE.x) / this.reverseSmoothing,
				y: this.bE.y + (smoothed.y - this.bE.y) / this.reverseSmoothing,
			};
		}
		this.bE = { ...pos };

		const smoothingWeight = this.latencyMs > 0 ? Math.exp(msAvg / -this.latencyMs) : 0;
		let pOut = pressure;
		if (this.latencyMs > 0) {
			smoothed = {
				x: smoothed.x + (this.sC.x - smoothed.x) * smoothingWeight,
				y: smoothed.y + (this.sC.y - smoothed.y) * smoothingWeight,
			};
			pOut += (this.sPressure - pOut) * smoothingWeight;
		}
		this.sC = { ...smoothed };
		this.sPressure = pOut;
		this.smoothedPoints.unshift(smoothed);
		this.smoothedPoints.length = 3;

		let predict = { ...smoothed };
		if (this.frameShift > 0 && this.kfX && this.kfY) {
			const kx = this.kfX.update(smoothed.x, secAvg);
			const ky = this.kfY.update(smoothed.y, secAvg);
			const followUnits = this.followRadiusMm * this.upmm;
			const sp2 = this.smoothedPoints[2]!;
			const span = Math.hypot(smoothed.x - sp2.x, smoothed.y - sp2.y);
			let predictCoe = followUnits > 0 ? Math.min(1, Math.max(0, span / followUnits - 1)) : 1;
			predictCoe += (1 - predictCoe) * smoothingWeight;
			const blend = 1 - predictCoe * this.frameShift;
			predict = {
				x: kx + (smoothed.x - kx) * blend,
				y: ky + (smoothed.y - ky) * blend,
			};
		}

		const followUnits = this.followRadiusMm * this.upmm;
		if (followUnits > 0) {
			const dx = predict.x - this.bP.x;
			const dy = predict.y - this.bP.y;
			const travel = Math.hypot(dx, dy);
			if (travel > 0) {
				const k = Math.min(1, Math.max(0, travel / followUnits - 1));
				predict = { x: this.bP.x + dx * k, y: this.bP.y + dy * k };
			}
		}

		this.tOffset += secAvg - consumeDelta;
		this.tOffset *= Math.exp(-5 * consumeDelta);
		this.tOffset = Math.min(secAvg, Math.max(-secAvg, this.tOffset));
		this.latestReportMs = tMs + this.tOffset * 1000;
		this.stablePoints.unshift({ pos: predict, pressure: Math.max(0, Math.round(pOut)) });
		this.stablePoints.length = 3;
		this.bP = { ...predict };

		return this.extraFrames ? this.update(tMs) : null;
	}

	update(tMs: number): PipelineSample | null {
		if (this.stablePoints.length < 3) return null;
		const elapsedSec = (tMs - this.latestReportMs) / 1000;
		const rawT = 1 + elapsedSec * this.rpsAvg;
		const inRange = this.penIsInRange(tMs);
		const hovering = this.stablePoints[0]!.pressure === 0 && this.stablePoints[1]!.pressure === 0;
		const sinceConsumeSec = (tMs - this.lastConsumeMs) / 1000;
		const regular = 1.5 / this.rpsAvg;
		const bridging =
			this.hoverBridge &&
			hovering &&
			!inRange &&
			this.haveEmit &&
			rawT > 2 &&
			this.prevDelta1 < regular &&
			this.prevDelta2 < regular &&
			sinceConsumeSec < this.bridgeMaxMs / 1000;

		if (!bridging && !inRange) return null;

		if (bridging) {
			const n1 = this.stablePoints[0]!.pos;
			const n3 = this.stablePoints[2]!.pos;
			const since = Math.max(0, (tMs - this.lastEmitMs) / 1000);
			const tau = this.bridgeDecayMs / 1000;
			const travel = tau * (1 - Math.exp(-since / tau));
			const vx = (n1.x - n3.x) * 0.5 * this.rpsAvg;
			const vy = (n1.y - n3.y) * 0.5 * this.rpsAvg;
			return {
				tMs,
				pos: { x: this.lastEmitPos.x + vx * travel, y: this.lastEmitPos.y + vy * travel },
				pressure: 0,
			};
		}

		const t = Math.min(3, Math.max(0, rawT));
		const pos = this.trajectory(t, this.stablePoints[2]!.pos, this.stablePoints[1]!.pos, this.stablePoints[0]!.pos);
		const tShift = t < 1 ? 1 : 0;
		const p0 = this.stablePoints[1 + tShift]!.pressure;
		const p1 = this.stablePoints[tShift]!.pressure;
		const pressure = Math.round(p0 + (p1 - p0) * Math.min(1, Math.max(0, t + tShift - 1)));
		this.lastEmitPos = { ...pos };
		this.lastEmitMs = tMs;
		this.haveEmit = true;
		return { tMs, pos, pressure };
	}

	private trajectory(t: number, v3: Vec2, v2: Vec2, v1: Vec2): Vec2 {
		const midX = 0.5 * (v1.x + v3.x);
		const midY = 0.5 * (v1.y + v3.y);
		const accX = 2 * (midX - v2.x);
		const accY = 2 * (midY - v2.y);
		const velX = 2 * v2.x - v3.x - midX;
		const velY = 2 * v2.y - v3.y - midY;
		let tEval = t;
		if (accX * accX + accY * accY > 0.001) {
			const floor = Math.floor(t);
			const baseVx = velX + accX * floor;
			const baseVy = velY + accY * floor;
			if (
				this.arcFloor !== floor ||
				this.arcV1.x !== v1.x ||
				this.arcV1.y !== v1.y ||
				this.arcV2.x !== v2.x ||
				this.arcV2.y !== v2.y ||
				this.arcV3.x !== v3.x ||
				this.arcV3.y !== v3.y
			) {
				this.arcFloor = floor;
				this.arcV1 = { ...v1 };
				this.arcV2 = { ...v2 };
				this.arcV3 = { ...v3 };
				const dt = 1 / 256;
				let acc = 0;
				for (let i = 0; i < 256; i++) {
					this.arcArr[i] = acc;
					acc += Math.hypot(baseVx + i * dt * accX, baseVy + i * dt * accY);
				}
				this.arcTar = acc;
			}
			const targetArc = this.arcTar * (t - floor);
			for (let i = 0; i < 256; i++) {
				if (this.arcArr[i]! < targetArc) continue;
				tEval = i / 256 + floor;
				break;
			}
		}
		return {
			x: v3.x + tEval * velX + 0.5 * tEval * tEval * accX,
			y: v3.y + tEval * velY + 0.5 * tEval * tEval * accY,
		};
	}
}
