// origin: new
// Motion statistics from the real captures: how fast the pen actually moves and how hard it
// actually turns. Every estimator's exchange rate is stated in these numbers, so they have to come
// from the device rather than from a textbook.
import { MM_PER_COUNT } from "./consts";
import { dist, type Dist } from "./emitter";
import type { Series } from "./series";

export interface MotionStats {
	speedMmS: Dist;
	accelMmS2: Dist;
	/** fraction of consecutive triples that turn more than 90 degrees */
	reversalFraction: number;
	/** fraction of samples where the pen is essentially still (< 20 mm/s) */
	stillFraction: number;
}

export function motionStats(s: Series): MotionStats {
	const p = s.samples;
	const speeds: number[] = [];
	const accels: number[] = [];
	let reversals = 0;
	let turns = 0;
	for (let i = 1; i + 1 < p.length; i++) {
		const a = p[i - 1]!;
		const b = p[i + 1]!;
		const dt = b.tMs - a.tMs;
		if (dt <= 0 || dt > s.periodMs * 3) continue;
		const vx = ((b.x - a.x) * MM_PER_COUNT * 1000) / dt;
		const vy = ((b.y - a.y) * MM_PER_COUNT * 1000) / dt;
		speeds.push(Math.hypot(vx, vy));
	}
	for (let i = 1; i + 2 < p.length; i++) {
		const dt1 = p[i]!.tMs - p[i - 1]!.tMs;
		const dt2 = p[i + 2]!.tMs - p[i + 1]!.tMs;
		if (dt1 <= 0 || dt2 <= 0 || dt1 > s.periodMs * 3 || dt2 > s.periodMs * 3) continue;
		const v1x = (p[i]!.x - p[i - 1]!.x) * MM_PER_COUNT * 1000 / dt1;
		const v1y = (p[i]!.y - p[i - 1]!.y) * MM_PER_COUNT * 1000 / dt1;
		const v2x = (p[i + 2]!.x - p[i + 1]!.x) * MM_PER_COUNT * 1000 / dt2;
		const v2y = (p[i + 2]!.y - p[i + 1]!.y) * MM_PER_COUNT * 1000 / dt2;
		const dtm = (dt1 + dt2) / 2 / 1000;
		accels.push(Math.hypot(v2x - v1x, v2y - v1y) / dtm);
		const n1 = Math.hypot(v1x, v1y);
		const n2 = Math.hypot(v2x, v2y);
		if (n1 > 1 && n2 > 1) {
			turns++;
			if ((v1x * v2x + v1y * v2y) / (n1 * n2) < -0.3) reversals++;
		}
	}
	return {
		speedMmS: dist(speeds),
		accelMmS2: dist(accels),
		reversalFraction: turns ? reversals / turns : 0,
		stillFraction: speeds.length ? speeds.filter((v) => v < 20).length / speeds.length : 1,
	};
}
