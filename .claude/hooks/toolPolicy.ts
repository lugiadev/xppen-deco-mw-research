// toolPolicy.ts — which tools exist for whom. The PreToolUse matcher is `.*`, so every tool reaches
// the guard: Workers are denied the tools that start agents or leave the machine; the main loop gets
// an explicit allow list.

export const SHELL_TOOLS = new Set(["Bash", "PowerShell", "Monitor"]); // Monitor runs an arbitrary command

const T3 = "mcp__t3-code__";

// Denied to every agent: they start agents outside a phased Workflow (R0.2) or send data off the
// machine (R5). Web access is in this set on purpose: an artifact intake is a gated class, and a
// Worker that needs a document reports a requests[] line instead of fetching it.
export const DENIED_FOR_ALL = new Set([
	"CronCreate",
	"RemoteTrigger",
	"WebFetch",
	"WebSearch",
	`${T3}delegate_task`,
	`${T3}create_threads`,
	`${T3}t3_thread_launch`,
	`${T3}t3_thread_fork`,
	`${T3}t3_thread_send`,
	`${T3}t3_thread_send_attachments`,
	`${T3}schedule_task`,
	`${T3}update_scheduled_task`,
	`${T3}run_scheduled_task_now`,
	`${T3}t3_worktree_handoff`,
	`${T3}t3_project_delete`,
	`${T3}t3_project_clone`,
]);
export const DENIED_PREFIX_FOR_ALL = ["mcp__claude_ai_"]; // Docs, Gmail, Calendar: data leaves the machine

export const deniedForAll = (tool: string): boolean =>
	DENIED_FOR_ALL.has(tool) || DENIED_PREFIX_FOR_ALL.some((p) => tool.startsWith(p));

// The Coordinator (main loop) may call only these tools; file tools, shell tools, Workflow and
// Skill have their own rules in coordinatorGuard.ts. Anything else is denied by default.
export const MAIN_ALLOW = new Set([
	"Read",
	"Grep",
	"Glob",
	"ToolSearch",
	"ListAgents",
	"TaskStop",
	"TaskOutput",
	"TaskGet",
	"TaskList",
	"TaskCreate",
	"TaskUpdate",
	"TodoWrite",
	"AskUserQuestion",
	"EnterPlanMode",
	"ExitPlanMode",
	"KillShell",
	"BashOutput",
]);
export const MAIN_SKILLS = new Set(["workflow-authoring"]); // a skill can run in a subagent; this one only teaches authoring

// Commands that touch the device. Not a deny list for Workers (the brief names device contact); it
// exists so the main loop's deny message can say why it is refusing a specific command.
export const DEVICE_COMMANDS = new Set([
	"dfu-util",
	"dfu-programmer",
	"avrdude",
	"openocd",
	"st-flash",
	"stm32flash",
	"esptool",
	"esptool.py",
	"flashrom",
	"hidreport",
	"hidapitester",
	"usb-flasher",
]);
