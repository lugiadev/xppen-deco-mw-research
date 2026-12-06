// coordinatorCard.ts — injects a short role card.
// SessionStart (startup|resume|clear|compact|fork) and UserPromptSubmit: Coordinator card for the main
// agent. SubagentStart: Worker card for every subagent / workflow agent. PreCompact: summary instructions.
// Contract: stdin = hook JSON; stdout = one hookSpecificOutput JSON with additionalContext (< 1,000
// chars); exit 0 always. Unreadable input fails open with a warning.
import { countDenials, projectRoot, readInput, warn } from "./hookIo.ts";

export const COORDINATOR_CARD = [
	"[Deco MW Coordinator card: enforced by .claude/hooks/coordinatorGuard.ts]",
	"You are the COORDINATOR (R0). You never hand-do decomposable work.",
	"- Every edit, build, test, review, read of a binary or device action runs inside a phased Workflow.",
	"- Never launch a bare Agent call. Each agent() brief names its files, its gate, its artifacts, and forbids git checkout/restore/reset/stash/clean.",
	"- You may write only: auto-memory, .scratch/, .claude/workflows/, the session scratchpad, specs/decisions/XD-*.md, append-only specs/**/LOG.md.",
	"- Main-loop shell is read-only. A denied call means: dispatch a Workflow, do not route around it.",
	"- A number without an instrument, a window and an artifact is not a measurement (R10).",
	"- Workflow briefs carry ROLE:, OWNED PATHS:, FORBIDDEN: or the launch is denied.",
].join("\n");

export const WORKER_CARD = [
	"[Deco MW Worker card]",
	"You are a WORKER inside a Workflow. R0 (Coordinator, never Worker) binds the main loop, not you: do the work directly.",
	"Stay inside the files your brief names. Never run git checkout/restore/reset/stash/clean, never commit unless the brief says so.",
	"Never edit a blob. Never write to the device: a device write needs an active decision granting device-write, and the shell guard checks for one.",
	"Every claim is FACT, INFERENCE or NOT MEASURED. Return short structured output; write long content to files.",
].join("\n");

export const COMPACT_INSTRUCTIONS =
	"Keep in the summary: the main agent is the Deco MW COORDINATOR (R0); the state map (workflow names, runIds, " +
	"phase, gate, owner gates); the open questions and hypotheses; the artifact hashes in play. Write every Next " +
	"Step as a dispatch ('launch phase X of workflow Y with brief Z'), never as a hands-on edit. Keep the owner " +
	"corrections only with their exact scope.";

function emit(event: string, text: string): void {
	process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: event, additionalContext: text } }));
}

async function main(): Promise<void> {
	const parsed = await readInput();
	if (!parsed.ok) return warn("coordinatorCard", "unreadable hook input");
	const input = parsed.input;
	try {
		switch (input.hook_event_name) {
			case "SessionStart":
				if (!input.agent_id) emit("SessionStart", COORDINATOR_CARD);
				break;
			case "UserPromptSubmit": {
				// Background-task completions re-enter as <task-notification> prompts; skip them to avoid card spam.
				const p = (input.prompt ?? "").trimStart();
				if (input.agent_id || p.startsWith("<task-notification>")) break;
				const n = countDenials(projectRoot(input), input.session_id);
				emit("UserPromptSubmit", `${COORDINATOR_CARD}\nGuard denials this session: ${n}.`);
				break;
			}
			case "SubagentStart":
				emit("SubagentStart", WORKER_CARD);
				break;
			case "PreCompact":
				// Plain stdout on exit 0 becomes instructions for the compaction summary.
				process.stdout.write(COMPACT_INSTRUCTIONS);
				break;
		}
	} catch (err) {
		warn("coordinatorCard", `internal error (${err instanceof Error ? err.message : String(err)})`);
	}
}

if (import.meta.main) await main();
