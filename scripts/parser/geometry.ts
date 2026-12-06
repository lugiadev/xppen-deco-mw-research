// origin: new — the 10-byte USART2 digitiser frame, transcribed from `sub_800990C`.
//
// Every constant here is re-read from the image at the address in the comment. Addresses are
// absolute in `dump2.bin` (XA-f6e8eb565043 lineage, base 0x08000000, file offset = address - 0x08000000).
//
// The frame is 10 bytes and byte0 is the only structural element in it. There is no length field
// (nothing reads one), no terminator, no checksum (the parser performs zero arithmetic over the
// payload before accepting) and no sequence number (nothing in ctx or the HID report carries one).
// Acceptance is decided entirely by `buf[0] & 0x80` at 0x08009914 and by the table at 0x080099F0.

/** `cmp r4,#9 ; bcc` at 0x0800992A — gate A. Nothing is dispatched below 9 buffered bytes. */
export const GATE_A = 9;
/** `cmp r4,#10 ; bcs` at 0x080099D8 — gate B. The 58-case dispatch needs 10. */
export const GATE_B = 10;
/** `memcpy(0x200004F8, buf, 10)` at 0x080099B4 runs at gate A, so it reads one byte past count. */
export const FRAME_LEN = 10;

/**
 * The 58-case table at 0x080099F0, stride 2 (`TBB.W [PC,R2]`, base 0x080099F0), indexed by
 * `buf[0] - 0xC0` with `buf[0] - 0xC0 <= 0x39` enforced at 0x080099E2.
 * A `null` entry is table byte 0x1D, which lands on `b 0x08009920` — flush and return.
 * Values are the kind stored to `ctx[29]` (`0x2000050D`) at 0x08009A84.
 */
const DISPATCH: readonly (number | null)[] = buildDispatch();

function buildDispatch(): (number | null)[] {
	const t: (number | null)[] = new Array(58).fill(null);
	const put = (b0: number, kind: number) => {
		t[b0 - 0xc0] = kind;
	};
	put(0xc0, 0xa0);
	put(0xc1, 0xa1);
	put(0xc2, 0xa2);
	put(0xc3, 0xa3);
	put(0xc4, 0xa4);
	put(0xc5, 0xa5);
	put(0xc8, 0xa6);
	put(0xc9, 0xa7);
	for (const [b, k] of [
		[0xd0, 0xe0], [0xd2, 0xe0], [0xd4, 0xe0], [0xd8, 0xe0],
		[0xd1, 0xe1], [0xd3, 0xe1], [0xd5, 0xe1], [0xd9, 0xe1],
	] as const)
		put(b, k);
	put(0xe0, 0xa0);
	put(0xe1, 0xa1);
	put(0xe2, 0x22);
	put(0xe3, 0x23);
	put(0xe4, 0xa2);
	put(0xe5, 0xa3);
	put(0xe8, 0xa4);
	put(0xe9, 0xa5);
	put(0xf0, 0xa8);
	put(0xf1, 0xa9);
	put(0xf2, 0x60);
	put(0xf4, 0x60);
	put(0xf8, 0x60);
	put(0xf3, 0x61);
	put(0xf5, 0x61);
	put(0xf9, 0x61);
	return t;
}

/** `buf[0] == 0xA0` at 0x080099A2 — a separate arm, not part of the dispatch table. */
export const A0_HEADER = 0xa0;
/** `cmp r0,#0x80` at 0x08009A50 — the out-of-range arm, kind 0xC0 with `R1 = 1`. */
export const OOR_HEADER = 0x80;

/** `sub_8008B60(kind & 1 ? 2 : 1)` at 0x08009A94, zeroed when `R1 != 0` (the 0x80 arm). */
export function contactState(kind: number, oorArm: boolean): 0 | 1 | 2 {
	if (oorArm) return 0;
	return kind & 1 ? 2 : 1;
}

export function kindFor(header: number): number | null {
	if (header === OOR_HEADER) return 0xc0;
	const slot = header - 0xc0;
	if (slot < 0 || slot >= DISPATCH.length) return null;
	return DISPATCH[slot] ?? null;
}

/** The 32 live headers in `0xC0..0xF9`. `0x80` and `0xA0` are live but have their own arms. */
export const LIVE_HEADERS: readonly number[] = DISPATCH.map((k, i) => (k === null ? -1 : 0xc0 + i)).filter(
	(v) => v >= 0,
);
export const LIVE_HEADERS_ALL: readonly number[] = [OOR_HEADER, ...LIVE_HEADERS];
const LIVE_SET = new Set<number>(LIVE_HEADERS_ALL);

/** True for every byte0 the parser will dispatch on, including the two special arms. */
export function isLiveHeader(b: number): boolean {
	return LIVE_SET.has(b);
}

/** True for the 32 values the 58-case table resolves to a kind. */
export function isDispatchHeader(b: number): boolean {
	const slot = b - 0xc0;
	return slot >= 0 && slot < DISPATCH.length && DISPATCH[slot] !== null;
}

/** A decoded frame. This is what the parser is supposed to produce, and what the corpus carries. */
export interface Frame {
	header: number;
	/** bytes 1..9, in wire order */
	payload: Uint8Array;
}

/** A report as `sub_80069A8` would build it from the context block. */
export interface Report {
	kind: number;
	x: number;
	y: number;
	p: number;
	tiltX: number;
	tiltY: number;
	contact: 0 | 1 | 2;
}

const clampTilt = (v: number): number => (v > 60 ? 60 : v < -60 ? -60 : v);

/**
 * Field extraction, 0x08009A98..0x08009B3E. The shifts are the compiled ones:
 *   X = ((buf1 & 0x7F) << 9) | ((buf2 & 0x7F) << 2) | ((buf9 >> 2) & 3)   ; ctx 31:30
 *   Y = ((buf3 & 0x7F) << 9) | ((buf4 & 0x7F) << 2) | (buf9 & 3)          ; ctx 33:32
 *   P = (buf5 << 7) | (buf6 & 0x7F)                                       ; ctx 35:34
 * `buf[1]` bit 7, `buf[2]` bits 6-7, `buf[6]` bit 7, `buf[7]`/`buf[8]` bit 7 and `buf[9]` bit 7
 * never reach the report: the `STRB`s truncate them or the masks clear them. They are don't-care
 * on the wire, which is why the injection harness sweeps them (see `don't-care` below).
 */
export function decode(header: number, p: Uint8Array, hold: 0 | 1 | 2 = 1): Report {
	const kind = kindFor(header);
	if (kind === null) throw new Error(`header 0x${header.toString(16)} is not live`);
	const b9 = p[8]!;
	const x = ((p[0]! & 0x7f) << 9) | ((p[1]! & 0x7f) << 2) | ((b9 >> 2) & 3);
	const y = ((p[2]! & 0x7f) << 9) | ((p[3]! & 0x7f) << 2) | (b9 & 3);
	const pr = (p[4]! << 7) | (p[5]! & 0x7f);
	const contact = b9 & 0x70 ? (b9 & 0x10 ? 1 : hold) : 0;
	return {
		kind,
		x,
		y,
		p: pr,
		tiltX: clampTilt((p[6]! & 0x7f) - 0x40),
		tiltY: clampTilt((p[7]! & 0x7f) - 0x40),
		contact,
	};
}

/** Report identity for accept/reject accounting: the five fields the wire actually determines. */
export function reportKey(r: Report): string {
	return `${r.kind}:${r.x}:${r.y}:${r.p}:${r.tiltX}:${r.tiltY}`;
}

/**
 * Don't-care bits, indexed by wire byte position 0..9, as the mask of bits the 12-byte HID report
 * cannot reveal. Derived from the extraction at 0x08009A98..0x08009B3E, bit by bit:
 *
 *   buf1  bits 0-6 -> X 9-15 (bit 6 -> X15, always 0 in this panel's range); bit 7 dropped    -> 0x80
 *   buf2  bits 0-5 -> X 2-7, bit 6 -> X 8 by both routes; bit 7 dropped                     -> 0x80
 *   buf3  bits 0-6 -> Y 9-15; bit 7 dropped                                                  -> 0x80
 *   buf4  bits 0-5 -> Y 2-7, bit 6 -> Y 8 by both routes; bit 7 dropped                      -> 0x80
 *   buf5  bit 7 -> P bit 14, carried by the report                                           -> 0x00
 *   buf6  bits 0-6 -> P 0-6 (masked); bit 7 free                                             -> 0x80
 *   buf7  bits 0-6 -> tilt X (masked); bit 7 free                                            -> 0x80
 *   buf8  bits 0-6 -> tilt Y (masked); bit 7 free                                            -> 0x80
 *   buf9  bits 0-6 -> X/Y low pair, contact, buttons; bit 7 free                             -> 0x80
 *
 * Eight free bits per frame out of 72 payload bits. Any injection model has to choose a value for
 * them; the harness runs 0x00 and 0xFF and reports both. The true fill is NOT MEASURED — the host
 * side cannot see it — so no conclusion below rests on one choice.
 */
export const DONT_CARE: readonly (readonly number[])[] = [
	[], [0x80], [0x80], [0x80], [0x80], [], [0x80], [0x80], [0x80], [0x80],
];

export function freeMask(i: number): number {
	let m = 0;
	for (const b of DONT_CARE[i] ?? []) m |= b;
	return m;
}

/** Apply a don't-care fill (0x00 or 0xFF) to a frame's payload. */
export function withFill(header: number, p: Uint8Array, fill: 0x00 | 0xff): Frame {
	const q = new Uint8Array(9);
	for (let i = 0; i < 9; i++) q[i] = (p[i]! & ~freeMask(i + 1)) | (freeMask(i + 1) & fill);
	return { header, payload: q };
}

/**
 * Inverse of `decode` for corpus reconstruction: choose payload bits that reproduce `r` exactly.
 * Only the constrained bits are set; the free bits are left to `withFill`.
 */
export function encode(header: number, r: Report): Frame {
	if (kindFor(header) !== r.kind) throw new Error(`kind mismatch for header 0x${header.toString(16)}`);
	const p = new Uint8Array(9);
	p[0] = (r.x >> 9) & 0x7f;
	p[1] = ((r.x >> 2) & 0x3f) | (((r.x >> 8) & 1) << 6);
	p[2] = (r.y >> 9) & 0x7f;
	p[3] = ((r.y >> 2) & 0x3f) | (((r.y >> 8) & 1) << 6);
	p[4] = (r.p >> 7) & 0xff;
	p[5] = r.p & 0x7f;
	p[6] = (r.tiltX + 0x40) & 0x7f;
	p[7] = (r.tiltY + 0x40) & 0x7f;
	p[8] = ((r.x & 3) << 2) | (r.y & 3) | (r.contact ? 0x10 | (r.kind & 1) : 0);
	return { header, payload: p };
}

export function serialise(frames: readonly Frame[]): Uint8Array {
	const out = new Uint8Array(frames.length * FRAME_LEN);
	frames.forEach((f, i) => {
		out[i * FRAME_LEN] = f.header;
		out.set(f.payload, i * FRAME_LEN + 1);
	});
	return out;
}

/** Decode a 10-byte window at `off`. Throws if the header is not live — callers gate on that. */
export function decodeAt(bytes: Uint8Array, off: number, hold: 0 | 1 | 2 = 1): Report {
	return decode(bytes[off]!, bytes.subarray(off + 1, off + 10), hold);
}
