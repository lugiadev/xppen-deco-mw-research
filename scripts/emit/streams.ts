// origin: new — the inputs the benchmark runs against.
//
// Real: the four P1 USBPcap windows. Their payloads are verbatim captured reports, replayed at their
// captured arrival instants. Every report an architecture emits from one of those is either a
// verbatim copy (marked REAL) or arithmetic on real samples (marked SYNTHETIC). Neither is a new
// measurement of the pen.
//
// Synthetic: analytic trajectories whose position is known at every instant, sampled by a modelled
// digitiser. Only these can carry a positional-error number, because only these have ground truth.

import { existsSync } from "node:fs";
import { basename } from "node:path";
import { decode, readPenPayloads } from "./capture";
import { type Sample, UNITS_PER_MM } from "./types";
import { type Truth, sampleTrajectory, trajectories } from "./truth";

export interface Input {
	id: string;
	kind: "real" | "synthetic";
	note: string;
	samples: Sample[];
	truth?: Truth;
}

export const CAPTURES = [
	"artifacts/captures/p1-20261206T020502Z-usbpcap-winA.pcap",
	"artifacts/captures/p1-20261206T020502Z-usbpcap-winB.pcap",
	"artifacts/captures/p1-20261206T020502Z-usbpcap-winC.pcap",
	"artifacts/captures/p1-20261206T020502Z-usbpcap-winD.pcap",
];

const WINDOW_NOTE: Record<string, string> = {
	A: "stationary, 79.3 % duplicate payloads",
	B: "slow/medium sweep, 97.5 % distinct payloads",
	C: "fast sweep, 72 gaps > 12 ms, peak 2408 mm/s",
	D: "step-and-hold, 31.9 % duplicate payloads",
};

export function loadReal(root = "."): Input[] {
	const out: Input[] = [];
	for (const rel of CAPTURES) {
		const path = `${root}/${rel}`.replace(/\/\.\//g, "/");
		if (!existsSync(path)) continue;
		const name = basename(rel);
		const letter = /win([ABCD])/.exec(name)?.[1] ?? "?";
		const payloads = readPenPayloads(path);
		const samples: Sample[] = payloads.map((p) => {
			const r = decode(p.b);
			return { tUs: p.tUs, x: r.x, y: r.y, pressure: r.pressure, tiltX: r.tiltX, tiltY: r.tiltY, type: r.type };
		});
		out.push({ id: `real-${letter}`, kind: "real", note: `window ${letter}: ${WINDOW_NOTE[letter] ?? ""}`, samples });
	}
	return out;
}

/** The frame interval distribution actually observed, in µs. Used to give synthetic inputs the
 *  cadence a real capture has, instead of a modelled period nobody measured. */
export function empiricalGaps(samples: Sample[]): number[] {
	const out: number[] = [];
	for (let i = 1; i < samples.length; i++) out.push(samples[i]!.tUs - samples[i - 1]!.tUs);
	return out;
}

export function loadSynthetic(cadenceFrom: Sample[], seedBase = 100): Input[] {
	const gaps = empiricalGaps(cadenceFrom);
	const out: Input[] = [];
	for (const [i, truth] of trajectories().entries()) {
		const samples = sampleTrajectory(truth, { gapsUs: gaps, seed: seedBase + i }) as Sample[];
		out.push({ id: `syn-${truth.id}`, kind: "synthetic", note: truth.note, samples, truth });
	}
	return out;
}

/** Millimetres of travel over the stream, from the samples alone. Sanity, not a metric. */
export function travelMm(samples: Sample[]): number {
	let d = 0;
	for (let i = 1; i < samples.length; i++) {
		d += Math.hypot(samples[i]!.x - samples[i - 1]!.x, samples[i]!.y - samples[i - 1]!.y) / UNITS_PER_MM;
	}
	return d;
}
