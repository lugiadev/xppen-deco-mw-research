// origin: new — the live deployment runner.
//
// Three phases, each gated, each refusing to continue past an ambiguity:
//
//   read      enter the bootloader and exchange only `cmd 1` and `cmd 4`. Validates the whole
//             transport against silicon without writing a byte of flash.
//   deploy    the full transaction from `liveDeploy.ts`.
//   status    report what the bus shows without touching anything.
//
// Run as:  bun run scripts/recovery/deployLive.ts <read|deploy|status>

import { readFileSync } from "node:fs";

import { describeDevices } from "../acq/hid";
import { enterBootloader } from "../bootloader/enterBootloader";
import { APP_BASE, FLASH_BASE } from "../bootloader/flash";
import { buildFrame, crc16, parseRangeCrcReply, parseReport, rangeCrcRequest } from "../bootloader/protocol";
import { openLive } from "../bootloader/liveHid";
import { STOCK_SHA256 } from "../bootloader/rollback";
import { Session } from "../bootloader/transport";
import { DeviceWriteGrant, TARGET_VID } from "../bootloader/liveTransport";
import { LiveBootloaderTransport } from "../bootloader/liveTransport";
import { liveDeploy, appContentEnd } from "./liveDeploy";
import { checkArtifact, RC_PATH, STOCK_PATH } from "./livePreflight";

const RC_SHA = "e8443d821d314bda1a86e462dff63ec877f4db5c0c98e7a7baabdd39e72ee33c";
const JOURNAL = "artifacts/captures/rc-deploy-journal.log";

const line = (s = ""): void => console.log(s);

function bus(): string {
	if (describeDevices(TARGET_VID, 0xfff1).length > 0) return "28BD:FFF1 (bootloader)";
	if (describeDevices(TARGET_VID, 0x0936).length > 0) return "28BD:0936 (runtime)";
	return "nothing";
}

async function main(): Promise<void> {
	const mode = process.argv[2] ?? "status";
	line(`bus: ${bus()}`);

	const grant = DeviceWriteGrant.fromRepository();
	line(`grant: ${grant.citations.join(", ")}`);

	if (mode === "status") return;

	const artifact = checkArtifact();
	line(`artifact: ${artifact.detail}`);
	if (artifact.level === "fail") throw new Error("artifact check failed");
	const stock = readFileSync(STOCK_PATH);
	line(`stock archive: ${stock.length} bytes present`);

	// ---- read-only round trip ---------------------------------------------------------------
	if (bus().startsWith("28BD:0936")) {
		const transition = await enterBootloader(grant);
		line(`transition: ok=${transition.ok} callError=${transition.callError} — ${transition.detail}`);
		if (!transition.ok || !transition.bootloaderPath) throw new Error("bootloader did not appear; stopping");
	}

	const boot = describeDevices(TARGET_VID, 0xfff1);
	const vendor = boot.find((d) => d.caps.usagePage === 0xff00) ?? boot[0];
	if (!vendor) throw new Error("bootloader present but no usable collection");
	line(`bootloader: in=${vendor.caps.inputReportByteLength} out=${vendor.caps.outputReportByteLength}`);

	const outLen = vendor.caps.outputReportByteLength;
	// The collection declares out = 65 against a 64-byte framed protocol, so a report ID is
	// present. Which one is measured here, never guessed: candidates are tried in order and the
	// first that produces a cmd 1 reply is used. Nothing but cmd 1 is sent during the probe.
	const usesId = outLen === 65;
	let reportId: number | undefined;
	if (usesId) {
		const probe = openLive(vendor.path, outLen, "readwrite");
		const frame = buildFrame(Uint8Array.of(0x01));
		for (const id of [0x00, 0x01, 0x02, 0x03]) {
			const wire = new Uint8Array(outLen);
			wire[0] = id;
			wire.set(frame.subarray(0, Math.min(frame.length, outLen - 1)), 1);
			await probe.write(wire);
			const deadline = Date.now() + 700;
			let hit = false;
			while (Date.now() < deadline && !hit) {
				const report = await probe.read(300);
				if (!report) continue;
				const payload = parseReport(report);
				if (payload && payload[0] === 0x01) hit = true;
			}
			line(`  report-id probe 0x${id.toString(16).padStart(2, "0")}: ${hit ? "ANSWERED" : "silence"}`);
			if (hit) {
				reportId = id;
				break;
			}
		}
		await probe.close();
		if (reportId === undefined) throw new Error("no report ID produced a cmd 1 reply; refusing to guess");
		line(`  measured report ID: 0x${reportId.toString(16).padStart(2, "0")}`);
	}

	const transport = new LiveBootloaderTransport({
		grant,
		path: vendor.path,
		outputReportByteLength: outLen,
		reportId,
	});
	const session = new Session(transport);

	const info = session.info();
	line(`cmd 1 info: ${info ? JSON.stringify(info) : "NO REPLY"}`);
	if (!info) {
		await transport.close();
		throw new Error("cmd 1 did not answer: the transport is not talking to this bootloader");
	}

	// cmd 4 over a span of the stock image the device already holds.
	const spanBytes = 0x1000;
	const stockBytes = new Uint8Array(stock);
	const spanStart = APP_BASE;
	const expected = crc16(stockBytes.subarray(spanStart - FLASH_BASE, spanStart - FLASH_BASE + spanBytes));
	const reply = session.request(rangeCrcRequest(spanStart, spanBytes));
	const observed = reply ? parseRangeCrcReply(reply) : null;
	line(
		`cmd 4 0x${spanStart.toString(16)} len 0x${spanBytes.toString(16)}: ` +
			`expected 0x${expected.toString(16).padStart(4, "0")} observed ${
				observed === null ? "NO REPLY" : `0x${observed.toString(16).padStart(4, "0")}`
			}`,
	);

	if (mode === "read") {
		await transport.close();
		if (observed === null) throw new Error("cmd 4 did not answer");
		line(
			observed === expected
				? "\nREAD-ONLY ROUND TRIP OK — the transport speaks this bootloader's protocol."
				: "\nMISMATCH — the transport talks, but the CRC disagrees with the archived stock image.",
		);
		return;
	}

	// ---- full transaction -------------------------------------------------------------------
	if (observed !== expected) {
		await transport.close();
		throw new Error("refusing to erase: cmd 4 does not reproduce the stock CRC, so verification cannot be trusted");
	}

	const image = readFileSync(RC_PATH);
	line(`\nprogram range: 0x${(APP_BASE + 8).toString(16)}..0x${(appContentEnd(image) - 1).toString(16)}, SP last`);
	const outcome = liveDeploy({
		grant,
		transport,
		image: new Uint8Array(image),
		expectedSha256: RC_SHA,
		journalPath: JOURNAL,
	});
	await transport.close();
	line(`\noutcome: ${JSON.stringify(outcome)}`);
	if (outcome.status !== "complete") process.exitCode = 1;
}

await main();