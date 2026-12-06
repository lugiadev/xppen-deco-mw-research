// origin: new — XD-06 dump driver.
//
// One transition on MI_00, one read-only dump through the IC-902 bootloader, one exit.
// Refuses unless XD-06 is active, verifies its own confirm token, and never issues erase,
// program, write, finalize, update, flash, patch or ihex under any code path.

import { dlopen, ptr } from "bun:ffi";
import { existsSync, mkdirSync } from "node:fs";
import { describeDevices, TARGET_PID, TARGET_VID } from "../../scripts/acq/hid";

const DECISION = "specs/decisions/XD-06-firmware-dump-device-read.md";
const TOKEN = "DUMP-READ-ONLY";
const TOOL = ".scratch/toolIntake/extracted/xppen-tools.exe";
const BOOT_PID = 0xfff1;
const RUNTIME_PID = 0x0936;
const DFU_INDEX = 0xc8;
const BOOT_WAIT_MS = 30_000;

// --- gate -------------------------------------------------------------------

const args = new Map<string, string>();
for (const a of process.argv.slice(2)) {
  const m = /^--([^=]+)=(.*)$/.exec(a);
  if (m) args.set(m[1], m[2]);
}

const dec = await Bun.file(DECISION).text();
const front = /^---\r?\n([\s\S]*?)\r?\n---/.exec(dec)?.[1] ?? "";
const lifecycle = /^lifecycle:\s*(.+)$/m.exec(front)?.[1].trim() ?? "";
const grants = /^grants:\s*\[(.*)\]$/m.exec(front)?.[1] ?? "";
if (lifecycle !== "active" || !grants.includes("device-write")) {
  console.error(`refused: ${DECISION} is not active with device-write (lifecycle=${lifecycle || "?"})`);
  process.exit(2);
}
if (args.get("confirm") !== TOKEN) {
  console.error(`refused: pass --confirm=${TOKEN} to acknowledge the read-only dump scope`);
  process.exit(2);
}

// --- helpers ----------------------------------------------------------------

const hid = dlopen("hid.dll", {
  HidD_GetIndexedString: { args: ["u64", "u32", "ptr", "u32"], returns: "bool" },
});
const k32 = dlopen("kernel32.dll", {
  CreateFileW: { args: ["ptr", "u32", "u32", "ptr", "u32", "u32", "u64"], returns: "u64" },
  CloseHandle: { args: ["u64"], returns: "bool" },
  GetLastError: { args: [], returns: "u32" },
});

const log: string[] = [];
function say(line: string) {
  console.log(line);
  log.push(line);
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

async function waitForPid(pid: number, budgetMs: number) {
  const started = Date.now();
  while (Date.now() - started < budgetMs) {
    const found = describeDevices(TARGET_VID, pid);
    if (found.length > 0) return found;
    await sleep(250);
  }
  return [];
}

async function run(argv: string[]) {
  const proc = Bun.spawn([TOOL, ...argv], { stdout: "pipe", stderr: "pipe" });
  const [out, err] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
  const code = await proc.exited;
  return { argv, code, out, err };
}

// --- capture ----------------------------------------------------------------

const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const dumpDir = `artifacts/dumps/deco-mw-${stamp}`;
if (!existsSync(dumpDir)) mkdirSync(dumpDir, { recursive: true });

const capture: Record<string, unknown> = {
  schemaVersion: 1,
  kind: "firmware-dump",
  device: "XHW-01",
  decision: DECISION,
  startedAt: new Date().toISOString(),
  tool: TOOL,
  steps: [] as unknown[],
};
const steps = capture.steps as unknown[];

// --- 0. runtime must be present --------------------------------------------

const runtime = describeDevices(TARGET_VID, RUNTIME_PID);
say(`runtime interfaces present: ${runtime.length}`);
if (runtime.length === 0) {
  steps.push({ step: "preflight", ok: false, reason: "runtime 28BD:0936 not present" });
  await Bun.write(`artifacts/captures/deco-mw-dump-${stamp}.json`, JSON.stringify(capture, null, 2));
  console.error("refused: runtime device not present; nothing was sent");
  process.exit(3);
}

// --- 1. one transition on MI_00 --------------------------------------------

const mi00 = runtime.find((d) => d.caps.usagePage === 1 && d.caps.usage === 2) ?? runtime.find((d) => d.caps.usagePage === 1);
if (!mi00) {
  steps.push({ step: "transition", ok: false, reason: "no UP=0x0001 interface" });
  await Bun.write(`artifacts/captures/deco-mw-dump-${stamp}.json`, JSON.stringify(capture, null, 2));
  console.error("refused: MI_00 (UP=0x0001) not found");
  process.exit(3);
}

const handle = k32.symbols.CreateFileW(ptr(Buffer.from(`${mi00.path}\0`, "utf16le")), 0, 3, 0n, 3, 0, 0n);
if (handle === 0xffffffffffffffffn) {
  steps.push({ step: "transition", ok: false, reason: `open failed err=${k32.symbols.GetLastError()}` });
  await Bun.write(`artifacts/captures/deco-mw-dump-${stamp}.json`, JSON.stringify(capture, null, 2));
  console.error("refused: could not open MI_00");
  process.exit(3);
}

const buf = Buffer.alloc(128);
const sent = hid.symbols.HidD_GetIndexedString(handle, DFU_INDEX, ptr(buf), buf.length);
const sendErr = sent ? 0 : k32.symbols.GetLastError();
k32.symbols.CloseHandle(handle);

say(`transition: HidD_GetIndexedString(MI_00, 0x${DFU_INDEX.toString(16)}) ok=${sent} err=${sendErr}`);
steps.push({
  step: "transition",
  interface: { usagePage: mi00.caps.usagePage, usage: mi00.caps.usage, path: mi00.path },
  before: runtime.map((d) => ({ usagePage: d.caps.usagePage, usage: d.caps.usage, iface: d.iface })),
  ok: sent,
  lastError: sendErr,
  sentAt: new Date().toISOString(),
});

// --- 2. bootloader must appear --------------------------------------------

const boot = await waitForPid(BOOT_PID, BOOT_WAIT_MS);
say(`bootloader 28BD:FFF1 interfaces: ${boot.length}`);
steps.push({
  step: "bootloader-detect",
  pid: "0x28bd:0xfff1",
  interfaces: boot.map((d) => ({
    usagePage: d.caps.usagePage,
    usage: d.caps.usage,
    inputReportByteLength: d.caps.inputReportByteLength,
    outputReportByteLength: d.caps.outputReportByteLength,
    featureReportByteLength: d.caps.featureReportByteLength,
    iface: d.iface,
  })),
  appearedAt: new Date().toISOString(),
});

if (boot.length === 0) {
  // Unexpected state. Do not improvise: record and stop, leaving the device alone.
  say("STOP: bootloader did not enumerate; no further command issued");
  steps.push({ step: "stop", reason: "bootloader did not enumerate within the wait window" });
  capture.finishedAt = new Date().toISOString();
  await Bun.write(`artifacts/captures/deco-mw-dump-${stamp}.json`, JSON.stringify(capture, null, 2));
  process.exit(4);
}

const info = await run(["info", "--pid", "FFF1"]);
say("--- info --pid FFF1 ---");
say(info.out.trim());
steps.push({ step: "bootloader-info", ...info });

// --- 3. read-only dump -----------------------------------------------------

const dump = await run(["dump", dumpDir, "--pid", "FFF1"]);
say(`--- dump (exit ${dump.code}) ---`);
say(dump.out.trim());
if (dump.err.trim()) say(`stderr: ${dump.err.trim()}`);
steps.push({ step: "dump", ...dump, outputDir: dumpDir });
capture.dumpExitCode = dump.code;

// --- 4. exit-dfu -----------------------------------------------------------

const exit = await run(["exit-dfu", "--pid", "FFF1"]);
say(`--- exit-dfu (exit ${exit.code}) ---`);
say(exit.out.trim());
steps.push({ step: "exit-dfu", ...exit });

// --- 5. confirm runtime ----------------------------------------------------

const back = await waitForPid(RUNTIME_PID, BOOT_WAIT_MS);
say(`runtime back: ${back.length} interfaces`);
steps.push({
  step: "runtime-restored",
  interfaces: back.length,
  confirmedAt: new Date().toISOString(),
});

capture.finishedAt = new Date().toISOString();
capture.log = log;
await Bun.write(`artifacts/captures/deco-mw-dump-${stamp}.json`, JSON.stringify(capture, null, 2));

console.log(`\ncapture: artifacts/captures/deco-mw-dump-${stamp}.json`);
console.log(`dump dir: ${dumpDir}`);
process.exit(back.length > 0 ? 0 : 5);
