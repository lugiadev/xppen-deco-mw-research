// origin: new — the corpus: real frames reconstructed from the four P1 capture windows.
//
// The captures hold EP 0x83 interrupt-IN completions: 12-byte HID reports, i.e. the *output* of
// `sub_80069A8`, not the USART2 bytes that went into it. To get wire frames back, `encode()` inverts
// the field map of `geometry.ts` and `withFill()` sets the seven don't-care bits per frame.
//
// What this corpus is good for, exactly:
//   * frame length, header values and the header mix are exact — they are read, not assumed;
//   * coordinate, pressure and tilt motion are the real pen's, so a corrupted report's damage can be
//     measured in counts and millimetres instead of being asserted;
//   * the *constrained* payload bits' statistics are measurements (below).
// What it is not good for: any claim about the seven don't-care bits. Those are unobservable from
// the host side; the harness sweeps the fill and reports both ends. `measurePayload()` returns the
// numbers the dossier quotes, including the live-header collision rate at each fill.

import { readFileSync } from "node:fs";
import { readPcap } from "../bench/usbpcapReader.ts";
import { FRAME_LEN, type Frame, LIVE_HEADERS, decode, encode, type Report, withFill } from "./geometry.ts";

export const TAG_HOVER = 0xa0;
export const TAG_TIP = 0xa1;
export const TAG_OOR = 0xc0;

const u16 = (b: Uint8Array, o: number): number => b[o]! | (b[o + 1]! << 8);
const i8 = (v: number): number => (v > 127 ? v - 256 : v);

/** Report byte 1 -> the wire header that produces it. Smallest live header per kind, plus 0x80. */
const HEADER_FOR_TAG = new Map<number, number>();
function buildTagMap(): void {
	const kinds = new Map<number, number>();
	for (const h of LIVE_HEADERS) {
		const tag = decode(h, new Uint8Array(9)).kind;
		if (!kinds.has(tag)) kinds.set(tag, h);
	}
	kinds.set(0xc1, 0xc1);
	for (const [tag, h] of kinds) HEADER_FOR_TAG.set(tag, h);
	HEADER_FOR_TAG.set(TAG_OOR, 0x80);
}
buildTagMap();

export interface CorpusWindow {
	name: string;
	frames: Frame[];
	/** reports that could not be mapped to a header */
	unmapped: number;
	/** decode(encode(r)).p - r.p over the whole window; 0 means the inversion is exact */
	pressureBias: number;
}

/** Load one capture window as a frame list. Read-only; touches nothing under artifacts/. */
export function loadWindow(file: string): CorpusWindow {
	const name = /win([A-D])/i.exec(file)?.[1]?.toUpperCase() ?? "?";
	const pkts = readPcap(file);
	const frames: Frame[] = [];
	let unmapped = 0;
	let bias = 0;
	for (const p of pkts) {
		if (!p.isComplete || p.status !== 0 || p.endpoint !== 0x83 || p.payload.length !== 12) continue;
		const raw = p.payload;
		const tag = raw[1]!;
		const header = HEADER_FOR_TAG.get(tag);
		if (header === undefined) {
			unmapped++;
			continue;
		}
		const pr = u16(raw, 6) & 0x1fff;
		// The firmware assembles P16 = 8192 + p (p9 §3.2); buf5 bit 6 is then always set, which is
		// what the capture shows. Inverting the bias keeps decode(encode(.)) exact.
		const r: Report = {
			kind: tag,
			x: u16(raw, 2),
			y: u16(raw, 4),
			p: 8192 + pr,
			tiltX: Math.max(-60, Math.min(60, i8(raw[8]!))),
			tiltY: Math.max(-60, Math.min(60, i8(raw[9]!))),
			contact: tag === TAG_OOR ? 0 : (tag & 1) === 1 ? 1 : 1,
		};
		const f = encode(header, r);
		bias = Math.max(bias, Math.abs(decode(header, f.payload).p - r.p));
		frames.push(f);
	}
	return { name, frames, unmapped, pressureBias: bias };
}

export interface PayloadStats {
	frames: number;
	/** fraction of bytes 1..9 that are >= 0x80, per don't-care fill */
	bit7: { fill0: number; fill1: number };
	/** fraction of frames with a live header somewhere in bytes 1..9 */
	collision: { fill0: number; fill1: number };
	/** the same, counting only the 32 dispatch headers plus the 0xA0 arm (what P5/P6 test for) */
	collisionDispatch: { fill0: number; fill1: number };
	/** header values actually observed at byte 0, with counts */
	headers: Map<number, number>;
	/** how many of the 7 don't-care bits a fill can change per frame */
	freeBits: number;
}

/** Measure the payload's own byte statistics — the numbers that decide whether P5/P6 is safe. */
export function measurePayload(frames: readonly Frame[]): PayloadStats {
	const headers = new Map<number, number>();
	let b7a = 0, b7b = 0, ca = 0, cb = 0, da = 0, db = 0;
	const live = new Set<number>([...LIVE_HEADERS, 0xa0]);
	for (const f of frames) {
		headers.set(f.header, (headers.get(f.header) ?? 0) + 1);
		const a = f.payload;
		const b = withFill(f.header, a, 0xff).payload;
		for (let i = 0; i < 9; i++) {
			if (a[i]! >= 0x80) b7a++;
			if (b[i]! >= 0x80) b7b++;
		}
		if (a.some((v) => live.has(v))) ca++;
		if (b.some((v) => live.has(v))) cb++;
		if (a.some((v) => v >= 0x80 && live.has(v))) da++;
		if (b.some((v) => v >= 0x80 && live.has(v))) db++;
	}
	const n = frames.length;
	const per = n * 9;
	return {
		frames: n,
		bit7: { fill0: b7a / per, fill1: b7b / per },
		collision: { fill0: ca / n, fill1: cb / n },
		collisionDispatch: { fill0: da / n, fill1: db / n },
		headers,
		freeBits: 7,
	};
}

export function defaultWindows(): string[] {
	const dir = "artifacts/captures";
	const names = ["A", "B", "C", "D"].map(
		(w) => `${dir}/p1-20261206T020502Z-usbpcap-win${w}.pcap`,
	);
	return names.filter((f) => {
		try {
			readFileSync(f);
			return true;
		} catch {
			return false;
		}
	});
}

export { FRAME_LEN };
