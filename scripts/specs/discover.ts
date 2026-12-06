// Repository walk with fixed excludes, plus small file, hash and git helpers.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { CONFIG } from "./config";

export interface Repo {
	root: string;
	all: string[]; // every walked file (repo-relative, POSIX), including excluded areas
	files: string[]; // files subject to the rules
	headAvailable: boolean;
}

export function isExcluded(rel: string): boolean {
	if (rel.split("/").includes(CONFIG.excludedSegment)) return true;
	return CONFIG.excluded.some((p) => rel === p || rel.startsWith(`${p}/`));
}

function skipped(rel: string): boolean {
	return CONFIG.skipDirs.some((p) => rel === p || rel.startsWith(`${p}/`));
}

function walk(root: string, rel: string, out: string[]): void {
	for (const entry of readdirSync(join(root, rel), { withFileTypes: true })) {
		const child = rel ? `${rel}/${entry.name}` : entry.name;
		if (skipped(child)) continue;
		if (entry.isDirectory()) walk(root, child, out);
		else if (entry.isFile()) out.push(child);
	}
}

export function discover(root: string): Repo {
	const all: string[] = [];
	walk(root, "", all);
	all.sort();
	return { root, all, files: all.filter((f) => !isExcluded(f)), headAvailable: gitHead(root) };
}

export function read(repo: Repo, rel: string): string | null {
	const full = join(repo.root, rel);
	if (!existsSync(full) || !statSync(full).isFile()) return null;
	return readFileSync(full, "utf8").replace(/\r\n/g, "\n");
}

/** sha256 of a file on disk, or null when it is missing or not a file. Blobs are hashed whole, never chunked. */
export function sha256File(repo: Repo, rel: string): string | null {
	const full = join(repo.root, rel);
	if (!existsSync(full) || !statSync(full).isFile()) return null;
	return createHash("sha256").update(readFileSync(full)).digest("hex");
}

export function sizeOf(repo: Repo, rel: string): number | null {
	const full = join(repo.root, rel);
	return existsSync(full) && statSync(full).isFile() ? statSync(full).size : null;
}

function git(root: string, args: string[]): string | null {
	try {
		const r = Bun.spawnSync(["git", "-C", root, ...args], { stdout: "pipe", stderr: "pipe" });
		return r.exitCode === 0 ? r.stdout.toString() : null;
	} catch {
		return null;
	}
}

// HEAD comparisons run only when root is itself a git work tree with at least one commit.
function gitHead(root: string): boolean {
	const top = git(root, ["rev-parse", "--show-toplevel"]);
	if (!top) return false;
	const norm = (p: string) => p.trim().replace(/\\/g, "/").replace(/\/$/, "").toLowerCase();
	if (norm(top) !== norm(root)) return false;
	return git(root, ["rev-parse", "--verify", "--quiet", "HEAD"]) !== null;
}

export function atHead(repo: Repo, rel: string): string | null {
	if (!repo.headAvailable) return null;
	const out = git(repo.root, ["show", `HEAD:${rel}`]);
	return out === null ? null : out.replace(/\r\n/g, "\n");
}
