// origin: new — command 3's record walker, isolated so the silent paths can be read on their own.
//
// 0x08002D36 .. 0x08002DF0, line for line:
//
//   remaining = payload.length - 3        ; 0x08002D42, the cmd byte and the CRC trailer go free
//   at = 1
//   while (remaining >= 5) {              ; 0x08002D46, BCC 0x08002E3A when it falls below
//     len = payload[at]                   ; 0x08002D4C
//     consumed = len + 5
//     if (sum8(payload, at, at + consumed) != 0) { skip record; continue }   ; 0x08002D7E
//     type = payload[at + 3]              ; 0x08002D56
//     switch (type) { 4: base = (d0 << 8 | d1) << 16
//                      2: base = (d0 << 8 | d1) << 8
//                      0: address = base + (payload[at+1] << 8 | payload[at+2])
//                         while (left) {
//                           if (address - 0x08003800 > 0x1C800) skip word   ; 0x08002DAE
//                           else programWord(address, left > 3 ? u32(data) : stackWord(data, left))
//                           address += 4; left = left > 3 ? left - 4 : 0
//                         }
//                      default: both bases = 0 }
//   }
//   reply = {3}                          ; 0x08002E3A, reached on every exit
//
// The write result is dropped on the floor at 0x08002DDE, and the reply is the same for a record
// that was written and one that was skipped. That is the whole reason this module exists as its own
// file: the reader should be able to see that there is no place a failure could be reported.

import { APP_BASE, PROGRAM_LIMIT, sum8, type FlashModel } from "./flash";

export interface ProgramStats {
	programWords: number;
	programSkipsSum: number;
	programSkipsRange: number;
	programTailWords: number;
	pgErr: number;
	wrpErr: number;
}

/** The extended address words at 0x2000028C / 0x20000290; they outlive one frame. */
export interface ExtendedAddress {
	linear: number;
	segment: number;
}

export function walkProgramPayload(payload: Uint8Array, flash: FlashModel, stats: ProgramStats, ext: ExtendedAddress): void {
	let remaining = payload.length - 3;
	let at = 1;
	while (remaining >= 5) {
		const length = payload[at];
		const consumed = length + 5;
		if (sum8(payload, at, at + consumed) !== 0) {
			stats.programSkipsSum++;
			remaining -= consumed;
			at += consumed;
			continue;
		}
		const type = payload[at + 3];
		const data = payload.subarray(at + 4, at + 4 + length);
		if (type === 4) {
			ext.linear = ((data[0] << 8) | data[1]) << 16;
			ext.segment = 0;
		} else if (type === 2) {
			ext.segment = ((data[0] << 8) | data[1]) << 8;
			ext.linear = 0;
		} else if (type !== 0) {
			ext.linear = 0;
			ext.segment = 0;
		} else {
			let address = (ext.linear + ext.segment + ((payload[at + 1] << 8) | payload[at + 2])) >>> 0;
			let left = length;
			let cursor = 0;
			while (left > 0) {
				if (address < APP_BASE || address >= PROGRAM_LIMIT) {
					stats.programSkipsRange++;
				} else {
					const word = left > 3 ? wordAt(data, cursor) : tailWord(data, cursor, left, stats);
					const result = flash.programWord(address, word);
					stats.programWords++;
					if (result === "pgerr") stats.pgErr++;
					if (result === "wrpterr") stats.wrpErr++;
				}
				cursor += 4;
				address = (address + 4) >>> 0;
				left = left > 3 ? left - 4 : 0;
			}
		}
		remaining -= consumed;
		at += consumed;
	}
}

function wordAt(data: Uint8Array, offset: number): number {
	const b0 = data[offset] ?? 0xff;
	const b1 = data[offset + 1] ?? 0xff;
	const b2 = data[offset + 2] ?? 0xff;
	const b3 = data[offset + 3] ?? 0xff;
	return (b0 | (b1 << 8) | (b2 << 16) | (b3 << 24)) >>> 0;
}

/**
 * 0x08002DB6: with one to three bytes left the firmware copies them onto the stack and programs the
 * resulting word, so the padding is stack residue. Modelled with 0x00, the damaging case.
 */
function tailWord(data: Uint8Array, offset: number, length: number, stats: ProgramStats): number {
	stats.programTailWords++;
	const bytes = [0, 0, 0, 0];
	for (let i = 0; i < length && i < 4; i++) bytes[i] = data[offset + i] ?? 0xff;
	return (bytes[0] | (bytes[1] << 8) | (bytes[2] << 16) | (bytes[3] << 24)) >>> 0;
}
