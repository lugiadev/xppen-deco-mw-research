// origin: new
import { describe, expect, test } from "bun:test";
import { analyzeWindow, decodePenReport, parsePassiveJsonl, parsePcapUsbpcap } from "./parseUsbpcap";

function buildTestPcap(packets: { tUs: number; device: number; endpoint: number; info: number; status?: number; transfer?: number; payload: Uint8Array }[]): Uint8Array {
	const chunks: Uint8Array[] = [];
	const hdr = new Uint8Array(24);
	const hdv = new DataView(hdr.buffer);
	hdv.setUint32(0, 0xa1b2c3d4, true);
	hdv.setUint16(4, 2, true);
	hdv.setUint16(6, 4, true);
	hdv.setUint32(16, 65535, true);
	hdv.setUint32(20, 249, true); // LINKTYPE_USBPCAP
	chunks.push(hdr);
	for (const p of packets) {
		const incl = 27 + p.payload.length;
		const rec = new Uint8Array(16 + incl);
		const dv = new DataView(rec.buffer);
		dv.setUint32(0, Math.floor(p.tUs / 1_000_000), true);
		dv.setUint32(4, p.tUs % 1_000_000, true);
		dv.setUint32(8, incl, true);
		dv.setUint32(12, incl, true);
		dv.setUint16(16, 27, true);
		dv.setUint32(16 + 10, p.status ?? 0, true);
		dv.setUint16(16 + 14, 0x0009, true);
		rec[16 + 16] = p.info;
		dv.setUint16(16 + 19, p.device, true);
		rec[16 + 21] = p.endpoint;
		rec[16 + 22] = p.transfer ?? 1;
		dv.setUint32(16 + 23, p.payload.length, true);
		rec.set(p.payload, 16 + 27);
		chunks.push(rec);
	}
	const total = chunks.reduce((a, c) => a + c.length, 0);
	const out = new Uint8Array(total);
	let pos = 0;
	for (const c of chunks) {
		out.set(c, pos);
		pos += c.length;
	}
	return out;
}

function makeMi02(x: number, y: number, pressure = 4096, tag = 0xa1): Uint8Array {
	const b = new Uint8Array(12);
	b[0] = 0x02;
	b[1] = tag;
	b[2] = x & 0xff;
	b[3] = (x >> 8) & 0xff;
	b[10] = (x >> 16) & 0xff;
	b[4] = y & 0xff;
	b[5] = (y >> 8) & 0xff;
	b[11] = (y >> 16) & 0xff;
	b[6] = pressure & 0xff;
	b[7] = (pressure >> 8) & 0x1f;
	b[8] = 5;
	b[9] = 250; // -6 int8
	return b;
}

describe("parseUsbpcap & XB-01 analyzer", () => {
	test("decodes MI_02 12-byte vendor report matching OTD XP_PenTabletPressureOffsetOverflowReport", () => {
		const raw = makeMi02(40640, 25400, 8191, 0xa3);
		const d = decodePenReport(raw);
		expect(d.kind).toBe("pen");
		if (d.kind === "pen") {
			expect(d.x).toBe(40640);
			expect(d.y).toBe(25400);
			expect(d.pressure).toBe(8191);
			expect(d.tiltX).toBe(5);
			expect(d.tiltY).toBe(-6);
		}
		expect(decodePenReport(new Uint8Array([0x02, 0xc0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])).kind).toBe("oor");
		expect(decodePenReport(new Uint8Array([0x02, 0xf2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])).kind).toBe("idle");
	});

	test("filters USBPcap to Interrupt IN completions and separates report rate vs distinct rate", () => {
		const pkts = [];
		// 101 pen reports spaced 5ms apart (200 Hz) across 0.500s, repeating every position twice (100 Hz distinct)
		for (let i = 0; i <= 100; i++) {
			const pos = Math.floor(i / 2) * 10;
			pkts.push({ tUs: 1_000_000 + i * 5000, device: 2, endpoint: 0x83, info: 0x01, payload: makeMi02(1000 + pos, 2000 + pos) });
		}
		// Noise packets that MUST be filtered out: OUT request (info=0), other device, idle 0xF2
		pkts.push({ tUs: 1_002_000, device: 2, endpoint: 0x03, info: 0x00, payload: makeMi02(9999, 9999) });
		pkts.push({ tUs: 1_003_000, device: 7, endpoint: 0x83, info: 0x01, payload: makeMi02(9999, 9999) });
		pkts.push({
			tUs: 1_004_000,
			device: 2,
			endpoint: 0x83,
			info: 0x01,
			payload: new Uint8Array([0x02, 0xf2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
		});
		const events = parsePcapUsbpcap(buildTestPcap(pkts), { device: 2, endpoint: 0x83 });
		expect(events.length).toBe(102); // 101 pen + 1 idle on target device
		const m = analyzeWindow("B", events, { x: 1, y: 1 });
		expect(m.penReports).toBe(101);
		expect(m.idleReports).toBe(1);
		expect(Math.round(m.reportRateHz)).toBe(200);
		expect(m.distinctPositions).toBe(51);
		expect(Math.round(m.distinctRateHz)).toBe(100);
		expect(m.jitterMs.p50).toBeCloseTo(5.0, 3);
		expect(m.jitterMs.p99).toBeCloseTo(5.0, 3);
	});

	test("calibrates Window A stationary noise floor and parses passive jsonl", () => {
		const lines = [
			"# header",
			JSON.stringify({ tUs: 0, endpoint: 131, hex: Buffer.from(makeMi02(5000, 5000, 1000)).toString("hex") }),
			JSON.stringify({ tUs: 5000, endpoint: 131, hex: Buffer.from(makeMi02(5002, 5001, 1000)).toString("hex") }),
			JSON.stringify({ tUs: 10000, endpoint: 131, hex: Buffer.from(makeMi02(5001, 5001, 1000)).toString("hex") }),
		].join("\n");
		const events = parsePassiveJsonl(lines);
		const cal = analyzeWindow("A", events);
		expect(cal.noiseFloorX).toBe(2);
		expect(cal.noiseFloorY).toBe(1);
		expect(cal.quantizedFraction).toBe(1);
	});
});
