// origin: new — the endpoint and its 1 ms poll grid.
//
// One transfer descriptor, one report in flight, one opportunity per USB frame. A report accepted at
// slot `s` occupies the next frame and is stamped by the host at `s + 1000 µs`. That constant delay
// is real, it is identical for every architecture, and it is included in every age reported here.
//
// The stock firmware submits from the parse path, not from the completion. Submitting from the
// completion is what lets B..E reach one report per frame without ever tripping the busy gate at
// 0x20000588 — the gate is not the limiter once the emitter is self-clocked by the poll.

import { type Emit, type Emitter, SLOT_US, type Sample } from "./types";

export interface RunResult {
	emits: Emit[];
	/** Slots where the endpoint was free. */
	opportunities: number;
	/** Slots where the architecture chose not to arm a transfer. */
	declined: number;
	/** Capture span actually simulated, µs. */
	fromUs: number;
	toUs: number;
}

export interface RunOptions {
	/** Continue for this long after the last sample so the pipeline drains. */
	tailUs?: number;
}

export function runStream(arch: Emitter, samples: Sample[], opts: RunOptions = {}): RunResult {
	if (!samples.length) throw new Error("runStream: no samples");
	const tailUs = opts.tailUs ?? 50_000;
	const fromUs = Math.floor(samples[0]!.tUs / SLOT_US) * SLOT_US;
	const toUs = samples[samples.length - 1]!.tUs + tailUs;
	const emits: Emit[] = [];
	let opportunities = 0;
	let declined = 0;

	let i = 0;
	for (let slot = fromUs; slot <= toUs; slot += SLOT_US) {
		// Everything that arrived up to and including this slot is known to the emitter.
		while (i < samples.length && samples[i]!.tUs <= slot) {
			arch.onSample(samples[i]!);
			i++;
		}
		opportunities++;
		const e = arch.onOpportunity(slot);
		if (e === null) {
			declined++;
			continue;
		}
		emits.push(e);
	}
	return { emits, opportunities, declined, fromUs, toUs };
}
