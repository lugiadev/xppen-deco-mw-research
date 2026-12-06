// origin: new — XD-07 second read cycle.
//
// One transition, a block-CRC map of the whole 256 KiB space, a read above the profile's
// "main" region to look for the application, a second dump of the main region for
// byte-for-byte verification, then exit.
//
// Read-only. No erase, program, write, finalize, update, flash, patch, ihex, or --unsafe-memory
// appears anywhere in this file.

import { dlopen, ptr } from "bun:ffi";
import { copyFileSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import { describeDevices, TARGET_PID, TARGET_VID } from "../../scripts/acq/hid";

const DECISION = "specs/decisions/XD-07-firmware-map-and-second-read.md";
const TOKEN = "MAP-READ-ONLY";
const TOOL = ".scratch/toolIntake/extracted/xppen-tools.exe";
const BOOT_PID = 0xfff1;
const RUNTIME_PID = 0x0936;
const DFU_INDEX = 0xc8;
const BOOT_WAIT_MS = 45_000;

const MAP_BASE = "0x08000000";
const MAP_SIZE = "0x40000"; // 256 KiB — the largest AT32F415 variant
const MAP_BLOCK = "0x1000";
const APP_BASE = "0x08020000";
const APP_SIZE = "0x20000";
const MAIN_BASE = "0x08000000";
const MAIN_SIZE = "0x20000";

// --- gate -------------------------------------------------------------------

const args = new Map<string, string>();
for (const a of process.argv.slice(2)) {
  const m = /^--([^=]+)=(.*)$/.exec(a);
  if (m) args.set(m[1], m[2]);
}

const front = /^---\r?\n([\s\S]*?)\r?\n---/.exec(await Bun.file(DECISION).text())?.[1] ?? "";
const lifecycle = /^lifecycle:\s*(.+)$/m.exec(front)?.[1].trim() ?? "";
const grants = /^grants:\s*\[(.*)\]$/m.exec(front)?.[1] ?? "";
if (lifecycle !== "active" || !grants.includes("device-write")) {
  console.error(`refused: ${DECISION} is not active with device-write (lifecycle=${lifecycle || "?"})`);
  process.exit(2);
}
if (args.get("confirm") !== TOKEN) {
  console.error(`refused: pass --confirm=${TOKEN} to acknowledge the read-only scope`);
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
const say = (line: string) => {
  console.log(line);
  log.push(line);
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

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

// --- setup ------------------------------------------------------------------

const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const workDir = `.scratch/fwacq/xd07-${stamp}`;
mkdirSync(workDir, { recursive: true });

const capture: Record<string, unknown> = {
  schemaVersion: 1,
  kind: "firmware-map-and-second-read",
  device: "XHW-01",
  decision: DECISION,
  startedAt: new Date().toISOString(),
  tool: TOOL,
  steps: [] as unknown[],
};
const steps = capture.steps as unknown[];
const capturePath = `artifacts/captures/deco-mw-map-${stamp}.json`;
const flush = async () => {
  capture.finishedAt = new Date().toISOString();
  capture.log = log;
  await Bun.write(capturePath, JSON.stringify(capture, null, 2));
};

const runtime = describeDevices(TARGET_VID, RUNTIME_PID);
say(`runtime interfaces present: ${runtime.length}`);
if (runtime.length === 0) {
  steps.push({ step: "preflight", ok: false, reason: "runtime 28BD:0936 not present" });
  await flush();
  console.error("refused: runtime device not present");
  process.exit(3);
}

const mi00 = runtime.find((d) => d.caps.usagePage === 1 && d.caps.usage === 2);
if (!mi00) {
  steps.push({ step: "transition", ok: false, reason: "no UP=0x0001/U=0x0002 interface" });
  await flush();
  console.error("refused: MI_00 not found");
  process.exit(3);
}

// --- 1. transition ----------------------------------------------------------

const handle = k32.symbols.CreateFileW(ptr(Buffer.from(`${mi00.path}\0`, "utf16le")), 0, 3, 0n, 3, 0, 0n);
if (handle === 0xffffffffffffffffn) {
  steps.push({ step: "transition", ok: false, reason: `open failed err=${k32.symbols.GetLastError()}` });
  await flush();
  process.exit(3);
}
const buf = Buffer.alloc(128);
const sent = hid.symbols.HidD_GetIndexedString(handle, DFU_INDEX, ptr(buf), buf.length);
const sendErr = sent ? 0 : k32.symbols.GetLastError();
k32.symbols.CloseHandle(handle);
say(`transition: ok=${sent} err=${sendErr}`);
steps.push({ step: "transition", ok: sent, lastError: sendErr, at: new Date().toISOString() });

// --- 2. bootloader ----------------------------------------------------------

const boot = await waitForPid(BOOT_PID, BOOT_WAIT_MS);
say(`bootloader 28BD:FFF1 interfaces: ${boot.length}`);
steps.push({ step: "bootloader-detect", interfaces: boot.length, at: new Date().toISOString() });
if (boot.length === 0) {
  say("STOP: bootloader did not enumerate; no further command issued");
  steps.push({ step: "stop", reason: "bootloader did not enumerate" });
  await flush();
  process.exit(4);
}

const info = await run(["info", "--pid", "FFF1"]);
say("--- info --pid FFF1 ---");
say(info.out.trim());
steps.push({ step: "info", ...info });

// --- 3. block map over the full 256 KiB ------------------------------------

const map = await run(["map", MAP_BASE, MAP_SIZE, MAP_BLOCK, "--pid", "FFF1"]);
say(`--- map ${MAP_BASE} ${MAP_SIZE} ${MAP_BLOCK} (exit ${map.code}) ---`);
say(map.out.trim());
if (map.err.trim()) say(`map stderr: ${map.err.trim().slice(0, 400)}`);
steps.push({ step: "map", ...map });

// Non-empty block count, purely informational — the raw output is the evidence.
let nonEmpty = 0;
for (const line of map.out.split(/\r?\n/)) {
  if (/\bFF\b|empty/i.test(line) && !/not|non/i.test(line)) continue;
  if (/0x08[0-9a-fA-F]{6}/.test(line)) nonEmpty++;
}
say(`map lines referencing an address: ${nonEmpty}`);

// --- 4. read above the profile's main region -------------------------------

const appOut = `${workDir}/above-main.bin`;
const appRead = await run(["read", APP_BASE, APP_SIZE, "--pid", "FFF1", "-o", appOut]);
say(`--- read ${APP_BASE} ${APP_SIZE} (exit ${appRead.code}) ---`);
say(appRead.out.trim() || "(no stdout)");
steps.push({ step: "read-above-main", ...appRead, output: appOut, exists: existsSync(appOut) });

// --- 5. second dump of the main region, for byte-for-byte verification ------

const dumpDir = `${workDir}/main-a`;
mkdirSync(dumpDir, { recursive: true });
const dump = await run(["dump", dumpDir, "--pid", "FFF1"]);
say(`--- second dump (exit ${dump.code}) ---`);
say(dump.out.trim().split("\n").slice(0, 20).join("\n"));
steps.push({ step: "dump-second", ...dump, outputDir: dumpDir });

let dumpFile = "";
let dumpBase = "";
if (existsSync(dumpDir)) {
  const f = readdirSync(dumpDir).find((n) => n.endsWith(".bin"));
  if (f) {
    dumpFile = `${dumpDir}/${f}`;
    dumpBase = f.replace(/\.bin$/, "");
  }
}
if (dumpFile) {
  const target = `artifacts/blobs/deco-mw/${dumpBase}.second-${stamp}.bin`;
  mkdirSync("artifacts/blobs/deco-mw", { recursive: true });
  copyFileSync(dumpFile, target);
  const sha = Bun.spawnSync(["sha256sum", target]);
  say(`second read preserved: ${target}`);
  say(sha.stdout.toString().trim());
  steps.push({ step: "second-read-preserved", file: target });
} else {
  say("second dump produced no .bin");
}

// --- 6. exit ---------------------------------------------------------------

for (let attempt = 1; attempt <= 2; attempt++) {
  const exit = await run(["exit-dfu", "--pid", "FFF1"]);
  say(`--- exit-dfu attempt ${attempt} (exit ${exit.code}) ---`);
  say(exit.out.trim() || "(no stdout)");
  steps.push({ step: `exit-dfu-${attempt}`, ...exit });
  const back = await waitForPid(RUNTIME_PID, 20_000);
  if (back.length > 0) {
    say(`runtime restored after attempt ${attempt}: ${back.length} interfaces`);
    steps.push({ step: "runtime-restored", attempt, interfaces: back.length });
    break;
  }
  if (attempt === 2) {
    say("STOP: device did not return to runtime after two exit attempts; leaving it alone");
    steps.push({ step: "stop", reason: "runtime not restored after two exit attempts" });
  }
}

await flush();
console.log(`\ncapture: ${capturePath}`);
console.log(`workdir: ${workDir}`);
