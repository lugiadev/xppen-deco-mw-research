// origin: new — architecture A: the stock path, modelled faithfully.
//
// One report per digitiser frame, latched from the parse path and sent at the next free endpoint
// slot. Between frames the endpoint is left unarmed, so the host's IN token is answered with NAK
// and the poll is wasted. That wasted poll is the whole of the stock cadence limit and it is why
// 211 reports/s appear on a link that could carry 1000.

import type { Emitter, Emit, Sample } from "../types";
import { copyEmit, type History, push } from "./common";

export class Stock implements Emitter {
	readonly id = "A-stock";
	/** Sample history (3 × 7 words) + pending pointer + counters. Counted from the C struct. */
	readonly ramBytes = 96;

	private h: History = { s0: null, s1: null, s2: null };
	private pending: Sample | null = null;
	/** A second frame arriving before the first was sent. Counted, never silently merged. */
	overwritten = 0;

	onSample(s: Sample): void {
		push(this.h, s);
		if (this.pending !== null) this.overwritten++;
		this.pending = s;
	}

	onOpportunity(slotUs: number): Emit | null {
		const s = this.pending;
		if (s === null) return null;
		this.pending = null;
		return copyEmit(slotUs, s);
	}
}
