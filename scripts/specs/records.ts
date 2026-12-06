// Front matter (Bun.YAML) plus the primitive field checks every schema is built from.
export type Data = Record<string, unknown>;
export interface Parsed {
	data: Data | null;
	body: string;
	error?: string;
}

export function frontMatter(text: string): Parsed {
	const m = text.match(/^---\n([\s\S]*?)\n---\n?/);
	if (!m) return { data: null, body: text };
	try {
		const data = Bun.YAML.parse(m[1]);
		if (!data || typeof data !== "object" || Array.isArray(data)) {
			return { data: null, body: text, error: "front matter is not a mapping" };
		}
		return { data: data as Data, body: text.slice(m[0].length) };
	} catch (e) {
		return { data: null, body: text, error: `front matter YAML: ${(e as Error).message}` };
	}
}

export type Check = (v: unknown) => string | null;

export const isDate = (v: unknown): boolean =>
	typeof v === "string" &&
	/^\d{4}-\d{2}-\d{2}$/.test(v) &&
	!Number.isNaN(Date.parse(`${v}T00:00:00Z`)) &&
	new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;

const isResearchDate = (v: unknown): boolean =>
	(v instanceof Date && !Number.isNaN(v.valueOf()) && v.toISOString().endsWith("T00:00:00.000Z")) || isDate(v);

export const str: Check = (v) => (typeof v === "string" && v.length > 0 ? null : "must be a non-empty string");
export const date: Check = (v) => (isDate(v) ? null : "must be a YYYY-MM-DD date");
export const list: Check = (v) =>
	Array.isArray(v) && v.every((x) => typeof x === "string") ? null : "must be a list of strings";
export const semver: Check = (v) => (typeof v === "string" && /^\d+\.\d+\.\d+$/.test(v) ? null : "must be semver");
export const oneOf =
	(values: readonly string[]): Check =>
	(v) =>
		typeof v === "string" && values.includes(v) ? null : `must be one of ${values.join(", ")}`;
export const id =
	(re: RegExp): Check =>
	(v) =>
		typeof v === "string" && re.test(v) ? null : `must match ${re}`;
export const dateOrPending: Check = (v) => (v === "pending" || isDate(v) ? null : "must be a date or pending");
export const researchDateOrPending: Check = (v) =>
	v === "pending" || isResearchDate(v) ? null : "must be a YYYY-MM-DD date or pending";
export const researchDate: Check = (v) => (isResearchDate(v) ? null : "must be a YYYY-MM-DD date");
export const textOrList: Check = (v) =>
	typeof v === "string" || (Array.isArray(v) && v.every((x) => typeof x === "string"))
		? null
		: "must be a string or list of strings";
export const hex64: Check = (v) => (typeof v === "string" && /^[0-9a-f]{64}$/.test(v) ? null : "must be 64 lowercase hex");
export const positiveInt: Check = (v) =>
	Number.isInteger(v) && (v as number) > 0 ? null : "must be a positive integer";

// acceptance: "pending", or {by: owner, date, quote, session + at | instrument}.
// A quote under 20 characters must be a whole message: "yes" alone is evidence of nothing.
export const acceptance: Check = (v) => {
	if (v === "pending") return null;
	if (!v || typeof v !== "object" || Array.isArray(v)) return "must be pending or an acceptance block";
	const a = v as Data;
	const allowed = ["by", "date", "session", "at", "quote", "instrument"];
	const extra = Object.keys(a).filter((k) => !allowed.includes(k));
	if (extra.length) return `acceptance has unknown keys: ${extra.join(", ")}`;
	if (a.by !== "owner") return "acceptance.by must be owner";
	if (!isDate(a.date)) return "acceptance.date must be YYYY-MM-DD";
	if (typeof a.quote !== "string" || a.quote.trim().length < 3) return "acceptance.quote is required";
	const viaSession = typeof a.session === "string" && typeof a.at === "string";
	if (!viaSession && typeof a.instrument !== "string") return "acceptance needs session + at, or instrument";
	return null;
};

export const MIN_QUOTE = 20;

export function daysBetween(from: string, to: string): number {
	return Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
}

export const today = (): string => new Date().toISOString().slice(0, 10);

/** Ids a record declares as links (depends/blocks/device/…); the caller decides if they must resolve. */
export function refsOf(v: unknown): string[] {
	if (typeof v === "string") return v ? [v] : [];
	return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}
