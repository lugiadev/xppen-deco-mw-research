// origin: new — the behavioural model. A MODEL, not evidence about the hardware.
//
// Chain, one discrete-event pass:
//
//   digitiser frame ──serialise at `baud`──► RX byte ──► 256-byte ring (clear on overflow)
//     ──► per-byte callback ──► parser `sub_800990C` ──► sticky thread flag (one slot)
//     ──► RTX thread wake ──► report sender `sub_8009F8C` (busy guard)
//     ──► endpoint FIFO ──► next 1 ms USB frame ──► host completion timestamp
//
// Every stage that can lose data counts its own loss. Nothing is merged into an "other" bucket,
// because which stage loses first is the question.

import { EventQueue } from "./eventQueue";
import { type Link, type Params, link } from "./params";
import { parse } from "./parser";
import { RingBuffer } from "./ring";
import { Rng } from "./rng";

export interface LossCounters {
	/** Source byte that could not start on the line and was discarded (`overrunPolicy: drop`). */
	framing: number;
	/** `sub_8009878` saw a count of 0xFF and called `sub_8007108`. */
	ringResync: number;
	/** A data byte at the head of the ring with no session flag. */
	noSession: number;
	/** A `0xA0` frame: consumed, no report. Not a loss of a pen frame. */
	a0: number;
	/** One of the 26 type bytes the dispatch table sends to `loc_8009920`. */
	droppedType: number;
	/** The thread slot still held a frame when the next one latched (sticky flag OR). */
	latchOverwrite: number;
	/** A report was ready while the endpoint could not take it. */
	epBusy: number;
}

export interface SimCounters extends LossCounters {
	framesOffered: number;
	framesParsed: number;
	reportsEmitted: number;
	reportsCompleted: number;
	bytesOnLink: number;
}

export interface StageTimes {
	source: number;
	parse: number;
	latch: number;
	thread: number;
	slot: number;
	host: number;
}

export interface SimResult {
	params: Params;
	link: Link;
	counters: SimCounters;
	/** Host completion times, µs, monotonically non-decreasing. */
	completions: number[];
	/** Per-report stage timestamps, µs. Same length and order as `completions`. */
	stages: StageTimes[];
	framePeriods: number[];
}

type Kind = "frame" | "byte" | "thread" | "slot" | "free" | "end";

interface Report {
	index: number;
	/** When the source began putting this frame on the wire. */
	source: number;
	parse: number;
	latch: number;
	thread: number;
}

interface ByteMsg {
	b: number;
	emit: number;
}

const FRAME_BYTES = [0xc0, 0x01, 0x00, 0x40, 0x00, 0x00, 0x11, 0x40, 0x40, 0x00];

/** A plausible pen frame: header, two packed coordinates, pressure, two tilt bytes, status. */
function makeFrame(index: number): Uint8Array {
	const b = Uint8Array.from(FRAME_BYTES);
	b[1] = (index >> 9) & 0x7f;
	b[2] = ((index >> 2) & 0xfc) | 0x01;
	b[6] = index & 0x7f;
	return b;
}

export function simulate(p: Params): SimResult {
	const lk = link(p);
	const rng = new Rng(p.seed);
	const q = new EventQueue<Kind>();
	const ring = new RingBuffer(p.ringBytes);
	const endUs = p.runSeconds * 1e6;
	// The source cannot emit faster than its own UART. A 10-byte frame at N Hz needs
	// N*10*10 bit/s of digitiser side clock, whatever the MCU is doing.
	const sourceBaudEff = p.sourceRateHz * p.frameBytes * p.bitsPerByte;
	const sourceByteUs = (p.bitsPerByte * 1e6) / sourceBaudEff;
	const lineByteUs = lk.bytePeriodUs;

	const counters: SimCounters = {
		framing: 0,
		ringResync: 0,
		noSession: 0,
		a0: 0,
		droppedType: 0,
		latchOverwrite: 0,
		epBusy: 0,
		framesOffered: 0,
		framesParsed: 0,
		reportsEmitted: 0,
		reportsCompleted: 0,
		bytesOnLink: 0,
	};
	const completions: number[] = [];
	const stages: StageTimes[] = [];
	const framePeriods: number[] = [];

	let lineFreeAt = 0;
	let lastEmit = 0;
	let pending: Report | null = null;
	let threadScheduled = false;
	let inFlight = false;
	let fifo: Report[] = [];
	let lastHostT = 0;
	let frameIndex = 0;

	// ---- stages ---------------------------------------------------------------------------
	const latch = (rep: Report): void => {
		if (pending) counters.latchOverwrite++;
		pending = rep;
		if (threadScheduled) return;
		threadScheduled = true;
		const wake = p.wakeQuantised ? Math.ceil(rep.latch / p.tickUs) * p.tickUs : rep.latch;
		q.at(wake + p.wakeLatencyUs + p.serviceUs, "thread");
	};

	const pump = (): void => {
		if (inFlight || !fifo.length) return;
		const rep = fifo.shift()!;
		inFlight = true;
		counters.reportsEmitted++;
		const slot = Math.floor(rep.thread / p.usbSlotUs) * p.usbSlotUs + p.usbSlotUs;
		q.at(slot, "free", rep);
	};

	const emitReport = (rep: Report): void => {
		if ((inFlight ? 1 : 0) + fifo.length >= p.fifoDepth) {
			counters.epBusy++;
			return;
		}
		fifo.push(rep);
		pump();
	};

	// ---- queue ----------------------------------------------------------------------------
	q.at(0, "frame");
	if (p.senderMode === "isr") for (let s = p.usbSlotUs; s < endUs; s += p.usbSlotUs) q.at(s, "slot");
	q.at(endUs, "end");

	while (q.size) {
		const ev = q.pop()!;
		if (ev.t >= endUs || ev.kind === "end") break;

		switch (ev.kind) {
			case "frame": {
				const scheduled = ev.t;
				const emit = p.overrunPolicy === "stall" ? Math.max(scheduled, lineFreeAt) : scheduled;
				// A blocked sender takes its samples late; a buffering one takes them on time and
				// lets the backlog grow. Same wire timing, different age on arrival.
				const sampledAt = p.sourceHasFifo ? scheduled : emit;
				if (frameIndex > 0) framePeriods.push(emit - lastEmit);
				lastEmit = emit;
				const bytes = makeFrame(frameIndex);
				const emitAt = sampledAt;
				counters.framesOffered++;
				let want = emit;
				for (let i = 0; i < p.frameBytes; i++) {
					// cumulative, so a matched source and line do not drift apart by float error
					if (i > 0) want += sourceByteUs;
					if (p.overrunPolicy === "drop" && want < lineFreeAt - sourceByteUs * 1e-6) {
						counters.framing++;
						continue;
					}
					const start = Math.max(want, lineFreeAt);
					lineFreeAt = start + lineByteUs;
					q.at(lineFreeAt, "byte", { b: bytes[i % bytes.length] ?? 0, emit: emitAt } satisfies ByteMsg);
					counters.bytesOnLink++;
				}
				frameIndex++;
				// The source's own clock, never reset by a line it is blocked behind.
				q.at(ev.t + 1e6 / p.sourceRateHz + rng.nonNegative(p.sourceJitterMs) * 1000, "frame");
				break;
			}
			case "byte": {
				const msg = ev.data as ByteMsg;
				const pushed = ring.push(msg.b, p.ringResyncAt);
				if (pushed.resync) {
					counters.ringResync++;
					break;
				}
				const out = parse(ring, pushed.count, p.gateABytes, p.parseGateBytes);
				if (out.kind === "wait") break;
				ring.clear();
				if (out.kind === "flushed") {
					counters[out.reason]++;
					break;
				}
				counters.framesParsed++;
				latch({ index: counters.framesParsed, source: msg.emit, parse: ev.t, latch: ev.t, thread: ev.t });
				break;
			}
			case "thread": {
				threadScheduled = false;
				// In isr mode the thread still wakes and clears the flag; the slot handler sends.
				if (p.senderMode !== "thread" || !pending) break;
				const rep = pending;
				pending = null;
				rep.thread = ev.t;
				emitReport(rep);
				break;
			}
			case "slot": {
				if (p.senderMode !== "isr" || !pending) break;
				const rep = pending;
				pending = null;
				rep.thread = ev.t;
				emitReport(rep);
				break;
			}
			case "free": {
				const rep = ev.data as Report;
				inFlight = false;
				counters.reportsCompleted++;
				const slot = ev.t;
				const host = Math.max(lastHostT, slot + rng.nonNegative(p.hostJitterMs) * 1000);
				lastHostT = host;
				completions.push(host);
				stages.push({ source: rep.source, parse: rep.parse, latch: rep.latch, thread: rep.thread, slot, host });
				pump();
				break;
			}
		}
	}

	return { params: p, link: lk, counters, completions, stages, framePeriods };
}
