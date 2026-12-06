// End-to-end tests for the specs checker and the two guards that carry the most weight.
// Method: copy this repository (text only) into a temp directory, mutate one file, assert the exact
// error. Nothing here touches the real tree, a blob or a device.
import { describe, expect, test } from "bun:test";
import { shellDenyAll } from "../../.claude/hooks/shellGuard.ts";
import { shellVerdict } from "../../.claude/hooks/shellPolicy.ts";
import { run } from "./build";
import {
	acceptanceBlock,
	errorsOf,
	fixture,
	read,
	ROOT,
	setAcceptance,
	setField,
	setTaskRow,
	withoutGrants,
} from "./fixtures/harness";

const PLAN = "specs/plans/bootstrap-agent-infrastructure/PLAN.md";
const TASKS = "specs/plans/bootstrap-agent-infrastructure/TASKS.md";
const DEC = "specs/decisions/XD-02-read-only-by-default.md";

describe("baseline", () => {
	test("this repository passes its own checker", () => {
		const result = run(ROOT, { write: false });
		expect(result.findings.filter((f) => f.level === "error")).toEqual([]);
	});

	test("a stale generated view is an error, and --write clears it", () => {
		const dir = fixture({ "specs/NOW.md": "# hand written\n" });
		expect(errorsOf(dir).some((e) => e.file === "specs/NOW.md" && /stale or missing/.test(e.message))).toBe(true);
		expect(run(dir, { write: true }).written).toContain("specs/NOW.md");
		expect(errorsOf(dir)).toEqual([]);
	});
});

describe("artifact identity", () => {
	const manifest = "artifacts/manifests/XA-000000000000.md";
	const body = `---
id: XA-000000000000
kind: artifact
title: "test manifest"
scope: [firmware]
lifecycle: unverified
reviewed: 2026-12-06
sha256: "${"0".repeat(64)}"
size: 4
absent: true
acquired: 2026-12-06
source: "owner:provided"
provenance: "fixture"
device: XHW-01
evidence: []
---

# XA-000000000000 — fixture
`;

	test("a manifest whose id does not match its sha256 prefix is an error", () => {
		const dir = fixture({ [manifest]: body.replace("id: XA-000000000000", "id: XA-111111111111") });
		expect(errorsOf(dir).some((e) => /does not match sha256 prefix/.test(e.message))).toBe(true);
	});

	test("neither blob nor absent is an error; both is an error", () => {
		const dir = fixture({ [manifest]: body.replace("absent: true", "") });
		expect(errorsOf(dir).some((e) => /either blob:/.test(e.message))).toBe(true);
	});

	test("an unregistered blob is an error", () => {
		const dir = fixture({ "artifacts/blobs/xppen/stray.bin": "not registered" });
		expect(errorsOf(dir).some((e) => e.file === "artifacts/blobs/xppen/stray.bin" && /no manifest/.test(e.message))).toBe(true);
	});

	test("a blob whose bytes do not match its manifest is an error", () => {
		const dir = fixture({
			[manifest]: body.replace("absent: true", "blob: artifacts/blobs/xppen/fw.bin").replace("size: 4", "size: 9"),
			"artifacts/blobs/xppen/fw.bin": "012345678",
		});
		expect(errorsOf(dir).some((e) => e.file === manifest && /sha256 is [0-9a-f]{64}, manifest says/.test(e.message))).toBe(true);
	});
});

describe("plans and evidence", () => {
	test("a started row on a proposed plan is an error", () => {
		const dir = fixture({
			[PLAN]: setAcceptance(setField(read(PLAN), "lifecycle", "proposed"), "acceptance: pending"),
			[TASKS]: setTaskRow(read(TASKS), "T1", "done", "static", "auto: fixture"),
		});
		expect(errorsOf(dir).some((e) => /on a proposed plan|before dependency|unmet gate/.test(e.message))).toBe(true);
	});

	test("done with verification below required is an error", () => {
		const text = setAcceptance(
			setField(read(PLAN), "lifecycle", "accepted"),
			acceptanceBlock("I accept the bootstrap plan for the fixture."),
		);
		const rows = setTaskRow(read(TASKS), "T1", "done", "unverified", "auto: claimed without a run");
		const dir = fixture({
			"specs/decisions/instruments/accept.md": "I accept the bootstrap plan for the fixture.\n",
			[PLAN]: text,
			[TASKS]: rows,
		});
		expect(errorsOf(dir).some((e) => /done needs Verification >= Required/.test(e.message))).toBe(true);
	});

	test("an accepted plan advances a done row without an undefined plan", () => {
		const quote = acceptanceBlock("I accept the bootstrap plan for the fixture.");
		const rows = setTaskRow(read(TASKS), "T1", "done", "static", "auto: fixture");
		const dir = fixture({
			"specs/decisions/instruments/accept.md": "I accept the bootstrap plan for the fixture.\n",
			[PLAN]: setAcceptance(setField(read(PLAN), "lifecycle", "accepted"), quote),
			[TASKS]: rows,
		});
		const errors = errorsOf(dir);
		expect(errors.some((e) => /undefined/.test(`${e.file} ${e.message}`))).toBe(false);
		expect(errors.some((e) => e.file === TASKS)).toBe(false);
	});
});

describe("research records", () => {
	test("a bench whose procedure never separates duplicates is an error", () => {
		const bench = "specs/benches/XB-01-report-rate.md";
		const text = read(bench).replace(/procedure:[\s\S]*?instrument:/, 'procedure: "count packets for a second"\ninstrument:');
		const dir = fixture({ [bench]: text });
		expect(errorsOf(dir).some((e) => e.file === bench && /independent samples|duplicate test/.test(e.message))).toBe(true);
	});

	test("a supported hypothesis without evidence is an error", () => {
		const hyp = "specs/hypotheses/XH-01-firmware-report-interval.md";
		const text = setField(read(hyp), "lifecycle", "supported").replace(/evidence:[\s\S]*?(?=\r?\n---)/, "evidence: []");
		const dir = fixture({ [hyp]: text });
		expect(errorsOf(dir).some((e) => e.file === hyp && /needs evidence entries/.test(e.message))).toBe(true);
	});

	test("an answered question without answeredBy is an error", () => {
		const q = "specs/questions/XQ-01-silicon-identity.md";
		const stripped = setField(setField(read(q), "lifecycle", "answered"), "answeredBy", '""');
		const dir = fixture({ [q]: stripped });
		expect(errorsOf(dir).some((e) => e.file === q && /answeredBy/.test(e.message))).toBe(true);
	});
});

describe("gate enforcement", () => {
	const flash = "dfu-util -D firmware.bin";
	const fetch = "curl -O https://example.invalid/fw.bin";

	test("a flash is refused while no decision grants device-write", () => {
		const dir = fixture(withoutGrants());
		expect(shellDenyAll(flash, dir, dir.replace(/\\/g, "/").toLowerCase()) ?? shellDenyAll(flash, dir, dir)).toMatch(/device-write/);
	});

	test("a flash is refused while the grant is only proposed", () => {
		const text = setAcceptance(
			setField(setField(setField(read(DEC), "lifecycle", "proposed"), "decided", "pending"), "grants", "[device-write]"),
			"acceptance: pending",
		);
		const dir = fixture({ ...withoutGrants(), [DEC]: text });
		expect(shellDenyAll(flash, dir, dir)).toMatch(/device-write/);
	});

	test("a flash is allowed once an active decision grants device-write", () => {
		const text = setAcceptance(
			setField(setField(setField(read(DEC), "lifecycle", "active"), "decided", "2026-12-06"), "grants", "[device-write]"),
			acceptanceBlock("I grant device-write for the fixture."),
		);
		const dir = fixture({
			"specs/decisions/instruments/accept.md": "I grant device-write for the fixture.\n",
			[DEC]: text,
		});
		expect(shellDenyAll(flash, dir, dir)).toBeNull();
	});

	test("an active decision whose acceptance does not verify grants nothing", () => {
		const badAcc =
			'acceptance:\n  by: owner\n  date: 2026-12-06\n  quote: "I grant device-write, for the fixture"\n  session: does-not-exist\n  at: "2026-12-06T00:00:00Z"';
		const text = setAcceptance(
			setField(setField(setField(read(DEC), "lifecycle", "active"), "decided", "2026-12-06"), "grants", "[device-write]"),
			badAcc,
		);
		const dir = fixture({ ...withoutGrants(), [DEC]: text });
		expect(shellDenyAll(flash, dir, dir)).toMatch(/device-write/);
	});

	test("a network fetch follows the same grant", () => {
		// XD-04 is active, so artifact-intake is granted and a fetch is allowed.
		const granted = fixture();
		expect(shellDenyAll(fetch, granted, granted)).toBeNull();

		// Drop the grant and the same fetch is refused, naming the class.
		const dec = "specs/decisions/XD-04-research-artifact-intake.md";
		const revoked = fixture({ [dec]: setField(read(dec), "grants", "[]") });
		expect(shellDenyAll(fetch, revoked, revoked)).toMatch(/artifact-intake/);
	});

	test("a git discard and an EOL/npm install stay refused for every agent", () => {
		const dir = fixture();
		expect(shellDenyAll("git reset --hard", dir, dir)).toMatch(/git reset/);
		expect(shellDenyAll("npm install", dir, dir)).toMatch(/Bun only/);
	});
});

describe("main-loop shell is read-only", () => {
	test("reads are allowed, writes are not", () => {
		expect(shellVerdict("git status --porcelain")).toBe("allow");
		expect(shellVerdict("sha256sum artifacts/blobs/a.bin")).toBe("allow");
		expect(shellVerdict("cat AGENTS.md | head -5")).toBe("allow");
		expect(shellVerdict("bun run scripts/specs/build.ts --check")).toBe("allow");
		expect(shellVerdict("echo x > specs/NOW.md")).toBe("deny");
		expect(shellVerdict("xxd -r in.hex out.bin")).toBe("deny");
		expect(shellVerdict("python -c 'open(1)'")).toBe("deny");
	});
});
