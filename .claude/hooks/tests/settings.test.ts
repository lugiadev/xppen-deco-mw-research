// The settings file is part of the guard: a deny that contradicts a grant is a deadlock, and a hook
// command without the anchored project dir never runs. These assertions pin the contract.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { REPO_ROOT } from "./hookHarness";

const settings = JSON.parse(readFileSync(join(REPO_ROOT, ".claude/settings.json"), "utf8")) as {
	disableAllHooks?: boolean;
	permissions?: { allow?: string[]; deny?: string[] };
	hooks?: Record<string, Array<{ hooks?: Array<{ command?: string }> }>>;
};

const deny = settings.permissions?.deny ?? [];

describe("settings.json", () => {
	test("hooks are enabled and Workflow is allowed", () => {
		expect(settings.disableAllHooks).toBe(false);
		expect(settings.permissions?.allow).toContain("Workflow");
	});

	test("the governance denies are present", () => {
		for (const rule of [
			"Edit(/.claude/settings.json)",
			"Edit(/.claude/hooks/**)",
			"Edit(/specs/decisions/instruments/**)",
			"Edit(/specs/CONSTITUTION.md)",
			"Edit(/specs/INDEX.md)",
		]) {
			expect(deny).toContain(rule);
		}
	});

	test("byte stores and decisions are hook-governed, not statically deadlocked", () => {
		expect(deny.some((r) => r.includes("artifacts/"))).toBe(false);
		expect(deny.some((r) => r.includes("decisions/XD"))).toBe(false);
	});

	test("device and network commands are governed by grants, not a static deny", () => {
		for (const tool of ["curl", "wget", "dfu-util", "openocd", "st-flash", "esptool", "flashrom"]) {
			expect(deny.some((r) => r.startsWith(`Bash(${tool}`) || r.startsWith(`PowerShell(${tool}`))).toBe(false);
		}
	});

	test("git discards stay denied in both shells", () => {
		for (const sub of ["checkout", "restore", "reset", "stash", "clean", "switch"]) {
			expect(deny).toContain(`Bash(git ${sub})`);
			expect(deny).toContain(`PowerShell(git ${sub})`);
		}
	});

	test("every hook command anchors the project dir", () => {
		const commands = Object.values(settings.hooks ?? {}).flatMap((groups) =>
			groups.flatMap((g) => (g.hooks ?? []).map((h) => h.command ?? "")),
		);
		expect(commands.length).toBeGreaterThan(0);
		for (const command of commands) expect(command).toContain("$CLAUDE_PROJECT_DIR/.claude/hooks/");
	});
});
