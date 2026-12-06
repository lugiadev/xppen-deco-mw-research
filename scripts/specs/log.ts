// LOG.md: append-only against HEAD, newest entry last, newest entry ends with a Resume block.
// The Resume block is the session handoff: without it, the next session starts from context it
// does not have, which is the exact failure this repository exists to avoid.
import { CONFIG, type Findings } from "./config";
import { atHead, read, type Repo } from "./discover";

export interface ResumeState {
	found: boolean;
	next: string;
}

const ENTRY = /^## /m;
const DATED = /^(\d{4}-\d{2}-\d{2}) — \S/m;

export function parseResume(text: string): ResumeState {
	const entries = text.split(ENTRY).slice(1);
	const last = entries.at(-1) ?? "";
	const at = last.lastIndexOf("### Resume");
	if (at < 0) return { found: false, next: "" };
	const block = last.slice(at);
	const next = block.match(/^- Next step:\s*(.+)$/m)?.[1] ?? "";
	return { found: true, next };
}

export function checkLog(repo: Repo, rel: string, f: Findings): ResumeState {
	const text = read(repo, rel);
	if (text === null) return { found: false, next: "" };

	// Append-only: HEAD's content must still be the prefix of the working file.
	const head = atHead(repo, rel);
	if (head !== null && !text.startsWith(head)) {
		f.error(rel, "LOG.md is append-only: the working file no longer starts with its HEAD content");
	}

	if (!ENTRY.test(text)) f.warn(rel, "log has no dated entry");
	const entries = text.split(ENTRY).slice(1);
	let previous = "";
	for (const entry of entries) {
		const date = entry.split("\n")[0]?.match(DATED)?.[1];
		if (!date) continue;
		if (previous && date < previous) f.error(rel, `entry ${date} is out of order after ${previous}`);
		previous = date;
	}

	const last = entries.at(-1) ?? "";
	const title = last.split("\n")[0] ?? "";
	if (!/^\d{4}-\d{2}-\d{2} — \S/.test(title.trim())) {
		f.error(rel, `newest entry heading must read "## YYYY-MM-DD — <title>" (found "${title.trim().slice(0, 60)}")`);
	}
	const at = last.lastIndexOf("### Resume");
	if (at < 0) {
		f.error(rel, "newest entry does not end with a '### Resume' block");
		return { found: false, next: "" };
	}
	const block = last.slice(at);
	if (/^### /m.test(block.slice("### Resume".length))) f.error(rel, "### Resume must be the final block of the newest entry");
	for (const label of CONFIG.resumeLabels) {
		const m = block.match(new RegExp(`^- ${label}:(.*)$`, "m"));
		if (!m) f.error(rel, `Resume block lacks "- ${label}:"`);
		else if (!m[1]!.trim()) f.error(rel, `Resume "- ${label}:" is empty`);
	}
	const next = block.match(/^- Next step:\s*(.+)$/m)?.[1] ?? "";
	if (next && !CONFIG.nextStepDispatch.test(next)) {
		f.error(rel, "Resume 'Next step' must name a dispatch (a Workflow or a phase) or an owner: act");
	}
	return { found: true, next };
}
