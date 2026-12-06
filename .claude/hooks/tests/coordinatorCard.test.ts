// Coordinator card regressions: role cards on SessionStart/UserPromptSubmit/SubagentStart,
// task-notification suppression, guard denial count, and PreCompact instructions.
import { describe, expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { CARD, makeProject, runHook } from "./hookHarness";

describe("coordinatorCard.ts", () => {
	test("SessionStart injects Coordinator card for main agent and stays silent for subagents", async () => {
		const p = makeProject();
		const main = await runHook(CARD, { hook_event_name: "SessionStart", session_id: "s1", cwd: p.root }, p);
		expect(main.code).toBe(0);
		expect(main.json?.hookSpecificOutput?.hookEventName).toBe("SessionStart");
		expect(main.json?.hookSpecificOutput?.additionalContext).toMatch(/COORDINATOR \(R0\)/);

		const sub = await runHook(CARD, { hook_event_name: "SessionStart", session_id: "s1", cwd: p.root, agent_id: "a1" }, p);
		expect(sub.code).toBe(0);
		expect(sub.stdout).toBe("");
	});

	test("UserPromptSubmit reports denial count and suppresses <task-notification>", async () => {
		const p = makeProject();
		writeFileSync(
			`${p.stateDir}/guardLedger.jsonl`,
			[
				JSON.stringify({ session: "s1", verdict: "deny" }),
				JSON.stringify({ session: "s1", verdict: "deny-shell" }),
				JSON.stringify({ session: "other", verdict: "deny" }),
			].join("\n") + "\n",
		);
		const r = await runHook(CARD, { hook_event_name: "UserPromptSubmit", session_id: "s1", cwd: p.root, prompt: "continue" }, p);
		expect(r.json?.hookSpecificOutput?.additionalContext).toMatch(/Guard denials this session: 2\./);

		const notif = await runHook(
			CARD,
			{ hook_event_name: "UserPromptSubmit", session_id: "s1", cwd: p.root, prompt: "  <task-notification>done</task-notification>" },
			p,
		);
		expect(notif.stdout).toBe("");
	});

	test("SubagentStart injects Worker card and PreCompact emits summary instructions", async () => {
		const p = makeProject();
		const sub = await runHook(CARD, { hook_event_name: "SubagentStart", session_id: "s1", cwd: p.root, agent_id: "a1" }, p);
		expect(sub.json?.hookSpecificOutput?.hookEventName).toBe("SubagentStart");
		expect(sub.json?.hookSpecificOutput?.additionalContext).toMatch(/WORKER inside a Workflow/);

		const compact = await runHook(CARD, { hook_event_name: "PreCompact", session_id: "s1", cwd: p.root }, p);
		expect(compact.code).toBe(0);
		expect(compact.stdout).toMatch(/Next Step as a dispatch/);
	});
});
