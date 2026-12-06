// origin: new — factored out of decisions.ts so the shell guard applies the same acceptance rule
// at run time that the checker applies to the decision record. Two readers of one contract.
//
// An active decision is not permission by itself. Its acceptance block must point at an
// owner-authored instrument under specs/decisions/instruments/, or at an owner message in a local
// Claude Code transcript. Anything else is `unverified`, and `unverified` grants nothing.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export const MIN_QUOTE = 20;
export type Verified = "transcript" | "instrument" | "unverified";

export const normalize = (s: string): string => s.replace(/\s+/g, " ").trim();

/** A quote under 20 characters must be the whole message; a longer one may be contained in it. */
export function quoteMatches(messages: string[], quote: string): boolean {
	const q = normalize(quote);
	if (!q) return false;
	return messages.some((m) => {
		const text = normalize(m);
		return text === q || (q.length >= MIN_QUOTE && text.includes(q));
	});
}

/** Owner messages only: no sidechains, compaction summaries, meta records, tool results or tasks. */
export function ownerMessages(jsonl: string): string[] {
	const out: string[] = [];
	for (const line of jsonl.split("\n")) {
		if (!line.trim()) continue;
		let r: Record<string, unknown>;
		try {
			r = JSON.parse(line) as Record<string, unknown>;
		} catch {
			continue;
		}
		if (r.type !== "user" || r.isSidechain || r.isCompactSummary || r.isMeta) continue;
		const content = (r.message as Record<string, unknown> | undefined)?.content;
		let text = "";
		if (typeof content === "string") text = content;
		else if (Array.isArray(content)) {
			if (content.some((p) => (p as Record<string, unknown>)?.type === "tool_result")) continue;
			text = content
				.filter((p) => (p as Record<string, unknown>)?.type === "text")
				.map((p) => String((p as Record<string, unknown>).text ?? ""))
				.join("\n");
		}
		if (text && !text.trimStart().startsWith("<task-notification>")) out.push(text);
	}
	return out;
}

/** Root of the local Claude Code transcripts; `XPD_PROJECTS_DIR` keeps tests off the real home. */
export const projectsRoot = (): string =>
	process.env.XPD_PROJECTS_DIR ?? join(homedir(), ".claude", "projects");

export function findTranscript(session: unknown, projectsDir: string): string | null {
	const s = String(session ?? "");
	if (!/^[\w-]+$/.test(s) || !existsSync(projectsDir)) return null;
	for (const dir of readdirSync(projectsDir)) {
		const file = join(projectsDir, dir, `${s}.jsonl`);
		if (existsSync(file)) return file;
	}
	return null;
}

const INSTRUMENTS = "specs/decisions/instruments/";

function instrumentText(root: string, rel: string): string | null {
	const p = rel.replace(/\\/g, "/");
	if (!p.startsWith(INSTRUMENTS) || p.includes("..")) return null;
	try {
		return readFileSync(join(root, p), "utf8").replace(/\r\n/g, "\n");
	} catch {
		return null;
	}
}

/** Why an acceptance block does not verify, or null when it does. */
export function acceptanceIssue(root: string, acc: unknown, projectsDir = projectsRoot()): string | null {
	if (!acc || typeof acc !== "object" || Array.isArray(acc)) return "acceptance block is missing";
	const a = acc as Record<string, unknown>;
	const quote = typeof a.quote === "string" ? a.quote : "";
	if (!quote.trim()) return "acceptance.quote is missing";
	if (typeof a.instrument === "string") {
		if (!String(a.instrument).replace(/\\/g, "/").startsWith(INSTRUMENTS) || String(a.instrument).includes("..")) return `acceptance instrument must live under ${INSTRUMENTS}`;
		const text = instrumentText(root, a.instrument);
		if (text === null) return `acceptance instrument ${a.instrument} does not exist`;
		if (!quoteMatches([text], quote)) return "acceptance quote is not in the instrument file";
		return null;
	}
	const file = findTranscript(a.session, projectsDir);
	if (!file) return `transcript for session ${String(a.session)} not found on this machine`;
	if (!quoteMatches(ownerMessages(readFileSync(file, "utf8")), quote)) return "acceptance quote is not an owner message in the transcript";
	return null;
}

/** `instrument` or `transcript` when the acceptance block is verifiable, else `unverified`. */
export function verifyAcceptance(root: string, acc: unknown, projectsDir = projectsRoot()): Verified {
	if (acceptanceIssue(root, acc, projectsDir) !== null) return "unverified";
	return typeof (acc as Record<string, unknown>).instrument === "string" ? "instrument" : "transcript";
}
