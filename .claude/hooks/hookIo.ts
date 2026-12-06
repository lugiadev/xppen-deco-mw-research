// hookIo.ts — shared helpers for the Deco hooks: path normalisation, ledger, stdin parsing.
// Contract: nothing here throws on bad input; hooks always exit 0 (fail open, never wedge a session).
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";

export type HookInput = {
	hook_event_name?: string;
	tool_name?: string;
	tool_input?: Record<string, unknown>;
	cwd?: string;
	session_id?: string;
	agent_id?: string;
	agent_type?: string;
	scratchpad_dir?: string;
	permission_mode?: string;
	source?: string;
	prompt?: string;
};

/** Forward slashes, Git Bash /c/x -> c:/x, lower-cased on Windows (case-insensitive file system). */
export const norm = (p: string): string => {
	let s = p.replace(/\\/g, "/");
	if (/^\/[a-zA-Z]\//.test(s)) s = `${s[1]}:${s.slice(2)}`;
	return process.platform === "win32" ? s.toLowerCase() : s;
};

export const under = (p: string, root: string): boolean => p === root || p.startsWith(`${root.replace(/\/$/, "")}/`);

const posixNormalize = (s: string): string => {
	const drive = /^[a-zA-Z]:/.exec(s)?.[0] ?? "";
	const rest = s.slice(drive.length);
	const unc = rest.startsWith("//") && !drive;
	const out: string[] = [];
	for (const seg of rest.split("/")) {
		if (seg === "" || seg === ".") continue;
		if (seg === "..") out.pop();
		else out.push(seg);
	}
	return `${drive}${unc ? "//" : "/"}${out.join("/")}`;
};

/**
 * One canonical form for every path the guard compares: forward slashes, no `\\?\` or `.\` prefix,
 * Git Bash `/c/x` -> `c:/x`, `~` expanded, NTFS streams (`name::$DATA`, `name:s`) and trailing dots
 * or spaces dropped per segment, `.` and `..` collapsed, lower-cased on Windows.
 */
export function canon(p: string, cwd?: string): string {
	let s = p.replace(/\\/g, "/").replace(/^\/\/[?.]\//, "");
	if (/^unc\//i.test(s)) s = `//${s.slice(4)}`;
	if (/^\/[a-zA-Z]\//.test(s)) s = `${s[1]}:${s.slice(2)}`;
	if (s === "~" || s.startsWith("~/")) s = `${homedir().replace(/\\/g, "/")}${s.slice(1)}`;
	const drive = /^[a-zA-Z]:/.exec(s)?.[0] ?? "";
	const segs = s
		.slice(drive.length)
		.split("/")
		.map((seg) => {
			const i = seg.indexOf(":");
			const bare = i >= 0 ? seg.slice(0, i) : seg;
			return bare === "." || bare === ".." ? bare : bare.replace(/[. ]+$/, "");
		});
	s = drive + segs.join("/");
	if (!drive && !s.startsWith("/")) {
		const base = cwd ? canon(cwd) : norm(process.cwd());
		s = `${base.replace(/\/$/, "")}/${s}`;
	} else if (drive && !s.slice(2).startsWith("/")) {
		s = `${drive}/${s.slice(2)}`;
	}
	return norm(posixNormalize(s));
}

export type ParsedInput = { ok: true; input: HookInput } | { ok: false };

/** Parse stdin as a JSON object. Anything else (empty, invalid, array, scalar) is `ok: false`. */
export async function readInput(): Promise<ParsedInput> {
	try {
		const v: unknown = JSON.parse(await Bun.stdin.text());
		if (v && typeof v === "object" && !Array.isArray(v)) return { ok: true, input: v as HookInput };
	} catch {
		// fall through
	}
	return { ok: false };
}

/** Fail-open output: no decision, a warning for the owner. */
export function warn(hook: string, why: string): void {
	process.stdout.write(JSON.stringify({ systemMessage: `${hook}: ${why}; call allowed unguarded` }));
}

export const projectRoot = (input: HookInput): string => {
	const anchored = process.env.CLAUDE_PROJECT_DIR;
	if (anchored) return canon(anchored).replace(/\/$/, "");
	// A tool cwd can be a subdirectory. Ascend to the folder that carries the harness settings.
	let dir = canon(input.cwd ?? process.cwd()).replace(/\/$/, "");
	for (let i = 0; i < 16; i++) {
		if (existsSync(`${dir}/.claude/settings.json`)) break;
		const cut = dir.lastIndexOf("/");
		if (cut <= 2) break;
		const parent = dir.slice(0, cut);
		if (!parent || parent === dir) break;
		dir = parent;
	}
	return dir;
};
export const stateDir = (root: string): string => process.env.XPD_STATE_DIR ?? `${root}/.claude/state`;

export function ledger(root: string, entry: Record<string, unknown>): void {
	try {
		const dir = stateDir(root);
		mkdirSync(dir, { recursive: true });
		appendFileSync(`${dir}/guardLedger.jsonl`, `${JSON.stringify({ at: new Date().toISOString(), ...entry })}\n`);
	} catch {
		// best-effort
	}
}

/** Number of deny verdicts recorded for one session. */
export function countDenials(root: string, session: string | undefined): number {
	try {
		const file = `${stateDir(root)}/guardLedger.jsonl`;
		if (!session || !existsSync(file)) return 0;
		let n = 0;
		for (const line of readFileSync(file, "utf8").split("\n")) {
			if (!line.includes(session)) continue;
			try {
				const e = JSON.parse(line) as { session?: string; verdict?: string };
				if (e.session === session && String(e.verdict).startsWith("deny")) n++;
			} catch {
				// skip a torn line
			}
		}
		return n;
	} catch {
		return 0;
	}
}
