// origin: new
// Shared coordinate, pipeline, and Deco MW geometry types for offline OTD host simulation.

export interface Vec2 {
	x: number;
	y: number;
}

export interface TabletSpec {
	name: string;
	widthMm: number;
	heightMm: number;
	maxX: number;
	maxY: number;
}

export interface OtdAreaSpec {
	tabletWidthMm: number;
	tabletHeightMm: number;
	tabletCenterXMm: number;
	tabletCenterYMm: number;
	rotationDeg: number;
	displayWidthPx: number;
	displayHeightPx: number;
	displayCenterXPx: number;
	displayCenterYPx: number;
	enableClipping: boolean;
}

export const DECO_MW_SPEC: TabletSpec = {
	name: "XP-Pen Deco MW (IT850B XHW-01, MI_02 12-byte)",
	widthMm: 203.2,
	heightMm: 127.0,
	maxX: 40640,
	maxY: 25400,
};

// Matches the active 16:9 custom tablet area (107.685 x 60.57281 mm @ 103.03615, 60.26008) on 1920x1080 without rotation.
export const OWNER_AREA_SPEC: OtdAreaSpec = {
	tabletWidthMm: 107.685,
	tabletHeightMm: 60.57281,
	tabletCenterXMm: 103.03615,
	tabletCenterYMm: 60.26008,
	rotationDeg: 0,
	displayWidthPx: 1920,
	displayHeightPx: 1080,
	displayCenterXPx: 960,
	displayCenterYPx: 540,
	enableClipping: true,
};

export interface PipelineSample {
	tMs: number;
	pos: Vec2;
	pressure: number;
}

export interface OtdFilter {
	readonly id: string;
	readonly label: string;
	readonly position: "pre" | "post";
	readonly isAsync: boolean;
	readonly frequencyHz: number;
	reset(): void;
	consume(tMs: number, pos: Vec2, pressure: number): PipelineSample | null;
	update?(tMs: number): PipelineSample | null;
}

export function rawToMm(raw: Vec2, spec: TabletSpec = DECO_MW_SPEC): Vec2 {
	return {
		x: raw.x * (spec.widthMm / spec.maxX),
		y: raw.y * (spec.heightMm / spec.maxY),
	};
}

export function mmToRaw(mm: Vec2, spec: TabletSpec = DECO_MW_SPEC): Vec2 {
	return {
		x: mm.x * (spec.maxX / spec.widthMm),
		y: mm.y * (spec.maxY / spec.heightMm),
	};
}

export function rawToPx(
	raw: Vec2,
	spec: TabletSpec = DECO_MW_SPEC,
	area: OtdAreaSpec = OWNER_AREA_SPEC,
): Vec2 {
	const mm = rawToMm(raw, spec);
	let dx = mm.x - area.tabletCenterXMm;
	let dy = mm.y - area.tabletCenterYMm;
	if (area.rotationDeg !== 0) {
		const rad = (area.rotationDeg * Math.PI) / 180;
		const c = Math.cos(rad);
		const s = Math.sin(rad);
		const rx = dx * c - dy * s;
		const ry = dx * s + dy * c;
		dx = rx;
		dy = ry;
	}
	let px = area.displayCenterXPx + dx * (area.displayWidthPx / area.tabletWidthMm);
	let py = area.displayCenterYPx + dy * (area.displayHeightPx / area.tabletHeightMm);
	if (area.enableClipping) {
		const minX = area.displayCenterXPx - area.displayWidthPx / 2;
		const maxX = area.displayCenterXPx + area.displayWidthPx / 2;
		const minY = area.displayCenterYPx - area.displayHeightPx / 2;
		const maxY = area.displayCenterYPx + area.displayHeightPx / 2;
		px = Math.min(maxX, Math.max(minX, px));
		py = Math.min(maxY, Math.max(minY, py));
	}
	return { x: px, y: py };
}

export function pxToMmScale(area: OtdAreaSpec = OWNER_AREA_SPEC): number {
	return area.displayWidthPx / area.tabletWidthMm;
}

export function dist2(a: Vec2, b: Vec2): number {
	return Math.hypot(a.x - b.x, a.y - b.y);
}

/** Exact replica of OpenTabletDriver AsyncPositionedPipelineElement.PenIsInRange() state. */
export class AsyncRangeTracker {
	private lastConsumeMs = Number.NaN;
	private reportMsAvg: number | null = null;

	reset(): void {
		this.lastConsumeMs = Number.NaN;
		this.reportMsAvg = null;
	}

	onConsume(tMs: number): void {
		if (Number.isFinite(this.lastConsumeMs)) {
			const consumeDelta = tMs - this.lastConsumeMs;
			if (consumeDelta < 150 && consumeDelta > 0) {
				this.reportMsAvg =
					this.reportMsAvg === null ? consumeDelta : this.reportMsAvg + (consumeDelta - this.reportMsAvg) * 0.1;
			}
		}
		this.lastConsumeMs = tMs;
	}

	inRange(tMs: number): boolean {
		if (!Number.isFinite(this.lastConsumeMs)) return false;
		const limit = this.reportMsAvg === null ? Number.POSITIVE_INFINITY : Math.max(3, this.reportMsAvg * 1.5);
		return tMs - this.lastConsumeMs < limit;
	}
}
