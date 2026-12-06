// Shared harness for the Deco hooks: run one hook script against a temp project root, with a clean
// environment. Nothing here touches the real tree, a blob or a device.
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const HOOKS_DIR = join(import.meta.dir, "..");
export const REPO_ROOT = join(HOOKS_DIR, "..", "..").replace(/\\/g, "/");
export const GUARD = join(HOOKS_DIR, "coordinatorGuard.ts");
export const CARD = join(HOOKS_DIR, "coordinatorCard.ts");

export type HookResult = { code: number; stdout: string; stderr: string; json: any };
export type TempProject = { root: string; stateDir: string };

export const DECISION = `---
id: XD-99
kind: decision
lifecycle: active
decided: 2026-12-06
grants: [device-write]
acceptance:
  by: owner
  date: 2026-12-06
  quote: "I grant device-write for this fixture today."
  instrument: specs/decisions/instruments/accept.md
---

# XD-99 fixture
`;

export function makeProject(): TempProject {
	const root = mkdtempSync(join(tmpdir(), "deco-hooks-")).replace(/\\/g, "/");
	mkdirSync(`${root}/.claude/state`, { recursive: true });
	mkdirSync(`${root}/.claude/hooks`, { recursive: true });
	mkdirSync(`${root}/specs/decisions/instruments`, { recursive: true });
	mkdirSync(`${root}/specs/plans/x`, { recursive: true });
	mkdirSync(`${root}/artifacts/blobs`, { recursive: true });
	mkdirSync(`${root}/artifacts/captures`, { recursive: true });
	writeFileSync(`${root}/.claude/settings.json`, "{}\n");
	writeFileSync(`${root}/specs/plans/x/LOG.md`, "## 2026-12-06 — fixture\n\n### Resume\n- Next step: fixture\n");
	writeFileSync(`${root}/artifacts/blobs/existing.bin`, "immutable\n");
	return { root, stateDir: `${root}/.claude/state` };
}

export function grantDeviceWrite(project: TempProject): void {
	writeFileSync(`${project.root}/specs/decisions/XD-99-fixture.md`, DECISION);
	writeFileSync(`${project.root}/specs/decisions/instruments/accept.md`, "I grant device-write for this fixture today.\n");
}

/** Run a hook script. `stdin` is a string (verbatim) or an object (JSON-encoded). */
export async function runHook(
	script: string,
	stdin: string | Record<string, unknown>,
	project: TempProject,
	env: Record<string, string> = {},
): Promise<HookResult> {
	const clean: Record<string, string> = {};
	for (const [k, v] of Object.entries(process.env)) {
		if (v !== undefined && !k.startsWith("XPD_") && k !== "CLAUDE_PROJECT_DIR") clean[k] = v;
	}
	const proc = Bun.spawn([process.execPath, "run", script], {
		stdin: new TextEncoder().encode(typeof stdin === "string" ? stdin : JSON.stringify(stdin)),
		stdout: "pipe",
		stderr: "pipe",
		env: { ...clean, XPD_STATE_DIR: project.stateDir, ...env },
	});
	const [stdout, stderr, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
	let json: any;
	try {
		json = stdout.trim() ? JSON.parse(stdout) : undefined;
	} catch {
		json = undefined;
	}
	return { code, stdout, stderr, json };
}

export const decisionOf = (r: HookResult): "allow" | "deny" => r.json?.hookSpecificOutput?.permissionDecision ?? "allow";
export const reasonOf = (r: HookResult): string => r.json?.hookSpecificOutput?.permissionDecisionReason ?? "";

export function toolCall(
	project: TempProject,
	tool_name: string,
	tool_input: Record<string, unknown>,
	agent?: { agent_id: string; agent_type: string },
	cwd?: string,
): Record<string, unknown> {
	return {
		hook_event_name: "PreToolUse",
		session_id: "sess-1",
		cwd: cwd ?? project.root,
		tool_name,
		tool_input,
		...(agent ? agent : {}),
	};
}

export const WORKER = { agent_id: "a1b2c3", agent_type: "workflow-subagent" };
