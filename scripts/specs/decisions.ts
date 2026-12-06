// Decisions: schema, lifecycle, acceptance quotes, grants, supersede chain.
// A decision is the only record that grants anything, so the quote check is the load-bearing one:
// it goes to the owner's own messages in the local transcript, or to an owner-authored instrument.
// The shell guard applies the same rule through acceptance.ts; a lifecycle field alone grants nothing.
import { readFileSync } from "node:fs";
import { findTranscript, MIN_QUOTE, normalize as norm, ownerMessages, projectsRoot, quoteMatches } from "./acceptance";
import { CONFIG, type Findings } from "./config";
import { atHead, read, type Repo } from "./discover";
import { type Data, frontMatter } from "./records";
import { validate } from "./schemas";

export interface Decision {
	id: string;
	file: string;
	title: string;
	lifecycle: string;
	decided: string;
	grants: string[];
	verified: string; // "transcript", "instrument", "unverified", or "—"
}

function checkQuote(repo: Repo, d: Data, file: string, f: Findings, projectsDir: string): string {
	const a = d.acceptance as Data;
	const quote = norm(String(a.quote));
	if (typeof a.instrument === "string") {
		if (!a.instrument.startsWith(`${CONFIG.instrumentsDir}/`) || a.instrument.includes("..")) {
			f.error(file, `acceptance instrument must live under ${CONFIG.instrumentsDir}/ (owner-authored, agent-protected)`);
			return "unverified";
		}
		const text = read(repo, a.instrument);
		if (text === null) f.error(file, `acceptance instrument ${a.instrument} does not exist`);
		else if (!quoteMatches([text], quote)) {
			f.error(file, "acceptance quote is not in the instrument file (a quote under 20 characters must be the whole file)");
		} else return "instrument";
		return "unverified";
	}
	const transcript = findTranscript(a.session, projectsDir);
	if (!transcript) {
		f.error(
			file,
			`transcript for session ${a.session} not found on this machine; an active decision needs a verifiable quote (or an owner instrument under ${CONFIG.instrumentsDir}/)`,
		);
		return "unverified";
	}
	const ok = quoteMatches(ownerMessages(readFileSync(transcript, "utf8")), quote);
	if (!ok) f.error(file, `acceptance quote is not an owner message in the transcript (a quote under ${MIN_QUOTE} characters must be a whole message)`);
	return ok ? "transcript" : "unverified";
}

export function loadDecisions(repo: Repo, f: Findings, projectsDir = projectsRoot()): Decision[] {
	const prefix = `${CONFIG.decisionsDir}/`;
	const files = repo.files.filter((p) => p.startsWith(prefix) && /^XD-[^/]*\.md$/.test(p.slice(prefix.length)));
	const out: Decision[] = [];
	const data = new Map<string, Data>();
	for (const file of files) {
		const parsed = frontMatter(read(repo, file) ?? "");
		if (!parsed.data) {
			f.error(file, parsed.error ?? "missing front matter");
			continue;
		}
		const d = parsed.data;
		if (d.kind !== "decision") {
			f.error(file, `a file under ${CONFIG.decisionsDir}/ must be kind: decision (found ${String(d.kind)})`);
			continue;
		}
		for (const e of validate("decision", d)) f.error(file, e);
		const id = String(d.id ?? "");
		if (!file.slice(prefix.length).startsWith(`${id}-`)) f.error(file, `file name must start with ${id}-`);
		if (data.has(id)) f.error(file, `duplicate decision id ${id}`);
		data.set(id, d);
		const lifecycle = String(d.lifecycle ?? "");
		const old = frontMatter(atHead(repo, file) ?? "").data?.lifecycle;
		if (typeof old === "string" && old !== lifecycle && !(CONFIG.decisionTransitions[old] ?? []).includes(lifecycle)) {
			f.error(file, `illegal lifecycle transition ${old} -> ${lifecycle}`);
		}
		let verified = "—";
		if (lifecycle !== "proposed") {
			if (d.acceptance === "pending" || typeof d.acceptance !== "object") f.error(file, `${lifecycle} needs an acceptance block`);
			else if (!validate("decision", d).some((e) => e.startsWith("acceptance"))) verified = checkQuote(repo, d, file, f, projectsDir);
		}
		const grants = Array.isArray(d.grants) ? d.grants.map(String) : [];
		for (const g of grants) {
			if (!(CONFIG.gateClasses as readonly string[]).includes(g)) {
				f.error(file, `unknown grant class ${g} (closed list in specs/INDEX.md)`);
			}
		}
		if (grants.length && !/^## Still not granted\s*$/m.test(parsed.body)) {
			f.error(file, "a decision with grants needs a '## Still not granted' section");
		}
		if (lifecycle === "active" && String(d.decided) === "pending") {
			f.error(file, "an active decision needs a decided date");
		}
		out.push({ id, file, title: String(d.title ?? ""), lifecycle, decided: String(d.decided ?? ""), grants, verified });
	}
	for (const dec of out) {
		const d = data.get(dec.id)!;
		if (dec.lifecycle === "superseded") {
			const by = data.get(String(d.supersededBy ?? ""));
			const ok = by && Array.isArray(by.supersedes) && by.supersedes.includes(dec.id) && by.lifecycle === "active";
			if (!ok) f.error(dec.file, "superseded needs supersededBy naming an active decision whose supersedes lists it");
		}
	}
	return out.sort((a, b) => a.id.localeCompare(b.id));
}
