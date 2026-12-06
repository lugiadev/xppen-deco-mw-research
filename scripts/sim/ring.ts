// origin: new — the 256-byte port-1 ring at `unk_200010C0`, and its clearing behaviour.
//
// The ISR (`sub_80004EC4`) stores one byte, increments a byte counter that wraps at 0xFF and calls
// the per-byte callback. `sub_8009878` turns a count of 0xFF into `sub_8007108(1)`, which zeroes the
// whole 256-byte array and the counter. There is no backpressure, no high-water mark and no counter:
// an overrun is a silent wholesale clear.

export interface PushResult {
	count: number;
	/** True when the count wrapped to the resync sentinel and the ring was cleared. */
	resync: boolean;
}

export class RingBuffer {
	readonly bytes: Uint8Array;
	private count = 0;

	constructor(capacity: number) {
		this.bytes = new Uint8Array(capacity);
	}

	/** Store one byte, then return the available-byte count the callback will see. */
	push(b: number, resyncAt = 0xff): PushResult {
		this.bytes[this.count & (this.bytes.length - 1)] = b & 0xff;
		this.count++;
		if (this.count >= resyncAt) {
			this.clear();
			return { count: 0, resync: true };
		}
		return { count: this.count, resync: false };
	}

	at(i: number): number {
		return this.bytes[i & (this.bytes.length - 1)] ?? 0;
	}

	get available(): number {
		return this.count;
	}

	/** `sub_8007108(1)`: counter to 0, then 0x100 bytes to 0. */
	clear(): void {
		this.count = 0;
		this.bytes.fill(0);
	}
}
