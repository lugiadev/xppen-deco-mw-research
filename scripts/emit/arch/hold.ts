// origin: new — architecture B: newest-sample hold.
//
// The endpoint is re-armed from the completion interrupt, so a report leaves every 1 ms instead of
// every 4.7 ms. Nothing new is measured: the payload is a verbatim copy of the newest complete
// frame. Reports/s goes to 1000, distinct payloads/s stays at the frame rate. The cost is freshness:
// the mean age of the information in a held report is the mean of a sawtooth over one frame period.

import type { Emitter, Emit, Sample } from "../types";
import { type History, copyEmit, defaults, push, staleGuard } from "./common";

export class Hold implements Emitter {
	readonly id = "B-hold";
	readonly ramBytes = 96;

	private h: History = { s0: null, s1: null, s2: null };
	private cfg = defaults();
	private lastSent = -1;

	onSample(s: Sample): void {
		push(this.h, s);
	}

	onOpportunity(slotUs: number): Emit | null {
		const s = this.h.s2;
		if (s === null) return null;
		const stale = staleGuard(slotUs, s, this.cfg.staleUs);
		if (stale) {
			// One out-of-range report is enough; repeating it costs nothing but it also says nothing.
			if (this.lastSent === 1) return null;
			this.lastSent = 1;
			return stale;
		}
		this.lastSent = 0;
		return copyEmit(slotUs, s);
	}
}
