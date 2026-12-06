// shellPolicy.ts — is a main-loop shell command provably read-only?
// The allow list is a list of command heads plus per-head option bans: anything that can write,
// execute a program or script block, set the clock, or keep running is refused.

const READ_ONLY_CMD = new Set([
	"cd",
	"ls",
	"cat",
	"head",
	"tail",
	"grep",
	"rg",
	"find",
	"wc",
	"which",
	"diff",
	"cmp",
	"comm",
	"stat",
	"du",
	"pwd",
	"echo",
	"printf",
	"sort",
	"uniq",
	"cut",
	"tr",
	"jq",
	"file",
	"realpath",
	"dirname",
	"basename",
	"date",
	"true",
	"test",
	// reading bytes, never writing them
	"sha256sum",
	"shasum",
	"md5sum",
	"xxd",
	"od",
	"hexdump",
	"strings",
	"get-childitem",
	"get-content",
	"select-string",
	"test-path",
	"get-item",
	"resolve-path",
	"get-location",
	"write-output",
	"select-object",
	"where-object",
	"measure-object",
	"format-table",
	"format-list",
	"sort-object",
	"get-filehash",
]);
const READ_ONLY_GIT = new Set([
	"--version",
	"version",
	"status",
	"diff",
	"log",
	"show",
	"rev-parse",
	"rev-list",
	"ls-files",
	"ls-tree",
	"blame",
	"grep",
	"describe",
	"cat-file",
	"shortlog",
	"for-each-ref",
	"merge-base",
]);
// Subcommands that are read-only only in some forms (git branch <name> creates; git config k v writes).
const GIT_SPECIAL = [
	/^git branch(\s+(-a|-r|-v|-vv|--all|--remotes|--list|--show-current|--merged|--no-merged))*$/,
	/^git remote(\s+-v)?$/,
	/^git remote (show|get-url) \S+$/,
	/^git config (--get|--get-all|--list|-l)(\s|$)/,
];
const READ_ONLY_EXACT = [/^bun run scripts\/specs\/build\.ts --check$/, /^bun run check$/, /^bun --version$/, /^claude --version$/];

// Per-head option bans: each pattern marks a form that writes, executes, or never returns.
const HEAD_BANS: Record<string, RegExp> = {
	sort: /\s(-[A-Za-z]*o|--output\b|--compress-program\b)/,
	find: /\s-(fprint0?|fprintf|fls|ok|okdir|exec|execdir|delete)\b/,
	rg: /\s(--pre\b|--pre-glob\b|--hostname-bin\b|-[A-Za-z]*z\b|--search-zip\b)/,
	tail: /\s(-[A-Za-z]*[fF]|--follow\b|--retry\b|--pid\b)/,
	"get-content": /\s-w(a(i(t)?)?)?(\s|:|$)/i,
	sed: /\s-[A-Za-z]*i/,
	xxd: /\s-r\b/,
	od: /\s--output\b/,
	"get-filehash": /\s(-out|--out)\b/i,
};
const DATE_SAFE = /^date(\s+(\+\S+|-u|--utc|-R|-I\w*|--iso-8601\S*|-d\s+("[^"]*"|'[^']*'|\S+)|--date=\S+))*$/;
const GIT_BANS = /\s(--output\b|--ext-diff\b|--textconv\b|--open-files-in-pager\b|-O)/;
// PowerShell evaluates script blocks, calculated properties and .NET calls inside these cmdlets' arguments.
const PS_CMDLET = /\b(get|select|where|sort|format|measure|write|test|resolve)-[a-z]+/i;
const PS_CODE = /[{}]|\[\s*[\w.]+\s*\]\s*::|\.\w+\s*\(/;

/** A second positional argument turns these into writers: `uniq IN OUT`, `xxd IN OUT`. */
const TWO_ARG_WRITES = new Set(["uniq", "xxd", "comm"]);

function writesViaPositionals(seg: string): boolean {
	const pos = seg
		.split(/\s+/)
		.slice(1)
		.filter((t) => t && !t.startsWith("-") && !/^\d+$/.test(t));
	return pos.length > 1;
}

export function shellVerdict(raw: string): "allow" | "deny" {
	const cmd = raw.trim();
	if (/`|\$\(|<\(|>\(/.test(cmd)) return "deny"; // substitutions can hide writes
	if (PS_CMDLET.test(cmd) && PS_CODE.test(cmd)) return "deny"; // script blocks run arbitrary code
	const redirects = cmd.replace(/\d?>&\d/g, "").match(/\d?>>?\s*[^\s|;&]+/g) ?? [];
	if (redirects.some((r) => !/>>?\s*(\/dev\/null|\$null)$/i.test(r))) return "deny";
	for (const part of cmd.split(/&&|\|\||;|\||\r?\n/)) {
		const seg = part.trim().replace(/^(\w+=\S*\s+)+/, "");
		if (!seg || READ_ONLY_EXACT.some((re) => re.test(seg))) continue;
		const [head = "", sub = ""] = seg.split(/\s+/);
		const h = head.toLowerCase();
		if (h === "git") {
			if (GIT_SPECIAL.some((re) => re.test(seg))) continue;
			if (READ_ONLY_GIT.has(sub) && !GIT_BANS.test(seg)) continue;
			return "deny";
		}
		if (!READ_ONLY_CMD.has(h)) return "deny";
		if (HEAD_BANS[h]?.test(` ${seg.slice(head.length)}`)) return "deny";
		if (TWO_ARG_WRITES.has(h) && writesViaPositionals(seg)) return "deny";
		if (h === "date" && !DATE_SAFE.test(seg)) return "deny";
	}
	return "allow";
}
