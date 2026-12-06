// The record schemas, one per `kind`. Unknown fields are an error: a typo silently dropping a
// requirement is the whole failure mode this table exists to prevent.
import { CONFIG } from "./config";
import {
	acceptance,
	date,
	dateOrPending,
	hex64,
	id,
	list,
	oneOf,
	positiveInt,
	researchDate,
	researchDateOrPending,
	semver,
	str,
	textOrList,
	type Check,
} from "./records";

export interface Schema {
	required: string[];
	props: Record<string, Check>;
}

const common = { title: str, scope: list, reviewed: date, evidence: list };

const planProps: Record<string, Check> = {
	...common,
	constitution: semver,
	priority: oneOf(["P0", "P1", "P2"]),
	decisions: list,
	design: str,
	acceptance,
	blockedFrom: str,
	supersededBy: str,
	lifecycle: oneOf(CONFIG.planStates),
};

export const SCHEMAS: Record<string, Schema> = {
	decision: {
		required: ["id", "kind", "title", "scope", "lifecycle", "reviewed", "decided", "acceptance", "grants", "evidence"],
		props: {
			...common,
			id: id(CONFIG.ids.decision),
			kind: oneOf(["decision"]),
			lifecycle: oneOf(CONFIG.decisionStates),
			decided: dateOrPending,
			acceptance,
			grants: list,
			supersedes: list,
			supersededBy: str,
		},
	},
	plan: {
		required: ["id", "kind", "title", "lane", "scope", "lifecycle", "reviewed", "constitution", "acceptance"],
		props: { ...planProps, id: id(CONFIG.ids.plan), kind: oneOf(["plan"]), lane: oneOf(["heavy"]) },
	},
	task: {
		required: [
			"id",
			"kind",
			"title",
			"lane",
			"scope",
			"lifecycle",
			"reviewed",
			"constitution",
			"status",
			"gate",
			"required",
			"verification",
			"evidence",
			"acceptance",
		],
		props: {
			...planProps,
			id: id(CONFIG.ids.task),
			kind: oneOf(["task"]),
			lane: oneOf(["task"]),
			status: oneOf(CONFIG.statuses),
			gate: str,
			required: oneOf(CONFIG.ladder),
			verification: oneOf(CONFIG.ladder),
		},
	},
	research: {
		required: ["id", "kind", "lifecycle", "reviewed", "evidence"],
		props: {
			id: id(CONFIG.ids.research),
			kind: oneOf(["research"]),
			lifecycle: oneOf(CONFIG.researchStates),
			reviewed: researchDateOrPending,
			title: str,
			scope: textOrList,
			evidence: list,
			date: researchDate,
			updated: researchDate,
			status: str,
			sources: textOrList,
			task: str,
			reviews: str,
			author: str,
			baseline: str,
			companions: textOrList,
			decisions: textOrList,
			inputs: textOrList,
			method: str,
			part: (v) => (typeof v === "string" || Number.isInteger(v) ? null : "must be a string or integer"),
			phase: str,
			source: str,
			tags: textOrList,
			topic: str,
			verdict: str,
			verification: str,
		},
	},
	hypothesis: {
		required: ["id", "kind", "title", "scope", "lifecycle", "reviewed", "confidence", "predicts", "refutesWith", "evidence"],
		props: {
			...common,
			id: id(CONFIG.ids.hypothesis),
			kind: oneOf(["hypothesis"]),
			lifecycle: oneOf(CONFIG.hypothesisStates),
			confidence: oneOf(CONFIG.confidence),
			// What observation would settle it, in both directions. A hypothesis that cannot be
			// killed by a measurement is a belief and does not belong in this folder.
			predicts: str,
			refutesWith: str,
			questions: list,
			devices: list,
			supersededBy: str,
			supersedes: list,
		},
	},
	question: {
		required: ["id", "kind", "title", "scope", "lifecycle", "reviewed", "blocks", "answeredBy", "evidence"],
		props: {
			...common,
			id: id(CONFIG.ids.question),
			kind: oneOf(["question"]),
			lifecycle: oneOf(CONFIG.questionStates),
			blocks: list,
			answeredBy: (v) => (typeof v === "string" ? null : "must be a string ('' until answered)"),
			devices: list,
			owner: str,
		},
	},
	bench: {
		required: ["id", "kind", "title", "scope", "lifecycle", "reviewed", "measures", "procedure", "evidence"],
		props: {
			...common,
			id: id(CONFIG.ids.bench),
			kind: oneOf(["bench"]),
			lifecycle: oneOf(CONFIG.benchStates),
			measures: textOrList,
			procedure: str,
			instrument: str,
			disqualifies: textOrList,
			devices: list,
			runs: list,
		},
	},
	device: {
		required: ["id", "kind", "title", "scope", "lifecycle", "reviewed", "usb", "hwRevision", "evidence"],
		props: {
			...common,
			id: id(CONFIG.ids.device),
			kind: oneOf(["device"]),
			lifecycle: oneOf(CONFIG.deviceStates),
			// `usb` is { vid, pid, interfaces } with PID/interface allowed to read "unknown":
			// an honest gap is a record, a plausible guess is a fabrication.
			usb: usbBlock,
			hwRevision: str,
			mcu: str,
			digitizer: str,
			fwKnown: list,
			artifacts: list,
			constraint: textOrList,
		},
	},
	artifact: {
		required: [
			"id",
			"kind",
			"title",
			"scope",
			"lifecycle",
			"reviewed",
			"sha256",
			"size",
			"acquired",
			"source",
			"provenance",
			"device",
			"evidence",
		],
		props: {
			...common,
			id: id(CONFIG.ids.artifact),
			kind: oneOf(["artifact"]),
			lifecycle: oneOf(CONFIG.artifactStates),
			sha256: hex64,
			size: positiveInt,
			blob: str,
			absent: (v) => (v === true || v === false ? null : "must be true or false"),
			acquired: date,
			source: str,
			provenance: str,
			method: str,
			device: str,
			fwVersion: str,
			derivedFrom: list,
			notes: str,
		},
	},
};

function usbBlock(v: unknown): string | null {
	if (!v || typeof v !== "object" || Array.isArray(v)) return "must be { vid, pid, interfaces }";
	const u = v as Record<string, unknown>;
	const extra = Object.keys(u).filter((k) => !["vid", "pid", "interfaces", "bcdDevice", "manufacturer"].includes(k));
	if (extra.length) return `unknown keys: ${extra.join(", ")}`;
	if (typeof u.vid !== "string" || !/^(0x[0-9a-fA-F]{4}|unknown)$/.test(u.vid)) return "vid must be 0xhhhh or unknown";
	if (typeof u.pid !== "string" || !/^(0x[0-9a-fA-F]{4}|unknown)$/.test(u.pid)) return "pid must be 0xhhhh or unknown";
	if (u.bcdDevice !== undefined && (typeof u.bcdDevice !== "string" || !/^(0x[0-9a-fA-F]{4}|unknown)$/.test(u.bcdDevice)))
		return "bcdDevice must be 0xhhhh or unknown";
	if (u.manufacturer !== undefined && typeof u.manufacturer !== "string") return "manufacturer must be a string";
	const interfaces = u.interfaces;
	if (!Array.isArray(interfaces) || !interfaces.length) return "interfaces must be a non-empty list";
	for (const i of interfaces) {
		if (!i || typeof i !== "object" || Array.isArray(i)) return "each interface must be an object";
		const row = i as Record<string, unknown>;
		if (!["HID", "vendor", "unknown"].includes(String(row.class))) return "interface.class must be HID, vendor or unknown";
		if (typeof row.if !== "number") return "interface.if must be a number";
		if (typeof row.endpoint !== "string") return "interface.endpoint must be a string";
		if (row.intervalMs !== undefined && typeof row.intervalMs !== "string" && typeof row.intervalMs !== "number")
			return "interface.intervalMs must be a number or the string 'unknown'";
	}
	return null;
}

export function validate(kind: string, data: Record<string, unknown>): string[] {
	const schema = SCHEMAS[kind];
	if (!schema) return [`no schema for kind ${kind}`];
	const errors: string[] = [];
	for (const key of schema.required) if (!(key in data)) errors.push(`missing ${key}`);
	for (const [key, value] of Object.entries(data)) {
		const check = schema.props[key];
		if (!check) {
			errors.push(`unknown field ${key}`);
			continue;
		}
		const problem = check(value);
		if (problem) errors.push(`${key} ${problem}`);
	}
	const reviewedStatuses = ["active", "accepted", "reviewed"];
	const claimsReview =
		!["draft", "proposed"].includes(String(data.lifecycle)) ||
		(typeof data.status === "string" && reviewedStatuses.includes(data.status));
	if (kind === "research" && claimsReview && data.reviewed === "pending") {
		errors.push("reviewed must be a dated review for a non-draft/non-proposed lifecycle");
	}
	return errors;
}
