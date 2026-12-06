// origin: new
// Architecture table and cost model. Every constant is read from the stock image, measured from
// a capture, or arithmetic on those two. Nothing here was measured on a device. Constants carry
// a grade so the README can price the table honestly.

/** Nominal digitiser frame period. Ticket constant; 4.7414 ms mean measured in the captures. */
export const FRAME_US = 4716;
/** USB full-speed bInterval on EP 0x83 is 1 -> one IN token per 1 ms host frame. */
export const POLL_US = 1000;
/** SYSCLK. */
export const CM4_HZ = 72_000_000;
/** Pen-path baud at pen-open: `MOV.W R1,#0x4B00` at 0x08007614 overrides the 115200 default. */
export const PEN_BAUD = 19200;
/** 8N1: ten bit-times per byte. */
export const BYTES_PER_S = PEN_BAUD / 10;
// ---- cycle constants ------------------------------------------------------
/** FACT (derived): 0.189 % of a 4.716 ms frame = 642 cycles. */
export const BUILD_CYCLES = 642;
/** INFERENCE: USART2 ISR body is 20 instructions plus exception entry/exit and the callback call. */
export const RX_BYTE_CYCLES = 60;
/** INFERENCE: SOF/poll emitter ISR, one mailbox take. */
export const POLL_ISR_CYCLES = 70;
/** INFERENCE: two stores, one mask, one subtract on the way out. */
export const TS_CYCLES = 24;
/** INFERENCE: DMA IDLE-line ISR, ring walk + parser call. */
export const DMA_IDLE_CYCLES = 140;
/** INFERENCE: DMA half-transfer ISR, no parse unless a record is complete. */
export const DMA_HALF_CYCLES = 90;
/** INFERENCE: RTX5 1 kHz tick entry + scheduler. Not on the pen path. */
export const RTX_TICK_CYCLES = 200;

export type RxMode = "isr" | "dma-idle" | "dma-half" | "dma-full";
export type Sched = "none" | "rtx" | "superloop" | "sof";
export type EmitClock = "event" | "host" | "mcu";
export type Overflow = "drop-oldest" | "drop-newest";

export interface Arch {
	id: string;
	title: string;
	/** samples the emitter may take per host frame */
	drain: number;
	/** re-send the held sample when the bank is empty (duplicate cadence, no new information) */
	hold?: boolean;
	/** mailbox slots; 1 = newest-only (§6 of the README) */
	depth: number;
	/** report bytes 10-11 carry capture age */
	timestamp: boolean;
	rx: RxMode;
	sched: Sched;
	emitClock: EmitClock;
	/** producer-to-parser detection latency added by the receive path, µs */
	detectUs: number;
	ramBytes: number;
	flashBytes: number;
	overflow: Overflow;
}

/**
 * Receive-path detection latency. A DMA ring harvested on half-transfer or transfer-complete
 * hands the parser 128 B or 256 B at once: at 1920 B/s that is 66.7 ms or 133 ms. An IDLE-line
 * interrupt harvests at end-of-frame, one byte-time later. The stock per-byte ISR: 52 us.
 * This term is why DMA is not free.
 */
export function detectUs(rx: RxMode): number {
	switch (rx) {
		case "isr":
			return 52;
		case "dma-idle":
			return 52;
		case "dma-half":
			return (128 / BYTES_PER_S) * 1e6;
		case "dma-full":
			return (256 / BYTES_PER_S) * 1e6;
	}
}

const STOCK_QUEUE = 2 * 100 * 13; // two 100 x 13 B report rings at 0x200027DC / 0x200022C6
const RING = 256; // unk_200010C0, memset 0x100 by sub_8007108

export const ARCHS: Arch[] = [
	{
		id: "s0-stock",
		title: "S0 stock — one report per frame, ring, busy gate",
		drain: 1,
		depth: 100,
		timestamp: false,
		rx: "isr",
		sched: "rtx",
		emitClock: "event",
		detectUs: detectUs("isr"),
		ramBytes: RING + STOCK_QUEUE,
		flashBytes: 0,
		overflow: "drop-newest",
	},
	{
		id: "a1-decoupled",
		title: "A1 decoupled — parser fills a bank, SOF emitter drains all",
		drain: 8,
		depth: 8,
		timestamp: false,
		rx: "isr",
		sched: "none",
		emitClock: "host",
		detectUs: detectUs("isr"),
		ramBytes: RING + 8 * 16,
		flashBytes: 140,
		overflow: "drop-oldest",
	},
	{
		id: "a2-sof-newest",
		title: "A2 SOF-synchronised — exactly one per host frame, freshest",
		drain: 1,
		depth: 1,
		timestamp: false,
		rx: "isr",
		sched: "none",
		emitClock: "host",
		detectUs: detectUs("isr"),
		ramBytes: RING + 16,
		flashBytes: 120,
		overflow: "drop-oldest",
	},
	{
		id: "a3-timestamped",
		title: "A3 A2 + capture age in report bytes 10-11",
		drain: 1,
		depth: 1,
		timestamp: true,
		rx: "isr",
		sched: "none",
		emitClock: "host",
		detectUs: detectUs("isr"),
		ramBytes: RING + 16 + 4,
		flashBytes: 210,
		overflow: "drop-oldest",
	},
	{
		id: "a2b-hold-1khz",
		title: "A2b 1 kHz emitter that re-sends the held sample (duplicate cadence)",
		drain: 1,
		depth: 1,
		hold: true,
		timestamp: false,
		rx: "isr",
		sched: "none",
		emitClock: "host",
		detectUs: detectUs("isr"),
		ramBytes: RING + 16,
		flashBytes: 120,
		overflow: "drop-oldest",
	},
	{
		id: "a4-dma-idle",
		title: "A4 DMA RX + IDLE-line harvest, A2 emitter",
		drain: 1,
		depth: 1,
		timestamp: false,
		rx: "dma-idle",
		sched: "none",
		emitClock: "host",
		detectUs: detectUs("dma-idle"),
		ramBytes: RING + 16,
		flashBytes: 320,
		overflow: "drop-oldest",
	},
	{
		id: "a4b-dma-half",
		title: "A4b DMA RX, half-transfer harvest only, A2 emitter",
		drain: 1,
		depth: 1,
		timestamp: false,
		rx: "dma-half",
		sched: "none",
		emitClock: "host",
		detectUs: detectUs("dma-half"),
		ramBytes: RING + 16,
		flashBytes: 240,
		overflow: "drop-oldest",
	},
	{
		id: "a5a-superloop",
		title: "A5a bare-metal superloop, USB ISR unchanged",
		drain: 1,
		depth: 100,
		timestamp: false,
		rx: "isr",
		sched: "superloop",
		emitClock: "event",
		detectUs: detectUs("isr"),
		ramBytes: RING + STOCK_QUEUE,
		flashBytes: -200,
		overflow: "drop-newest",
	},
	{
		id: "a5b-mcu-timer",
		title: "A5b MCU-timer 1 kHz emitter (the drift trap)",
		drain: 1,
		depth: 1,
		timestamp: false,
		rx: "isr",
		sched: "superloop",
		emitClock: "mcu",
		detectUs: detectUs("isr"),
		ramBytes: RING + 16,
		flashBytes: 180,
		overflow: "drop-oldest",
	},
	{
		id: "a6-oldest",
		title: "A6 slow consumer, drop-oldest (freshest wins)",
		drain: 1,
		depth: 1,
		timestamp: false,
		rx: "isr",
		sched: "none",
		emitClock: "host",
		detectUs: detectUs("isr"),
		ramBytes: RING + 16,
		flashBytes: 120,
		overflow: "drop-oldest",
	},
	{
		id: "a6-newest",
		title: "A6 slow consumer, drop-newest (order wins)",
		drain: 1,
		depth: 1,
		timestamp: false,
		rx: "isr",
		sched: "none",
		emitClock: "host",
		detectUs: detectUs("isr"),
		ramBytes: RING + 16,
		flashBytes: 120,
		overflow: "drop-newest",
	},
	{
		id: "a6-newest-4",
		title: "A6 slow consumer, drop-newest, four-slot queue (staleness grows)",
		drain: 1,
		depth: 4,
		timestamp: false,
		rx: "isr",
		sched: "none",
		emitClock: "host",
		detectUs: detectUs("isr"),
		ramBytes: RING + 64,
		flashBytes: 140,
		overflow: "drop-newest",
	},
];

export interface Cost {
	cyclesPerReport: number;
	cyclesPerSecond: number;
	cpuPct: number;
}

/** Report build (642) per fresh sample, 60 cycles per re-sent sample, RX per byte on the wire,
 * emitter per host frame, RTX tick per millisecond. Only the last three are clocked. */
export function cost(a: Arch, emitted: number, seconds: number, polls: number, fresh = emitted): Cost {
	const perReport = a.timestamp ? BUILD_CYCLES + TS_CYCLES : BUILD_CYCLES;
	const bankCost = a.drain > 1 ? 18 : 0; // bank slot bookkeeping, INFERENCE
	// a re-sent sample is a 12-byte copy into the FIFO, not a rebuild
	const resend = Math.max(0, emitted - fresh);
	const build = fresh * (perReport + bankCost) + resend * 60;
	let rx = 0;
	switch (a.rx) {
		case "isr":
			rx = BYTES_PER_S * RX_BYTE_CYCLES;
			break;
		case "dma-idle":
			// one IDLE interrupt per frame plus DMA half-transfer bookkeeping at 15 half-buffers/s
			rx = (PEN_BAUD / 10 / 9) * DMA_IDLE_CYCLES + 15 * DMA_HALF_CYCLES;
			break;
		case "dma-half":
			rx = (BYTES_PER_S / 128) * DMA_HALF_CYCLES;
			break;
		case "dma-full":
			rx = (BYTES_PER_S / 256) * DMA_HALF_CYCLES;
			break;
	}
	const emitter = a.emitClock === "event" ? 0 : polls * POLL_ISR_CYCLES;
	const tick = a.sched === "rtx" ? 1000 * RTX_TICK_CYCLES : 0;
	const total = build + seconds * rx + emitter + seconds * tick;
	return {
		cyclesPerReport: emitted ? total / emitted : 0,
		cyclesPerSecond: seconds ? total / seconds : 0,
		cpuPct: seconds ? ((total / seconds) / CM4_HZ) * 100 : 0,
	};
}

/** Emission-clock slips: SOF-clocked emitters have no second oscillator, so 0. An MCU timer
 * beats against the host grid at |f1-f2|; every beat is one duplicate or one skipped duplicate. */
export function driftSlips(ppm: number, seconds: number): number {
	// A 1 kHz emitter and a 1 kHz host grid beat at |f1-f2|. Each beat is one slip.
	return seconds * 1000 * (Math.abs(ppm) / 1e6);
}
