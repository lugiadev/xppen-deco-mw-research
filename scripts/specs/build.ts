#!/usr/bin/env bun
// Deco MW specs checker and generator.
//   bun run check    validate; generated views must be current (default)
//   bun run specs    validate and rewrite the generated views
//   bun run json     findings as JSON (combine with either mode)
// Exit code 1 when any error is found. Reads the repository and, for acceptance quotes, the local
// Claude Code transcripts. Writes only the four generated views.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { loadArtifacts } from "./artifacts";
import { CONFIG, type Finding, Findings } from "./config";
import { loadDecisions } from "./decisions";
import { discover, read } from "./discover";
import {
	checkInstructions,
	checkLinks,
	checkRoutes,
	checkTemplates,
} from "./instructions";
import { loadPlans } from "./plans";
import { renderArtifacts, renderDecisions, renderNow, renderPlans } from "./render";
import { checkDossiers, checkReferences, loadBenches, loadDevices, loadHypotheses, loadQuestions } from "./research";

export interface RunOptions {
	write?: boolean;
	projectsDir?: string; // transcript root override (tests)
}
export interface RunResult {
	findings: Finding[];
	errors: number;
	written: string[];
}

export function run(root: string, opts: RunOptions = {}): RunResult {
	const f = new Findings();
	const repo = discover(root);
	const decisions = loadDecisions(repo, f, opts.projectsDir);
	const plans = loadPlans(repo, decisions, f, opts.projectsDir);
	const hypotheses = loadHypotheses(repo, f);
	const benches = loadBenches(repo, f);
	const known = [
		...decisions.map((d) => d.id),
		...plans.flatMap((p) => [p.id, ...p.items.map((i) => i.id)]),
		...hypotheses.map((h) => h.id),
		...benches.map((b) => b.id),
	];
	const questions = loadQuestions(repo, f, known);
	const devices = loadDevices(repo, f);
	const artifacts = loadArtifacts(repo, f, devices.map((d) => d.id));
	const rendered = new Map<string, string>([
		[CONFIG.generated.now, renderNow(plans, decisions, { questions, hypotheses, devices, artifacts })],
		[CONFIG.generated.plans, renderPlans(plans)],
		[CONFIG.generated.decisions, renderDecisions(decisions)],
		[CONFIG.generated.artifacts, renderArtifacts(artifacts)],
	]);
	checkInstructions(repo, f, rendered);
	checkRoutes(repo, f);
	checkLinks(repo, f);
	checkTemplates(repo, f);
	checkReferences(repo, f);
	checkDossiers(repo, f);
	const written: string[] = [];
	for (const [rel, text] of rendered) {
		if ((read(repo, rel) ?? "") === text) continue;
		if (opts.write) {
			mkdirSync(dirname(join(root, rel)), { recursive: true });
			writeFileSync(join(root, rel), text);
			written.push(rel);
		} else f.error(rel, "generated view is stale or missing; run `bun run specs`");
	}
	return { findings: f.list, errors: f.errors, written };
}

if (import.meta.main) {
	const args = new Set(process.argv.slice(2));
	const unknown = [...args].filter((a) => !["--check", "--write", "--json"].includes(a));
	if (unknown.length) {
		console.error(`unknown argument(s): ${unknown.join(" ")}`);
		process.exit(2);
	}
	const started = performance.now();
	const root = resolve(import.meta.dir, "../..");
	const result = run(root, { write: args.has("--write") });
	const ms = Math.round(performance.now() - started);
	if (args.has("--json")) {
		console.log(JSON.stringify({ ...result, ms }, null, 2));
	} else {
		for (const x of result.findings) console.log(`${x.level === "error" ? "ERROR" : "warn "} ${x.file}: ${x.message}`);
		for (const w of result.written) console.log(`wrote ${w}`);
		const warns = result.findings.length - result.errors;
		console.log(`specs ${result.errors ? "FAILED" : "OK"}: ${result.errors} error(s), ${warns} warning(s), ${ms} ms`);
	}
	process.exit(result.errors ? 1 : 0);
}
