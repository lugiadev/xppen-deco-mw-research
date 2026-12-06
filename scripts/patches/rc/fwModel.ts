// origin: new — a bit-faithful model of the RC image's emit path, for offline measurement.
//
// This is not a simulator of a tablet. It is a transcription of `scripts/patches/rc/emit.s` and
// `extrap.s` into integer arithmetic, and it exists so the benchmark measures **the algorithm that
// is in the binary** rather than a neighbouring one. Every branch below has a matching branch in
// the listing, and every divide is the same unsigned divide. `rc.test.ts` pins the arithmetic with
// hand-computed vectors so a drift here fails a test instead of quietly changing a result.
//
// What it does model, and no more:
//   * the 1 ms SOF tick as the only clock;
//   * one ring pop per tick, oldest first — `refresh` pops A, else B, and at most one lands;
//   * the cache, its stamp, `prevDt`/`prevX`/`prevY` and the 64-tick stale bound;
//   * the REAL / SYNTHETIC / STALE split and the 4/2/1 divider;
//   * `rc_extrap`'s four gates, its Q8 arithmetic and its clamps.
// What it does not model: the panel's own scan, the ring's physical depth, USB scheduling jitter on
// the host side, or anything about the descriptor. Reports are assumed accepted on the frame they
// are armed on, and to reach the host one frame later.

export type Kind = "REAL" | "SYNTHETIC" | "STALE";
export type Branch = "held" | "extrap";

/** State-block offsets, 0x200046E0. Mirrors the comment block in `emit.s`. */
export const STA = {
	mode: 0x00,
	prevDt: 0x01,
	sofTick: 0x02,
	lastEmit: 0x04,
	cacheValid: 0x06,
	cacheTick: 0x08,
	cache: 0x0c,
	prevX: 0x18,
	prevY: 0x1a,
	magic: 0x1c,
} as const;

/** The transport domain, 203.2 x 127.0 mm at 200 counts/mm. Measured maxima in the captures were
 * 33078 and 19950; these are the panel's mechanical edges, and they are what `extrap.s` clamps to. */
export const X_MAX = 40640;
export const Y_MAX = 25400;
/** The distance bound, in wire counts: 800 / 200 = 4 mm. */
export const BOUND_COUNTS = 800;
/** One nominal report period, in whole SOF ticks (4.716 ms rounded). */
export const HORIZON_TICKS = 5;
/** Intervals longer than this are a stall, not a velocity: 1.6 x 4.716 ms = 7.5 ms. */
export const GAP_MAX_TICKS = 7;
/** Stale bound from the emitter: 64 ticks. */
export const STALE_TICKS = 64;

export interface Arrival {
	/** Host completion time of the report, ms since the window's first report. */
	tMs: number;
	/** The 12 bytes the panel sent. Never modified: copies are edited, never the source. */
	raw: Uint8Array;
}

export interface Emit {
	/** SOF tick the report was queued on. */
	tick: number;
	/** Tick the host has it: one frame later. */
	arrive: number;
	kind: Kind;
	branch: Branch;
	bytes: Uint8Array;
	/** The instant the value claims to describe, in ticks. */
	claim: number;
	/** Age of the cached sample behind the value, in ticks. */
	ageMs: number;
}

export const u16 = (b: Uint8Array, o: number): number => b[o]! | (b[o + 1]! << 8);

export const writeU16 = (b: Uint8Array, o: number, v: number): void => {
	b[o] = v & 0xff;
	b[o + 1] = (v >> 8) & 0xff;
};

export const xOf = (b: Uint8Array): number => u16(b, 2);
export const yOf = (b: Uint8Array): number => u16(b, 4);

export interface Snap {
	prevDt: number;
	lastEmit: number;
	cacheValid: boolean;
	cacheTick: number;
	prevX: number;
	prevY: number;
	cache: Uint8Array;
	/** Index of the first arrival the driver had not yet pushed onto the ring. */
	next: number;
	/** Arrivals already on the ring and not yet popped. Depth is 0 or 1 in every capture. */
	queue: Arrival[];
}

/** The emit path, one method per basic block in the listing. */
export class Machine {
	prevDt = 0;
	lastEmit = 0;
	cacheValid = false;
	cacheTick = 0;
	prevX = 0;
	prevY = 0;
	cache = new Uint8Array(12);
	sofTick = 0;

	constructor(readonly mode: number) {}

	snapshot(next: number, queue: Arrival[]): Snap {
		return {
			prevDt: this.prevDt,
			lastEmit: this.lastEmit,
			cacheValid: this.cacheValid,
			cacheTick: this.cacheTick,
			prevX: this.prevX,
			prevY: this.prevY,
			cache: this.cache.slice(),
			next,
			queue: queue.slice(),
		};
	}

	restore(s: Snap): { next: number; queue: Arrival[] } {
		this.prevDt = s.prevDt;
		this.lastEmit = s.lastEmit;
		this.cacheValid = s.cacheValid;
		this.cacheTick = s.cacheTick;
		this.prevX = s.prevX;
		this.prevY = s.prevY;
		this.cache = s.cache.slice();
		return { next: s.next, queue: s.queue.slice() };
	}

	/** `capture` in `emit.s`: the sample being replaced becomes the previous one. */
	capture(raw: Uint8Array): void {
		if (this.cacheValid) {
			this.prevDt = Math.min((this.sofTick - this.cacheTick) & 0xffff, 255);
			this.prevX = xOf(this.cache);
			this.prevY = yOf(this.cache);
		} else {
			this.prevDt = 0;
		}
		this.cache.set(raw);
		this.cacheTick = this.sofTick & 0xffff;
		this.cacheValid = true;
	}

	/**
	 * `rc_extrap` in `extrap.s`. Edits bytes 2..5 of `out` and returns which branch ran. `out` is
	 * the caller's copy of the cache, so a declined prediction leaves it byte-identical.
	 */
	extrap(out: Uint8Array, age: number): Branch {
		const dt = this.prevDt;
		if (dt < 1 || dt > GAP_MAX_TICKS) return "held";
		if (age === 0) return "held";
		const tau = Math.min(age, HORIZON_TICKS);
		const x = xOf(out);
		const y = yOf(out);
		const dx = x - this.prevX;
		const dy = y - this.prevY;
		const l1 = (dx < 0 ? -dx : dx) + (dy < 0 ? -dy : dy);
		if (l1 * 5 < dt * 8) return "held";
		const q = ((tau << 8) / dt) | 0;
		let ex = (dx * q) >> 8;
		let ey = (dy * q) >> 8;
		const m = (ex < 0 ? -ex : ex) + (ey < 0 ? -ey : ey);
		if (m > BOUND_COUNTS) {
			const s = ((BOUND_COUNTS << 8) / m) | 0;
			ex = (ex * s) >> 8;
			ey = (ey * s) >> 8;
		}
		const nx = x + ex;
		const ny = y + ey;
		writeU16(out, 2, nx < 0 ? 0 : nx > X_MAX ? X_MAX : nx);
		writeU16(out, 4, ny < 0 ? 0 : ny > Y_MAX ? Y_MAX : ny);
		return "extrap";
	}

	/** One SOF tick. `arrived` is the ring record this tick's pop returned, or null. */
	step(t: number, arrived: Arrival | null): Emit | null {
		this.sofTick = t & 0xffff;
		const mode = this.mode;

		// mode 0 and 4: stock's own gate and drain. No cache read, no extrapolation, no divider.
		if ((mode & 3) === 0) {
			if (!arrived) return null;
			return {
				tick: t,
				arrive: t + 1,
				kind: "REAL",
				branch: "held",
				bytes: arrived.raw.slice(),
				claim: t,
				ageMs: 0,
			};
		}

		let fresh = false;
		if (arrived) {
			this.capture(arrived.raw);
			fresh = true;
		}

		const period = 1 << (3 - (mode & 3));
		if (((t - this.lastEmit) & 0xffff) < period) return null;
		this.lastEmit = t & 0xffff;
		if (!this.cacheValid) return null;

		const age = (t - this.cacheTick) & 0xffff;
		const out = this.cache.slice();
		const base = { tick: t, arrive: t + 1, bytes: out, ageMs: age };

		if (age > STALE_TICKS) {
			out[1] = out[1]! & ~1; // loadStale: contact bit cleared, never extrapolated
			return { ...base, kind: "STALE", branch: "held", claim: this.cacheTick };
		}
		if (fresh) return { ...base, kind: "REAL", branch: "held", claim: this.cacheTick };

		const branch: Branch = (mode & 4) === 0 ? this.extrap(out, age) : "held";
		const claim = branch === "extrap" ? this.cacheTick + Math.min(age, HORIZON_TICKS) : this.cacheTick;
		return { ...base, kind: "SYNTHETIC", branch, claim };
	}
}

export const tickOf = (tMs: number): number => Math.round(tMs);

export interface RunResult {
	emits: Emit[];
	/** snaps[t] is the state *before* tick t is pushed or stepped: identical in every stream that
	 * agrees with this one up to t. */
	snaps: (Snap | undefined)[];
}

/**
 * Drive one arrival train through the machine. At most one ring record is popped per tick, oldest
 * first — `refresh` pops ring A, else ring B, and returns as soon as one lands.
 */
export function runFw(arrivals: Arrival[], mode: number, lastTick?: number): RunResult {
	const m = new Machine(mode);
	const emits: Emit[] = [];
	const snaps: (Snap | undefined)[] = [];
	const queue: Arrival[] = [];
	let next = 0;
	const end = lastTick ?? (arrivals.length ? tickOf(arrivals.at(-1)!.tMs) : 0);
	for (let t = 0; t <= end; t++) {
		snaps[t] = m.snapshot(next, queue);
		while (next < arrivals.length && tickOf(arrivals[next]!.tMs) <= t) queue.push(arrivals[next++]!);
		const e = m.step(t, queue.length ? queue.shift()! : null);
		if (e) emits.push(e);
	}
	return { emits, snaps };
}

/**
 * The value the host is displaying at `atTick` in a stream that agrees with `base` up to `from`
 * but has the arrival at `skip` removed. Replays only the ticks around the removal, seeded from
 * `base.snaps[from]`; the caller passes the length needed to cover one divider period.
 */
export function replayWithout(
	base: RunResult,
	arrivals: Arrival[],
	mode: number,
	from: number,
	to: number,
	skip: number,
): Emit[] {
	const snap = base.snaps[from];
	if (!snap) return [];
	const m = new Machine(mode);
	const { next, queue } = m.restore(snap);
	const local: Arrival[] = arrivals.filter((_, i) => i !== skip && i >= next);
	const out: Emit[] = [];
	let idx = 0;
	for (let t = from; t <= to; t++) {
		while (idx < local.length && tickOf(local[idx]!.tMs) <= t) queue.push(local[idx++]!);
		const e = m.step(t, queue.length ? queue.shift()! : null);
		if (e) out.push(e);
	}
	return out;
}
