// pathPolicy.ts — which canonical paths are governance, protected, or writable by the main loop.
// Every input path goes through canon() first (hookIo.ts), so `..`, `\\?\`, `::$DATA` and `~`
// cannot dodge a rule. BLOBS is the domain analogue of a design place: bytes are read-only to
// every tool, always, because a blob that can be edited is a blob whose hash stops meaning anything.
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { canon, type HookInput, norm, under } from "./hookIo.ts";

const lc = (s: string): string => s.toLowerCase();
export const baseName = (abs: string): string => abs.slice(abs.lastIndexOf("/") + 1);
const dirName = (abs: string): string => abs.slice(0, abs.lastIndexOf("/"));
export const home = (): string => norm(homedir());

// Owner-edited. Project paths relative to the root, plus the user-scope settings. `.claude/settings`
// is a prefix, so settings.json and settings.local.json (which outranks it) are both covered.
const GOVERNANCE_PREFIXES = [
	".claude/settings",
	".claude/hooks",
	".claude/agents",
	"specs/constitution.md",
	"specs/index.md",
];
const INSTRUMENTS = "specs/decisions/instruments";
const STATE = ".claude/state";
const GOVERNANCE_EXEMPT = ["scripts/specs/fixtures", ".scratch"]; // may hold AGENTS.md copies
// Read-only bytes: firmware blobs and capture logs. No tool writes these; a derived file gets a new name.
export const BLOBS = "artifacts/blobs";
export const CAPTURES = "artifacts/captures";

export const FILE_TOOLS = new Set(["Edit", "Write", "NotebookEdit", "MultiEdit"]);

/** Every path a file-tool call names (file_path and notebook_path both, so a decoy cannot hide the real one). */
export function targetsOf(input: HookInput): string[] {
	const t = input.tool_input ?? {};
	const out = new Set<string>();
	for (const k of ["file_path", "notebook_path"]) {
		const v = t[k];
		if (typeof v === "string" && v) out.add(canon(v, input.cwd));
	}
	if (!out.size) out.add(canon("", input.cwd)); // no path at all: resolves to cwd, which no allow rule covers
	return [...out];
}

export function isGovernance(abs: string, root: string): boolean {
	const a = lc(abs);
	const r = lc(root);
	const h = home();
	if (a.startsWith(`${h}/.claude/settings`) || under(a, `${h}/.claude/hooks`)) return true; // user scope outranks project
	if (GOVERNANCE_EXEMPT.some((x) => under(a, `${r}/${x}`))) return false;
	if (baseName(a) === "agents.md") return true; // every AGENTS.md
	return GOVERNANCE_PREFIXES.some((g) => (g === ".claude/settings" ? a.startsWith(`${r}/${g}`) : under(a, `${r}/${g}`)));
}

/** Files nobody writes with a tool: the ledger and the owner-authored instruments. */
export const isProtectedState = (abs: string, root: string): boolean =>
	under(lc(abs), `${lc(root)}/${STATE}`) || under(lc(abs), `${lc(root)}/${INSTRUMENTS}`);

export const isBlob = (abs: string, root: string): boolean =>
	under(lc(abs), `${lc(root)}/${BLOBS}`) || under(lc(abs), `${lc(root)}/${CAPTURES}`);

/** A decision record: owner-act file. Workers never write one; the main loop may only quote-edit. */
export const isDecision = (abs: string, root: string): boolean =>
	under(lc(abs), `${lc(root)}/specs/decisions`) && /^xd-[^/]*\.md$/.test(baseName(lc(abs)));

// A CLAUDE.md in the project, in a directory above it, or in ~/.claude switches AGENTS.md off.
export function isClaudeMd(abs: string, root: string): boolean {
	const a = lc(abs);
	const b = baseName(a);
	if (b !== "claude.md" && b !== "claude.local.md") return false;
	const dir = dirName(a);
	const r = lc(root);
	return under(a, r) || under(r, dir) || under(a, `${home()}/.claude`);
}

const lf = (s: string): string => s.replace(/\r\n/g, "\n");

// LOG.md is append-only: Edit's old_string must be the file's tail and new_string must extend it;
// Write must keep the current file as its prefix.
function appendOnly(input: HookInput, abs: string): boolean {
	const t = input.tool_input ?? {};
	if (input.tool_name === "Edit") {
		const o = lf(String(t.old_string ?? ""));
		if (t.replace_all === true || !o.trim() || !lf(String(t.new_string ?? "")).startsWith(o)) return false;
		return existsSync(abs) && lf(readFileSync(abs, "utf8")).trimEnd().endsWith(o.trimEnd());
	}
	if (input.tool_name !== "Write") return false;
	if (!existsSync(abs)) return true;
	return lf(String(t.content ?? "")).startsWith(lf(readFileSync(abs, "utf8")));
}

// Decision activation: the main loop may change only `lifecycle`, `decided` and the `acceptance` block.
const maskFront = (text: string): string => {
	const t = lf(text);
	const m = /^---\n([\s\S]*?)\n---(\n|$)/.exec(t);
	if (!m) return t;
	const fm = m[1]!
		.replace(/^acceptance:[^\n]*(?:\n[ \t]+[^\n]*)*/m, "acceptance:")
		.replace(/^(lifecycle|decided):.*$/gm, "$1:");
	return `---\n${fm}\n---\n${t.slice(m[0].length)}`;
};

function ldEditConfined(input: HookInput, abs: string): boolean {
	if (input.tool_name !== "Edit" || !existsSync(abs)) return false;
	const t = input.tool_input ?? {};
	const cur = lf(readFileSync(abs, "utf8"));
	const o = lf(String(t.old_string ?? ""));
	if (!o || t.replace_all === true || cur.split(o).length !== 2) return false; // exactly one match
	const next = cur.replace(o, () => lf(String(t.new_string ?? "")));
	return maskFront(cur) === maskFront(next);
}

/** The main loop's write allowlist. `abs` is canonical; `root` is the canonical project root. */
export function writeAllowed(abs: string, root: string, input: HookInput): boolean {
	const h = home();
	const roots = [`${root}/.scratch`, `${root}/.claude/workflows`, `${h}/.claude/plans`];
	if (input.scratchpad_dir) roots.push(canon(input.scratchpad_dir, input.cwd));
	if (roots.some((a) => under(abs, a))) return true;
	if (/^.*\/\.claude\/projects\/[^/]+\/memory\//.test(abs) && under(abs, `${h}/.claude/projects`)) return true;
	if (under(abs, `${root}/specs`)) {
		const a = lc(abs);
		if (/\/log\.md$/.test(a)) return appendOnly(input, abs);
		if (/\/specs\/decisions\/xd-[^/]*\.md$/.test(a)) return ldEditConfined(input, abs);
	}
	return false;
}
