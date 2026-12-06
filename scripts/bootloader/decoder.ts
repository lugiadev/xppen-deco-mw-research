// origin: new — the receive state machine, isolated from the command handlers.
//
// This is sub_8002BF0 minus the switch: one 64-byte report in, one dispatchable payload out. All of
// the decoder's habits are here, because they are habits the host has to live with:
//
//   * at most one frame per report — 0x08002CE8 dispatches and 0x08002E5E returns, so the rest of
//     the report is dropped, not buffered;
//   * the accumulator index is never cleared by a completed frame (0x08002CDE clears the tick
//     counter instead), so every frame needs its own SOF;
//   * an unescaped 0x01 outside a frame resets the index (0x08002C96) — that is the resync;
//   * the index wraps to 0 at 1000 bytes (0x08002C2E) *before* a byte is stored, so a frame may
//     accumulate exactly 1000 bytes and the 1001st corrupts it;
//   * a 0x04 with fewer than three accumulated bytes is ignored, and one with exactly two runs a
//     CRC compare whose result is thrown away (0x08002CA2..0x08002CE2);
//   * the escape flag lives outside the report loop, so it survives a report boundary.
//
// The ring stands in for 0x20000224: OUT reports are queued by the USB layer and popped one per
// main-loop pass (0x08002B08). When it is full, 0x08002B5C returns without copying and the report is
// gone.

import { ACCUMULATOR_LIMIT, EOF, ESC, REPORT_SIZE, SOF, crc16 } from "./protocol";

export interface DecoderStats {
	reportsIn: number;
	reportsDropped: number;
	framesDispatched: number;
	framesRejected: number;
	accumulatorWraps: number;
}

export class FrameDecoder {
	/** Buffer at 0x20000DD0: index in the first two bytes, payload from +2. */
	private acc = new Uint8Array(0x420);
	private index = 0;
	private pendingEscape = false;
	private ring: Uint8Array[] = [];

	constructor(
		private readonly stats: DecoderStats,
		private readonly ringDepth: number,
	) {}

	reset(): void {
		this.ring = [];
		this.index = 0;
		this.pendingEscape = false;
	}

	/** 0x08002B40: push one OUT report, dropping it if the ring is full. */
	enqueue(report: Uint8Array): void {
		this.stats.reportsIn++;
		if (this.ring.length >= this.ringDepth) {
			this.stats.reportsDropped++;
			return;
		}
		this.ring.push(report.slice());
	}

	/** 0x08002BF0: pop one report, scan up to 64 bytes, return the payload if a frame completed. */
	pump(): Uint8Array | null {
		const report = this.ring.shift();
		if (!report) return null;
		let i = 0;
		let remaining = REPORT_SIZE;
		while (remaining > 0 && i < report.length) {
			const byte = report[i++];
			remaining--;
			if (this.pendingEscape) {
				this.pendingEscape = false;
				this.store(byte);
				continue;
			}
			if (byte === ESC) {
				this.pendingEscape = true;
				continue;
			}
			if (byte === SOF) {
				this.index = 0;
				continue;
			}
			if (byte === EOF) {
				if (this.index >= 3 && this.valid()) {
					this.stats.framesDispatched++;
					return this.acc.slice(2, 2 + this.index);
				}
				this.stats.framesRejected++;
				continue;
			}
			this.store(byte);
		}
		return null;
	}

	private store(byte: number): void {
		if (this.index >= ACCUMULATOR_LIMIT) {
			this.index = 0;
			this.stats.accumulatorWraps++;
		}
		this.acc[2 + this.index] = byte;
		this.index = (this.index + 1) & 0xffff;
	}

	private valid(): boolean {
		const stored = this.acc[2 + this.index - 2] | (this.acc[2 + this.index - 1] << 8);
		return crc16(this.acc.subarray(2, 2 + this.index - 2)) === stored;
	}
}
