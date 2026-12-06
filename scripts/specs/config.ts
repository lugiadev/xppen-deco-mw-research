// Every project-specific name, budget and vocabulary the specs checker uses, in one place.
export const CONFIG = {
	ids: {
		decision: /^XD-\d{2}$/,
		plan: /^XPD-PLN-[a-z0-9-]+$/,
		task: /^XPD-TSK-[a-z0-9-]+$/,
		research: /^XPD-RES-\d{4}-\d{2}-\d{2}-[a-z0-9-]+$/,
		hypothesis: /^XH-\d{2}$/,
		question: /^XQ-\d{2}$/,
		bench: /^XB-\d{2}$/,
		device: /^XHW-\d{2}$/,
		artifact: /^XA-[0-9a-f]{12}$/,
	},
	// Never walked at all (the CLAUDE.md ban still scans everything else).
	skipDirs: [".git", "node_modules", ".claude/worktrees"],
	// Walked only for the CLAUDE.md ban; excluded from every other rule.
	excluded: [".scratch", "artifacts/blobs", "artifacts/captures", "specs/archive", "scripts/specs/fixtures"],
	excludedSegment: ".materials",
	instructionAllow: ["AGENTS.md"],
	bannedNames: ["CLAUDE.md", "CLAUDE.local.md"],
	budgets: { rootLines: 150, rootChars: 8000, coldStartChars: 18000 },
	coldStart: ["AGENTS.md", "specs/INDEX.md", "specs/NOW.md", "specs/CONSTITUTION.md"],
	// Files AGENTS.md and the INDEX route to. Missing is an error once the harness is installed.
	expected: [
		"specs/CONSTITUTION.md",
		"specs/WORKFLOW.md",
		"specs/IDEAS.md",
		"specs/references/provenance.md",
		"specs/references/externalLessons.md",
		"specs/benches/README.md",
		"artifacts/README.md",
		".claude/workflows/templates/README.md",
		".claude/workflows/templates/research.js",
		".claude/workflows/templates/deviceBench.js",
	],
	harnessMarker: ".claude/settings.json",
	routeRoots: ["specs/", ".claude/", "scripts/", "artifacts/"],
	provenance: "specs/references/provenance.md",
	blobsIgnore: "artifacts/blobs/",
	templates: [
		"BRIEF",
		"PLAN",
		"TASKS",
		"LOG",
		"TASK",
		"DECISION",
		"RESULT",
		"HYPOTHESIS",
		"QUESTION",
		"BENCH",
		"DEVICE",
		"ARTIFACT",
	],
	briefMarkers: [/^\s*ROLE:/m, /^\s*OWNED PATHS\b[^\n:]*:/m, /^\s*FORBIDDEN:/m],
	// A workflow script writes its brief inside a template literal, so the marker follows a backtick.
	launchMarkers: [/(^|[`'"])\s*ROLE:/m, /(^|[`'"])\s*OWNED PATHS\b[^\n:]*:/m, /(^|[`'"])\s*FORBIDDEN:/m],
	gateClasses: ["device-write", "artifact-intake", "hardware-mod", "release"],
	statuses: ["pending", "in_progress", "blocked", "done", "cancelled"],
	ladder: ["unverified", "static", "offline", "device-run", "owner-seen"],
	evidenceClasses: ["auto", "static", "offline", "device", "owner", "provisional"],
	planStates: ["proposed", "accepted", "active", "done", "archived", "blocked", "rejected", "superseded"],
	planTransitions: {
		proposed: ["accepted", "rejected", "blocked", "superseded"],
		accepted: ["active", "blocked", "superseded"],
		active: ["done", "blocked", "superseded"],
		done: ["archived", "superseded"],
		blocked: ["proposed", "accepted", "active", "superseded"],
		archived: [],
		rejected: [],
		superseded: [],
	} as Record<string, string[]>,
	decisionStates: ["proposed", "active", "superseded"],
	decisionTransitions: { proposed: ["active"], active: ["superseded"], superseded: [] } as Record<string, string[]>,
	researchStates: ["draft", "proposed", "active", "superseded", "archived"],
	hypothesisStates: ["open", "testing", "supported", "refuted", "parked", "superseded"],
	questionStates: ["open", "answered", "parked", "dropped"],
	benchStates: ["draft", "ready", "run", "retired"],
	deviceStates: ["draft", "fingerprinted", "characterized", "patchable", "retired"],
	artifactStates: ["unverified", "verified", "disputed", "superseded", "archived"],
	confidence: ["low", "medium", "high"],
	wipLimit: 2,
	staleDays: 30,
	resumeLabels: ["Verified facts", "Next step", "Running workflows", "Local modifications", "Owner gates open"],
	nextStepDispatch: /\b(workflow|phase|understand|design|implement|verify|fix|report|dispatch)\b|owner:/i,
	generated: {
		now: "specs/NOW.md",
		plans: "specs/plans/INDEX.md",
		decisions: "specs/decisions/INDEX.md",
		artifacts: "artifacts/INDEX.md",
	},
	plansDir: "specs/plans",
	decisionsDir: "specs/decisions",
	resultsDir: "specs/results",
	hypothesesDir: "specs/hypotheses",
	questionsDir: "specs/questions",
	benchesDir: "specs/benches",
	devicesDir: "specs/devices",
	manifestsDir: "artifacts/manifests",
	instrumentsDir: "specs/decisions/instruments",
	archivePlans: "specs/archive/plans",
} as const;

export interface Finding {
	level: "error" | "warn";
	file: string;
	message: string;
}

export class Findings {
	readonly list: Finding[] = [];
	error(file: string, message: string): void {
		this.list.push({ level: "error", file, message });
	}
	warn(file: string, message: string): void {
		this.list.push({ level: "warn", file, message });
	}
	get errors(): number {
		return this.list.filter((f) => f.level === "error").length;
	}
}

export const ladderRank = (v: string): number => (CONFIG.ladder as readonly string[]).indexOf(v);
