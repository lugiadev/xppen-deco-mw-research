// origin: new — synthetic ground truth, with an analytic position so error is measurable.
//
// The captures can tell you cadence, freshness and jitter. They cannot tell you positional error,
// because nobody recorded where the pen actually was. That needs a trajectory whose position at any
// instant is a closed-form function, a digitiser that samples it, and an emitter that only ever sees
// the samples. Everything derived from this file is labelled SYNTHETIC.
//
// The digitiser model is deliberately dull: periodic frames at 4.74 ms with uniform timing jitter,
// value quantised to 1/200 mm, no smoothing, no interpolation, no scan smear. It is a source, not a
// claim about the AT32's partner chip.

export interface Apex {
	/** Microseconds. */
	tUs: number;
	/** Raw-unit position of the turning point. */
	x: number;
	y: number;
	/** Unit direction of travel into the apex. */
	dx: number;
	dy: number;
}

export interface Truth {
	id: string;
	note: string;
	durUs: number;
	/** Raw units at instant t. */
	pos(tUs: number): { x: number; y: number };
	pressure(tUs: number): number;
	type(tUs: number): number;
	apexes: Apex[];
}

const U = 200;
const mm = (v: number): number => v * U;

function tri(p: number): number {
	const f = p - Math.floor(p);
	return f < 0.5 ? f * 2 : 2 - f * 2;
}

function smoothstep(t: number): number {
	const x = t < 0 ? 0 : t > 1 ? 1 : t;
	return x * x * (3 - 2 * x);
}

function mulberry32(seed: number): () => number {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

export function trajectories(): Truth[] {
	const out: Truth[] = [];

	// 500 mm/s straight line, 190 mm of travel. The easy case every estimator should win.
	{
		const t0 = 20;
		const v = 0.5; // mm per ms
		out.push({
			id: "lineFast",
			note: "straight line, 500 mm/s, constant velocity",
			durUs: 380_000,
			pos: (t) => ({ x: mm(t0 + v * (t / 1000)), y: mm(63.5) }),
			pressure: () => 1200,
			type: () => 0xa1,
			apexes: [],
		});
	}

	// 60 mm/s: slow enough that the frame interval is not the dominant error.
	{
		const v = 0.06;
		out.push({
			id: "lineSlow",
			note: "straight line, 60 mm/s",
			durUs: 1_500_000,
			pos: (t) => ({ x: mm(20 + v * (t / 1000)), y: mm(40) }),
			pressure: () => 800,
			type: () => 0xa1,
			apexes: [],
		});
	}

	// Constant-curvature circle at 800 mm/s: 21 333 mm/s² of centripetal acceleration, no reversal.
	{
		const r = 30;
		const omega = 800 / (r * 1e6); // rad per µs: 800 mm/s on a 30 mm radius = 26.7 rad/s
		out.push({
			id: "arc",
			note: "circle r=30 mm at 800 mm/s (a = v²/r = 21 333 mm/s²)",
			durUs: 1_500_000,
			pos: (t) => {
				const a = omega * t;
				return { x: mm(101.6 + r * Math.cos(a)), y: mm(63.5 + r * Math.sin(a)) };
			},
			pressure: () => 1500,
			type: () => 0xa1,
			apexes: [],
		});
	}

	// Triangle wave: an exact, frequent, total reversal of direction. 600 mm/s, 40 mm legs.
	{
		const legMs = 66.6667;
		const x0 = 60;
		const amp = 40;
		const periodMs = legMs * 2;
		const durUs = 1_500_000;
		const apexes: Apex[] = [];
		for (let k = 0; k * legMs < durUs / 1000; k++) {
			if (k === 0) continue;
			const tMs = k * legMs;
			const up = k % 2 === 1;
			apexes.push({
				tUs: tMs * 1000,
				x: mm(up ? x0 + amp : x0),
				y: mm(70),
				dx: up ? 1 : -1,
				dy: 0,
			});
		}
		out.push({
			id: "reversal",
			note: "triangle wave, 600 mm/s, exact 180° reversals every 66.7 ms",
			durUs,
			pos: (t) => ({ x: mm(x0 + amp * tri(t / 1000 / periodMs)), y: mm(70) }),
			pressure: () => 1800,
			type: () => 0xa1,
			apexes,
		});
	}

	// A flick that stops dead: peak 2250 mm/s, then zero. The stop is the hardest extrapolation case.
	{
		const dur = 80_000;
		out.push({
			id: "flick",
			note: "smoothstep flick, peak 2250 mm/s, hard stop at 80 ms",
			durUs: 300_000,
			pos: (t) => ({
				x: mm(30 + 120 * smoothstep(t < 0 ? 0 : Math.min(1, t / dur))),
				y: mm(50 + 10 * smoothstep(t < 0 ? 0 : Math.min(1, t / dur))),
			}),
			pressure: () => 2400,
			type: () => 0xa1,
			apexes: [{ tUs: dur, x: mm(150), y: mm(60), dx: 1, dy: 0.083 }],
		});
	}

	// Stationary with measurement noise: prediction amplifies noise, hold does not.
	{
		const rnd = mulberry32(7);
		const n: number[] = [];
		for (let i = 0; i < 20_000; i++) n.push(rnd() + rnd() + rnd() - 1.5);
		out.push({
			id: "hoverNoise",
			note: "stationary, triangular noise σ≈0.5 raw unit",
			durUs: 1_200_000,
			pos: (t) => ({ x: mm(100) + n[Math.floor(t / 100) % n.length]!, y: mm(60) + n[(Math.floor(t / 100) + 5) % n.length]! }),
			pressure: () => 0,
			type: () => 0xa0,
			apexes: [],
		});
	}

	// Tightening spiral: curvature rises without bound, no reversal to detect. Angular rate is the
	// integral of v/r, not v·t/r — the latter is a discontinuous path and a broken test fixture.
	{
		const dur = 1_200_000;
		const r0 = 40;
		const r1 = 6;
		const v = 900 / 1e6; // mm per µs
		out.push({
			id: "spiral",
			note: "spiral r 40→6 mm at 900 mm/s, curvature rising",
			durUs: dur,
			pos: (t) => {
				const u = Math.min(1, Math.max(0, t / dur));
				const r = r0 + (r1 - r0) * u;
				const theta = -(v * dur) / (r1 - r0) * Math.log(1 + ((r1 - r0) * u) / r0);
				return { x: mm(101.6 + r * Math.cos(theta)), y: mm(63.5 + r * Math.sin(theta)) };
			},
			pressure: () => 1100,
			type: () => 0xa1,
			apexes: [],
		});
	}

	// Step and hold: 20 mm jumps every 100 ms, then perfectly still. Infinite acceleration; every
	// predictor is wrong here, and the jump never leaves the active area so no clamp contaminates it.
	{
		const dur = 1_500_000;
		const apexes: Apex[] = [];
		for (let k = 0; k < 9; k++) apexes.push({ tUs: k * 100_000, x: mm(40 + k * 20), y: mm(80), dx: 1, dy: 0 });
		out.push({
			id: "steps",
			note: "20 mm jumps every 100 ms from x=40 to x=200 mm, then perfectly still",
			durUs: dur,
			pos: (t) => ({ x: mm(40 + Math.min(8, Math.floor(t / 100_000)) * 20), y: mm(80) }),
			pressure: () => 2000,
			type: () => 0xa1,
			apexes,
		});
	}

	return out;
}

export interface SampleOptions {
	/** Mean interval between complete frames, µs. Measured on the captures: 4.74 ms. */
	periodUs?: number;
	/** Uniform timing jitter, ± µs. */
	jitterUs?: number;
	/**
	 * Draw the interval from this observed multiset instead of a period + jitter model. A real capture
	 * is the only thing that says what the digitiser's cadence actually looks like, and a synthetic
	 * input that runs at a tidier cadence than the hardware is a synthetic result.
	 */
	gapsUs?: number[];
	seed?: number;
}

/**
 * Turn a trajectory into the frames a digitiser would deliver. The value at frame time t is the
 * truth at t, quantised. No smoothing, no lag, no interpolation: this is the source, not the model.
 */
export function sampleTrajectory(truth: Truth, opts: SampleOptions = {}) {
	const periodUs = opts.periodUs ?? 4740;
	const jitterUs = opts.jitterUs ?? 400;
	const rnd = mulberry32(opts.seed ?? 11);
	const pool = opts.gapsUs && opts.gapsUs.length ? opts.gapsUs : null;
	const samples: { tUs: number; x: number; y: number; pressure: number; tiltX: number; tiltY: number; type: number }[] = [];
	let t = Math.floor(rnd() * periodUs);
	while (t < truth.durUs) {
		const p = truth.pos(t);
		const pressure = truth.pressure(t);
		samples.push({
			tUs: t,
			x: Math.round(p.x),
			y: Math.round(p.y),
			pressure: pressure & 0x1fff,
			tiltX: 0x20,
			tiltY: 0x24,
			type: truth.type(t),
		});
		const step = pool
			? pool[Math.floor(rnd() * pool.length)]!
			: periodUs + Math.round((rnd() * 2 - 1) * jitterUs);
		t = Math.max(t + 1, t + step);
	}
	return samples;
}
