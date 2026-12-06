// origin: new
// Architecture table and cost model for the acquisition-pipeline study.
//
// Every constant below is either (a) read out of the stock firmware image, (b) measured from
// a capture, or (c) arithmetic on those two. Nothing here was measured on a device. Constants
// carry a grade so the README can price the table honestly.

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
 * Receive-path detection latency. A DMA ring that is only harvested on half-transfer or
 * transfer-complete hands the parser 128 B or 256 B of backlog at once: at 1920 B/s that is
 * 66.7 ms or 133 ms. An IDLE-line interrupt harvests at end-of-frame, one byte-time later.
 * The stock per-byte ISR harvests at 52 µs. This term is why DMA is not free.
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

const STOCK_QUEUE = 2 * 100 * 13; // two 100 x 13 B rings at 0x200027DC / 0x200022C6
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
];

export interface Cost {
	cyclesPerReport: number;
	cyclesPerSecond: number;
	cpuPct: number;
}

/**
 * Cycle accounting. The report build (642) is per emitted report. The RX path is per byte on
 * the wire and does not care how often we emit. The emitter ISR is per host frame. The RTX
 * tick is per millisecond and is only present when RTX runs the system.
 */
export function cost(a: Arch, emitted: number, seconds: number, polls: number): Cost {
	let perReport = a.timestamp ? BUILD_CYCLES + TS_CYCLES : BUILD_CYCLES;
	if (a.drain > 1) perReport += 18; // bank slot bookkeeping, INFERENCE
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
	const total = emitted * perReport + seconds * rx + emitter + seconds * tick;
	return {
		cyclesPerReport: emitted ? total / emitted : 0,
		cyclesPerSecond: seconds ? total / seconds : 0,
		cpuPct: seconds ? ((total / seconds) / CM4_HZ) * 100 : 0,
	};
}

/**
 * Emission-clock drift. SOF is the host's own 1 kHz delivered over USB, so an emitter clocked
 * by it has no second free-running oscillator and no drift term at all. An MCU timer has one.
 * Returns the number of host frames where the emitter fires twice or not at all, over the run.
 */
export function driftSlips(ppm: number, seconds: number): number {
	// A 1 kHz emitter and a 1 kHz host grid beat at |f1-f2|. Each beat is one slip.
	return seconds * 1000 * (Math.abs(ppm) / 1e6);
}
