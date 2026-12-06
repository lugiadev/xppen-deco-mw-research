// origin: new — the live layer's gates, proven offline.
//
// Nothing here touches a device. These tests exist because the dangerous properties of the live
// transport are all structural: does the grant actually gate construction, does a report-ID
// collection get refused rather than guessed at, and does the read-only handle stay read-only.

import { describe, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { reportShape } from "./liveHid";
import {
	DeviceWriteGrant,
	MissingGrantError,
	VENDOR_LOGICAL_REPORT,
	VENDOR_REPORT_ID,
	VENDOR_WIRE_LENGTH,
} from "./liveTransport";

function decisionsDir(files: Record<string, string>): string {
	const dir = mkdtempSync(join(tmpdir(), "xpd-decisions-"));
	for (const [name, body] of Object.entries(files)) writeFileSync(join(dir, name), body);
	return dir;
}

const ACTIVE_WITH_WRITE = `---\nid: XD-99\nlifecycle: active\ngrants: [device-write]\n---\n`;
const ACTIVE_WITHOUT_WRITE = `---\nid: XD-98\nlifecycle: active\ngrants: []\n---\n`;
const SPENT_WITH_WRITE = `---\nid: XD-97\nlifecycle: spent\ngrants: [device-write]\n---\n`;
const DRAFT_WITH_WRITE = `---\nid: XD-96\nlifecycle: draft\ngrants: [device-write]\n---\n`;

describe("DeviceWriteGrant", () => {
	test("the repository's grant comes from XD-08 and from nothing else", () => {
		// This used to assert that no grant existed at all. It does now: the owner authorised one
		// deployment of one artifact. The assertion that matters is not "nothing is granted" but
		// "exactly what the owner granted is granted, and nothing more".
		const grant = DeviceWriteGrant.fromRepository();
		expect(grant.isGranted).toBe(true);
		expect(grant.citations).toEqual(["XD-08-performance-rc-deployment"]);
	});

	test("a spent decision does not grant, even when it lists device-write", () => {
		const dir = decisionsDir({ "XD-97.md": SPENT_WITH_WRITE });
		expect(() => DeviceWriteGrant.fromRepository(dir)).toThrow(/no active decision/);
	});

	test("a draft decision does not grant", () => {
		const dir = decisionsDir({ "XD-96.md": DRAFT_WITH_WRITE });
		expect(() => DeviceWriteGrant.fromRepository(dir)).toThrow(/no active decision/);
	});

	test("an active decision without the scope does not grant", () => {
		const dir = decisionsDir({ "XD-98.md": ACTIVE_WITHOUT_WRITE });
		expect(() => DeviceWriteGrant.fromRepository(dir)).toThrow(/no active decision/);
	});

	test("an active decision listing device-write grants, and cites itself", () => {
		const dir = decisionsDir({ "XD-99.md": ACTIVE_WITH_WRITE });
		const grant = DeviceWriteGrant.fromRepository(dir);
		expect(grant.isGranted).toBe(true);
		expect(grant.citations).toEqual(["XD-99"]);
	});

	test("a missing decisions directory is a refusal, not a pass", () => {
		expect(() => DeviceWriteGrant.fromRepository(join(tmpdir(), "xpd-does-not-exist-92f1"))).toThrow(
			/no decisions directory/,
		);
	});

	test("there is no public way to fabricate a grant", () => {
		// The constructor is private and the only factory reads governance records. A `new` here
		// must fail, which is what stops a caller from minting its own capability.
		const anyClass = DeviceWriteGrant as unknown as new () => unknown;
		expect(() => new anyClass()).toThrow();
	});
});

describe("reportShape", () => {
	test("the vendor collection is 32 bytes plus report ID 2", () => {
		expect(reportShape(VENDOR_WIRE_LENGTH, VENDOR_LOGICAL_REPORT)).toEqual({
			prependReportId: true,
			wireLength: VENDOR_WIRE_LENGTH,
		});
		expect(VENDOR_REPORT_ID).toBe(2);
		expect(VENDOR_WIRE_LENGTH).toBe(33);
	});

	test("the bootloader framed collection is 64 bytes with no report ID", () => {
		expect(reportShape(64, 64)).toEqual({ prependReportId: false, wireLength: 64 });
	});

	test("a descriptor that matches neither shape is refused rather than guessed", () => {
		expect(() => reportShape(65, 32)).toThrow(/matches neither/);
		expect(() => reportShape(33, 64)).toThrow(/matches neither/);
	});
});

describe("the live transport refuses to guess a report ID", () => {
	test("constructing it against a report-ID collection throws before opening anything", async () => {
		const { LiveBootloaderTransport } = await import("./liveTransport");
		const dir = decisionsDir({ "XD-99.md": ACTIVE_WITH_WRITE });
		const grant = DeviceWriteGrant.fromRepository(dir);
		// out=33 against a 64-byte logical report: the descriptor matches neither a bare report nor
		// one with an ID, so the shape is refused outright before any handle is opened.
		expect(
			() =>
				new LiveBootloaderTransport({
					grant,
					path: "x",
					outputReportByteLength: 33,
					logicalReportSize: 64,
				}),
		).toThrow(/matches neither/);

		// out=65 against 64 says "this collection carries a report ID". The framed protocol has no
		// such byte, and inventing one would put a wrong byte in front of a flash command.
		expect(
			() =>
				new LiveBootloaderTransport({
					grant,
					path: "x",
					outputReportByteLength: 65,
					logicalReportSize: 64,
				}),
		).toThrow(/will not guess one/);
	});

	test("a granted token with no decision behind it is rejected at construction", async () => {
		const { LiveBootloaderTransport } = await import("./liveTransport");
		const dir = decisionsDir({ "XD-98.md": ACTIVE_WITHOUT_WRITE });
		const fake = { isGranted: false, citations: [] } as unknown as DeviceWriteGrant;
		expect(() =>
			new LiveBootloaderTransport({ grant: fake, path: "x", outputReportByteLength: 64 }),
		).toThrow(MissingGrantError);
		expect(() => DeviceWriteGrant.fromRepository(dir)).toThrow(MissingGrantError);
	});
});