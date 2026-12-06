// origin: new — the framing engine the P1..P6 variants are built from.
//
// Every variant in this directory is one setting of this engine. Keeping them in one place makes the
// trade space legible: there are exactly six decisions in a 10-byte parser for a stream with no
// length field, no terminator and no checksum, and every parser is a point in that space.
//
//   discard    how many bytes go when a decision says "not a frame"
//                all  = `sub_8007108(1)` — stock's whole-buffer discard
//                1    = slide one byte forward
//   close      when a frame ends
//                count = at exactly 10 buffered bytes (only option with no length field)
//                header = at the next live header, whichever comes first
//   validate   what a frame has to prove
//                bit7  = buf[0] & 0x80 (the only check stock performs)
//                live  = bit7 and the 58-case table resolves a kind
//                clean = live, and no live header sits in bytes 1..9
//   confirm    how many independent header sightings a frame start needs
//                1, or 2 (a second header exactly FRAME_LEN later)
//   retry      decisions executed inside one ISR call (1 = one per byte arrival)
//   budget     resyncs allowed before falling back to a whole-buffer discard
//
// `confirm: 1` with `close: header` is the scheme that actually recovers a report after a lost
// character. `confirm: 2` is what makes it safe: a single payload byte that happens to be a live
// header value has to be followed by another one ten bytes later, which a real frame's next header
// will not be, because a real frame is ten bytes long.

import { emptyCounters, type Counters, type Emit, type Parser } from "./contract.ts";
import { A0_HEADER, FRAME_LEN, GATE_A, GATE_B, decode, kindFor } from "./geometry.ts";
import { Ring } from "./ring.ts";

export type Discard = "all" | "1";
export type Close = "count" | "header";
export type Validate = "bit7" | "live" | "clean";

export interface Settings {
	name: string;
	discard: Discard;
	close: Close;
	validate: Validate;
	confirm: 1 | 2;
	retry: number;
	budget: number;
	/** extra bytes of state beyond the ring + 0x30-byte context */
	stateBytes: number;
	/** keep the stock 0xA0 arm (gate A only, memcpy of 10, flush) */
	a0SourceArm?: boolean;
	/**
	 * True when an accepted frame ends with `sub_8007108(1)` — counter to zero and 0x100 bytes to
	 * zero — rather than by advancing a cursor past ten bytes. Behaviourally identical, wildly
	 * different in cost, and the difference is the whole point of the ring-policy row.
	 */
	flushOnAccept?: boolean;
	/**
	 * Runtime guard on the anchor test. When the service's don't-care bits are quiet, a live header
	 * inside a window can only be a real frame start, and anchoring recovers the collateral report.
	 * When they are not quiet, every window contains one and anchoring destroys the stream. The guard
	 * measures the collision rate over a window of accepted frames and switches the anchor off when
	 * it rises. It is the only setting here that is a safety mechanism rather than a framing one.
	 */
	guard?: { window: number; maxRate: number };
	/** what a guarded parser falls back to when the anchor is withdrawn; stock's flush is the safe one */
	fallbackDiscard?: Discard;
}


export class EngineParser implements Parser {
	readonly name: string;
	readonly counters: Counters = emptyCounters();
	readonly ring = new Ring();
	readonly s: Settings;
	state = 0;
	hsStep = 0;
	phase = 1;
	idSeen = 0;
	idle = 0;
	/** the resync budget remaining; refilled on every accepted frame */
	private budgetLeft: number;
	/** guard state: accepted frames seen in this window, and how many held a live header inside */
	private guardFrames = 0;
	private guardHits = 0;
	/** fail closed: a guarded parser starts with the anchor off and only earns it by measurement */
	private anchorOn = true;
	private discardNow: Discard;
	/** decisions taken in the current ISR call, for the worst-case latency report */
	maxSteps = 0;
	totalSteps = 0;

	constructor(s: Settings, state = 0) {
		this.s = s;
		this.name = s.name;
		this.state = state;
		this.anchorOn = s.guard === undefined;
		this.discardNow = s.discard;
		this.budgetLeft = s.budget;
		this.counters.stateBytes = 0x30 + s.stateBytes;
		this.counters.latencyBytes = GATE_B;
	}

	push(b: number, out: Emit[]): void {
		this.counters.bytesIn++;
		if (this.ring.push(b) < 0) return;
		let steps = 0;
		while (steps < this.s.retry) {
			if (!this.step(out)) break;
			steps++;
		}
		if (steps > this.maxSteps) this.maxSteps = steps;
		this.totalSteps += steps;
		if (this.ring.count > this.counters.peakHeld) this.counters.peakHeld = this.ring.count;
	}

	/** One decision. True when bytes went and another decision is due. */
	private step(out: Emit[]): boolean {
		const count = this.ring.count;
		if (count === 0) return false;
		const b0 = this.ring.at(0);

		// --- 0x08009914 LDRSB: bit 7 clear is a data byte, and a data byte at offset 0 is a discard
		this.counters.compares++;
		if (b0 < 0x80) return this.reject(1);

		// --- 0x0800992A gate A
		this.counters.compares++;
		if (count < GATE_A) return false;

		if (this.state !== 0) return this.handshake();

		// --- 0x080099A0 the 0xA0 arm: gate A only, then a 10-byte copy, then the buffer goes.
		this.counters.compares++;
		if (b0 === A0_HEADER && this.s.a0SourceArm !== false) {
			this.idSeen = 1;
			this.idle = 0;
			this.counters.dropped += count;
			if (this.s.flushOnAccept) {
				this.counters.flushes++;
				this.ring.clear();
			} else this.ring.drop(count);
			return true;
		}

		// --- the 58-case table at 0x080099F0. Stock consults it only after gate B; a variant that
		// claims header validation has to consult it before it has paid for ten bytes of buffer.
		const live = kindFor(b0) !== null;
		this.counters.compares++;
		if (!live && this.s.validate !== "bit7") return this.reject(1);

		// --- close test
		if (this.s.close === "header") {
			if (!live) return this.reject(1);
			const j = this.firstHeaderInside();
			// The guard observes the stream whether or not the anchor is currently allowed to act:
			// a guard that only watched while the anchor was on could never turn it back on.
			this.observeRing(j);
			if (this.anchorOn && j > 0) {
				// A header arrived before the tenth byte: the frame at the front is short. It cannot be
				// repaired — which byte went is unknowable without a length or a checksum — but the
				// stream resumes at j instead of being thrown away with it.
				if (this.s.confirm === 1) {
					this.counters.resyncs++;
					return this.reject(j);
				}
				// confirm 2: a payload byte can hold a live header value. Insist on a second sighting
				// FRAME_LEN further on before believing the candidate is a frame start. The wait is
				// bounded at j + FRAME_LEN + 1 bytes and never happens on a clean window.
				if (count >= j + FRAME_LEN + 1) {
					if (this.isHeaderAt(j + FRAME_LEN)) {
						this.counters.resyncs++;
						return this.reject(j);
					}
				} else {
					return false;
				}
			}
		} else {
			this.counters.compares++;
			if (count < GATE_B) return false;
			if (!live) return this.reject(1);
			if (this.s.validate === "clean" && this.firstHeaderInside() > 0) {
				// a live header inside the window means the ten-byte boundary is not a frame boundary
				return this.reject(1);
			}
		}

		// --- accept ---
		if (count < GATE_B) return false;
		const at = this.counters.bytesIn - count;
		out.push({ report: decode(b0, this.payload()), at, unverified: this.s.validate === "bit7" });
		this.counters.emits++;
		this.idle = 0;
		this.budgetLeft = this.s.budget;
		this.counters.dropped += FRAME_LEN;
		if (this.s.flushOnAccept) {
			this.counters.flushes++;
			this.ring.clear();
		} else this.ring.drop(FRAME_LEN);
		return true;
	}

	/** Index of the first live header in bytes 1..9, or -1. */
	private firstHeaderInside(): number {
		const n = Math.min(this.ring.count, FRAME_LEN);
		for (let i = 1; i < n; i++) {
			this.counters.compares++;
			const v = this.ring.at(i);
			if (v < 0x80) continue;
			if (kindFor(v) !== null || v === A0_HEADER) return i;
		}
		return -1;
	}

	/** Second sighting: a header exactly FRAME_LEN bytes after the candidate at `j`. */
	private isHeaderAt(i: number): boolean {
		if (i >= this.ring.count) return false;
		this.counters.compares++;
		const v = this.ring.at(i);
		return v >= 0x80 && (kindFor(v) !== null || v === A0_HEADER);
	}

	/**
	 * Fold one window into the guard. The anchor is safe exactly while a live header inside a window
	 * is rare, so the guard measures that rate and drops the anchor when it stops being rare. Without
	 * it, a service that drives its eight don't-care bits high turns P5 from the best parser in the
	 * set into the worst, and nothing in the stream announces the change.
	 */
	private observeRing(j: number): void {
		const g = this.s.guard;
		if (!g) return;
		this.guardFrames++;
		if (j > 0) this.guardHits++;
		if (this.guardFrames < g.window) return;
		this.anchorOn = this.guardHits / this.guardFrames <= g.maxRate;
		this.discardNow = this.anchorOn ? this.s.discard : (this.s.fallbackDiscard ?? this.s.discard);
		this.guardFrames = 0;
		this.guardHits = 0;
	}

	private reject(n: number): boolean {
		if (this.discardNow === "all") {
			// `sub_8007108(1)`: counter to zero and 0x100 bytes to zero, then resume on the next byte.
			this.counters.flushes++;
			this.ring.clear();
			return false;
		}
		if (this.budgetLeft <= 0) {
			this.counters.budgetExhausted++;
			this.counters.flushes++;
			this.ring.clear();
			return false;
		}
		this.budgetLeft--;
		this.counters.dropped += n;
		this.ring.drop(n);
		return true;
	}

	private handshake(): boolean {
		const count = this.ring.count;
		if (this.hsStep === 0) {
			if (count < 13) return false;
			this.hsStep = 1;
			this.counters.dropped += 13;
			this.ring.drop(13);
			return true;
		}
		if (count < 13) return false;
		if (this.ring.at(8) === 0 && this.phase === 1) this.phase = 2;
		else this.state = 0;
		this.counters.dropped += 13;
		this.ring.drop(13);
		return true;
	}

	private payload(): Uint8Array {
		const p = new Uint8Array(9);
		for (let i = 0; i < 9; i++) p[i] = this.ring.at(i + 1);
		return p;
	}

	reset(): void {
		this.ring.clear();
		this.ring.resetStats();
		this.idle = 0;
		this.budgetLeft = this.s.budget;
		this.maxSteps = 0;
		this.totalSteps = 0;
		this.guardFrames = 0;
		this.guardHits = 0;
		this.anchorOn = this.s.guard === undefined;
		this.discardNow = this.s.discard;
		const sb = this.counters.stateBytes;
		Object.assign(this.counters, emptyCounters(), { stateBytes: sb, latencyBytes: GATE_B });
	}
}


