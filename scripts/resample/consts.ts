// origin: new
// Physical and timing constants for the resampling study. Every number here is derived from an
// artifact or an address on this disk; nothing is assumed. Read-only, zero device I/O.

/**
 * Coordinate scale, as measured on the wire.
 *
 * The 12-byte MI_02 report carries the coordinate AFTER the port-4 router's `floor(raw * 20/11)`
 * multiply (campaign W12, `artifacts/captures/deco-mw-...`; contradiction ledger CL-20). So the
 * integer in the report is in the 5080 LPI / 200 counts/mm space, not the 110 counts/mm space.
 *
 * Proof by arithmetic, not by citation: window C reaches X = 33078. At 110 counts/mm that is
 * 300.7 mm on a 203.2 mm panel — impossible. At 200 counts/mm it is 165.4 mm — inside the panel.
 * Window B's max of 32776 gives 297.9 mm vs 163.9 mm; same verdict.
 */
export const WIRE_COUNTS_PER_MM = 200;

/** Native digitiser grid before the multiply (2794 LPI, CL-20). Only used for cross-checking. */
export const NATIVE_COUNTS_PER_MM = 110;

/** Wire counts -> the pre-multiply digitiser counts (`x20/11` inverted). */
export const toNativeCounts = (wireCounts: number): number => (wireCounts * 11) / 20;

/**
 * Millimetres per wire count. Both scales agree: `((c*11/20) / 110) === c / 200`, so quoting
 * 110 counts/mm against native counts and 200 counts/mm against wire counts yields one answer.
 */
export const MM_PER_COUNT = 1 / WIRE_COUNTS_PER_MM;

/** Nominal report period, fitted from the captures (p3 §3: 4.716 ms in A, B, C). */
export const NOMINAL_PERIOD_MS = 4.716;

/** USB full-speed frame: EP 0x83 is `bInterval = 1`, so one emission opportunity per frame. */
export const USB_FRAME_MS = 1;

/** Everything we know about the information content of the stream, stated once. */
export const INFO_RATE_HZ = 1000 / NOMINAL_PERIOD_MS;

/** Printed at the head of every report this instrument produces. */
export const InfoNote =
	"Information rate: 212 Hz measured (one independent physical sample per 4.716 ms slot). " +
	"Any emission rate below is manufactured by choosing when to send, not by measuring more often.";

export const CAPTURES = {
	A: "artifacts/captures/p1-20261206T020502Z-usbpcap-winA.pcap",
	B: "artifacts/captures/p1-20261206T020502Z-usbpcap-winB.pcap",
	C: "artifacts/captures/p1-20261206T020502Z-usbpcap-winC.pcap",
	D: "artifacts/captures/p1-20261206T020502Z-usbpcap-winD.pcap",
} as const;

export type WindowName = keyof typeof CAPTURES;
