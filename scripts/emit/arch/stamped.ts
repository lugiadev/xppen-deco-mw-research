// origin: new — architecture F: the timestamp, as a wrapper rather than a competitor.
//
// Bytes 10 and 11 are zero in all 9 677 captured reports. A 16-bit millisecond counter in them
// makes every emitted report self-dating: the receiver can tell a held duplicate from a new sample,
// can see the age of what it is holding, and can re-time an interpolated or retro-filled report
// that would otherwise misrepresent itself as the present. It changes no cadence, no latency and no
// accuracy, and it costs two stores. It is the only change here that is strictly free.
//
// Wrap: 65 536 ms = 65.5 s. At the emitter's 1 kHz tick the field is unambiguous inside any window
// shorter than that; a receiver is expected to reconstruct a 64-bit time by observing wraps. The
// counter is not free-running — it is `claimUs`, the instant the payload asserts. A report that
// declares a past instant is legal and honest; a report that declares nothing is neither.

import type { Emitter, Emit, Sample } from "../types";

export class Stamped implements Emitter {
	readonly id: string;
	readonly ramBytes: number;

	constructor(private inner: Emitter) {
		this.id = `${inner.id}+F`;
		this.ramBytes = inner.ramBytes + 8;
	}

	onSample(s: Sample): void {
		this.inner.onSample(s);
	}

	onOpportunity(slotUs: number): Emit | null {
		const e = this.inner.onOpportunity(slotUs);
		if (e === null) return null;
		return { ...e, report: { ...e.report, aux: Math.floor(e.claimUs / 1000) & 0xffff } };
	}
}

/** Recover the claim instant a stamped report carries. The 1 ms tick is the only resolution there is. */
export function claimedMs(aux: number): number {
	return aux & 0xffff;
}
