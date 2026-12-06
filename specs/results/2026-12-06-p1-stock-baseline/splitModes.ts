// origin: new; offline reproduction of same-mode intervals in the P1 dossier.
// Run from the repository root: bun specs/results/2026-12-06-p1-stock-baseline/splitModes.ts
import { readFileSync } from "node:fs";
import { decodePenReport, parsePcapUsbpcap, percentile } from "../../../scripts/bench/parseUsbpcap";

for (const window of ["A", "B", "C", "D"]) {
	const path = `artifacts/captures/p1-20261206T020502Z-usbpcap-win${window}.pcap`;
	const events = parsePcapUsbpcap(readFileSync(path), { device: 2, endpoint: 0x83 });
	const values: Record<string, number[]> = { hover: [], tip: [] };
	let previous: { t: number; mode: string } | undefined;
	for (const event of events) {
		const report = decodePenReport(event.raw);
		if (report.kind !== "pen") { previous = undefined; continue; }
		const mode = (report.buttons & 1) ? "tip" : "hover";
		if (previous?.mode === mode) values[mode]!.push((event.tUs - previous.t) / 1000);
		previous = { t: event.tUs, mode };
	}
	for (const [mode, intervals] of Object.entries(values)) {
		intervals.sort((a, b) => a - b);
		const mean = intervals.reduce((sum, dt) => sum + dt, 0) / intervals.length;
		console.log(window, mode, "intervals", intervals.length, "median_ms", percentile(intervals, 50).toFixed(3),
			"p95_ms", percentile(intervals, 95).toFixed(3), "mean_interval_ms", mean.toFixed(3));
	}
}
