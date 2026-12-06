// origin: derived-upstream (OpenTabletDriver official Plugin-Repository sources, GPL-3.0)
// Exact TypeScript simulation ports of synchronous upstream OTD filter algorithms for offline evaluation.
import { DECO_MW_SPEC, dist2, type OtdFilter, type PipelineSample, type TabletSpec, type Vec2 } from "./otdTypes.ts";

export {
	BezierInterpolatorFilter,
	DevocubAntichatterFilter,
	HawkuSmoothingFilter,
	ReconstructorFilter,
	SlimyScyllaEmaFilter,
} from "./otdAsyncFilters.ts";

export class StockPassthroughFilter implements OtdFilter {
	readonly id = "stock";
	readonly label = "Stock OTD Passthrough";
	readonly position = "pre" as const;
	readonly isAsync = false;
	readonly frequencyHz = 0;
	reset(): void {}
	consume(tMs: number, pos: Vec2, pressure: number): PipelineSample {
		return { tMs, pos: { ...pos }, pressure };
	}
}

export class RadialFollowFilter implements OtdFilter {
	readonly id: string;
	readonly label: string;
	readonly position = "pre" as const;
	readonly isAsync = false;
	readonly frequencyHz = 0;
	private readonly rOuter: number;
	private readonly rInner: number;
	private readonly smoothCoef: number;
	private readonly knScale: number;
	private readonly leakCoef: number;
	private readonly mmScaleX: number;
	private readonly mmScaleY: number;
	private readonly xOffset: number;
	private readonly scaleComp: number;
	private cursorMm: Vec2 = { x: Number.NaN, y: Number.NaN };
	private lastMs = -1e9;

	constructor(opts: {
		id?: string;
		label?: string;
		outerRadiusMm?: number;
		innerRadiusMm?: number;
		smoothingCoef?: number;
		softKneeScale?: number;
		leakCoef?: number;
		spec?: TabletSpec;
	} = {}) {
		this.rInner = Math.max(0, opts.innerRadiusMm ?? 0);
		this.rOuter = Math.max(this.rInner + 0.0001, opts.outerRadiusMm ?? 1.0);
		this.smoothCoef = Math.min(1, Math.max(0.0001, opts.smoothingCoef ?? 0.95));
		this.knScale = Math.min(100, Math.max(0, opts.softKneeScale ?? 1.0));
		this.leakCoef = Math.min(1, Math.max(0, opts.leakCoef ?? 0));
		const spec = opts.spec ?? DECO_MW_SPEC;
		this.mmScaleX = spec.widthMm / spec.maxX;
		this.mmScaleY = spec.heightMm / spec.maxY;
		this.id = opts.id ?? `radial-follow-r${this.rOuter}`;
		this.label = opts.label ?? `Radial Follow (outer=${this.rOuter}mm, c=${this.smoothCoef})`;
		if (this.knScale > 0.0001) {
			this.xOffset = this.knScale * Math.log(this.inverseTanh(Math.exp(-1 / this.knScale)));
			const e = Math.exp(this.xOffset / this.knScale);
			const th = Math.tanh(e);
			this.scaleComp = (e - e * th * th) / th;
		} else {
			this.xOffset = -1;
			this.scaleComp = 1;
		}
	}

	private inverseTanh(x: number): number {
		return 0.5 * Math.log((1 + x) / (1 - x));
	}
	private kneeFunc(x: number): number {
		if (x < -3) return x;
		if (x < 3) return Math.log(Math.tanh(Math.exp(x)));
		return 0;
	}
	private kneeScaled(x: number): number {
		return this.knScale > 0.0001 ? this.knScale * this.kneeFunc(x / this.knScale) + 1 : x > 0 ? 1 : 1 + x;
	}
	private deltaFn(dist: number): number {
		if (dist <= this.rInner) return 0;
		const span = this.rOuter - this.rInner;
		const u = ((dist - this.rInner) / span) * (this.smoothCoef / this.scaleComp);
		const leaked = this.kneeScaled(u + this.xOffset) * (1 - this.leakCoef) + u * this.leakCoef * this.scaleComp;
		return dist - span * leaked - this.rInner;
	}

	reset(): void {
		this.cursorMm = { x: Number.NaN, y: Number.NaN };
		this.lastMs = -1e9;
	}

	consume(tMs: number, pos: Vec2, pressure: number): PipelineSample {
		const target = { x: pos.x * this.mmScaleX, y: pos.y * this.mmScaleY };
		if (!Number.isFinite(this.cursorMm.x) || tMs - this.lastMs >= 50) {
			this.cursorMm = { ...target };
		} else {
			const dx = target.x - this.cursorMm.x;
			const dy = target.y - this.cursorMm.y;
			const d = Math.hypot(dx, dy);
			if (d > 1e-9) {
				const step = this.deltaFn(d);
				this.cursorMm = { x: this.cursorMm.x + (dx / d) * step, y: this.cursorMm.y + (dy / d) * step };
			}
		}
		this.lastMs = tMs;
		return {
			tMs,
			pos: { x: this.cursorMm.x / this.mmScaleX, y: this.cursorMm.y / this.mmScaleY },
			pressure,
		};
	}
}

export class ChatterExterminatorFilter implements OtdFilter {
	readonly id: string;
	readonly label: string;
	readonly position: "pre" | "post";
	readonly isAsync = false;
	readonly frequencyHz = 0;
	private readonly strength: number;
	private lastPos: Vec2 = { x: 0, y: 0 };

	constructor(opts: { id?: string; label?: string; position: "pre" | "post"; strength: number }) {
		this.position = opts.position;
		this.strength = opts.strength;
		this.id = opts.id ?? `chatter-ext-${opts.position}-s${opts.strength}`;
		this.label = opts.label ?? `Chatter Exterminator ${opts.position === "pre" ? "SMOOTH" : "RAW"} (${opts.strength})`;
	}

	reset(): void {
		this.lastPos = { x: 0, y: 0 };
	}

	consume(tMs: number, pos: Vec2, pressure: number): PipelineSample {
		const dx = pos.x - this.lastPos.x;
		const dy = pos.y - this.lastPos.y;
		const dist = Math.hypot(dx, dy);
		const fn = Math.pow((-dist + (this.strength - 1.7)) / 1.96, 19) + 15;
		const wm = Math.min(1, Math.max(0, 0.9 / Math.max(0, fn + 15)));
		this.lastPos = { x: this.lastPos.x + dx * wm, y: this.lastPos.y + dy * wm };
		return { tMs, pos: { ...this.lastPos }, pressure };
	}
}

export class HawkuNoiseReductionFilter implements OtdFilter {
	readonly id: string;
	readonly label: string;
	readonly position = "pre" as const;
	readonly isAsync = false;
	readonly frequencyHz = 0;
	private readonly samples: number;
	private readonly thresholdMm: number;
	private readonly mmScaleX: number;
	private readonly mmScaleY: number;
	private ring: Vec2[] = [];
	private outMm: Vec2 = { x: 0, y: 0 };

	constructor(opts: { id?: string; samples?: number; thresholdMm?: number; spec?: TabletSpec } = {}) {
		this.samples = Math.min(20, Math.max(1, opts.samples ?? 10));
		this.thresholdMm = Math.min(10, Math.max(0, opts.thresholdMm ?? 0.5));
		this.id = opts.id ?? `hawku-nr-b${this.samples}-t${this.thresholdMm}`;
		this.label = `Hawku Noise Reduction (buf=${this.samples}, thr=${this.thresholdMm}mm)`;
		const spec = opts.spec ?? DECO_MW_SPEC;
		this.mmScaleX = spec.widthMm / spec.maxX;
		this.mmScaleY = spec.heightMm / spec.maxY;
	}

	reset(): void {
		this.ring = [];
		this.outMm = { x: 0, y: 0 };
	}

	consume(tMs: number, pos: Vec2, pressure: number): PipelineSample {
		const pt = { x: pos.x * this.mmScaleX, y: pos.y * this.mmScaleY };
		this.ring.push(pt);
		if (this.ring.length > this.samples) this.ring.shift();
		if (this.ring.length < this.samples) {
			this.outMm = pt;
			return { tMs, pos: { x: pt.x / this.mmScaleX, y: pt.y / this.mmScaleY }, pressure };
		}
		let cx = 0;
		let cy = 0;
		for (const p of this.ring) {
			cx += p.x;
			cy += p.y;
		}
		cx /= this.ring.length;
		cy /= this.ring.length;
		const cand = { x: cx, y: cy };
		let denom = 0;
		for (const p of this.ring) denom += 1 / Math.max(0.001, dist2(cand, p));
		let nx = 0;
		let ny = 0;
		for (const p of this.ring) {
			const w = 1 / Math.max(0.001, dist2(cand, p));
			nx += (p.x * w) / denom;
			ny += (p.y * w) / denom;
		}
		this.outMm = { x: nx, y: ny };
		const dist = dist2(pt, this.outMm);
		const maxD = this.thresholdMm * 2;
		if (dist > this.thresholdMm && maxD > this.thresholdMm) {
			const ratio = (dist - this.thresholdMm) / (maxD - this.thresholdMm);
			if (ratio >= 1) {
				this.ring = this.ring.map(() => ({ ...pt }));
				this.outMm = { ...pt };
			} else {
				this.ring = this.ring.map((p) => ({ x: p.x + (pt.x - p.x) * ratio, y: p.y + (pt.y - p.y) * ratio }));
				this.outMm = { x: this.outMm.x + (pt.x - this.outMm.x) * ratio, y: this.outMm.y + (pt.y - this.outMm.y) * ratio };
			}
		}
		return { tMs, pos: { x: this.outMm.x / this.mmScaleX, y: this.outMm.y / this.mmScaleY }, pressure };
	}
}
