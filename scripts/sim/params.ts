// origin: new — parameter set for the behavioural model of the pen data path.
//
// Every field carries a grade. A `measured` field is read from the firmware artifact or from a
// host capture and must not be tuned. An `assumed` field is a modelling choice: it is swept, and
// the dossier must say which of them the result depends on. A `derived` field is arithmetic on
// measured ones and is recomputed, never set by hand.
//
// Nothing here claims the hardware behaves this way. The simulator is a model.

export type Grade = "measured" | "assumed" | "derived";

export interface ParamNote {
	grade: Grade;
	note: string;
}

/** Where the sender is invoked from. See specs/results/2026-12-06-campaign-w5-reportpath. */
export type SenderMode = "thread" | "isr";

/** What happens when the digitiser's own byte clock outruns the link it drives. */
export type OverrunPolicy = "stall" | "drop";

export interface Params {
	// ---- link (measured) -------------------------------------------------------------------
	/** USART2 bit rate. `sub_8007604` writes 0x4B00 = 19200 once; nothing else writes a baud. */
	baud: number;
	/** Bits per byte on the wire: 8N1 = start + 8 data + stop. */
	bitsPerByte: number;
	/** Bytes a complete digitiser frame carries that the parser needs buffered to act. */
	frameBytes: number;
	/** `sub_800990C` dispatch gate: `CMP R4,#0xA; BCS` — needs 10 bytes buffered. */
	parseGateBytes: number;
	/** `sub_800990C` gate A: `CMP R4,#9; BCC` — the 0xA0 path acts on 9. */
	gateABytes: number;
	/** `unk_200010C0`, and `sub_8007108` memsets 0x100 bytes of it. */
	ringBytes: number;
	/** Count byte wraps here; `sub_8009878` treats 0xFF as resync and flushes. */
	ringResyncAt: number;
	/** `bInterval` of EP 0x83, recovered from the .data image at 0x200000BD. */
	usbSlotUs: number;
	/** `wMaxPacketSize` of EP 0x83. */
	usbPacketBytes: number;

	// ---- digitiser (assumed) ---------------------------------------------------------------
	/** Frames per second the digitiser emits. The quantity under test. */
	sourceRateHz: number;
	/** Idle bit-times the source leaves between frames. 0 = back to back. */
	interFrameBits: number;
	/** Standard deviation of per-frame emission time, truncated at 0. Zero = perfectly periodic. */
	sourceJitterMs: number;
	/** What the source does when its clock beats the link. */
	overrunPolicy: OverrunPolicy;
	/** True: the digitiser buffers frames, so a backlog becomes stale data. False: it is held. */
	sourceHasFifo: boolean;

	// ---- consumer (mostly assumed) ---------------------------------------------------------
	/** RTX5 tick. Measured: 1 kHz. */
	tickUs: number;
	/** 0 = the thread wakes immediately on the flag. 1 = the thread only runs on the tick. */
	wakeQuantised: boolean;
	/** Fixed offset between flag and the thread's first instruction. */
	wakeLatencyUs: number;
	/** Cycles the frame consume; 750 cycles measured against a 72 MHz core. */
	serviceUs: number;
	/** Reports the endpoint FIFO can hold before it is busy. 1 = one report in flight. */
	fifoDepth: number;
	/** Which context drives `sub_8009F8C`. */

	senderMode: SenderMode;

	// ---- observation (assumed, and host-side) ----------------------------------------------
	/** Delay the host stack adds to a completion timestamp. NOT a device property. */
	hostJitterMs: number;
	/** Wall-clock span simulated. */
	runSeconds: number;
	/** PRNG seed. */
	seed: number;
}

export const DEFAULT_PARAMS: Params = {
	baud: 19200,
	bitsPerByte: 10,
	frameBytes: 10,
	parseGateBytes: 10,
	gateABytes: 9,
	ringBytes: 256,
	ringResyncAt: 0xff,
	usbSlotUs: 1000,
	usbPacketBytes: 12,

	sourceRateHz: 213.33,
	interFrameBits: 0,
	sourceJitterMs: 0,
	overrunPolicy: "stall",
	sourceHasFifo: false,

	tickUs: 1000,
	wakeQuantised: false,
	wakeLatencyUs: 20,
	serviceUs: 2.2,
	fifoDepth: 1,
	senderMode: "thread",

	hostJitterMs: 0,
	runSeconds: 30,
	seed: 1,
};

export const PROVENANCE: Record<keyof Params, ParamNote> = {
	baud: { grade: "measured", note: "0x4B00 written once, `sub_8007604` → `sub_8006B28` (w3, w5)" },
	bitsPerByte: { grade: "measured", note: "8N1, CR3 = 0 and CR1 M = 0 (w4)" },
	frameBytes: { grade: "assumed", note: "not recoverable statically; 10 fits the parser gate, 9 fits the wire" },
	parseGateBytes: { grade: "measured", note: "`CMP R4,#0xA; BCS` at 0x080099D8" },
	gateABytes: { grade: "measured", note: "`CMP R4,#9; BCC` at 0x0800992A" },
	ringBytes: { grade: "measured", note: "`unk_200010C0`, 0x100 bytes cleared by `sub_8007108`" },
	ringResyncAt: { grade: "measured", note: "`sub_8009878` flushes when the count reads 0xFF" },
	usbSlotUs: { grade: "measured", note: "EP 0x83 bInterval 1 from the RW image; FS frame = 1 ms" },
	usbPacketBytes: { grade: "measured", note: "wMaxPacketSize 12 for EP 0x83" },
	sourceRateHz: { grade: "assumed", note: "swept; the quantity the campaign is trying to pin down" },
	interFrameBits: { grade: "assumed", note: "idle time between frames; 1 bit is what makes 9 bytes read as 91" },
	sourceJitterMs: { grade: "assumed", note: "scan-process jitter; swept 0..1.5 ms" },
	overrunPolicy: { grade: "assumed", note: "`stall` (UART holds the sender) vs `drop` (framing loss)" },
	sourceHasFifo: { grade: "assumed", note: "a buffering digitiser trades staleness for a slower one that loses nothing" },
	tickUs: { grade: "measured", note: "RTX5 configures 1 kHz" },
	wakeQuantised: { grade: "assumed", note: "RTX5 wakes the thread immediately; tick-only is the pessimistic case" },
	wakeLatencyUs: { grade: "assumed", note: "flag → first instruction; 20 µs is a scheduler switch" },
	serviceUs: { grade: "measured", note: "~750 cycles at 72 MHz = 10.4 µs; 2.2 µs is the dossier's 0.22 % budget" },
	fifoDepth: { grade: "assumed", note: "`sub_8009E3C` FIFO depth; 1 = the busy guard is the constraint" },
	senderMode: { grade: "assumed", note: "`thread` per the task brief; `isr` per w5's endpoint-service path" },
	hostJitterMs: { grade: "assumed", note: "USBPcap completion delay on the host; not a device property" },
	runSeconds: { grade: "assumed", note: "simulated span" },
	seed: { grade: "assumed", note: "PRNG seed" },
};

/** Derived link constants. Recomputed, never set by hand. */
export interface Link {
	bytePeriodUs: number;
	framePeriodUs: number;
	/** Frames per second the link can carry back to back. */
	maxFrameRateHz: number;
	/** Reports per second the endpoint admits. */
	maxReportRateHz: number;
}

export function link(p: Params): Link {
	const bytePeriodUs = (p.bitsPerByte * 1e6) / p.baud;
	const framePeriodUs = bytePeriodUs * p.frameBytes + (p.interFrameBits * 1e6) / p.baud;
	return {
		bytePeriodUs,
		framePeriodUs,
		maxFrameRateHz: 1e6 / framePeriodUs,
		maxReportRateHz: 1e6 / p.usbSlotUs,
	};
}

export function withParams(base: Params, over: Partial<Params>): Params {
	return { ...base, ...over };
}
