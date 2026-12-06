// origin: new — the six parsers this study compares, as settings of the framing engine.
//
// One row per parser, and each row names the single decision it changes against the row above it.
// That ordering is deliberate: it isolates the contribution of each mechanism, so the dossier can
// say which change produced which recovered report instead of attributing a bundle to a name.
//
//   P0  stock                 the baseline, transcribed independently in stock.ts
//   P1  scan-forward          discard 1 instead of all, retry inside the ISR
//   P2  header-validated      require the 58-case table to resolve a kind before accepting
//   P3  ring-occupancy        never zero the ring, consume exactly FRAME_LEN, one step per byte
//   P4  budgeted              P3 plus a resync counter and a bounded budget
//   P5  anchored              end the frame at the next live header
//   P6  anchored-verified     P5 plus a second header sighting before believing a candidate
//
// P0 has an independent transcription, not a settings row, because a baseline that shares code with
// the alternatives proves nothing. `parser.test.ts` checks that the engine configured as P0 agrees
// with `StockParser` byte for byte on every stream the harness uses.

import { EngineParser, type Settings } from "./core.ts";

/** The engine set to stock's decisions — the cross-check target, and the reference for "no change". */
export const STOCK_LIKE: Settings = {
	name: "P0 stock",
	discard: "all",
	close: "count",
	validate: "bit7",
	confirm: 1,
	retry: 1,
	budget: 0,
	stateBytes: 0,
	a0SourceArm: true,
	flushOnAccept: true,
};

/** P1: the whole-buffer discard becomes a one-byte slide, and the slide is retried at once. */
export const SCAN_FORWARD: Settings = {
	...STOCK_LIKE,
	name: "P1 scan-forward",
	discard: "1",
	retry: 10,
	budget: 64,
	stateBytes: 1,
};

/** P2: acceptance requires the dispatch table to resolve, not just bit 7. */
export const HEADER_VALIDATED: Settings = {
	...STOCK_LIKE,
	name: "P2 header-validated",
	validate: "live",
};

/** P3: the ring is never zeroed; a frame consumes exactly FRAME_LEN and one step runs per byte. */
export const RING_OCCUPANCY: Settings = {
	...STOCK_LIKE,
	name: "P3 ring-occupancy",
	discard: "1",
	retry: 1,
	budget: 1e9,
	stateBytes: 2,
	flushOnAccept: false,
};

/** P4: P3 with a counted, bounded resync budget that gives up into a discard. */
export const BUDGETED: Settings = {
	...RING_OCCUPANCY,
	name: "P4 budgeted",
	retry: 10,
	budget: 16,
	stateBytes: 3,
};

/** P5: a frame ends at the next live header. This is the scheme that recovers collateral loss. */
export const ANCHORED: Settings = {
	...BUDGETED,
	name: "P5 anchored",
	close: "header",
	validate: "live",
	confirm: 1,
	stateBytes: 3,
};

/** P6: P5 with a second header sighting, so a payload byte cannot truncate a good frame. */
export const ANCHORED_VERIFIED: Settings = {
	...ANCHORED,
	name: "P6 anchored-verified",
	confirm: 2,
};

/**
 * P7: P5 with a runtime guard on the anchor.
 *
 * P5 recovers a report per event when the service's don't-care bits are quiet and destroys the
 * stream when they are not, and the firmware cannot tell which service it is talking to. The guard
 * measures the one observable that separates the two cases — how often a live header turns up
 * inside a window — and takes the anchor away when that stops being rare. `window` is 64 frames,
 * about 0.3 s, and `maxRate` is 1/8: far above anything a clean payload produces and far below
 * anything a dirty one produces.
 */
export const ANCHORED_GUARDED: Settings = {
	...ANCHORED,
	name: "P7 anchored-guarded",
	guard: { window: 64, maxRate: 1 / 8 },
	fallbackDiscard: "all",
	stateBytes: 5,
};

export const VARIANTS: readonly Settings[] = [
	STOCK_LIKE,
	SCAN_FORWARD,
	HEADER_VALIDATED,
	RING_OCCUPANCY,
	BUDGETED,
	ANCHORED,
	ANCHORED_VERIFIED,
	ANCHORED_GUARDED,
];

/** Short keys for table columns. */
export const KEY: Record<string, string> = {
	"P0 stock": "P0",
	"P1 scan-forward": "P1",
	"P2 header-validated": "P2",
	"P3 ring-occupancy": "P3",
	"P4 budgeted": "P4",
	"P5 anchored": "P5",
	"P6 anchored-verified": "P6",
	"P7 anchored-guarded": "P7",
};

export function make(s: Settings, state = 0): EngineParser {
	return new EngineParser(s, state);
}
