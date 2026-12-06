// Requirements: REQ-<AREA>-NNN lines in a PLAN body, and the `- Req:` claims in TASKS.md.
// Traceability is two-way: a declared requirement needs a row, and a claimed requirement must be
// declared. A `[device]` requirement is only provable with device-run or owner-seen evidence, so it
// must be claimed by a row whose Required rung can carry that.
export interface Requirement {
	id: string;
	device: boolean;
}

const REQ = /^REQ-[A-Z]+-\d{3}$/;
const REQ_ANY = /REQ-[A-Z]+-\d{3}/g;

export function parseRequirements(body: string): Requirement[] {
	return [...body.matchAll(/^- (REQ-[A-Z]+-\d{3})(\s+\[device\])?(?=\s|$)/gm)].map((m) => ({
		id: m[1]!,
		device: Boolean(m[2]),
	}));
}

/** The IDs in a `- Req:` line, plus the tokens that do not look like an ID. */
export function parseReqLine(raw: string): { ids: string[]; junk: string[] } {
	const ids = raw.match(REQ_ANY) ?? [];
	const junk = raw
		.replace(REQ_ANY, " ")
		.split(/[,\s]+/)
		.map((s) => s.trim())
		.filter((s) => s && s !== "—" && s !== "-");
	return { ids, junk };
}

export function isReqId(v: string): boolean {
	return REQ.test(v);
}
