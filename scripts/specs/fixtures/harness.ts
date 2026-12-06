// Test fixture helpers: copy the repository (text only) to a temp dir, mutate one file, assert.
// Lives under the excluded `fixtures/` tree so the specs checker does not treat it as a module.
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { run } from "../build";

export const ROOT = resolve(import.meta.dir, "../../..");
const SKIP = new Set([".git", "node_modules", ".scratch", "state"]);

function copyTree(from: string, to: string): void {
	cpSync(from, to, {
		recursive: true,
		filter: (src: string) => !SKIP.has(src.split(/[\\/]/).pop() ?? src),
	});
}

let seed = "";
function ensureSeed(): string {
	if (!seed) {
		seed = mkdtempSync(join(tmpdir(), "deco-seed-"));
		copyTree(ROOT, seed);
	}
	return seed;
}

/** A fresh copy of the repository, optionally with files replaced or added. */
export function fixture(edits: Record<string, string> = {}): string {
	const dir = mkdtempSync(join(tmpdir(), "deco-specs-"));
	copyTree(ensureSeed(), dir);
	for (const [rel, text] of Object.entries(edits)) {
		mkdirSync(dirname(join(dir, rel)), { recursive: true });
		writeFileSync(join(dir, rel), text);
	}
	return dir;
}

export const read = (rel: string): string => readFileSync(join(ensureSeed(), rel), "utf8");

/**
 * Gate tests assert what happens when a class is NOT granted. That must not depend on which decisions
 * happen to be active in this repository, or a legitimate new grant silently rewrites the assertion.
 * Returns fixture edits that strip every non-empty `grants` list to `[]`.
 */
export function withoutGrants(): Record<string, string> {
	const edits: Record<string, string> = {};
	const dir = join(ensureSeed(), "specs/decisions");
	for (const name of readdirSync(dir)) {
		if (!name.endsWith(".md")) continue;
		const rel = `specs/decisions/${name}`;
		const text = read(rel);
		if (/^grants:\s*\[[^\]]+\]/m.test(text)) edits[rel] = setField(text, "grants", "[]");
	}
	return edits;
}

export const errorsOf = (root: string) => run(root, { write: false }).findings.filter((f) => f.level === "error");
export const patched = (rel: string, from: RegExp | string, to: string): string => {
	const text = read(rel);
	const next = typeof from === "string" ? text.replace(from, to) : text.replace(from, to);
	if (next === text) throw new Error(`fixture: pattern did not match in ${rel}`);
	return next;
};

/** Replace a scalar YAML front-matter field in a fixture copy regardless of its current live value. */
export const setField = (text: string, key: string, value: string): string => {
	const re = new RegExp(`^${key}:.*$`, "m");
	if (!re.test(text)) throw new Error(`fixture: ${key} field not found`);
	return text.replace(re, `${key}: ${value}`);
};

/** Replace a scalar or nested `acceptance:` block in a fixture copy regardless of live acceptance state. */
export const setAcceptance = (text: string, value: string): string => {
	const re = /^acceptance:(?:[ \t]+[^\n]*|(?:\r?\n[ \t]+[^\n]*)+)/m;
	if (!re.test(text)) throw new Error("fixture: acceptance field not found");
	return text.replace(re, value);
};

/** Rewrite one TASKS.md row's Status, Verification, and Evidence columns in a fixture copy. */
export const setTaskRow = (
	tasksText: string,
	rowId: string,
	status: string,
	verification = "unverified",
	evidence = "—",
): string => {
	const re = new RegExp(`^\\|\\s*${rowId}\\s*\\|([^|]+\\|)[^|]+\\|([^|]+\\|[^|]+\\|[^|]+\\|[^|]+\\|)[^|]+\\|[^|]+\\|$`, "m");
	if (!re.test(tasksText)) throw new Error(`fixture: row ${rowId} not found`);
	return tasksText.replace(re, `| ${rowId} |$1 ${status} |$2 ${verification} | ${evidence} |`);
};

/** The acceptance block a verified owner instrument would carry. Add the instrument file too. */
export const acceptanceBlock = (quote: string, instrument = "specs/decisions/instruments/accept.md"): string =>
	`acceptance:\n  by: owner\n  date: 2026-12-06\n  quote: "${quote}"\n  instrument: ${instrument}`;
