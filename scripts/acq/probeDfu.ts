// origin: new — firmware acquisition harness for XHW-01
/**
 * GATED: one DFU round-trip on XHW-01 (XP-Pen Deco MW, 0x28BD:0x0936).
 *
 * This is the only script in the repository that changes device state. It refuses to run
 * unless `specs/decisions/XD-05-*.md` is `lifecycle: active`, and unless the operator
 * passes the exact confirmation token. It sends exactly three vendor-tool commands:
 * `dfu`, `info --pid <bootloader>`, and `exit-dfu`. It never erases, programs, or
 * updates flash, and it never passes `--unsafe-memory`.
 *
 * Usage:
 *   bun run scripts/acq/probeDfu.ts --confirm=ONE-DFU-ROUNDTRIP
 */

import { describeDevices, hex, TARGET_PID, TARGET_VID, waitForAbsence, waitForDevice } from "./hid";

const TOOL_PATH = ".scratch/toolIntake/extracted/xppen-tools.exe";
const DECISION_PATH = "specs/decisions/XD-05-firmware-acquisition-device-write.md";
const CONFIRM_TOKEN = "ONE-DFU-ROUNDTRIP";
const KNOWN_BOOTLOADER_PIDS = new Set([0x1227, 0xfff1, 0xfff2, 0xfff3]);
const BOOT_WAIT_MS = 30_000;
const RUNTIME_WAIT_MS = 30_000;

interface ToolResult {
  argv: string[];
  exitCode: number;
  stdout: string;
}

async function runTool(argv: string[]): Promise<ToolResult> {
  const proc = Bun.spawn([TOOL_PATH, ...argv], { stdout: "pipe", stderr: "pipe" });
  const stdout = (await new Response(proc.stdout).text()) + (await new Response(proc.stderr).text());
  const exitCode = await proc.exited;
  return { argv, exitCode, stdout: stdout.replace(/serial=\S+/g, "serial=<redacted>").trim() };
}

async function grantIsActive(): Promise<boolean> {
  const file = Bun.file(DECISION_PATH);
  if (!(await file.exists())) return false;
  const text = await file.text();
  return /^lifecycle:\s*active\s*$/m.test(text);
}

function describeSet(devices: { vid: number; pid: number; product: string; caps: unknown }[]) {
  return devices.map((device) => ({
    vid: hex(device.vid),
    pid: hex(device.pid),
    product: device.product,
    caps: device.caps,
  }));
}

async function main(): Promise<number> {
  if (!(await grantIsActive())) {
    console.error(
      `REFUSED: ${DECISION_PATH} is not lifecycle: active. No device state was changed.`,
    );
    return 2;
  }
  if (!Bun.argv.includes(`--confirm=${CONFIRM_TOKEN}`)) {
    console.error(`REFUSED: pass --confirm=${CONFIRM_TOKEN} to run the round-trip.`);
    return 2;
  }

  const startedAt = new Date().toISOString();
  const steps: Record<string, unknown>[] = [];

  const runtime = describeDevices(TARGET_VID, TARGET_PID);
  if (runtime.length === 0) {
    console.error("REFUSED: runtime device 28bd:0936 is not present.");
    return 3;
  }
  steps.push({ step: "preflight", runtime: describeSet(runtime) });

  const dfu = await runTool(["dfu", "--runtime-pid", "0936"]);
  steps.push({ step: "dfu", ...dfu });

  const runtimeGone = await waitForAbsence(TARGET_VID, TARGET_PID, BOOT_WAIT_MS);
  const anyBootloader = describeDevices(TARGET_VID, 0x1227)
    .concat(describeDevices(TARGET_VID, 0xfff1))
    .concat(describeDevices(TARGET_VID, 0xfff2))
    .concat(describeDevices(TARGET_VID, 0xfff3));

  const bootloaderPid = anyBootloader[0]?.pid;
  steps.push({
    step: "bootloader-detect",
    runtimeDisappeared: runtimeGone,
    devices: describeSet(anyBootloader),
    recognised: bootloaderPid !== undefined && KNOWN_BOOTLOADER_PIDS.has(bootloaderPid),
  });

  if (bootloaderPid !== undefined) {
    const info = await runTool(["info", "--pid", bootloaderPid.toString(16)]);
    steps.push({ step: "info-bootloader", ...info });

    const exit = await runTool([
      "exit-dfu",
      "--runtime-pid",
      "0936",
      "--pid",
      bootloaderPid.toString(16),
    ]);
    steps.push({ step: "exit-dfu", ...exit });

    const returned = await waitForDevice(TARGET_VID, TARGET_PID, RUNTIME_WAIT_MS);
    steps.push({ step: "runtime-return", present: returned !== null, devices: describeSet(returned ?? []) });
  } else {
    steps.push({
      step: "recovery-not-attempted",
      reason:
        "no known XP-Pen bootloader PID enumerated; exit-dfu was not sent because the tool cannot address an unknown PID. Power cycle the tablet to return to runtime.",
    });
  }

  const record = {
    schemaVersion: 1,
    kind: "dfu-roundtrip",
    device: "XHW-01",
    startedAt,
    finishedAt: new Date().toISOString(),
    tool: TOOL_PATH,
    decision: DECISION_PATH,
    steps,
  };
  const json = `${JSON.stringify(record, null, 2)}\n`;
  const file = `artifacts/captures/deco-mw-dfu-roundtrip-${record.finishedAt.replace(/[:.]/g, "-")}.json`;
  await Bun.write(file, json);
  const sha256 = new Bun.CryptoHasher("sha256").update(json).digest("hex");

  console.log(
    JSON.stringify(
      {
        file,
        sha256,
        bootloaderPid: bootloaderPid === undefined ? null : hex(bootloaderPid),
        recognised: bootloaderPid !== undefined && KNOWN_BOOTLOADER_PIDS.has(bootloaderPid),
      },
      null,
      2,
    ),
  );
  return 0;
}

if (import.meta.main) {
  process.exit(await main());
}
