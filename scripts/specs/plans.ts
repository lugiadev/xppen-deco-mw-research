// Plans: lifecycle state machine, TASKS rows, dependencies, gates, evidence, REQ traceability.
// A row may not claim work the plan was never allowed to start: `done` on a `proposed` plan is the
// single most common way a spec system starts lying, so it is an error here.
import { acceptanceIssue } from "./acceptance";
import { CONFIG, type Findings, ladderRank } from "./config";
import type { Decision } from "./decisions";
import { atHead, read, type Repo } from "./discover";
import { checkLog, type ResumeState } from "./log";
import { type Data, daysBetween, frontMatter, today } from "./records";
import { parseReqLine, parseRequirements } from "./reqs";
import { validate } from "./schemas";

export interface Item {
	id: string;
	status: string;
	depends: string[];
	gate: string;
	required: string;
	verification: string;
	evidence: string[];
	reqs: string[];
}
export interface Plan {
	slug: string;
	id: string;
	file: string;
	lane: string;
	title: string;
	lifecycle: string;
	items: Item[];
	ready: string[];
	unmetGates: string[];
	resume: ResumeState | null;
}

const NONE = new Set(["", "—", "-", "none"]);
const LIVE = new Set(["accepted", "active", "done"]);

/** An active decision grants only when its acceptance was verified; a lifecycle field alone grants nothing. */
const activeVerified = (d: Decision | undefined): boolean =>
	!!d && d.lifecycle === "active" && (d.verified === "transcript" || d.verified === "instrument");

export function gateState(gate: string, decisions: Decision[]): { valid: boolean; met: boolean } {
	if (NONE.has(gate)) return { valid: true, met: true };
	const d = gate.match(/^decision:(XD-\d{2})$/);
	if (d) {
		const dec = decisions.find((x) => x.id === d[1]);
		return { valid: !!dec, met: activeVerified(dec) };
	}
	const o = gate.match(/^owner:([a-z-]+)$/);
	if (o && (CONFIG.gateClasses as readonly string[]).includes(o[1])) {
		const met = decisions.some((x) => activeVerified(x) && (x.grants.includes(o[1]!) || x.grants.includes(gate)));
		return { valid: true, met };
	}
	return { valid: false, met: false };
}

export function parseEvidence(cell: string): string[] {
	return cell
		.split(";")
		.map((s) => s.trim())
		.filter((s) => !NONE.has(s));
}

export function parseRows(text: string): Item[] {
	const lines = text.split("\n");
	const start = lines.findIndex((l) => /^\|\s*ID\s*\|/.test(l));
	if (start < 0) return [];
	const head = lines[start]
		.split("|")
		.slice(1, -1)
		.map((c) => c.trim().toLowerCase());
	const col = (cells: string[], name: string) => cells[head.indexOf(name)] ?? "";
	const items: Item[] = [];
	for (const line of lines.slice(start + 2)) {
		if (!line.startsWith("|")) break;
		const cells = line
			.split("|")
			.slice(1, -1)
			.map((c) => c.trim());
		items.push({
			id: col(cells, "id"),
			status: col(cells, "status"),
			depends: col(cells, "depends")
				.split(",")
				.map((s) => s.trim())
				.filter((s) => !NONE.has(s)),
			gate: col(cells, "gate"),
			required: col(cells, "required"),
			verification: col(cells, "verification"),
			evidence: parseEvidence(col(cells, "evidence")),
			reqs: [],
		});
	}
	return items;
}

export interface Detail {
	exit: boolean;
	verify: boolean;
	hasReq: boolean;
	reqs: string[];
	reqJunk: string[];
}

export function parseDetails(text: string): Map<string, Detail> {
	const out = new Map<string, Detail>();
	const body = text.split(/^## Task details\s*$/m)[1] ?? "";
	for (const section of body.split(/^### /m).slice(1)) {
		const [id, ...rest] = section.split("\n");
		const s = rest.join("\n");
		const raw = s.match(/^- Req:(.*)$/m)?.[1] ?? "";
		const { ids, junk } = parseReqLine(raw);
		out.set(id.trim(), {
			exit: /^- Exit:\s*\S/m.test(s),
			verify: /^- Verify:\s*\S/m.test(s),
			hasReq: /^- Req:/m.test(s),
			reqs: ids,
			reqJunk: junk,
		});
	}
	return out;
}

function checkItem(it: Item, plan: Plan, all: Map<string, Item>, decisions: Decision[], f: Findings): void {
	const where = `${plan.file} ${it.id}`;
	if (!(CONFIG.statuses as readonly string[]).includes(it.status)) f.error(plan.file, `${it.id}: unknown status ${it.status}`);
	for (const v of [it.required, it.verification]) if (ladderRank(v) < 0) f.error(plan.file, `${it.id}: unknown ladder value ${v}`);
	for (const dep of it.depends) if (!all.has(dep)) f.error(plan.file, `${it.id}: unknown dependency ${dep}`);
	const gate = gateState(it.gate, decisions);
	if (!gate.valid) f.error(plan.file, `${it.id}: invalid gate ${it.gate} (closed list in specs/INDEX.md)`);
	for (const e of it.evidence) {
		const cls = e.match(/^([a-z]+):\s*\S/)?.[1];
		if (!cls || !(CONFIG.evidenceClasses as readonly string[]).includes(cls)) f.error(plan.file, `${it.id}: unclassed evidence "${e}"`);
	}
	if (it.status !== "pending" && !LIVE.has(plan.lifecycle)) {
		f.error(where, `${it.status} on a ${plan.lifecycle} plan (rows stay pending until accepted)`);
	}
	if (it.status === "in_progress" || it.status === "done") {
		for (const dep of it.depends) if (all.get(dep)?.status !== "done") f.error(where, `${it.status} before dependency ${dep} is done`);
		if (!gate.met) f.error(where, `${it.status} with unmet gate ${it.gate}`);
	}
	if (it.status === "done") {
		if (ladderRank(it.verification) < ladderRank(it.required)) f.error(where, "done needs Verification >= Required");
		if (!it.evidence.length) f.error(where, "done needs Evidence");
		if (ladderRank(it.required) >= ladderRank("device-run") && !it.evidence.some((e) => /^(device|owner):/.test(e))) {
			f.error(where, "a device-run or owner-seen requirement needs device: or owner: evidence");
		}
		if (it.evidence.some((e) => e.startsWith("provisional:"))) {
			f.error(where, "done on provisional: evidence (work awaits an independent re-read; record it as verification: measured later)");
		}
	}
}

export function loadPlans(repo: Repo, decisions: Decision[], f: Findings, projectsDir?: string): Plan[] {
	const prefix = `${CONFIG.plansDir}/`;
	const bySlug = new Map<string, string[]>();
	for (const p of repo.all) {
		if (!p.startsWith(prefix)) continue;
		const rest = p.slice(prefix.length);
		if (rest === "INDEX.md") continue;
		const slug = rest.split("/")[0];
		if (!rest.includes("/")) {
			f.error(p, `stray file directly under ${CONFIG.plansDir}/ (a plan is a folder; put the register in INDEX.md)`);
			continue;
		}
		bySlug.set(slug, [...(bySlug.get(slug) ?? []), p]);
	}
	const out: Plan[] = [];
	for (const [slug, files] of [...bySlug].sort()) {
		const heavy = files.find((x) => x.endsWith("/PLAN.md"));
		const taskFile = files.find((x) => x.endsWith("/TASK.md"));
		const tasksFile = files.find((x) => x.endsWith("/TASKS.md"));
		const logFile = files.find((x) => x.endsWith("/LOG.md"));
		if (heavy && taskFile) f.error(taskFile, "a plan folder holds PLAN.md or TASK.md, never both");
		if (!heavy && !taskFile) {
			f.error(`${prefix}${slug}`, "no PLAN.md and no TASK.md");
			continue;
		}
		const file = heavy ?? taskFile!;
		const parsed = frontMatter(read(repo, file) ?? "");
		if (!parsed.data) {
			f.error(file, parsed.error ?? "missing front matter");
			continue;
		}
		const d = parsed.data;
		const kind = heavy ? "plan" : "task";
		if (heavy && d.kind !== "plan") f.error(file, `PLAN.md must be kind: plan (found ${String(d.kind)})`);
		if (!heavy && d.kind !== "task") f.error(file, `TASK.md must be kind: task (found ${String(d.kind)})`);
		for (const e of validate(kind, d)) f.error(file, e);
		const id = String(d.id ?? "");
		if (!id.endsWith(`-${slug}`)) f.error(file, `id ${id} does not end in -${slug}`);
		if (heavy) {
			if (!tasksFile) f.error(file, "heavy plan has no TASKS.md");
			if (!logFile) f.error(file, "heavy plan has no LOG.md");
		}
		const lifecycle = String(d.lifecycle ?? "");
		const old = frontMatter(atHead(repo, file) ?? "").data?.lifecycle;
		if (typeof old === "string" && old !== lifecycle && !(CONFIG.planTransitions[old] ?? []).includes(lifecycle)) {
			f.error(file, `illegal lifecycle transition ${old} -> ${lifecycle}`);
		}
		if (LIVE.has(lifecycle)) {
			const acc = d.acceptance;
			if (!acc || acc === "pending" || typeof acc !== "object" || Array.isArray(acc)) {
				f.error(file, `${lifecycle} plan needs an acceptance block`);
			} else {
				const why = acceptanceIssue(repo.root, acc, projectsDir);
				if (why) f.error(file, `${lifecycle} plan: ${why}`);
			}
		}
		if (lifecycle === "active" && typeof d.reviewed === "string" && daysBetween(String(d.reviewed), today()) > CONFIG.staleDays) {
			f.warn(file, `reviewed ${String(d.reviewed)}, more than ${CONFIG.staleDays} days ago`);
		}
		for (const dec of Array.isArray(d.decisions) ? d.decisions : []) {
			if (!decisions.some((x) => x.id === String(dec))) f.error(file, `cites unknown decision ${String(dec)}`);
		}

		const plan: Plan = {
			slug,
			id,
			file,
			lane: heavy ? "heavy" : "task",
			title: String(d.title ?? ""),
			lifecycle,
			items: [],
			ready: [],
			unmetGates: [],
			resume: null,
		};

		let items: Item[] = [];
		const all = new Map<string, Item>();
		if (heavy) {
			const rowsText = tasksFile ? (read(repo, tasksFile) ?? "") : "";
			items = parseRows(rowsText);
			const details = parseDetails(rowsText);
			if (!items.length) f.error(tasksFile ?? file, "TASKS.md has no rows");
			for (const it of items) {
				if (all.has(it.id)) f.error(tasksFile ?? file, `duplicate task id ${it.id}`);
				else all.set(it.id, it);
			}
			for (const id2 of details.keys()) if (!all.has(id2)) f.error(tasksFile ?? file, `details for unknown row ${id2}`);
			for (const it of items) {
				const det = details.get(it.id);
				if (!det) {
					f.error(tasksFile ?? file, `${it.id}: no '### ${it.id}' block under Task details`);
					continue;
				}
				if (!det.exit) f.error(tasksFile ?? file, `${it.id}: details lack '- Exit:'`);
				if (!det.verify) f.error(tasksFile ?? file, `${it.id}: details lack '- Verify:'`);
				if (!det.hasReq) f.error(tasksFile ?? file, `${it.id}: details lack '- Req:'`);
				for (const j of det.reqJunk) f.error(tasksFile ?? file, `${it.id}: invalid Req token "${j}"`);
				it.reqs = det.reqs;
			}
		} else {
			items = [
				{
					id: "T",
					status: String(d.status ?? "pending"),
					depends: [],
					gate: String(d.gate ?? "—"),
					required: String(d.required ?? "static"),
					verification: String(d.verification ?? "unverified"),
					evidence: Array.isArray(d.evidence) ? d.evidence.map(String) : [],
					reqs: [],
				},
			];
			all.set("T", items[0]!);
			const body = parsed.body;
			if (!/^- Exit:\s*\S/m.test(body)) f.error(file, "TASK.md lacks '- Exit:'");
			if (!/^- Verify:\s*\S/m.test(body)) f.error(file, "TASK.md lacks '- Verify:'");
		}

		plan.items = items;
		for (const it of items) checkItem(it, plan, all, decisions, f);

		// Two-way REQ traceability, including the `[device]` requirement's evidence rung.
		if (heavy) {
			const declared = parseRequirements(parsed.body);
			const byId = new Map<string, boolean>();
			for (const r of declared) {
				if (byId.has(r.id)) f.error(file, `duplicate requirement ${r.id}`);
				byId.set(r.id, r.device);
			}
			const claimed = new Map<string, string[]>();
			for (const it of items) {
				for (const req of it.reqs) {
					if (!byId.has(req)) f.error(tasksFile ?? file, `${it.id}: claims undeclared requirement ${req}`);
					claimed.set(req, [...(claimed.get(req) ?? []), it.id]);
				}
			}
			for (const [req, device] of byId) {
				const rows = claimed.get(req) ?? [];
				if (!rows.length) f.error(file, `${req} is not claimed by any TASKS row`);
				else if (device && !rows.some((id2) => ladderRank(all.get(id2)?.required ?? "") >= ladderRank("device-run"))) {
					f.error(tasksFile ?? file, `${req} is [device]; a claiming row needs Required device-run or owner-seen`);
				}
			}
		}

		plan.ready = items.filter((i) => i.status === "pending" && i.depends.every((d2) => all.get(d2)?.status === "done")).map((i) => i.id);
		plan.unmetGates = items
			.filter((i) => i.status !== "done" && i.status !== "cancelled" && !gateState(i.gate, decisions).met)
			.map((i) => `${i.id} needs ${i.gate}`);
		plan.resume = logFile ? checkLog(repo, logFile, f) : null;
		out.push(plan);
	}

	const active = out.filter((p) => p.lifecycle === "active");
	if (active.length > CONFIG.wipLimit) {
		f.error(`${CONFIG.plansDir}`, `${active.length} plans are active (limit ${CONFIG.wipLimit}): ${active.map((p) => p.slug).join(", ")}`);
	}
	return out.sort((a, b) => a.id.localeCompare(b.id));
}

export function planData(repo: Repo, file: string): Data | null {
	return frontMatter(read(repo, file) ?? "").data;
}
