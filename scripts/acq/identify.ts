// origin: new — firmware acquisition harness for XHW-01
/**
 * Passive identity capture for XHW-01 (XP-Pen Deco MW, 0x28BD:0x0936).
 *
 * Read-only: every handle is opened with `dwDesiredAccess = 0` and only descriptor
 * queries run. The serial string is read solely to prove redaction and is never emitted
 * (AGENTS.md R2).
 *
 * Usage: bun run scripts/acq/identify.ts [--out DIR]
 */

import { describeDevices, hex, TARGET_PID, TARGET_VID } from "./hid";

const TOOL_PATH = ".scratch/toolIntake/extracted/xppen-tools.exe";

async function runToolInfo(): Promise<{ exitCode: number; lines: string[] } | null> {
  try {
    const proc = Bun.spawn([TOOL_PATH, "info", "--runtime-pid", "0936"], {
      stdout: "pipe",
      stderr: "pipe",
    });
    const out = (await new Response(proc.stdout).text()) + (await new Response(proc.stderr).text());
    const exitCode = await proc.exited;
    return {
      exitCode,
      lines: out
        .replace(/serial=\S+/g, "serial=<redacted>")
        .trim()
        .split(/\r?\n/)
        .filter(Boolean),
    };
  } catch {
    return null;
  }
}

async function main(): Promise<number> {
  const outIndex = Bun.argv.indexOf("--out");
  const outDir = outIndex >= 0 ? Bun.argv[outIndex + 1] : "artifacts/captures";

  const devices = describeDevices(TARGET_VID, TARGET_PID);
  if (devices.length === 0) {
    console.error("No HID interface for 28bd:0936 found; is the tablet connected over USB?");
    return 1;
  }

  const capturedAt = new Date().toISOString();
  const record = {
    schemaVersion: 1,
    capturedAt,
    device: "XHW-01",
    usb: { vid: hex(TARGET_VID), pid: hex(TARGET_PID) },
    method:
      "SetupAPI HID interface enumeration (GUID_DEVINTERFACE_HID) + HidD_GetAttributes / HidD_GetProductString / HidD_GetManufacturerString / HidP_GetCaps with dwDesiredAccess=0. Zero HID report, feature, or output transfers. Serial read only to prove redaction (AGENTS.md R2).",
    interfaces: devices.map((device) => ({
      path: device.path,
      vid: hex(device.vid),
      pid: hex(device.pid),
      versionNumber: hex(device.versionNumber),
      manufacturer: device.manufacturer,
      product: device.product,
      serialPresent: device.serialPresent,
      serialRedacted: true,
      caps: device.caps,
    })),
    vendorTool: { path: TOOL_PATH, ...(await runToolInfo()) },
  };

  const json = `${JSON.stringify(record, null, 2)}\n`;
  const file = `${outDir}/deco-mw-identity-${capturedAt.replace(/[:.]/g, "-")}.json`;
  await Bun.write(file, json);
  const sha256 = new Bun.CryptoHasher("sha256").update(json).digest("hex");

  console.log(
    JSON.stringify(
      {
        file,
        sha256,
        bytes: json.length,
        interfaces: record.interfaces.length,
        firmware: record.vendorTool?.lines.find((line) => line.startsWith("[INFO] Firmware:")) ?? null,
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
