// coordinatorGuard.ts — PreToolUse guard (matcher `.*`): the main (coordinator) agent may not mutate
// repo source, and no agent may touch governance files, CLAUDE.md, the blob store, run git discards,
// write to the device without a grant, or start bare agents.
// Contract: stdin = PreToolUse JSON; stdout = nothing (no opinion) or one JSON object; always exit 0.
// Discriminator: `agent_id` is present for subagents and workflow agents, absent on the main thread.
// Break-glass (owner exports before launching): XPD_GUARD=off, XPD_GOVERNANCE_EDIT=1, XPD_BRIEF_LINT=off.
// Failure mode: unreadable input is a warning (the tool is unknown); an internal error on a main-loop
// file or shell tool is a deny (fail closed); on anything else a warning.
import { existsSync, readFileSync } from "node:fs";
import { canon, type HookInput, ledger, projectRoot, readInput, warn } from "./hookIo.ts";
import { FILE_TOOLS, isBlob, isClaudeMd, isDecision, isGovernance, isProtectedState, targetsOf, writeAllowed } from "./pathPolicy.ts";
import { shellDenyAll } from "./shellGuard.ts";
import { shellVerdict } from "./shellPolicy.ts";
import { deniedForAll, MAIN_ALLOW, MAIN_SKILLS, SHELL_TOOLS } from "./toolPolicy.ts";

const DISPATCH =
	"Coordinator guard (R0): the main agent does not mutate repo source. Dispatch this change to a phased Workflow " +
	"(Workflow tool; each agent() brief names its files, gate, artifacts and the forbidden git discards). " +
	"Allowed here: memory dir, .scratch/, .claude/workflows/, scratchpad, owner-quote edits to specs/decisions/XD-*.md, and append-only specs/**/LOG.md.";

// Workflow briefs must carry the protocol marker lines.
export const BRIEF_MARKERS: Array<[label: string, re: RegExp]> = [
	["ROLE:", /(^|[`'"])\s*ROLE:/m],
	["OWNED PATHS:", /(^|[`'"])\s*OWNED PATHS\b[^\n:]*:/m],
	["FORBIDDEN:", /(^|[`'"])\s*FORBIDDEN:/m],
];

function decide(decision: "deny" | "ask", reason: string): never {
	const hookSpecificOutput = { hookEventName: "PreToolUse", permissionDecision: decision, permissionDecisionReason: reason };
	process.stdout.write(JSON.stringify({ hookSpecificOutput }));
	process.exit(0);
}

// Text of an agent() call's first argument: scans to the top-level comma or closing paren, skipping string literals.
function firstArg(src: string, from: number): string {
	let depth = 0;
	for (let i = from; i < src.length; i++) {
		const ch = src[i]!;
		if (ch === "'" || ch === '"' || ch === "`") {
			for (i++; i < src.length && src[i] !== ch; i++) if (src[i] === "\\") i++;
		} else if ("([{".includes(ch)) depth++;
		else if (")]}".includes(ch)) {
			if (depth === 0) return src.slice(from, i);
			depth--;
		} else if (ch === "," && depth === 0) return src.slice(from, i);
	}
	return src.slice(from);
}

// Script text comes inline (`script`) or from a file (`scriptPath`); a relaunch by runId alone carries neither.
export function briefMissing(input: HookInput): string[] {
	const t = input.tool_input ?? {};
	let src = typeof t.script === "string" ? t.script : "";
	if (!src && typeof t.scriptPath === "string") {
		const p = canon(t.scriptPath, input.cwd);
		if (existsSync(p)) src = readFileSync(p, "utf8");
	}
	if (/[=,(:]\s*agent\s*[;,)\n]/.test(src)) return ["agent() called directly (no aliasing)"];
	if (!src || !/\bagent\s*\(/.test(src)) return [];
	const missing = new Set(BRIEF_MARKERS.filter(([, re]) => !re.test(src)).map(([label]) => label));
	// Every agent() whose first argument is a string or template literal carries the markers itself.
	for (const m of src.matchAll(/\bagent\s*\(\s*/g)) {
		const arg = firstArg(src, m.index! + m[0].length);
		if (!/^[`'"{]/.test(arg)) continue; // an identifier or call: a shared template, covered by the file-level check
		for (const [label, re] of BRIEF_MARKERS) if (!re.test(arg)) missing.add(label);
	}
	return [...missing];
}

function guard(input: HookInput): void {
	const root = projectRoot(input);
	const tool = input.tool_name ?? "";
	input.tool_input ??= {};
	const log = (e: Record<string, unknown>) => ledger(root, { session: input.session_id, tool, agent: input.agent_type ?? "main", ...e });
	const deny = (why: string, extra: Record<string, unknown>, reason: string): never => {
		log({ verdict: why, ...extra });
		return decide("deny", reason);
	};
	const unlocked = process.env.XPD_GOVERNANCE_EDIT === "1";

	if (deniedForAll(tool)) {
		deny("deny-tool", {}, `${tool} starts agents outside a phased Workflow, sends data off the machine, or is an ungated artifact intake (R0.2, R5). Not available to any agent.`);
	}
	if (FILE_TOOLS.has(tool)) {
		for (const abs of targetsOf(input)) {
			if (isClaudeMd(abs, root)) {
				deny("deny-claudemd", { path: abs }, `Never create or edit ${abs}: a CLAUDE.md at or above the working directory, or in ~/.claude, switches AGENTS.md off in Claude Code.`);
			}
			if (isProtectedState(abs, root)) {
				deny("deny-state", { path: abs }, `${abs} is written only by the hook (ledger) or by the owner (acceptance instruments).`);
			}
			if (isBlob(abs, root)) {
				// A Worker may create a NEW capture/blob (write-once), never edit an existing one.
				const create = Boolean(input.agent_id) && input.tool_name === "Write" && !existsSync(abs);
				if (!create) deny("deny-blob", { path: abs }, "artifacts/blobs/ and artifacts/captures/ are write-once byte stores. A new capture is a new file; an existing blob is never edited. A derived file is a new file with a new hash and a new manifest.");
			}
			if (input.agent_id && isDecision(abs, root)) {
				deny("deny-decision", { path: abs }, `${abs} is an owner decision. A Worker never edits one; the main loop may only record an owner quote in lifecycle/decided/acceptance.`);
			}
			if (!unlocked && isGovernance(abs, root)) {
				deny("deny-governance", { path: abs }, `Governance file ${abs} is owner-edited. Report the needed change; do not route around this.`);
			}
		}
	}
	if (SHELL_TOOLS.has(tool)) {
		const cmd = String(input.tool_input.command ?? "");
		const why = shellDenyAll(cmd, input.cwd, root);
		if (why) deny("deny-shell", { cmd: cmd.slice(0, 300) }, `Shell command refused for every agent: ${why}.`);
	}
	if (input.agent_id) return; // subagent, teammate, or workflow agent: no further opinion

	// ---- main loop (Coordinator): explicit allow list, deny by default ----
	if (tool === "Agent") deny("deny", {}, "Coordinator guard (R0): no standalone subagents. Launch a phased Workflow instead (Workflow tool).");
	if (tool === "Workflow") {
		if (process.env.XPD_BRIEF_LINT === "off") return;
		const missing = briefMissing(input);
		if (missing.length) deny("deny-brief", { missing }, `Workflow brief lint: agent prompts lack ${missing.join(", ")}. Build every agent() prompt from specs/templates/BRIEF.md.`);
		return;
	}
	if (tool === "Skill") {
		if (MAIN_SKILLS.has(String(input.tool_input.skill ?? ""))) return;
		deny("deny", {}, "Coordinator guard (R0): a skill can run in a subagent or drive edits. Only workflow-authoring is allowed here; dispatch the rest in a Workflow.");
	}
	if (FILE_TOOLS.has(tool)) {
		const targets = targetsOf(input);
		if (targets.every((abs) => writeAllowed(abs, root, input))) return;
		deny("deny", { path: targets.join(",") }, `${DISPATCH} Blocked path: ${targets.join(", ")}`);
	}
	if (SHELL_TOOLS.has(tool)) {
		const cmd = String(input.tool_input.command ?? "");
		const v = shellVerdict(cmd);
		if (v === "allow") return;
		log({ cmd: cmd.slice(0, 300), verdict: v });
		decide("deny", `${DISPATCH} Main-loop shell is read-only (no writes, no script blocks, no watchers). Blocked: ${cmd.slice(0, 160)}`);
	}
	if (MAIN_ALLOW.has(tool)) return;
	deny("deny-tool", {}, `Coordinator guard (R0): ${tool} is not on the main-loop allow list (Read, Grep, Glob, Workflow, read-only shell, owner-quote edits). Dispatch it in a Workflow.`);
}

const mutates = (tool: string): boolean => FILE_TOOLS.has(tool) || SHELL_TOOLS.has(tool);

async function main(): Promise<void> {
	if (process.env.XPD_GUARD === "off") return;
	const parsed = await readInput();
	if (!parsed.ok) return warn("coordinatorGuard", "unreadable hook input");
	try {
		guard(parsed.input);
	} catch (err) {
		const why = err instanceof Error ? err.message : String(err);
		const tool = parsed.input.tool_name ?? "";
		if (!parsed.input.agent_id && mutates(tool)) {
			decide("deny", `Coordinator guard: internal error (${why}); main-loop ${tool} refused (fail closed). Dispatch it in a Workflow.`);
		}
		warn("coordinatorGuard", `internal error (${why})`);
	}
}

if (import.meta.main) await main();
