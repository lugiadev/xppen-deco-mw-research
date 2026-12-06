// shellGuard.ts — rules for the shell tools (Bash, PowerShell, Monitor) that bind EVERY agent.
// Three jobs: protect governance and the read-only byte stores from writes and deletions; refuse git
// discards; and enforce the granted gate classes at run time rather than on the honour system.
//
// The gate check is the point of this file: a device-write command or a network fetch is refused
// unless an `active` decision in specs/decisions/ actually grants that class. The record is the
// permission, so a Worker cannot grant itself one by wanting it.
//
// It is a heuristic over command text, not a shell parser: it resolves `cd`, relative paths, globs
// and nested `bash -c` strings, and denies what it cannot resolve when the command deletes.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { verifyAcceptance } from "../../scripts/specs/acceptance.ts";
import { CONFIG } from "../../scripts/specs/config.ts";
import { canon, under } from "./hookIo.ts";
import { baseName, BLOBS, CAPTURES, home, isBlob, isClaudeMd, isDecision, isGovernance, isProtectedState } from "./pathPolicy.ts";
import { DEVICE_COMMANDS } from "./toolPolicy.ts";

const DISCARD = new Set([
	"checkout", "restore", "reset", "stash", "clean", "switch", "checkout-index", "read-tree", "rm", "update-ref",
	"reflog", "gc", "prune", "filter-branch", "filter-repo", "rebase", "merge", "cherry-pick", "revert", "am",
	"apply", "pull", "worktree", "replace",
]);
const GIT_RE = /(?:^|[\s;&|(`"'{=\\/])git(?:\.exe)?['"]?(?=\s)([^;&|\n)`]*)/gi;
const WRAPPERS = new Set(["sudo", "env", "command", "nohup", "time", "timeout", "nice", "xargs", "exec", "call", "builtin"]);
const SHELLS = new Set(["bash", "sh", "zsh", "dash", "pwsh", "powershell", "cmd"]);
const NODE_PM = new Set(["npm", "npx", "pnpm", "yarn"]);
const CD = new Set(["cd", "pushd", "chdir", "set-location", "sl"]);
const DELETERS = new Set([
	"rm", "rmdir", "del", "erase", "rd", "ri", "remove-item", "unlink", "shred", "mv", "move", "move-item", "mi",
	"rename-item", "rni", "ren",
]);
const WRITERS = new Set([
	"tee", "cp", "copy", "copy-item", "cpi", "new-item", "ni", "set-content", "sc", "add-content", "ac", "out-file",
	"clear-content", "clc", "set-item", "touch", "mkdir", "md", "install", "dd", "truncate", "chmod", "attrib",
	"icacls", "takeown", "tar", "unzip", "expand-archive", "rsync", "robocopy", "xcopy", "curl", "wget", "iwr", "irm",
	"invoke-webrequest", "invoke-restmethod",
]);
// Anything that talks to the tablet, an SWD/JTAG probe or a vendor updater. Built from the same
// closed set toolPolicy.ts names, so a command cannot be in one list and missing from the other.
const DEVICE_WRITE = new RegExp(`^(${[...DEVICE_COMMANDS].map((c) => c.replace(/\./g, "\\.")).join("|")}|jlink|nrfjprog)\\b`, "i");
const NETWORK = /^(curl|wget|iwr|irm|invoke-webrequest|invoke-restmethod|ftp|nc|ncat|socat|ssh|scp)\b/i;
const INTERPRETERS = new Set(["bun", "bunx", "node", "deno", "python", "python3", "ruby", "perl", "php", "lua", "pwsh", "powershell"]);
const EVAL_FLAG = /^(-e|--eval|-c|-p|-command|-r|-enc|-encodedcommand)$/i;
const MENTION =
	/artifacts[\\/]+(blobs|captures)|\.claude[\\/]+(settings|hooks|agents|state)|settings\.local|claude(\.local)?\.md|agents\.md|constitution\.md|[\\/]\.git\b|instruments/i;
const DOTNET_WRITE = /\[\s*(system\.)?io\.\w+\s*\]\s*::|\.(delete|writealltext|writeallbytes|appendalltext|copyto|moveto)\s*\(/i;
const LINKS = /\bmklink\b|\bln\b\s|-itemtype\s+(symboliclink|junction|hardlink)/i;

const stripQuotes = (t: string): string => t.replace(/^["']|["']$/g, "");
const tokensOf = (s: string): string[] => (s.match(/"[^"]*"|'[^']*'|\S+/g) ?? []).map(stripQuotes);
const dirOf = (p: string): string => p.slice(0, p.lastIndexOf("/"));
const ancestors = (p: string): string[] => {
	const out: string[] = [];
	for (let d = dirOf(p); d.length > 2 && !/^[a-z]:$/.test(d); d = dirOf(d)) out.push(d);
	return out;
};

/** Split a command on shell separators (`&&`, `||`, `;`, `|`, `\n`, `&`) outside quotes. */
function splitShell(cmd: string): Array<{ stmt: string; sep: string }> {
	const out: Array<{ stmt: string; sep: string }> = [];
	let start = 0;
	let quote: "" | "'" | '"' = "";
	for (let i = 0; i < cmd.length; i++) {
		const ch = cmd[i]!;
		if (quote) {
			if (ch === "\\" && quote === '"' && i + 1 < cmd.length) i++;
			else if (ch === quote) quote = "";
			continue;
		}
		if (ch === "'" || ch === '"') {
			quote = ch;
			continue;
		}
		if (ch === "\\" && i + 1 < cmd.length) {
			i++;
			continue;
		}
		const two = cmd.slice(i, i + 2);
		const sep = two === "&&" || two === "||" || two === "\r\n" ? two : ch === ";" || ch === "|" || ch === "\n" || ch === "&" ? ch : "";
		if (!sep) continue;
		out.push({ stmt: cmd.slice(start, i), sep });
		i += sep.length - 1;
		start = i + 1;
	}
	out.push({ stmt: cmd.slice(start), sep: "" });
	return out;
}

type Ctx = { root: string; unlocked: boolean };

// Paths a deletion or move must never touch, and must never be an ancestor of.
function deletePaths(c: Ctx): string[] {
	const h = home();
	const list = [
		`${c.root}/${BLOBS}`,
		`${c.root}/${CAPTURES}`,
		`${c.root}/.git`,
		`${c.root}/.claude/state`,
		`${c.root}/specs/decisions`,
	];
	if (!c.unlocked) {
		list.push(
			`${c.root}/.claude/settings.json`,
			`${c.root}/.claude/settings.local.json`,
			`${c.root}/.claude/hooks`,
			`${c.root}/.claude/agents`,
			`${c.root}/agents.md`,
			`${c.root}/specs/constitution.md`,
			`${c.root}/specs/index.md`,
			`${h}/.claude/settings.json`,
			`${h}/.claude/settings.local.json`,
			`${h}/.claude/hooks`,
		);
	}
	return list;
}

type Target = { abs: string; glob: RegExp | null; prefix: string } | "unresolved";

function resolveTarget(tok: string, cwd: string | null): Target {
	if (/[$%`]/.test(tok)) return "unresolved";
	const absolute = /^([a-zA-Z]:|[\\/~])/.test(tok);
	if (!absolute && cwd === null) return "unresolved";
	const abs = canon(tok, cwd ?? undefined);
	if (!/[*?[{]/.test(abs)) return { abs, glob: null, prefix: abs };
	const segs = abs.split("/");
	const firstGlob = segs.findIndex((s) => /[*?[{]/.test(s));
	const rx = abs
		.replace(/[.+^$()|\\]/g, "\\$&")
		.replace(/\{([^}]*)\}/g, (_m, g: string) => `(${g.split(",").join("|")})`)
		.replace(/\*\*/g, "\u0000")
		.replace(/\*/g, "[^/]*")
		.replace(/\?/g, "[^/]")
		.replace(/\u0000/g, ".*");
	return { abs, glob: new RegExp(`^${rx}$`), prefix: segs.slice(0, firstGlob).join("/") };
}

function hitsDelete(t: Exclude<Target, "unresolved">, c: Ctx): boolean {
	if (!t.glob) {
		if (isClaudeMd(t.abs, c.root) || (baseName(t.abs) === "agents.md" && isGovernance(t.abs, c.root))) return true;
	} else if (/(^|\/)(agents|claude(\.local)?)\.md$/i.test(t.abs)) return true;
	for (const p of deletePaths(c)) {
		const around = [p, ...ancestors(p)];
		if (!t.glob) {
			if (under(p, t.abs) || under(t.abs, p)) return true;
		} else if (under(t.prefix, p) || around.some((a) => t.glob!.test(a))) return true;
	}
	return false;
}

function hitsWrite(t: Exclude<Target, "unresolved">, c: Ctx): boolean {
	const bad = (a: string): boolean =>
		isBlob(a, c.root) || isClaudeMd(a, c.root) || isDecision(a, c.root) || isProtectedState(a, c.root) || (!c.unlocked && isGovernance(a, c.root));
	if (!t.glob) return bad(t.abs);
	return bad(t.prefix) || deletePaths(c).some((p) => t.glob!.test(p) && bad(p));
}

function gitReason(cmd: string): string | null {
	for (const m of cmd.matchAll(GIT_RE)) {
		const toks = tokensOf(m[1] ?? "");
		let i = 0;
		while (i < toks.length && toks[i]!.startsWith("-")) {
			const o = toks[i]!;
			if (o === "-c") {
				if (/^alias\./i.test(toks[i + 1] ?? "")) return "git alias definitions can hide a discard";
				i += 2;
			} else if (/^-calias\./i.test(o)) return "git alias definitions can hide a discard";
			else i += ["-C", "--git-dir", "--work-tree", "--namespace", "--exec-path", "--super-prefix"].includes(o) ? 2 : 1;
		}
		const sub = (toks[i] ?? "").toLowerCase();
		const rest = toks.slice(i + 1).join(" ");
		if (DISCARD.has(sub)) return `git ${sub} can discard shared work (the repo may have no commit to recover from)`;
		if (sub === "branch" && /(^|\s)(-[dDmMf]|--delete|--move|--force)\b/.test(rest)) return "git branch delete/move/force can discard history";
		if (sub === "tag" && /(^|\s)(-d|--delete)\b/.test(rest)) return "git tag -d can discard history";
	}
	return null;
}

// Read specs/decisions/*.md once per hook call and answer: does a VERIFIED active decision grant
// this class? A lifecycle field alone is not permission: the acceptance quote or instrument must
// check out, exactly as the specs checker requires.
let grantCache: Map<string, Set<string>> | null = null;
function grantsFor(root: string): Set<string> {
	if (grantCache && grantCache.has(root)) return grantCache.get(root)!;
	const granted = new Set<string>();
	let files: string[] = [];
	try {
		files = readdirSync(join(root, "specs", "decisions")).filter((f) => /^XD-.*\.md$/.test(f));
	} catch {
		// no decisions folder yet: nothing is granted
	}
	for (const f of files) {
		let text = "";
		try {
			text = readFileSync(join(root, "specs", "decisions", f), "utf8").replace(/\r\n/g, "\n");
		} catch {
			continue;
		}
		const fm = /^---\n([\s\S]*?)\n---/.exec(text)?.[1] ?? "";
		if (!/^lifecycle:\s*active\s*$/m.test(fm)) continue;
		let data: Record<string, unknown> | null = null;
		try {
			data = Bun.YAML.parse(fm) as Record<string, unknown> | null;
		} catch {
			continue;
		}
		if (!data || verifyAcceptance(root, data.acceptance) === "unverified") continue;
		const grants = Array.isArray(data.grants) ? data.grants.map(String) : [];
		for (const g of grants) if ((CONFIG.gateClasses as readonly string[]).includes(g)) granted.add(g);
	}
	if (!grantCache) grantCache = new Map();
	grantCache.set(root, granted);
	return granted;
}

function gateReason(head: string, args: string[], c: Ctx): string | null {
	const g = grantsFor(c.root);
	if (DEVICE_WRITE.test(head)) {
		if (g.has("device-write")) return null;
		return "a device write (flash, DFU, probe, vendor updater) needs an active decision granting device-write with a verified owner acceptance";
	}
	if (NETWORK.test(head)) {
		if (g.has("artifact-intake")) return null;
		return "a network fetch needs an active decision granting artifact-intake with a verified owner acceptance (R5)";
	}
	if (INTERPRETERS.has(head) && args.some((t) => EVAL_FLAG.test(t))) {
		const code = args.join(" ");
		if (/(?:hid|usb|serial|dfu|flash|bootloader|libusb|node-hid)/i.test(code) && !g.has("device-write")) {
			return "an interpreter one-liner that names a device primitive needs a verified device-write grant";
		}
		if (/(?:fetch|https?:\/\/|xmlhttprequest|websocket|net\.|socket\.|urllib|requests\.)/i.test(code) && !g.has("artifact-intake")) {
			return "an interpreter one-liner that can fetch needs a verified artifact-intake grant";
		}
	}
	return null;
}

function scan(cmd: string, startCwd: string | null, c: Ctx, depth: number): string | null {
	if (depth > 3) return "nested shell commands are too deep to check";
	if (/`|\$\(/.test(cmd)) return "command substitution cannot be checked";
	let cwd = startCwd;
	let prevSep = "";
	for (const part of splitShell(cmd)) {
		const sep = prevSep;
		prevSep = part.sep;
		const stmt = part.stmt.trim();
		if (!stmt) continue;
		let toks = tokensOf(stmt);
		while (toks.length && (/^\w+=/.test(toks[0]!) || toks[0] === "&")) toks.shift();
		const headOf = (): string => baseName((toks[0] ?? "").replace(/\\/g, "/")).toLowerCase().replace(/\.exe$/, "");
		let head = headOf();
		while (WRAPPERS.has(head)) {
			const wrapper = head;
			toks.shift();
			while (toks.length && (toks[0]!.startsWith("-") || /^\w+=/.test(toks[0]!))) {
				const opt = toks.shift()!;
				if (/^(-u|--user|-n|--adjustment|-s|--signal|-k|--kill-after|-I|--replace|-L|--max-lines|-P|--max-procs|-d|--delimiter|-E|--eof|-a|--arg-file)$/.test(opt)) toks.shift();
			}
			if (wrapper === "timeout" && /^\d+(?:\.\d+)?[smhd]?$/i.test(toks[0] ?? "")) toks.shift();
			if (wrapper === "xargs" && /^\d+$/.test(toks[0] ?? "")) toks.shift();
			head = headOf();
		}
		const args = toks.slice(1);
		const gated = gateReason(head, args, c);
		if (gated) return gated;
		if (NODE_PM.has(head)) return `${head} is not allowed: Bun only (R1)`;
		if (head === "eval" || head === "source" || head === ".") return `${head} executes text the guard cannot check`;
		if (CD.has(head)) {
			const a = args.find((t) => !t.startsWith("-"));
			if (a) cwd = /[$%`]/.test(a) || a === "-" ? null : canon(a, cwd ?? undefined);
			continue;
		}
		if (SHELLS.has(head)) {
			const k = args.findIndex((t) => /^(-c|-lc|-command|-encodedcommand|-enc|\/c|\/k)$/i.test(t));
			if (k >= 0) {
				if (/^-enc/i.test(args[k]!)) return "an encoded PowerShell command cannot be checked";
				const inner = scan(args.slice(k + 1).join(" "), cwd, c, depth + 1);
				if (inner) return inner;
			}
			continue;
		}
		const redirects = [...stmt.matchAll(/\d?>>?\|?\s*([^\s|;&<>]+)/g)].map((m) => stripQuotes(m[1]!));
		const flagless = args.filter((t) => !t.startsWith("-") && !/^\/[a-z]$/i.test(t)).flatMap((t) => t.split(","));
		const targets: string[] = [...redirects];
		let deleting = false;
		if (DELETERS.has(head) || (head === "robocopy" && /\/(mir|purge|mov)/i.test(stmt))) {
			deleting = true;
			targets.push(...flagless);
			if (!flagless.length && sep === "|") return `${head} fed by a pipe has targets the guard cannot see`;
		} else if (head === "find" && /\s-(delete|exec|execdir|fprint0?|fprintf|fls|ok|okdir)\b/.test(` ${stmt}`)) {
			deleting = true;
			const stop = args.findIndex((x) => x.startsWith("-") || x.startsWith("(") || x === "!");
			targets.push(...(stop < 0 ? args : args.slice(0, stop)));
		} else if (WRITERS.has(head) || ((head === "sed" || head === "perl") && args.some((t) => /^-[a-z]*i/i.test(t)))) {
			targets.push(...flagless.map((t) => t.replace(/^of=/, "")));
		}
		for (const raw of targets) {
			const t = resolveTarget(raw, cwd);
			if (t === "unresolved") {
				if (deleting && !/temp|tmp/i.test(raw)) return `${head} with an unresolvable path (${raw.slice(0, 40)}) could remove a protected file`;
				continue;
			}
			if (deleting && hitsDelete(t, c)) return `${head} ${raw} would remove or move a protected path (blobs, .git, governance, or a parent of them)`;
			// New file in a byte store is the one write those stores allow: write-once creation, never
			// overwrite. A glob or an existing path has no such exemption.
			const createOnly = !deleting && !t.glob && isBlob(t.abs, c.root) && !existsSync(t.abs);
			if (hitsWrite(t, c) && !createOnly) return `${head} writes ${raw}, a protected path (governance, blobs, ledger, instruments, CLAUDE.md)`;
		}
		if (INTERPRETERS.has(head) && args.some((t) => EVAL_FLAG.test(t)) && MENTION.test(stmt)) return `${head} eval code that names a protected path`;
	}
	return null;
}

/** Denial reason for a shell command that no agent may run, or null. */
export function shellDenyAll(cmd: string, cwd: string | undefined, root: string): string | null {
	const c: Ctx = { root: canon(root).replace(/\/$/, ""), unlocked: process.env.XPD_GOVERNANCE_EDIT === "1" };
	if (LINKS.test(cmd)) return "symlinks, junctions and hard links can alias a protected path";
	if (DOTNET_WRITE.test(cmd) && MENTION.test(cmd)) return ".NET file calls that name a protected path";
	return gitReason(cmd) ?? scan(cmd, canon(cwd ?? root), c, 0);
}
