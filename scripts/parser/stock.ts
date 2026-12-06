// origin: new — P0, `sub_800990C` transcribed instruction-for-instruction.
//
// This is the baseline. It must be faithful before any comparison means anything, so the control
// flow below is the control flow of the listing, in the listing's order, with the listing's
// addresses on every branch. The steady state is `ctx[0] == 0` (state ready); the handshake branch
// at 0x0800992E is present but only reachable with `state != 0`, which `sub_8007604` sets only on a
// host-commanded ASIC re-open. It is modelled, not skipped, so the parser can be exercised in it.
//
//   0x08009914  LDRSB r1,[r5]          b0 = sign-extended ring[0]
//   0x0800991E  CBNZ r0, 0x08009924    state != 0 with a data byte -> flush
//   0x08009920  MOVS r0,#1 / B.W 0x08007108                    -> flush, return
//   0x0800992A  CMP r4,#9 / BCC        gate A                    -> return, wait
//   0x0800992E  CBZ  r0, 0x080099A0    state == 0 -> the 0xA0 arm
//   0x08009938  CMP r4,#13 / BCC       handshake gate            -> return, wait
//   ...
//   0x080099A0  LDRB r0,[r5] / CMP #0xA0 / BNE 0x080099D8
//   0x080099B0  STRB r0,[r7,#5]        ctx.id_seen = 1
//   0x080099B4  BL 0x08003A9E          memcpy(ctx+8, buf, 10)   -- reads one past count at count==9
//   0x080099C6  STRB r0,[r7,#4]        ctx.idle = 0
//   0x080099D6  B 0x08009920                                    -> flush, return
//   0x080099D8  CMP r4,#10 / BCS       gate B                    -> return, wait
//   0x080099DE  SUB.W r2,r0,#0xC0 / CMP #57
//   0x080099EC  TBB.W [PC,r2]          the 58-case table
//   0x08009A2A  B 0x08009920           any 0x1D entry             -> flush, return
//   0x08009A84  STRB r2,[r7,#29]       ctx.kind = kind
//   0x08009B5E  BL 0x080069A8          build the 12-byte HID report
//   0x08009B64  STRB r0,[r7,#4]        ctx.idle = 0
//   0x08009B66  B 0x08009920                                    -> flush, return
//
// `sub_8007108(1)` is the flush: counter to zero, then 0x100 bytes to zero. There is no other way
// out of the buffer. Whole-buffer discard is not a policy this parser chose among alternatives; it
// is the only consume primitive it has.

import { emptyCounters, type Counters, type Emit, type Parser } from "./contract.ts";
import { A0_HEADER, GATE_A, GATE_B, decode, kindFor } from "./geometry.ts";
import { Ring } from "./ring.ts";

export class StockParser implements Parser {
	readonly name = "P0 stock";
	readonly counters: Counters = emptyCounters();
	readonly ring = new Ring();
	/** `ctx[0]` at 0x200004F0 — 0 = ready, 1 = handshaking (set only by sub_8007604) */
	state = 0;
	/** `ctx[1]` — handshake step */
	hsStep = 0;
	/** `ctx[2]` — phase */
	phase = 1;
	/** `ctx[5]` — id_seen */
	idSeen = 0;
	/** `ctx[4]` — idle */
	idle = 0;

	constructor(state = 0) {
		this.state = state;
		this.counters.stateBytes = 0x30; // the context block, unchanged
		this.counters.latencyBytes = GATE_B;
	}

	push(b: number, out: Emit[]): void {
		this.counters.bytesIn++;
		const count = this.ring.push(b);
		if (count < 0) return; // ISR wrap path: flush happened, callback skipped
		this.parse(count, out);
	}

	private flush(): void {
		this.counters.flushes++;
		this.ring.clear();
	}

	private parse(count: number, out: Emit[]): void {
		const b0 = this.ring.at(0);
		// 0x08009914 LDRSB: bit 7 clear means a data byte, and a data byte at offset 0 while the
		// session is ready is not merely skipped — the whole buffer goes.
		if (b0 < 0x80) {
			this.counters.compares++;
			this.flush();
			return;
		}
		// 0x0800992A gate A.
		this.counters.compares++;
		if (count < GATE_A) return;

		// 0x0800992E: state != 0 takes the 13-byte handshake arm and never reaches the dispatch.
		if (this.state !== 0) {
			this.handshake(count);
			return;
		}

		// 0x080099A0 the 0xA0 arm — gate A only, then a 10-byte memcpy that over-reads at count 9.
		this.counters.compares++;
		if (b0 === A0_HEADER) {
			this.idSeen = 1;
			this.idle = 0;
			this.flush();
			return;
		}

		// 0x080099D8 gate B.
		this.counters.compares++;
		if (count < GATE_B) return;

		// 0x080099DE..0x080099EC the 58-case table.
		const slot = b0 - 0xc0;
		this.counters.compares += 2;
		if (slot < 0 || slot > 57) {
			// default arm: 0x80 is kind 0xC0 with R1=1; everything else flushes.
			if (b0 !== 0x80) {
				this.flush();
				return;
			}
		} else if (kindFor(b0) === null) {
			// any 0x1D entry: `b 0x08009920`
			this.flush();
			return;
		}

		const at = this.counters.bytesIn - count;
		out.push({ report: decode(b0, this.payload()), at, unverified: true });
		this.counters.emits++;
		// 0x08009B64
		this.idle = 0;
		this.flush();
	}

	private handshake(count: number): void {
		// 0x08009930..0x0800994E, transcribed without the host traffic.
		if (this.hsStep === 0) {
			if (count < 13) return;
			this.hsStep = 1;
			this.flush();
			return;
		}
		if (count < 13) return;
		if (this.ring.at(8) === 0 && this.phase === 1) {
			this.phase = 2;
			this.flush();
			return;
		}
		// the echo path: state=0, mode=0, done=1 at 0x08009982/0x08009984/0x08009994
		this.state = 0;
		this.flush();
	}

	private payload(): Uint8Array {
		const p = new Uint8Array(9);
		for (let i = 0; i < 9; i++) p[i] = this.ring.at(i + 1);
		return p;
	}

	reset(): void {
		this.ring.clear();
		this.ring.resetStats();
		this.idle = 0;
		const sb = this.counters.stateBytes;
		Object.assign(this.counters, emptyCounters(), { stateBytes: sb, latencyBytes: GATE_B });
	}
}
