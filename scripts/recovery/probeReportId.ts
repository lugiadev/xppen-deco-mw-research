// origin: new — measure the bootloader's report ID. Read-only: `cmd 1` and `cmd 4` only.
//
// The bootloader collection declares `in = out = 65` against a 64-byte framed protocol, so one
// byte of every report is a report ID. Which one is a fact about the device, not something to
// infer: an ID in front of a flash command is the difference between "program this" and "program
// something else". This script asks the device, twice, and records the answer.
//
// Nothing here erases, programs or finalizes. If no ID produces an answer the script exits without
// having written anything but candidate `cmd 1` requests.

import { writeFileSync } from "node:fs";

import { describeDevices } from "../acq/hid";
import { enterBootloader } from "../bootloader/enterBootloader";
import { APP_BASE, FLASH_BASE } from "../bootloader/flash";
import { openLive } from "../bootloader/liveHid";
import { buildFrame, crc16, parseReport, rangeCrcRequest, splitReports } from "../bootloader/protocol";
import { DeviceWriteGrant, TARGET_VID } from "../bootloader/liveTransport";

const EVIDENCE = "artifacts/captures/bootloader-report-id.json";
const STOCK_PATH = "artifacts/blobs/deco-mw/ic902-main-f6e8eb565043.bin";

const line = (s = ""): void => console.log(s);

async function main(): Promise<void> {
	const grant = DeviceWriteGrant.fromRepository();
	if (!grant.isGranted) throw new Error("device-write is not granted");

	const t0 = Date.now();
	if (describeDevices(TARGET_VID, 0xfff1).length === 0) {
		const transition = await enterBootloader(grant);
		line(`transition: ok=${transition.ok} callError=${transition.callError} — ${transition.detail}`);
		if (!transition.ok) throw new Error("could not reach the bootloader");
	} else {
		line("bootloader already present");
	}
	line(`reached bootloader in ${Date.now() - t0} ms`);

	const boot = describeDevices(TARGET_VID, 0xfff1);
	const v = boot.find((d) => d.caps.usagePage === 0xff00) ?? boot[0];
	if (!v) throw new Error("bootloader present but no collection");
	line(
		`collection usage=${v.caps.usagePage.toString(16)}:${v.caps.usage.toString(16)} ` +
			`in=${v.caps.inputReportByteLength} out=${v.caps.outputReportByteLength} ` +
			`valueCaps in=${v.caps.numberInputValueCaps} out=${v.caps.numberOutputValueCaps}`,
	);

	const outLen = v.caps.outputReportByteLength;
	const logical = 64;
	const usesId = outLen === logical + 1;
	line(`framed report is ${logical} bytes; wire is ${outLen} => ${usesId ? "report ID present" : "no report ID"}`);

	const candidates = usesId ? [0x00, 0x01, 0x02, 0x03] : [null];
	const handle = openLive(v.path, outLen, "readwrite");

	const frame = buildFrame(Uint8Array.of(0x01)); // cmd 1, info
	const answered: { id: number | null; payload: number[] }[] = [];

	for (const id of candidates) {
		const wire = new Uint8Array(outLen);
		if (id !== null) wire[0] = id;
		const offset = id === null ? 0 : 1;
		wire.set(frame.subarray(0, Math.min(frame.length, outLen - offset)), offset);
		await handle.write(wire);

		const deadline = Date.now() + 800;
		while (Date.now() < deadline) {
			const report = await handle.read(300);
			if (!report) continue;
			const payload = parseReport(report);
			if (payload && payload[0] === 0x01) {
				answered.push({ id, payload: Array.from(payload) });
				break;
			}
		}
		line(`  id=${id === null ? "none" : `0x${id.toString(16).padStart(2, "0")}`} -> ${answered.some((a) => a.id === id) ? "ANSWERED" : "silence"}`);
	}

	if (answered.length === 0) {
		await handle.close();
		line("\nNo candidate report ID produced a reply to cmd 1. Nothing was written but probes.");
		process.exitCode = 2;
		return;
	}

	const winner = answered[0]!;
	line(`\ncmd 1 replied with id ${winner.id === null ? "none" : `0x${winner.id.toString(16)}`}: [${winner.payload.map((b) => b.toString(16).padStart(2, "0")).join(" ")}]`);

	// cmd 4 over the first application page, compared against the archived stock image.
	const stock = new Uint8Array(await Bun.file(STOCK_PATH).arrayBuffer());
	const spanBytes = 0x400;
	const expected = crc16(stock.subarray(APP_BASE - FLASH_BASE, APP_BASE - FLASH_BASE + spanBytes));
	const req = rangeCrcRequest(APP_BASE, spanBytes);
	const wireReq = new Uint8Array(outLen);
	const offset = winner.id === null ? 0 : 1;
	if (winner.id !== null) wireReq[0] = winner.id;
	wireReq.set(req.subarray(0, Math.min(req.length, outLen - offset)), offset);
	await handle.write(wireReq);

	let observed: number | null = null;
	const crcDeadline = Date.now() + 800;
	while (Date.now() < crcDeadline && observed === null) {
		const report = await handle.read(300);
		if (!report) continue;
		const payload = parseReport(report);
		if (payload && payload[0] === 0x04 && payload.length >= 3) observed = payload[1]! | (payload[2]! << 8);
	}
	await handle.close();

	line(
		`cmd 4 0x${APP_BASE.toString(16)} len 0x${spanBytes.toString(16)}: ` +
			`expected 0x${expected.toString(16).padStart(4, "0")} observed ${observed === null ? "NO REPLY" : `0x${observed.toString(16).padStart(4, "0")}`}`,
	);

	writeFileSync(
		EVIDENCE,
		JSON.stringify(
			{
				measuredAt: new Date().toISOString(),
				collection: { usagePage: v.caps.usagePage, usage: v.caps.usage, in: v.caps.inputReportByteLength, out: v.caps.outputReportByteLength },
				framedReportBytes: logical,
				usesReportId: usesId,
				reportId: winner.id,
				infoReply: winner.payload,
				crcProbe: { address: APP_BASE, length: spanBytes, expected, observed, matched: observed === expected },
			},
			null,
			2,
		),
	);
	line(`\nevidence written to ${EVIDENCE}`);

	if (!usesId) {
		line("\nThe collection declares no report ID; the transport needs no change.");
	} else if (winner.id === null) {
		process.exitCode = 2;
	} else {
		line(`\nReport ID is 0x${winner.id.toString(16).padStart(2, "0")}.`);
	}
	if (observed !== expected) process.exitCode = 3;
}

await main();