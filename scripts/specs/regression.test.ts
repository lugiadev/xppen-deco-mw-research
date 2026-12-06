// Regressions from the independent bootstrap audit: the failures that green output hid.
// Each test names the audit finding it pins (C1, H2, H3) and asserts the exact error, not merely
// that some error exists. Fixtures only; no device, no network, no real tree.
import { describe, expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { run } from "./build";
import {
	acceptanceBlock,
	errorsOf,
	fixture,
	read,
	setAcceptance,
	setField,
	setTaskRow,
	withoutGrants,
} from "./fixtures/harness";

const PLAN = "specs/plans/bootstrap-agent-infrastructure/PLAN.md";
const TASKS = "specs/plans/bootstrap-agent-infrastructure/TASKS.md";
const TASK = "specs/plans/p0-hardware-fingerprint/TASK.md";
const LOG = "specs/plans/bootstrap-agent-infrastructure/LOG.md";
const QUOTE = "I accept the plan for this fixture only.";
const INSTRUMENT = { "specs/decisions/instruments/accept.md": `${QUOTE}\n` };

const planAccepted = (): string =>
	setAcceptance(setField(read(PLAN), "lifecycle", "accepted"), acceptanceBlock(QUOTE));

const taskBase = (): string =>
	setField(
		setField(
			setAcceptance(setField(read(TASK), "lifecycle", "accepted"), acceptanceBlock(QUOTE)),
			"verification",
			"unverified",
		),
		"status",
		"pending",
	);

const taskAccepted = (extra: Record<string, string> = {}): Record<string, string> => ({
	...INSTRUMENT,
	[TASK]: taskBase(),
	...extra,
});

describe("C1 — the plan object reaches checkItem", () => {
	test("a done row on an accepted plan reports no undefined plan", () => {
		const rows = setTaskRow(read(TASKS), "T1", "done", "static", "auto: fixture");
		const errors = errorsOf(fixture({ ...INSTRUMENT, [PLAN]: planAccepted(), [TASKS]: rows }));
		expect(errors.some((e) => /undefined/i.test(`${e.file} ${e.message}`))).toBe(false);
		expect(errors.filter((e) => e.file === TASKS)).toEqual([]);
	});

	test("the negative direction names the real problem, not undefined", () => {
		const rows = setTaskRow(read(TASKS), "T1", "done", "unverified", "auto: fixture");
		const errors = errorsOf(fixture({ ...INSTRUMENT, [PLAN]: planAccepted(), [TASKS]: rows }));
		expect(errors.some((e) => /done needs Verification >= Required/.test(e.message))).toBe(true);
		expect(errors.some((e) => /undefined/i.test(`${e.file} ${e.message}`))).toBe(false);
	});
});

describe("H2 — Task lane runs the same lifecycle checks", () => {
	const done = (over: Record<string, string>): string => {
		let text = setField(setField(taskBase(), "status", "done"), "verification", "static");
		text = text.replace(/evidence:[\s\S]*?(?=\r?\nacceptance:)/, "evidence: []\n");
		for (const [from, to] of Object.entries(over)) text = text.replace(from, to);
		return text;
	};

	test("a valid static task can reach done", () => {
		const errors = errorsOf(fixture(taskAccepted({ [TASK]: done({ "evidence: []": 'evidence:\n  - "static: fixture"' }) })));
		expect(errors.filter((e) => e.file.startsWith(TASK))).toEqual([]);
	});

	test("device-run needs device or owner evidence", () => {
		const errors = errorsOf(
			fixture(taskAccepted({ [TASK]: done({ "required: static": "required: device-run", "evidence: []": 'evidence:\n  - "static: fixture"' }) })),
		);
		expect(errors.some((e) => e.file.startsWith(TASK) && /needs device: or owner: evidence/.test(e.message))).toBe(true);
	});

	test("unclassed evidence is an error", () => {
		const errors = errorsOf(fixture(taskAccepted({ [TASK]: done({ "evidence: []": 'evidence:\n  - "worked: trust me"' }) })));
		expect(errors.some((e) => e.file.startsWith(TASK) && /unclassed evidence/.test(e.message))).toBe(true);
	});

	test("provisional evidence cannot close a row", () => {
		const errors = errorsOf(fixture(taskAccepted({ [TASK]: done({ "evidence: []": 'evidence:\n  - "provisional: re-read pending"' }) })));
		expect(errors.some((e) => e.file.startsWith(TASK) && /provisional/.test(e.message))).toBe(true);
	});

	test("a started row with an ungranted owner gate is refused", () => {
		const text = setField(setField(taskBase(), "status", "in_progress"), "gate", "owner:device-write");
		const errors = errorsOf(fixture({ ...withoutGrants(), ...taskAccepted({ [TASK]: text }) }));
		expect(errors.some((e) => e.file.startsWith(TASK) && /unmet gate owner:device-write/.test(e.message))).toBe(true);
	});
});

describe("H2 — acceptance provenance is verified", () => {
	test("a fabricated transcript session is rejected", () => {
		const text = setAcceptance(
			setField(read(PLAN), "lifecycle", "accepted"),
			'acceptance:\n  by: owner\n  date: 2026-12-06\n  quote: "I accept the plan for this fixture only."\n  session: nonexistent-session\n  at: "2026-12-06T00:00:00Z"',
		);
		const errors = errorsOf(fixture({ [PLAN]: text }));
		expect(errors.some((e) => e.file === PLAN && /transcript for session nonexistent-session not found/.test(e.message))).toBe(true);
	});

	test("an instrument that does not contain the quote is rejected", () => {
		const text = setAcceptance(setField(read(PLAN), "lifecycle", "accepted"), acceptanceBlock(QUOTE));
		const errors = errorsOf(fixture({ [PLAN]: text, "specs/decisions/instruments/accept.md": "something else entirely\n" }));
		expect(errors.some((e) => e.file === PLAN && /not in the instrument file/.test(e.message))).toBe(true);
	});
});

describe("H2 — REQ traceability and TASKS integrity", () => {
	test("an invalid Req token is an error", () => {
		const tasks = read(TASKS).replace("- Req: REQ-GOV-001", "- Req: REQ-GOV-001, not-a-req");
		const errors = errorsOf(fixture({ [TASKS]: tasks }));
		expect(errors.some((e) => e.file === TASKS && /invalid Req token "not-a-req"/.test(e.message))).toBe(true);
	});

	test("a claim on an undeclared requirement is an error", () => {
		const tasks = read(TASKS).replace("- Req: REQ-GOV-001", "- Req: REQ-GOV-999");
		const errors = errorsOf(fixture({ [TASKS]: tasks }));
		expect(errors.some((e) => e.file === TASKS && /claims undeclared requirement REQ-GOV-999/.test(e.message))).toBe(true);
	});

	test("a declared requirement with no claiming row is an error", () => {
		const tasks = read(TASKS).replace("- Req: REQ-GOV-001", "- Req: REQ-GOV-002");
		const errors = errorsOf(fixture({ [TASKS]: tasks }));
		expect(errors.some((e) => e.file === PLAN && /REQ-GOV-001 is not claimed/.test(e.message))).toBe(true);
	});

	test("a [device] requirement needs a row that can reach device-run", () => {
		const plan = read(PLAN).replace("- REQ-GOV-001 ", "- REQ-GOV-001 [device] ");
		const errors = errorsOf(fixture({ [PLAN]: plan }));
		expect(errors.some((e) => e.file === TASKS && /REQ-GOV-001 is \[device\]; a claiming row needs Required device-run/.test(e.message))).toBe(true);
	});

	test("a duplicate task id in TASKS.md is an error", () => {
		const tasks = read(TASKS).replace("| T2 | Twelve record templates", "| T1 | Twelve record templates");
		const errors = errorsOf(fixture({ [TASKS]: tasks }));
		expect(errors.some((e) => e.file === TASKS && /duplicate task id T1/.test(e.message))).toBe(true);
	});
});

describe("H3 — dossier front matter, question blocks, and blob file guard", () => {
	test("a dossier file without front matter is an error", () => {
		const errors = errorsOf(fixture({ "specs/results/2026-12-06-no-front/README.md": "# no front matter\n" }));
		expect(errors.some((e) => e.file === "specs/results/2026-12-06-no-front/README.md" && /front matter/.test(e.message))).toBe(true);
	});

	test("a question blocking an unknown record is an error", () => {
		const q = "specs/questions/XQ-01-silicon-identity.md";
		const errors = errorsOf(fixture({ [q]: read(q).replace("blocks: [XH-01]", "blocks: [XH-99]") }));
		expect(errors.some((e) => e.file === q && /blocks unknown record XH-99/.test(e.message))).toBe(true);
	});

	test("a directory path as blob fails cleanly without throwing", () => {
		const manifest = "artifacts/manifests/XA-000000000000.md";
		const body = [
			"---",
			"id: XA-000000000000",
			"kind: artifact",
			'title: "dir test"',
			"scope: [firmware]",
			"lifecycle: unverified",
			"reviewed: 2026-12-06",
			`sha256: "${"0".repeat(64)}"`,
			"size: 4",
			"blob: artifacts/blobs/",
			"acquired: 2026-12-06",
			'source: "owner:provided"',
			'provenance: "fixture"',
			"device: XHW-01",
			"evidence: []",
			"---",
			"",
		].join("\n");
		const errors = errorsOf(fixture({ [manifest]: body }));
		expect(errors.some((e) => e.file === manifest && /blob sha256 is null/.test(e.message))).toBe(true);
	});
});

describe("LOG integrity", () => {
	test("reordering a dated entry is an error", () => {
		const body = [
			"# log",
			"",
			"## 2026-12-06 — later",
			"",
			"- x",
			"",
			"## 2026-12-05 — earlier",
			"",
			"- y",
			"",
			"### Resume",
			"- Verified facts: fixture",
			"- Next step: dispatch a workflow",
			"- Running workflows: none",
			"- Local modifications: none",
			"- Owner gates open: none",
			"",
		].join("\n");
		const errors = errorsOf(fixture({ [LOG]: body }));
		expect(errors.some((e) => e.file === LOG && /out of order/.test(e.message))).toBe(true);
	});

	test("an empty Resume label is an error", () => {
		const text = read(LOG).replace(/^- Running workflows:.*$/gm, "- Running workflows:");
		const errors = errorsOf(fixture({ [LOG]: text }));
		expect(errors.some((e) => e.file === LOG && /Resume "- Running workflows:" is empty/.test(e.message))).toBe(true);
	});

	const hasGit = Boolean(Bun.which("git"));
	// Timeout raised from the 5 s default: once captures became tracked (the .gitignore change in the
	// baseline commit), each fixture's `git add -A` legitimately hashes ~1 MB of pcaps. The test is doing
	// real work, not hanging — 5 s stopped fitting it.
	test.skipIf(!hasGit)("LOG.md is append-only against HEAD", () => {
		const dir = fixture();
		const git = (...args: string[]) => Bun.spawnSync(["git", "-C", dir, ...args], { stdout: "pipe", stderr: "pipe" });
		expect(git("init", "-q").exitCode).toBe(0);
		expect(git("add", "-A").exitCode).toBe(0);
		expect(git("-c", "user.name=fixture", "-c", "user.email=fixture@example.invalid", "commit", "-qm", "seed").exitCode).toBe(0);
		const path = join(dir, LOG);
		writeFileSync(path, readFileSync(path, "utf8").replace("Bootstrap candidate delivered", "Bootstrap candidate rewritten"));
		expect(errorsOf(dir).some((e) => e.file === LOG && /append-only/.test(e.message))).toBe(true);
	}, 60_000);

	test("a deterministic rerun writes nothing", () => {
		const dir = fixture();
		run(dir, { write: true });
		const second = run(dir, { write: true });
		expect(second.written).toEqual([]);
		expect(errorsOf(dir)).toEqual([]);
	});
});

describe("H2 — acceptance instrument confinement", () => {
	test("an instrument path may not escape the instruments directory", () => {
		const text = setAcceptance(
			setField(read(PLAN), "lifecycle", "accepted"),
			'acceptance:\n  by: owner\n  date: 2026-12-06\n  quote: "I accept the plan for this fixture only."\n  instrument: specs/decisions/instruments/../../.env',
		);
		const errors = errorsOf(fixture({ [PLAN]: text }));
		expect(errors.some((e) => e.file === PLAN && /instrument must live under/.test(e.message))).toBe(true);
	});
});
