// origin: derived-upstream (OpenTabletDriver official Plugin-Repository sources, GPL-3.0)
// Exact TypeScript simulation ports of HawkuSmoothing, DevocubAntichatter, SlimyScylla, Reconstructor, and BezierInterpolator.
import { AsyncRangeTracker, DECO_MW_SPEC, type OtdFilter, type PipelineSample, type TabletSpec, type Vec2 } from "./otdTypes.ts";

export class HawkuSmoothingFilter implements OtdFilter {
	readonly id: string;
	readonly label: string;
	readonly position = "pre" as const;
	readonly isAsync = true;
	readonly frequencyHz: number;
	private readonly mmScaleX: number;
	private readonly mmScaleY: number;
	private readonly weight: number;
	private targetMm: Vec2 | null = null;
	private lastMm: Vec2 = { x: 0, y: 0 };
	private lastFilterMs = -1e9;
	private readonly range = new AsyncRangeTracker();
	private pressure = 0;

	constructor(opts: { id?: string; latencyMs?: number; frequencyHz?: number; spec?: TabletSpec } = {}) {
		const latencyMs = Math.max(0.01, opts.latencyMs ?? 6);
		this.frequencyHz = opts.frequencyHz ?? 1000;
		this.id = opts.id ?? `hawku-smooth-${latencyMs}ms`;
		this.label = `Hawku Smoothing (${latencyMs}ms)`;
		const spec = opts.spec ?? DECO_MW_SPEC;
		this.mmScaleX = spec.widthMm / spec.maxX;
		this.mmScaleY = spec.heightMm / spec.maxY;
		const stepCount = latencyMs / (1000 / this.frequencyHz);
		this.weight = 1 - 1 / Math.pow(1 / (1 - 0.63), 1 / stepCount);
	}

	reset(): void {
		this.targetMm = null;
		this.lastFilterMs = -1e9;
		this.range.reset();
		this.pressure = 0;
	}

	consume(tMs: number, pos: Vec2, pressure: number): PipelineSample | null {
		this.range.onConsume(tMs);
		this.targetMm = { x: pos.x * this.mmScaleX, y: pos.y * this.mmScaleY };
		this.pressure = pressure;
		return null;
	}

	update(tMs: number): PipelineSample | null {
		if (!this.targetMm || !this.range.inRange(tMs)) return null;
		if (tMs - this.lastFilterMs > 100) this.lastMm = { ...this.targetMm };
		else {
			this.lastMm = {
				x: this.lastMm.x + (this.targetMm.x - this.lastMm.x) * this.weight,
				y: this.lastMm.y + (this.targetMm.y - this.lastMm.y) * this.weight,
			};
		}
		this.lastFilterMs = tMs;
		return { tMs, pos: { x: this.lastMm.x / this.mmScaleX, y: this.lastMm.y / this.mmScaleY }, pressure: this.pressure };
	}
}

export class DevocubAntichatterFilter implements OtdFilter {
	readonly id: string;
	readonly label: string;
	readonly position = "pre" as const;
	readonly isAsync = true;
	readonly frequencyHz: number;
	private readonly weight: number;
	private readonly strength: number;
	private readonly mult: number;
	private readonly offsetX: number;
	private readonly offsetY: number;
	private readonly predEnabled: boolean;
	private readonly predStrength: number;
	private readonly predSharpness: number;
	private readonly predOffsetX: number;
	private readonly predOffsetY: number;
	private readonly mmScaleX: number;
	private readonly mmScaleY: number;
	private ready = false;
	private posMm: Vec2 = { x: 0, y: 0 };
	private prevTargetMm: Vec2 = { x: 0, y: 0 };
	private calcTargetMm: Vec2 = { x: 0, y: 0 };
	private readonly range = new AsyncRangeTracker();
	private pressure = 0;

	constructor(opts: {
		id?: string;
		label?: string;
		latencyMs?: number;
		frequencyHz?: number;
		strength?: number;
		mult?: number;
		offsetX?: number;
		offsetY?: number;
		predEnabled?: boolean;
		predStrength?: number;
		predSharpness?: number;
		predOffsetX?: number;
		predOffsetY?: number;
		spec?: TabletSpec;
	} = {}) {
		const latencyMs = Math.max(0.1, opts.latencyMs ?? 5);
		this.frequencyHz = opts.frequencyHz ?? 1000;
		this.strength = opts.strength ?? 3;
		this.mult = opts.mult ?? 1;
		this.offsetX = opts.offsetX ?? 0;
		this.offsetY = opts.offsetY ?? 1;
		this.predEnabled = opts.predEnabled ?? false;
		this.predStrength = opts.predStrength ?? 1.1;
		this.predSharpness = opts.predSharpness ?? 1;
		this.predOffsetX = opts.predOffsetX ?? 3;
		this.predOffsetY = opts.predOffsetY ?? 0.3;
		this.id = opts.id ?? `devocub-${latencyMs}ms-${this.predEnabled ? "pred" : "nopred"}`;
		this.label = opts.label ?? `Devocub Antichatter (${latencyMs}ms, pred=${this.predEnabled})`;
		const spec = opts.spec ?? DECO_MW_SPEC;
		this.mmScaleX = spec.widthMm / spec.maxX;
		this.mmScaleY = spec.heightMm / spec.maxY;
		this.weight = 1 - 1 / Math.pow(1 / (1 - 0.9), 1 / (latencyMs / (1000 / this.frequencyHz)));
	}

	reset(): void {
		this.ready = false;
		this.range.reset();
	}

	consume(tMs: number, pos: Vec2, pressure: number): PipelineSample | null {
		this.range.onConsume(tMs);
		const target = { x: pos.x * this.mmScaleX, y: pos.y * this.mmScaleY };
		this.pressure = pressure;
		if (this.predEnabled) {
			if (this.prevTargetMm.x !== target.x || this.prevTargetMm.y !== target.y) {
				const dx = target.x - this.prevTargetMm.x;
				const dy = target.y - this.prevTargetMm.y;
				const d = Math.hypot(dx, dy);
				const mod = (1 / Math.cosh((d - this.predOffsetX) * this.predSharpness)) * this.predStrength + this.predOffsetY;
				this.calcTargetMm = { x: target.x + dx * mod, y: target.y + dy * mod };
				this.prevTargetMm = { ...target };
			}
		} else {
			this.calcTargetMm = target;
		}
		return null;
	}

	update(tMs: number): PipelineSample | null {
		if (!this.range.inRange(tMs)) return null;
		if (!this.ready) {
			this.posMm = { ...this.calcTargetMm };
			this.ready = true;
		} else {
			const dx = this.calcTargetMm.x - this.posMm.x;
			const dy = this.calcTargetMm.y - this.posMm.y;
			const d = Math.hypot(dx, dy);
			const base = Math.pow(d + this.offsetX, -this.strength) * this.mult;
			const denom = base + this.offsetY < 0 ? 0 : base + this.offsetY;
			const wm = denom === 0 ? 1 : Math.min(1, Math.max(0, this.weight / denom));
			this.posMm = { x: this.posMm.x + dx * wm, y: this.posMm.y + dy * wm };
		}
		return { tMs, pos: { x: this.posMm.x / this.mmScaleX, y: this.posMm.y / this.mmScaleY }, pressure: this.pressure };
	}
}

export class SlimyScyllaEmaFilter implements OtdFilter {
	readonly id: string;
	readonly label: string;
	readonly position = "pre" as const;
	readonly isAsync = false;
	readonly frequencyHz = 0;
	private readonly scaledAmount: number;
	private readonly applyHover: boolean;
	private hasLast = false;
	private lastPos: Vec2 = { x: 0, y: 0 };

	constructor(opts: { id?: string; amount?: number; alwaysApplyToHover?: boolean } = {}) {
		const amount = Math.min(1, Math.max(0.001, opts.amount ?? 0.1));
		this.scaledAmount = Math.pow(amount, 0.02 / amount);
		this.applyHover = opts.alwaysApplyToHover ?? true;
		this.id = opts.id ?? `slimy-ema-${amount}-hover${this.applyHover ? 1 : 0}`;
		this.label = `Slimy Scylla EMA (a=${amount}, hover=${this.applyHover})`;
	}
	reset(): void {
		this.hasLast = false;
	}
	consume(tMs: number, pos: Vec2, pressure: number): PipelineSample {
		if (!this.applyHover && pressure === 0) {
			this.hasLast = false;
			return { tMs, pos: { ...pos }, pressure };
		}
		if (!this.hasLast) {
			this.lastPos = { ...pos };
			this.hasLast = true;
		} else {
			this.lastPos = {
				x: pos.x * (1 - this.scaledAmount) + this.lastPos.x * this.scaledAmount,
				y: pos.y * (1 - this.scaledAmount) + this.lastPos.y * this.scaledAmount,
			};
		}
		return { tMs, pos: { ...this.lastPos }, pressure };
	}
}

export class ReconstructorFilter implements OtdFilter {
	readonly id: string;
	readonly label: string;
	readonly position = "pre" as const;
	readonly isAsync = false;
	readonly frequencyHz = 0;
	private readonly emaWeight: number;
	private lastAvg: Vec2 | null = null;
	constructor(opts: { emaWeight?: number } = {}) {
		this.emaWeight = Math.min(1, Math.max(0.01, opts.emaWeight ?? 0.5));
		this.id = `reconstructor-w${this.emaWeight}`;
		this.label = `Reconstructor (w=${this.emaWeight})`;
	}
	reset(): void {
		this.lastAvg = null;
	}
	consume(tMs: number, pos: Vec2, pressure: number): PipelineSample {
		const out = this.lastAvg
			? {
					x: (pos.x - this.lastAvg.x) / this.emaWeight + this.lastAvg.x,
					y: (pos.y - this.lastAvg.y) / this.emaWeight + this.lastAvg.y,
				}
			: { ...pos };
		this.lastAvg = { ...pos };
		return { tMs, pos: out, pressure };
	}
}

export class BezierInterpolatorFilter implements OtdFilter {
	readonly id: string;
	readonly label: string;
	readonly position = "post" as const;
	readonly isAsync = true;
	readonly frequencyHz: number;
	private readonly emaWeight: number;
	private emaTarget: Vec2 | null = null;
	private controlPointNext: Vec2 = { x: 0, y: 0 };
	private controlPoint: Vec2 = { x: 0, y: 0 };
	private target: Vec2 = { x: 0, y: 0 };
	private previousTarget: Vec2 = { x: 0, y: 0 };
	private lastConsumeMs = -1e9;
	private reportMsAvg = 5;
	private readonly range = new AsyncRangeTracker();
	private pressure = 0;

	constructor(opts: { id?: string; frequencyHz?: number; smoothingFactor?: number } = {}) {
		this.frequencyHz = opts.frequencyHz ?? 1000;
		this.emaWeight = Math.min(1, Math.max(0.01, opts.smoothingFactor ?? 1.0));
		this.id = opts.id ?? `bezier-s${this.emaWeight}`;
		this.label = `BezierInterpolator (s=${this.emaWeight})`;
	}

	reset(): void {
		this.emaTarget = null;
		this.lastConsumeMs = -1e9;
		this.reportMsAvg = 5;
		this.range.reset();
	}

	consume(tMs: number, pos: Vec2, pressure: number): PipelineSample | null {
		this.range.onConsume(tMs);
		const dt = tMs - this.lastConsumeMs;
		if (this.lastConsumeMs > -1e8 && dt < 150) this.reportMsAvg += (dt - this.reportMsAvg) * 0.1;
		this.lastConsumeMs = tMs;
		this.pressure = pressure;
		if (!this.emaTarget) {
			this.emaTarget = { ...pos };
			this.controlPoint = { ...pos };
			this.controlPointNext = { ...pos };
			this.previousTarget = { ...pos };
			this.target = { ...pos };
		} else {
			this.emaTarget = {
				x: this.emaTarget.x + this.emaWeight * (pos.x - this.emaTarget.x),
				y: this.emaTarget.y + this.emaWeight * (pos.y - this.emaTarget.y),
			};
			this.controlPoint = { ...this.controlPointNext };
			this.controlPointNext = { ...this.emaTarget };
			this.previousTarget = { ...this.target };
			this.target = {
				x: 0.5 * (this.controlPoint.x + this.controlPointNext.x),
				y: 0.5 * (this.controlPoint.y + this.controlPointNext.y),
			};
		}
		return null;
	}

	update(tMs: number): PipelineSample | null {
		if (!this.emaTarget || !this.range.inRange(tMs)) return null;
		const alpha = ((tMs - this.lastConsumeMs) / 1000) * (this.frequencyHz / this.reportMsAvg);
		const lerp = (a: Vec2, b: Vec2, t: number): Vec2 => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
		const l1 = lerp(this.previousTarget, this.controlPoint, alpha);
		const l2 = lerp(this.controlPoint, this.target, alpha);
		return { tMs, pos: lerp(l1, l2, alpha), pressure: this.pressure };
	}
}
