// origin: new — damage injection for the parser comparison.
//
// Three damage kinds, each standing for a physically different event on the USART2 line:
//
//   charDrop   one character is lost. An overrun on the shift register, a framing error the ISR does
//              not count, or a corrupted stop bit all look like this: the byte never reaches the
//              ring, everything after it slides one position earlier in the frame.
//   frameDrop  the whole frame is absent. This is the panel not sending — mechanism (a).
//   truncate   the frame stops after j bytes and the next frame follows immediately. This is the
//              panel abandoning a frame mid-transfer, which mechanism (a) also predicts.
//
// A lost character is not the same event as a corrupted byte. A corrupted byte keeps the frame ten
// bytes long and is invisible to every parser here, because the frame has no checksum: it is a
// plausible-looking report with wrong numbers. The task's mechanism (b) is the *lost* character,
// which is the only one the framing can detect. `corrupt` is provided anyway so the dossier can say
// what it costs and why no parser in this trade space can fix it.

export type DamageKind = "charDrop" | "frameDrop" | "truncate" | "corrupt";

export interface Damage {
	kind: DamageKind;
	/** byte offset in the serialised stream */
	at: number;
	/** truncate only: how many bytes of the frame survive, 0..9 */
	keep?: number;
}

export function applyDamage(bytes: Uint8Array, d: Damage): Uint8Array {
	switch (d.kind) {
		case "charDrop":
			return concat(bytes.subarray(0, d.at), bytes.subarray(d.at + 1));
		case "frameDrop": {
			const off = d.at - (d.at % 10);
			return concat(bytes.subarray(0, off), bytes.subarray(off + 10));
		}
		case "truncate": {
			const off = d.at - (d.at % 10);
			const keep = d.keep ?? 5;
			return concat(
				bytes.subarray(0, off + 1 + keep),
				bytes.subarray(off + 10),
			);
		}
		case "corrupt": {
			const out = bytes.slice();
			out[d.at] = out[d.at]! ^ 0xff;
			return out;
		}
	}
}

function concat(a: Uint8Array, b: Uint8Array): Uint8Array {
	const out = new Uint8Array(a.length + b.length);
	out.set(a, 0);
	out.set(b, a.length);
	return out;
}

/** Deterministic PRNG so every number in the dossier is a function of (stream, seed). */
export class Rng {
	private s: number;
	constructor(seed: number) {
		this.s = seed >>> 0 || 0x9e3779b9;
	}
	next(): number {
		let x = this.s;
		x ^= x << 13;
		x >>>= 0;
		x ^= x >>> 17;
		x ^= x << 5;
		x >>>= 0;
		this.s = x;
		return x / 0x100000000;
	}
	/** Index in [0,n) drawn by repeated trials, so the draw is a function of (seed, p) only. */
	bernoulli(p: number): boolean {
		return this.next() < p;
	}
}

/**
 * Bernoulli single-character loss over a whole stream. Each byte independently is lost with
 * probability `p`. That is the model mechanism (b) needs: a memoryless channel error.
 */
export function charLoss(bytes: Uint8Array, p: number, rng: Rng): Uint8Array {
	const keep = new Uint8Array(bytes.length);
	let n = 0;
	for (let i = 0; i < bytes.length; i++) {
		if (!rng.bernoulli(p)) keep[n++] = bytes[i]!;
	}
	return keep.subarray(0, n);
}

/**
 * Burst loss with a recovery profile: a byte is lost, and for the next `window` bytes the loss
 * probability is `base + burstP * decay^k`. This is the other way mechanism (b) could produce the
 * measured 14 ms hazard decay — not a channel error, but a channel error *while a state is bad*.
 * It is expressed here so the dossier can say what the shape requires rather than only what it
 * excludes.
 */
export function charLossBursty(
	bytes: Uint8Array,
	cfg: { base: number; burstRate: number; burstP: number; window: number; decay: number },
	rng: Rng,
): { out: Uint8Array; orig: Int32Array; events: number; inBurst: number } {
	const keep = new Uint8Array(bytes.length);
	const orig = new Int32Array(bytes.length);
	let n = 0;
	let hot = 0;
	let used = 0;
	let events = 0;
	let inBurst = 0;
	for (let i = 0; i < bytes.length; i++) {
		let p = cfg.base;
		if (hot > 0) {
			// The decay is quoted per *slot* (10 bytes), not per byte: the measured hazard is a
			// function of frames since the last hole, so a per-byte decay would not be comparable.
			p = Math.min(1, cfg.base + cfg.burstP * cfg.decay ** Math.floor(used / 10));
			hot--;
			used++;
			inBurst++;
		} else if (rng.bernoulli(cfg.burstRate)) {
			p = Math.min(1, cfg.base + cfg.burstP);
			hot = cfg.window - 1;
			used = 0;
			events++;
			inBurst++;
		}
		if (rng.bernoulli(p)) continue;
		keep[n] = bytes[i]!;
		orig[n] = i;
		n++;
	}
	return { out: keep.subarray(0, n), orig: orig.subarray(0, n), events, inBurst };
}

/**
 * `charLoss` with provenance: `orig[i]` is the offset in the undamaged stream that kept byte `i`
 * came from. Without it a caller can see that a report was emitted but not which frame slot it
 * landed in, and a phantom that fills a slot looks the same as a good report.
 */
export function charLossTracked(
	bytes: Uint8Array,
	p: number,
	rng: Rng,
): { out: Uint8Array; orig: Int32Array; dropped: number } {
	const keep = new Uint8Array(bytes.length);
	const orig = new Int32Array(bytes.length);
	let n = 0;
	for (let i = 0; i < bytes.length; i++) {
		if (rng.bernoulli(p)) continue;
		keep[n] = bytes[i]!;
		orig[n] = i;
		n++;
	}
	return { out: keep.subarray(0, n), orig: orig.subarray(0, n), dropped: bytes.length - n };
}

/** Single-character drop with provenance. */
export function charDropTracked(
	bytes: Uint8Array,
	at: number,
): { out: Uint8Array; orig: Int32Array } {
	const out = new Uint8Array(bytes.length - 1);
	const orig = new Int32Array(bytes.length - 1);
	let n = 0;
	for (let i = 0; i < bytes.length; i++) {
		if (i === at) continue;
		out[n] = bytes[i]!;
		orig[n] = i;
		n++;
	}
	return { out, orig };
}
