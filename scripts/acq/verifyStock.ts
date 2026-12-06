#!/usr/bin/env bun
// origin: new — stock archive integrity check (XD-08 preservation).
//
// Re-derives every registered hash, compares each mirror byte-for-byte, and re-reports the
// bootloader/application/settings region map. Read-only: this file never writes.
//
// Exit 0 = archive intact. Exit 1 = something moved. Nothing here edits a byte.

import { createHash } from "node:crypto";

const ARCHIVE = "artifacts/stock";
const README = `${ARCHIVE}/README.md`;

type Entry = {
  label: string;
  primary: string;
  mirror: string;
  sha256: string;
  size: number;
  cycle: string;
};

const EXPECTED: Entry[] = [
  {
    label: "dump 1",
    primary: "artifacts/blobs/deco-mw/ic902-main-e9f12ebab458.bin",
    mirror: "artifacts/stock/mirrors/dec-mw-it850b-dump1-e9f12ebab458.bin",
    sha256: "e9f12ebab458f6a219203f3378b8b728d1976fda791cdbfc73e78b99672711cd",
    size: 131072,
    cycle: "XD-06",
  },
  {
    label: "dump 2",
    primary: "artifacts/blobs/deco-mw/ic902-main-f6e8eb565043.bin",
    mirror: "artifacts/stock/mirrors/dec-mw-it850b-dump2-f6e8eb565043.bin",
    sha256: "f6e8eb5650433c5fb9589d985b1989c0181dbd65c37b0250d865e3aaaaf4c850",
    size: 131072,
    cycle: "XD-07",
  },
];

// Regions as established in artifacts/stock/README.md. A change here is a finding, not a fix.
const REGIONS = [
  { name: "bootloader", start: 0x000000, end: 0x00341f },
  { name: "application", start: 0x003800, end: 0x00ab07 },
  { name: "settings", start: 0x01c000, end: 0x01c27f },
] as const;

const failures: string[] = [];
const fail = (m: string) => {
  failures.push(m);
  console.log(`  FAIL  ${m}`);
};

const sha256 = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");

async function read(path: string): Promise<Uint8Array | null> {
  const f = Bun.file(path);
  if (!(await f.exists())) return null;
  return new Uint8Array(await f.arrayBuffer());
}

console.log(`stock archive: ${ARCHIVE}\n`);

if (!(await Bun.file(README).exists())) {
  fail(`${README} is missing — the archive record must exist`);
}

const loaded: Record<string, Uint8Array> = {};

for (const e of EXPECTED) {
  console.log(`${e.label} (${e.cycle})`);
  for (const [role, path] of [
    ["primary", e.primary],
    ["mirror", e.mirror],
  ] as const) {
    const bytes = await read(path);
    if (!bytes) {
      fail(`${role} missing: ${path}`);
      continue;
    }
    const got = sha256(bytes);
    const okHash = got === e.sha256;
    const okSize = bytes.length === e.size;
    console.log(`  ${okHash && okSize ? "ok  " : "FAIL"}  ${role.padEnd(7)} ${bytes.length} B  ${got}`);
    if (!okHash) fail(`${role} ${path}: sha256 ${got} != ${e.sha256}`);
    if (!okSize) fail(`${role} ${path}: size ${bytes.length} != ${e.size}`);
    if (role === "primary" && okHash) loaded[e.label] = bytes;
  }
  console.log("");
}

const one = loaded["dump 1"];
const two = loaded["dump 2"];

if (one && two) {
  console.log("region map (dump 2)");
  for (const r of REGIONS) {
    const a = one.subarray(r.start, r.end + 1);
    const b = two.subarray(r.start, r.end + 1);
    let diffs = 0;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) diffs++;
    console.log(`  ${r.name.padEnd(11)} 0x${r.start.toString(16).padStart(6, "0")}..0x${r.end.toString(16).padStart(6, "0")}  ${String(r.end - r.start + 1).padStart(6)} B  diffs ${diffs}`);
  }

  // The documented discrepancy: wherever the two reads differ, dump 1 reports 0xFF and dump 2
  // carries a value — an under-read, not a disagreement about device state. All of it sits inside
  // the settings block. That is the invariant; asserting a fixed range would hide a drift in shape.
  const SETTINGS_START = 0x01c000;
  const SETTINGS_END = 0x01c27f;
  const differing: number[] = [];
  for (let i = 0; i < one.length; i++) if (one[i] !== two[i]) differing.push(i);

  console.log("");
  console.log(`differences: ${differing.length}`);

  const notBlankInOne = differing.filter((i) => one[i] !== 0xff);
  const outsideSettings = differing.filter((i) => i < SETTINGS_START || i > SETTINGS_END);

  if (notBlankInOne.length > 0) {
    fail(
      `${notBlankInOne.length} differing byte(s) where dump 1 is NOT 0xFF (first at 0x${notBlankInOne[0].toString(16)}) — that would be a real value disagreement between two reads, and the archive record calls it a read gap`,
    );
  } else {
    console.log(`  ok    every differing byte is 0xFF in dump 1 — consistent with an under-read, not a value conflict`);
  }

  if (outsideSettings.length > 0) {
    fail(
      `${outsideSettings.length} differing byte(s) outside the settings block ${`0x${SETTINGS_START.toString(16)}..0x${SETTINGS_END.toString(16)}`} (first at 0x${outsideSettings[0].toString(16)})`,
    );
  } else if (differing.length > 0) {
    console.log(`  ok    all differences inside the settings block 0x${SETTINGS_START.toString(16)}..0x${SETTINGS_END.toString(16)}`);
  }

  // The gap's shape, reported not enforced: 0x01C200..0x01C27F is contiguous; 0x01C1DE and
  // 0x01C1FE are isolated holes in what dump 1 otherwise returned.
  const contiguous = differing.filter((i) => i >= 0x01c200 && i <= 0x01c27f);
  const holes = differing.filter((i) => i < 0x01c200);
  console.log(
    `        shape: ${contiguous.length} contiguous at 0x01C200..0x01C27F, ${holes.length} isolated hole(s)${holes.length ? ` at ${holes.map((i) => `0x${i.toString(16)}`).join(", ")}` : ""}`,
  );


  console.log("");
  console.log(`  byte-identical across both reads: ${(one.length - differing.length).toLocaleString()} / ${one.length.toLocaleString()}`);
}

console.log("");
if (failures.length === 0) {
  console.log("archive intact — 0 findings");
  process.exit(0);
}
console.log(`archive DRIFTED — ${failures.length} finding(s)`);
process.exit(1);
