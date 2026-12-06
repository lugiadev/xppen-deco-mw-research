// origin: new — the RX ring at 0x200010C0 and its clear, transcribed.
//
// ISR `0x08004EC4`: stores one byte at `0x200010C0[count]`, increments the `u8` counter at
// `0x2000054E`, and if the new count would reach 0xFF writes 0 instead — so the counter caps at
// 0xFE and the callback can never observe 0xFF.
//
// Callback `0x08009878`: if count == 0xFF call `sub_8007108(1)`, else call `sub_800990C(ring, count)`.
//
// `sub_8007108(1)`: `*(u8*)0x2000054E = 0; memset(0x200010C0, 0, 0x100);` — a whole-buffer zero, and
// the only way the stock parser ever gets rid of bytes. There is no head, no tail, no consume-N.
//
// The important consequence for this study: at 210 frames/s a 10-byte frame occupies 4.7 ms and the
// ring is drained on every parse, so the ring depth is 1..10 in steady state and never approaches
// 0xFF. Overflow cannot be the loss mechanism, and a "keep the remainder" parser has almost nothing
// to keep. `depth` records the peak so the claim is measured, not asserted.

export const RING_SIZE = 0x100;
/** `count` is a u8 compared against 0xFF at 0x0800987C-era code; the cap is 0xFE. */
export const COUNT_CAP = 0xfe;

export interface RingStats {
	/** peak buffered-byte count observed */
	peak: number;
	/** `sub_8007108(1)` invocations */
	clears: number;
	/** bytes zeroed by clears; the cost driver of whole-buffer discard */
	bytesZeroed: number;
	/** ISR count wraps (never expected; recorded so "never" is a measurement) */
	wraps: number;
}

/** A ring that can be operated in stock mode (clear-all) or cursor mode (consume-N). */
export class Ring {
	readonly bytes = new Uint8Array(RING_SIZE);
	/** number of buffered bytes; `count` at 0x2000054E */
	count = 0;
	/** consumer cursor for parsers that do not clear the buffer */
	head = 0;
	readonly stats: RingStats = { peak: 0, clears: 0, bytesZeroed: 0, wraps: 0 };

	/** ISR store. Returns the count the callback will see, or -1 when the callback is not invoked. */
	push(b: number): number {
		this.bytes[(this.head + this.count) & 0xff] = b & 0xff;
		this.count++;
		if (this.count > this.stats.peak) this.stats.peak = this.count;
		if (this.count >= 0xff) {
			this.stats.wraps++;
			this.clear();
			return -1;
		}
		return this.count;
	}

	/** Byte `i` from the consumer's point of view. */
	at(i: number): number {
		return this.bytes[(this.head + i) & 0xff]!;
	}

	/** `sub_8007108(1)`. */
	clear(): void {
		this.stats.clears++;
		this.stats.bytesZeroed += RING_SIZE;
		this.count = 0;
		this.head = 0;
		this.bytes.fill(0);
	}

	/** Drop `n` bytes from the front without zeroing the rest. */
	drop(n: number): void {
		const k = Math.min(n, this.count);
		this.head = (this.head + k) & 0xff;
		this.count -= k;
	}

	/** Copy `n` bytes off the front, then drop them. */
	take(n: number): Uint8Array {
		const k = Math.min(n, this.count);
		const out = new Uint8Array(k);
		for (let i = 0; i < k; i++) out[i] = this.at(i);
		this.drop(k);
		return out;
	}

	resetStats(): void {
		this.stats.peak = 0;
		this.stats.clears = 0;
		this.stats.bytesZeroed = 0;
		this.stats.wraps = 0;
	}
}
