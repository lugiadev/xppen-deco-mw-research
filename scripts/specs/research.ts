// Research records: dossiers, hypotheses, questions, benches and devices.
// These are the evidence layer. They may be cited by a decision, but none of them grants anything.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { CONFIG, Findings } from "./config";
import { read, type Repo } from "./discover";
import { type Data, frontMatter, refsOf } from "./records";
import { validate } from "./schemas";

export interface Simple {
	id: string;
	kind: string;
	file: string;
	title: string;
	lifecycle: string;
	reviewed: string;
	extra: Data;
}

function loadKind(
	repo: Repo,
	f: Findings,
	dir: string,
	pattern: RegExp,
	kind: string,
	onRecord?: (d: Data, file: string) => void,
): Simple[] {
	const prefix = `${dir}/`;
	const out: Simple[] = [];
	const seen = new Set<string>();
	for (const file of repo.files) {
		if (!file.startsWith(prefix) || !file.endsWith(".md")) continue;
		const rest = file.slice(prefix.length);
		if (rest === "README.md" || rest === "INDEX.md") continue;
		if (!pattern.test(rest)) {
			f.error(file, `record name must match ${pattern} (under ${dir}/)`);
			continue;
		}
		const parsed = frontMatter(read(repo, file) ?? "");
		if (!parsed.data) {
			f.error(file, parsed.error ?? "missing front matter");
			continue;
		}
		const d = parsed.data;
		if (d.kind !== kind) {
			f.error(file, `must be kind: ${kind} (found ${String(d.kind)})`);
			continue;
		}
		for (const e of validate(kind, d)) f.error(file, e);
		const id = String(d.id ?? "");
		if (!rest.startsWith(`${id}-`)) f.error(file, `file name must start with ${id}-`);
		if (seen.has(id)) f.error(file, `duplicate ${kind} id ${id}`);
		seen.add(id);
		onRecord?.(d, file);
		out.push({
			id,
			kind,
			file,
			title: String(d.title ?? ""),
			lifecycle: String(d.lifecycle ?? ""),
			reviewed: String(d.reviewed ?? ""),
			extra: d,
		});
	}
	return out.sort((a, b) => a.id.localeCompare(b.id));
}

export function checkDossiers(repo: Repo, f: Findings): void {
	const prefix = `${CONFIG.resultsDir}/`;
	const byDossier = new Set<string>();
	for (const p of repo.files) {
		if (!p.startsWith(prefix) || !p.endsWith(".md") || p === `${prefix}INDEX.md`) continue;
		const dossier = p.slice(prefix.length).split("/")[0] ?? "";
		if (!/^\d{4}-\d{2}-\d{2}-[a-z0-9-]+$/.test(dossier)) {
			f.error(p, `dossier folder must be named YYYY-MM-DD-<slug> (found "${dossier}")`);
			continue;
		}
		byDossier.add(dossier);
		const parsed = frontMatter(read(repo, p) ?? "");
		if (!parsed.data) {
			f.error(p, parsed.error ?? "dossier file needs research front matter");
			continue;
		}
		for (const e of validate("research", parsed.data)) f.error(p, e);
		if (parsed.data.lifecycle !== "draft" && !/^## What this does not grant\s*$/m.test(parsed.body)) {
			f.error(p, "a dossier beyond draft needs a '## What this does not grant' section");
		}
	}
	for (const dossier of byDossier) {
		if (!existsSync(join(repo.root, prefix, dossier, "README.md"))) f.warn(`${prefix}${dossier}`, "dossier has no README.md");
	}
}

export function loadHypotheses(repo: Repo, f: Findings): Simple[] {
	return loadKind(repo, f, CONFIG.hypothesesDir, /^XH-\d{2}-[a-z0-9-]+\.md$/, "hypothesis", (d, file) => {
		const state = String(d.lifecycle);
		const ev = Array.isArray(d.evidence) ? d.evidence : [];
		if (["supported", "refuted"].includes(state) && !ev.length) {
			f.error(file, `a ${state} hypothesis needs evidence entries (a claim without a citation is a belief)`);
		}
		if (state === "superseded" && !String(d.supersededBy ?? "")) f.error(file, "superseded needs supersededBy");
	});
}

export function loadQuestions(repo: Repo, f: Findings, known: string[]): Simple[] {
	const out = loadKind(repo, f, CONFIG.questionsDir, /^XQ-\d{2}-[a-z0-9-]+\.md$/, "question", (d, file) => {
		if (d.lifecycle === "answered" && !String(d.answeredBy ?? "")) {
			f.error(file, "answered needs answeredBy (the record that settles it)");
		}
		if (d.lifecycle !== "answered" && String(d.answeredBy ?? "")) {
			f.error(file, `answeredBy is set but lifecycle is ${String(d.lifecycle)}`);
		}
	});
	// A question's `blocks` is a cross-record reference: question, hypothesis, bench, plan, task
	// or decision. The caller loads those records first and passes their ids; nothing is re-parsed
	// silently here.
	const refs = new Set(known);
	for (const q of out) {
		for (const b of refsOf(q.extra.blocks)) {
			if (!refs.has(b)) f.error(q.file, `blocks unknown record ${b}`);
		}
	}
	return out;
}

export function loadBenches(repo: Repo, f: Findings): Simple[] {
	return loadKind(repo, f, CONFIG.benchesDir, /^XB-\d{2}-[a-z0-9-]+\.md$/, "bench", (d, file) => {
		if (["run", "retired"].includes(String(d.lifecycle))) {
			const runs = Array.isArray(d.runs) ? d.runs : [];
			if (!runs.length) f.warn(file, "a run bench should list its runs");
		}
		// The anti-fraud rule. A bench whose procedure does not say how it separates distinct
		// samples is not measuring a rate, it is counting packets.
		if (!/independent|distinct|duplicate|dedup/i.test(String(d.procedure ?? ""))) {
			f.error(file, "procedure must state how it separates independent samples from repeated reports (R10)");
		}
	});
}

export function loadDevices(repo: Repo, f: Findings): Simple[] {
	const out = loadKind(repo, f, CONFIG.devicesDir, /^XHW-\d{2}-[a-z0-9-]+\.md$/, "device");
	const seen = new Map<string, string>();
	for (const d of out) {
		const usb = (d.extra.usb ?? {}) as Data;
		const vid = String(usb.vid ?? "");
		const pid = String(usb.pid ?? "");
		const key = `${vid}:${pid}`;
		if (vid !== "unknown" && pid !== "unknown") {
			const prev = seen.get(key);
			if (prev) f.error(d.file, `usb ${key} is also claimed by ${prev}: one record per physical machine`);
			else seen.set(key, d.file);
		}
		if (["characterized", "patchable"].includes(d.lifecycle) && !(Array.isArray(d.extra.evidence) && d.extra.evidence.length)) {
			f.error(d.file, `a ${d.lifecycle} device needs evidence entries`);
		}
	}
	return out;
}

export function checkReferences(repo: Repo, f: Findings): void {
	const ledger = read(repo, CONFIG.provenance);
	const code = repo.files.filter((p) => /^(scripts|src)\/.*\.(ts|js)$/.test(p));
	if (ledger === null) {
		if (code.length) f.warn(CONFIG.provenance, `missing; ${code.length} source files have no provenance check`);
		return;
	}
	for (const p of code) {
		const head = (read(repo, p) ?? "").split("\n").slice(0, 12).join("\n");
		if (!ledger.includes(p) && !/origin:\s*new/.test(head)) {
			f.error(p, "no provenance row and no 'origin: new' header");
		}
	}
}
