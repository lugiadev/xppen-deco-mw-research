// Instruction files (allowlist, CLAUDE.md ban, budgets), routed paths, links, templates.
import { existsSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import { CONFIG, type Findings } from "./config";
import { read, type Repo } from "./discover";

const base = (p: string) => p.slice(p.lastIndexOf("/") + 1);

export function checkInstructions(repo: Repo, f: Findings, rendered: Map<string, string>): void {
	for (const p of repo.all) {
		if ((CONFIG.bannedNames as readonly string[]).includes(base(p)) || p === ".claude/CLAUDE.md") {
			f.error(p, "CLAUDE.md files are banned: Claude Code would stop reading AGENTS.md");
		}
	}
	for (const p of repo.files) {
		if (base(p) === "AGENTS.md" && !(CONFIG.instructionAllow as readonly string[]).includes(p)) {
			f.error(p, `instruction file outside the allowlist (${CONFIG.instructionAllow.join(", ")})`);
		}
	}
	const root = read(repo, "AGENTS.md");
	if (root === null) f.error("AGENTS.md", "root AGENTS.md is missing");
	else {
		const lines = root.split("\n").length - (root.endsWith("\n") ? 1 : 0);
		if (lines > CONFIG.budgets.rootLines) f.error("AGENTS.md", `${lines} lines (budget ${CONFIG.budgets.rootLines})`);
		if (root.length > CONFIG.budgets.rootChars) f.error("AGENTS.md", `${root.length} chars (budget ${CONFIG.budgets.rootChars})`);
	}
	let cold = 0;
	for (const p of CONFIG.coldStart) cold += (rendered.get(p) ?? read(repo, p) ?? "").length;
	if (cold > CONFIG.budgets.coldStartChars) {
		f.error("AGENTS.md", `cold-start set is ${cold} chars (budget ${CONFIG.budgets.coldStartChars})`);
	}
	// Once the harness is installed the routed files must exist: a green check with a failing cold
	// start is worse than a red one.
	const installed = read(repo, CONFIG.harnessMarker) !== null;
	for (const p of CONFIG.expected) {
		if (read(repo, p) !== null) continue;
		if (installed) f.error(p, "routed file missing (AGENTS.md and the INDEX send readers here)");
		else f.warn(p, "expected file missing");
	}
}

// Backticked repo paths in the instruction file and the INDEX must exist. Skips globs, placeholders
// and example names created later.
export function checkRoutes(repo: Repo, f: Findings): void {
	const sources = [...CONFIG.instructionAllow, "specs/INDEX.md"];
	for (const p of sources) {
		const text = read(repo, p);
		if (text === null) continue;
		for (const m of text.matchAll(/`([^`\s]+)`/g)) {
			const raw = m[1]
				.replace(/[.,;:]+$/, "")
				.split("#")[0]
				.replace(/\/$/, "");
			if (!CONFIG.routeRoots.some((r) => raw.startsWith(r))) continue;
			if (/[<>*{}$]|\.\.\./.test(raw)) continue;
			if (/-NN/.test(raw)) continue;
			if (/CLAUDE(\.local)?\.md$/.test(raw)) continue;
			if (!existsSync(join(repo.root, raw))) f.error(p, `routes to missing path ${m[1]}`);
		}
	}
}

// Relative markdown links in governance files must resolve. Research results are evidence and are not linted.
export function checkLinks(repo: Repo, f: Findings): void {
	const governed = repo.files.filter(
		(p) =>
			p.endsWith(".md") &&
			((CONFIG.instructionAllow as readonly string[]).includes(p) ||
				p === "specs/INDEX.md" ||
				p.startsWith(`${CONFIG.plansDir}/`) ||
				p.startsWith(`${CONFIG.decisionsDir}/`) ||
				p.startsWith("artifacts/manifests/")),
	);
	for (const p of governed) {
		for (const m of (read(repo, p) ?? "").matchAll(/\]\(([^)\s]+)\)/g)) {
			const target = m[1].split("#")[0];
			if (!target || /^[a-z]+:/i.test(target)) continue;
			const rel = target.startsWith("/") ? target.slice(1) : posix.join(dirname(p), target);
			if (!existsSync(join(repo.root, rel))) f.error(p, `broken link ${m[1]}`);
		}
	}
}

export function checkTemplates(repo: Repo, f: Findings): void {
	for (const name of CONFIG.templates) {
		const p = `specs/templates/${name}.md`;
		if (read(repo, p) === null) f.error(p, "template missing");
	}
	const brief = read(repo, "specs/templates/BRIEF.md");
	if (brief !== null) {
		for (const re of CONFIG.briefMarkers) if (!re.test(brief)) f.error("specs/templates/BRIEF.md", `brief template lacks ${re}`);
	}
	// The workflow templates are the launch surface; the guard lints their agent() briefs at run
	// time, so a template that cannot satisfy the lint is a launch that will be denied.
	for (const p of repo.files) {
		if (!p.startsWith(".claude/workflows/templates/") || !p.endsWith(".js")) continue;
		const text = read(repo, p) ?? "";
		if (!/agent\s*\(/.test(text)) continue;
		for (const re of CONFIG.launchMarkers) {
			if (!re.test(text)) f.error(p, `workflow template lacks ${re} (its agent() briefs would be denied)`);
		}
	}
}
