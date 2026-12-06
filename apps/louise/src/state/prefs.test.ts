import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { DEFAULT_PREFERENCES } from "./types";
import { PREFS_FILE_NAME, loadPrefs, prefsDir, prefsFile, sanitisePreferences, savePrefs } from "./prefs";

const created: string[] = [];

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "louise-prefs-"));
  created.push(dir);
  return dir;
}

afterEach(() => {
  while (created.length > 0) {
    const dir = created.pop()!;
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // best effort
    }
  }
});

describe("sanitisePreferences", () => {
  test("keeps a valid object intact", () => {
    const prefs = { lastMode: 6, showAdvanced: true, windowBounds: { x: 1, y: 2, w: 420, h: 560 } };
    expect(sanitisePreferences(prefs)).toEqual(prefs);
  });

  test("drops unknown keys", () => {
    const cleaned = sanitisePreferences({ lastMode: 3, nonsense: "x" });
    expect(cleaned).toEqual({ lastMode: 3, showAdvanced: false, windowBounds: null });
  });

  test("a mode the firmware would reject falls back to stock", () => {
    for (const bad of [4, 8, -1, 256, "3", null, Number.NaN]) {
      expect(sanitisePreferences({ lastMode: bad }).lastMode).toBe(0);
    }
  });

  test("window bounds must be finite and positive", () => {
    expect(sanitisePreferences({ windowBounds: { x: 0, y: 0, w: 0, h: 560 } }).windowBounds).toBeNull();
    expect(sanitisePreferences({ windowBounds: { x: 0, y: 0, w: 420, h: -1 } }).windowBounds).toBeNull();
    expect(sanitisePreferences({ windowBounds: { x: 0, y: 0, w: 420, h: 560, z: 3 } }).windowBounds).toEqual({
      x: 0,
      y: 0,
      w: 420,
      h: 560,
    });
  });

  test("absurd bounds are treated as corrupt", () => {
    expect(sanitisePreferences({ windowBounds: { x: 1e9, y: 0, w: 420, h: 560 } }).windowBounds).toBeNull();
    expect(sanitisePreferences({ windowBounds: { x: 0, y: 0, w: 1e9, h: 560 } }).windowBounds).toBeNull();
  });

  test("non-objects become defaults", () => {
    for (const bad of [null, undefined, 42, "x", [], [1, 2]]) {
      expect(sanitisePreferences(bad)).toEqual(DEFAULT_PREFERENCES);
    }
  });

  test("never throws on objects it does not understand", () => {
    expect(sanitisePreferences(Object.create(null))).toEqual(DEFAULT_PREFERENCES);
    expect(sanitisePreferences({ windowBounds: { x: "a" } })).toEqual(DEFAULT_PREFERENCES);
    expect(sanitisePreferences(new Date())).toEqual(DEFAULT_PREFERENCES);
  });
});

describe("paths", () => {
  test("prefsDir respects APPDATA", () => {
    expect(prefsDir({ APPDATA: "C:\\Users\\x\\AppData\\Roaming" })).toContain("Louise");
    expect(prefsDir({ APPDATA: "C:\\Users\\x\\AppData\\Roaming" })).toContain("Roaming");
  });

  test("prefsDir falls back to a home-relative path", () => {
    const dir = prefsDir({});
    expect(dir).toContain("Louise");
  });

  test("the file name is the contract's", () => {
    expect(prefsFile("C:\\tmp")).toBe(join("C:\\tmp", PREFS_FILE_NAME));
    expect(PREFS_FILE_NAME).toBe("tablet-control.json");
  });
});

describe("loadPrefs", () => {
  test("a missing file yields defaults", () => {
    expect(loadPrefs(tempDir())).toEqual(DEFAULT_PREFERENCES);
  });

  test("a corrupt file yields defaults", () => {
    const dir = tempDir();
    writeFileSync(prefsFile(dir), '{"lastMode": 3, "showAdv');
    expect(loadPrefs(dir)).toEqual(DEFAULT_PREFERENCES);
  });

  test("an empty file yields defaults", () => {
    const dir = tempDir();
    writeFileSync(prefsFile(dir), "");
    expect(loadPrefs(dir)).toEqual(DEFAULT_PREFERENCES);
  });

  test("a JSON array yields defaults", () => {
    const dir = tempDir();
    writeFileSync(prefsFile(dir), "[1,2,3]");
    expect(loadPrefs(dir)).toEqual(DEFAULT_PREFERENCES);
  });

  test("a binary file yields defaults", () => {
    const dir = tempDir();
    writeFileSync(prefsFile(dir), new Uint8Array([0xff, 0xfe, 0x00, 0x01]));
    expect(loadPrefs(dir)).toEqual(DEFAULT_PREFERENCES);
  });

  test("a directory where the file should be yields defaults", () => {
    const dir = tempDir();
    mkdirSync(prefsFile(dir));
    expect(loadPrefs(dir)).toEqual(DEFAULT_PREFERENCES);
  });

  test("a partially valid file keeps what is valid", () => {
    const dir = tempDir();
    writeFileSync(prefsFile(dir), JSON.stringify({ lastMode: 2, showAdvanced: "yes", windowBounds: "no" }));
    expect(loadPrefs(dir)).toEqual({ lastMode: 2, showAdvanced: false, windowBounds: null });
  });
});

describe("savePrefs", () => {
  test("round-trips through the file", () => {
    const dir = tempDir();
    const prefs = { lastMode: 5, showAdvanced: true, windowBounds: { x: -10, y: 4, w: 420, h: 560 } };
    savePrefs(prefs, dir);
    expect(loadPrefs(dir)).toEqual(prefs);
  });

  test("creates the directory it needs", () => {
    const dir = join(tempDir(), "nested", "Louise");
    savePrefs({ ...DEFAULT_PREFERENCES, lastMode: 3 }, dir);
    expect(loadPrefs(dir).lastMode).toBe(3);
  });

  test("leaves no partial or temp file behind", () => {
    const dir = tempDir();
    savePrefs({ ...DEFAULT_PREFERENCES, lastMode: 2 }, dir);
    const entries = readdirSync(dir);
    expect(entries).toEqual([PREFS_FILE_NAME]);
    expect(entries.some((name) => name.endsWith(".tmp"))).toBe(false);
  });

  test("repeated saves leave exactly one readable file", () => {
    const dir = tempDir();
    for (const mode of [1, 2, 3, 5, 6, 7]) savePrefs({ ...DEFAULT_PREFERENCES, lastMode: mode }, dir);
    expect(readdirSync(dir)).toEqual([PREFS_FILE_NAME]);
    expect(loadPrefs(dir).lastMode).toBe(7);
    expect(() => JSON.parse(readFileSync(prefsFile(dir), "utf8"))).not.toThrow();
  });

  test("sanitises what it writes, so a hostile object cannot reach the disk", () => {
    const dir = tempDir();
    savePrefs({ lastMode: 4, showAdvanced: "yes", windowBounds: { x: 0, y: 0, w: 0, h: 0 } } as never, dir);
    const onDisk = JSON.parse(readFileSync(prefsFile(dir), "utf8"));
    expect(onDisk).toEqual(DEFAULT_PREFERENCES);
  });

  test("writing over a corrupt file repairs it", () => {
    const dir = tempDir();
    writeFileSync(prefsFile(dir), "not json at all");
    savePrefs({ ...DEFAULT_PREFERENCES, lastMode: 6 }, dir);
    expect(loadPrefs(dir).lastMode).toBe(6);
  });
});
