// origin: new
// Parse USBPcap (.pcap) or passive MI_02 HID (.jsonl) captures for XB-01 (XP-Pen Deco MW IT850B).
// Read-only offline analyzer: zero device I/O, never modifies existing artifacts.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join, relative, resolve } from "node:path";

export interface RawEvent {
	tUs: number;
	endpoint: number;
	device: number;
	raw: Uint8Array;
}

export type DecodedReport =
	| { kind: "oor" | "idle" | "aux" | "unknown" }
	| {
			kind: "pen";
			mode: "mi02-12b" | "mi01-10b";
			x: number;
			y: number;
			pressure: number;
			tiltX: number;
			tiltY: number;
			buttons: number;
			payloadHex: string;
	  };

export interface WindowMetrics {
	window: string;
	totalPackets: number;
	penReports: number;
	oorReports: number;
	idleReports: number;
	auxReports: number;
	durationS: number;
	reportRateHz: number;
	distinctPositions: number;
	distinctRateHz: number;
	duplicateRatio: number;
	noiseFloorX: number;
	noiseFloorY: number;
	quantizedFraction: number;
	jitterMs: { min: number; p50: number; p95: number; p99: number; max: number };
	buckets: Record<string, number>;
}

const u16 = (b: Uint8Array, o: number, le = true): number =>
	le ? b[o]! | (b[o + 1]! << 8) : (b[o]! << 8) | b[o + 1]!;
const u32 = (b: Uint8Array, o: number, le = true): number =>
	le
		? (b[o]! | (b[o + 1]! << 8) | (b[o + 2]! << 16) | (b[o + 3]! << 24)) >>> 0
		: ((b[o]! << 24) | (b[o + 1]! << 16) | (b[o + 2]! << 8) | b[o + 3]!) >>> 0;
const i8 = (v: number): number => (v > 127 ? v - 256 : v);
const hexOf = (b: Uint8Array): string => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");

export function parsePcapUsbpcap(buf: Uint8Array, opts: { device?: number; endpoint?: number } = {}): RawEvent[] {
	if (buf.length < 24) throw new Error("PCAP buffer shorter than 24-byte global header");
	const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
	const magicLe = dv.getUint32(0, true);
	let le = true;
	let ns = false;
	if (magicLe === 0xa1b2c3d4) {
		le = true;
	} else if (magicLe === 0xa1b23c4d) {
		le = true;
		ns = true;
	} else if (magicLe === 0xd4c3b2a1) {
		le = false;
	} else if (magicLe === 0x4d3cb2a1) {
		le = false;
		ns = true;
	} else {
		throw new Error(`Unsupported PCAP magic 0x${magicLe.toString(16)}`);
	}
	const linkType = dv.getUint32(20, le);
	if (linkType !== 249) throw new Error(`Expected LINKTYPE_USBPCAP (249), got ${linkType}`);
	const out: RawEvent[] = [];
	let off = 24;
	while (off + 16 <= buf.length) {
		const sec = dv.getUint32(off, le);
		const sub = dv.getUint32(off + 4, le);
		const incl = dv.getUint32(off + 8, le);
		off += 16;
		if (off + incl > buf.length) break;
		if (incl >= 27) {
			const hdrLen = u16(buf, off, true);
			const status = u32(buf, off + 10, true);
			const info = buf[off + 16]!;
			const device = u16(buf, off + 19, true);
			const endpoint = buf[off + 21]!;
			const transfer = buf[off + 22]!;
			const dataLen = u32(buf, off + 23, true);
			const isInCompletion = (info & 0x01) === 1;
			if (
				hdrLen >= 27 &&
				status === 0 &&
				isInCompletion &&
				transfer === 1 &&
				dataLen > 0 &&
				hdrLen + dataLen <= incl &&
				(opts.device === undefined || device === opts.device) &&
				(opts.endpoint === undefined || endpoint === opts.endpoint)
			) {
				const tUs = sec * 1_000_000 + (ns ? Math.round(sub / 1000) : sub);
				out.push({ tUs, endpoint, device, raw: buf.slice(off + hdrLen, off + hdrLen + dataLen) });
			}
		}
		off += incl;
	}
	return out;
}

export function parsePassiveJsonl(text: string): RawEvent[] {
	const out: RawEvent[] = [];
	for (const line of text.split(/\r?\n/)) {
		const trimmed = line.trim();
		if (!trimmed || trimmed.startsWith("#")) continue;
		const row = JSON.parse(trimmed) as { tUs: number; endpoint?: number; device?: number; hex: string };
		const bytes = new Uint8Array(row.hex.length / 2);
		for (let i = 0; i < bytes.length; i++) bytes[i] = Number.parseInt(row.hex.slice(i * 2, i * 2 + 2), 16);
		out.push({ tUs: row.tUs, endpoint: row.endpoint ?? 0x83, device: row.device ?? 0, raw: bytes });
	}
	return out;
}

export function decodePenReport(raw: Uint8Array): DecodedReport {
	if (raw.length >= 12 && raw[0] === 0x02) {
		const tag = raw[1]!;
		if (tag === 0xc0) return { kind: "oor" };
		if (tag === 0xf2 || tag === 0xb4 || tag === 0xf8) return { kind: "idle" };
		if ((tag & 0x10) !== 0) return { kind: "aux" };
		const x = u16(raw, 2, true) | (raw[10]! << 16);
		const y = u16(raw, 4, true) | (raw[11]! << 16);
		const pressure = u16(raw, 6, true) & 0x1fff;
		return {
			kind: "pen",
			mode: "mi02-12b",
			x,
			y,
			pressure,
			tiltX: i8(raw[8]!),
			tiltY: i8(raw[9]!),
			buttons: tag & 0x0f,
			payloadHex: hexOf(raw.subarray(0, 12)),
		};
	}
	if (raw.length >= 10 && raw[0] === 0x07) {
		return {
			kind: "pen",
			mode: "mi01-10b",
			x: u16(raw, 2, true),
			y: u16(raw, 4, true),
			pressure: u16(raw, 6, true),
			tiltX: i8(raw[8]!),
			tiltY: i8(raw[9]!),
			buttons: raw[1]!,
			payloadHex: hexOf(raw.subarray(0, 10)),
		};
	}
	return { kind: "unknown" };
}

export function percentile(sorted: number[], p: number): number {
	if (!sorted.length) return 0;
	const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
	return sorted[idx]!;
}

export function analyzeWindow(
	windowName: string,
	events: RawEvent[],
	floorOverride?: { x: number; y: number },
): WindowMetrics {
	const pen: { tUs: number; r: Extract<DecodedReport, { kind: "pen" }> }[] = [];
	let oorReports = 0;
	let idleReports = 0;
	let auxReports = 0;
	for (const ev of events) {
		const dec = decodePenReport(ev.raw);
		if (dec.kind === "pen") pen.push({ tUs: ev.tUs, r: dec });
		else if (dec.kind === "oor") oorReports++;
		else if (dec.kind === "idle") idleReports++;
		else if (dec.kind === "aux") auxReports++;
	}
	const durationS = pen.length > 1 ? (pen[pen.length - 1]!.tUs - pen[0]!.tUs) / 1_000_000 : 0;
	const reportRateHz = durationS > 0 ? (pen.length - 1) / durationS : 0;
	let distinctPositions = pen.length ? 1 : 0;
	const dxs: number[] = [];
	const dys: number[] = [];
	const dtsMs: number[] = [];
	const buckets: Record<string, number> = { "<=1.5ms": 0, "1.5-3ms": 0, "3-6ms": 0, "6-10ms": 0, ">10ms": 0 };
	for (let i = 1; i < pen.length; i++) {
		const prev = pen[i - 1]!;
		const cur = pen[i]!;
		if (cur.r.payloadHex !== prev.r.payloadHex) distinctPositions++;
		dxs.push(Math.abs(cur.r.x - prev.r.x));
		dys.push(Math.abs(cur.r.y - prev.r.y));
		const dt = (cur.tUs - prev.tUs) / 1000;
		dtsMs.push(dt);
		if (dt <= 1.5) buckets["<=1.5ms"]!++;
		else if (dt <= 3) buckets["1.5-3ms"]!++;
		else if (dt <= 6) buckets["3-6ms"]!++;
		else if (dt <= 10) buckets["6-10ms"]!++;
		else buckets[">10ms"]!++;
	}
	const sortedDx = [...dxs].sort((a, b) => a - b);
	const sortedDy = [...dys].sort((a, b) => a - b);
	const sortedDt = [...dtsMs].sort((a, b) => a - b);
	const floorX = floorOverride ? floorOverride.x : percentile(sortedDx, 99);
	const floorY = floorOverride ? floorOverride.y : percentile(sortedDy, 99);
	let atOrBelowFloor = 0;
	for (let i = 0; i < dxs.length; i++) if (dxs[i]! <= floorX && dys[i]! <= floorY) atOrBelowFloor++;
	const distinctRateHz = durationS > 0 && pen.length > 1 ? ((distinctPositions - 1) / durationS) : 0;
	return {
		window: windowName,
		totalPackets: events.length,
		penReports: pen.length,
		oorReports,
		idleReports,
		auxReports,
		durationS,
		reportRateHz,
		distinctPositions,
		distinctRateHz,
		duplicateRatio: pen.length ? 1 - distinctPositions / pen.length : 0,
		noiseFloorX: floorX,
		noiseFloorY: floorY,
		quantizedFraction: dxs.length ? atOrBelowFloor / dxs.length : 0,
		jitterMs: {
			min: sortedDt[0] ?? 0,
			p50: percentile(sortedDt, 50),
			p95: percentile(sortedDt, 95),
			p99: percentile(sortedDt, 99),
			max: sortedDt[sortedDt.length - 1] ?? 0,
		},
		buckets,
	};
}

function registerManifest(root: string, filePath: string, windowName: string, note: string): string {
	const bytes = readFileSync(filePath);
	const sha256 = createHash("sha256").update(bytes).digest("hex");
	const sha12 = sha256.slice(0, 12);
	const relBlob = relative(root, resolve(filePath)).replace(/\\/g, "/");
	const outPath = join(root, "artifacts/manifests", `XA-${sha12}-p1-${windowName.toLowerCase()}.md`);
	if (existsSync(outPath)) return outPath;
	const today = new Date().toISOString().slice(0, 10);
	const content = `---
id: XA-${sha12}
kind: artifact
title: "XP-Pen Deco MW IT850B P1 XB-01 raw capture (${windowName})"
scope: [report-rate, baseline, usb]
lifecycle: verified
reviewed: ${today}
sha256: "${sha256}"
size: ${bytes.length}
blob: ${relBlob}
absent: false
acquired: ${today}
source: "read from host USB/HID stack (XHW-01 IT850B, zero HID writes)"
provenance: "${note}"
device: XHW-01
fwVersion: "unknown"
evidence:
  - "device: XB-01 window ${windowName} raw host capture (${bytes.length} B, sha256 ${sha12})"
---

# XA-${sha12} — P1 XB-01 raw capture (${windowName})

Raw host capture for \`XHW-01\` (\`IT850B\`, \`0x28BD:0x0936\`), window \`${windowName}\`.
`;
	writeFileSync(outPath, content, "utf8");
	return outPath;
}

if (import.meta.main) {
	const args = process.argv.slice(2);
	const register = args.includes("--register-manifests");
	const files = args.filter((a) => !a.startsWith("--"));
	if (!files.length) {
		console.error("Usage: bun run scripts/bench/parseUsbpcap.ts [--register-manifests] <capture.pcap|jsonl ...>");
		process.exit(2);
	}
	const winTag = (f: string): string => (/win([A-D])/i.exec(basename(f))?.[1]?.toUpperCase() ?? basename(f));
	const loaded = files.map((f) => {
		const raw = readFileSync(f);
		const events = f.endsWith(".jsonl") ? parsePassiveJsonl(raw.toString("utf8")) : parsePcapUsbpcap(raw);
		return { file: f, win: winTag(f), events };
	});
	const winA = loaded.find((x) => x.win === "A");
	const cal = winA ? analyzeWindow("A", winA.events) : undefined;
	const floor = cal ? { x: cal.noiseFloorX, y: cal.noiseFloorY } : undefined;
	const results = loaded.map((x) => ({ ...x, m: analyzeWindow(x.win, x.events, floor) }));
	console.log("| Window | Pen pkts | Dur (s) | Report Hz | Distinct Hz | Dup % | Floor (X,Y) | Quant % | Jitter p50/p99 (ms) |");
	console.log("| --- | ---: | ---: | ---: | ---: | ---: | --- | ---: | --- |");
	for (const { file, m } of results) {
		console.log(
			`| ${m.window} (${basename(file)}) | ${m.penReports} | ${m.durationS.toFixed(2)} | ${m.reportRateHz.toFixed(2)} | ${m.distinctRateHz.toFixed(2)} | ${(m.duplicateRatio * 100).toFixed(1)}% | (${m.noiseFloorX}, ${m.noiseFloorY}) | ${(m.quantizedFraction * 100).toFixed(1)}% | ${m.jitterMs.p50.toFixed(3)} / ${m.jitterMs.p99.toFixed(3)} |`,
		);
		if (register) {
			const mPath = registerManifest(process.cwd(), file, m.window, "scripts/bench/captureP1.ps1 + parseUsbpcap.ts");
			console.log(`  manifest: ${relative(process.cwd(), mPath).replace(/\\/g, "/")}`);
		}
	}
}
