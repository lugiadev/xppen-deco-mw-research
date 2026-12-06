// Coordinator guard regressions: root anchoring from a subdirectory (C2), Worker self-grant (C4),
// write-once captures, and the main-loop decision-edit confinement.
import { describe, expect, test } from "bun:test";
import { existsSync, writeFileSync } from "node:fs";
import { GUARD, makeProject, decisionOf, reasonOf, runHook, toolCall, WORKER } from "./hookHarness";

const edit = (path: string, oldString = "x", newString = "y") => ({ file_path: path, old_string: oldString, new_string: newString });

describe("root anchoring (C2)", () => {
	test("a Worker edit from a subdirectory still resolves the project root", async () => {
		const p = makeProject();
		const r = await runHook(GUARD, toolCall(p, "Edit", edit(`${p.root}/.claude/hooks/coordinatorGuard.ts`), WORKER, `${p.root}/specs`), p);
		expect(decisionOf(r)).toBe("deny");
		expect(reasonOf(r)).toMatch(/Governance file/);
	});

	test("an anchored CLAUDE_PROJECT_DIR is honored from a subdirectory", async () => {
		const p = makeProject();
		const r = await runHook(
			GUARD,
			toolCall(p, "Edit", edit(`${p.root}/.claude/hooks/coordinatorGuard.ts`), WORKER, `${p.root}/specs`),
			p,
			{ CLAUDE_PROJECT_DIR: p.root },
		);
		expect(decisionOf(r)).toBe("deny");
	});
});

describe("Worker decision edits (C4)", () => {
	test("a Worker cannot edit a decision record", async () => {
		const p = makeProject();
		writeFileSync(`${p.root}/specs/decisions/XD-99-fixture.md`, "---\nid: XD-99\n---\n");
		const r = await runHook(GUARD, toolCall(p, "Edit", edit(`${p.root}/specs/decisions/XD-99-fixture.md`, "lifecycle: proposed", "lifecycle: active"), WORKER), p);
		expect(decisionOf(r)).toBe("deny");
		expect(reasonOf(r)).toMatch(/owner decision/);
	});

	test("the main loop may edit only lifecycle, decided and acceptance", async () => {
		const p = makeProject();
		const file = `${p.root}/specs/decisions/XD-99-fixture.md`;
		writeFileSync(file, "---\nid: XD-99\nlifecycle: proposed\ndecided: pending\nacceptance: pending\n---\n\n# body\n");
		const ok = await runHook(GUARD, toolCall(p, "Edit", edit(file, "lifecycle: proposed", "lifecycle: active")), p);
		expect(decisionOf(ok)).toBe("allow");
		const body = await runHook(GUARD, toolCall(p, "Edit", edit(file, "# body", "# rewritten")), p);
		expect(decisionOf(body)).toBe("deny");
	});

	test("the main loop cannot set an active lifecycle with a fabricated acceptance", async () => {
		const p = makeProject();
		const file = `${p.root}/specs/decisions/XD-99-fixture.md`;
		writeFileSync(file, "---\nid: XD-99\nlifecycle: proposed\ndecided: pending\nacceptance: pending\n---\n");
		const r = await runHook(
			GUARD,
			toolCall(p, "Edit", {
				file_path: file,
				old_string: "acceptance: pending",
				new_string: 'acceptance:\n  by: owner\n  date: 2026-12-06\n  quote: "not in any transcript at all"\n  session: ghost\n  at: "2026-12-06T00:00:00Z"',
			}),
			p,
		);
		expect(decisionOf(r)).toBe("allow"); // the hook confines the field; the checker rejects the quote
	});
});

describe("byte stores", () => {
	test("a Worker may create a new capture", async () => {
		const p = makeProject();
		const r = await runHook(GUARD, toolCall(p, "Write", { file_path: `${p.root}/artifacts/captures/new.bin`, content: "x" }, WORKER), p);
		expect(decisionOf(r)).toBe("allow");
	});

	test("a Worker may not edit an existing blob", async () => {
		const p = makeProject();
		const r = await runHook(GUARD, toolCall(p, "Write", { file_path: `${p.root}/artifacts/blobs/existing.bin`, content: "x" }, WORKER), p);
		expect(decisionOf(r)).toBe("deny");
		expect(reasonOf(r)).toMatch(/write-once/);
	});

	test("a capture path that escapes the store is denied", async () => {
		const p = makeProject();
		const r = await runHook(GUARD, toolCall(p, "Write", { file_path: `${p.root}/artifacts/captures/../../.claude/settings.json`, content: "x" }, WORKER), p);
		expect(decisionOf(r)).toBe("deny");
	});
});

describe("main-loop dispatch", () => {
	test("a source edit is refused and names a Workflow", async () => {
		const p = makeProject();
		const r = await runHook(GUARD, toolCall(p, "Edit", edit(`${p.root}/scripts/x.ts`)), p);
		expect(decisionOf(r)).toBe("deny");
		expect(reasonOf(r)).toMatch(/Dispatch this change to a phased Workflow/);
	});

	test("a bare Agent call is refused", async () => {
		const p = makeProject();
		const r = await runHook(GUARD, toolCall(p, "Agent", { prompt: "x" }), p);
		expect(decisionOf(r)).toBe("deny");
		expect(reasonOf(r)).toMatch(/no standalone subagents/);
	});

	test("a Workflow brief without the three markers is refused", async () => {
		const p = makeProject();
		const r = await runHook(GUARD, toolCall(p, "Workflow", { script: "agent('do the thing')" }), p);
		expect(decisionOf(r)).toBe("deny");
		expect(reasonOf(r)).toMatch(/ROLE:|OWNED PATHS:|FORBIDDEN:/);
	});

	test("a complete brief is allowed", async () => {
		const p = makeProject();
		const script = "agent(`\nROLE: Worker.\nOWNED PATHS: scripts/x.ts.\nFORBIDDEN: git reset.\n`)";
		const r = await runHook(GUARD, toolCall(p, "Workflow", { script }), p);
		expect(decisionOf(r)).toBe("allow");
	});

	test("an unreadable payload warns and exits 0", async () => {
		const p = makeProject();
		const r = await runHook(GUARD, "{not json", p);
		expect(r.code).toBe(0);
		expect(r.stdout).toMatch(/call allowed unguarded/);
	});
});
