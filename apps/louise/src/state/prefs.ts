/**
 * Preferences persistence: `%APPDATA%/Louise/tablet-control.json`.
 *
 * Rules:
 *  - a corrupt, truncated, missing or wrong-typed file yields defaults, never
 *    an exception and never a crash on startup;
 *  - the write is atomic: a sibling temp file, flushed, then renamed over the
 *    target. A reader either sees the old file or the new one, never a half;
 *  - every field is sanitised on read, so a hand-edited file cannot inject a
 *    mode the firmware would reject.
 */

import {
  closeSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeSync,
} from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

import { isMode } from "../protocol/modes";
import { DEFAULT_PREFERENCES, type Preferences } from "./types";

export const PREFS_DIR_NAME = "Louise";
export const PREFS_FILE_NAME = "tablet-control.json";

let tempCounter = 0;

/** `%APPDATA%/Louise`, with a home-relative fallback outside Windows. */
export function prefsDir(env: NodeJS.ProcessEnv = process.env): string {
  const appData = env.APPDATA?.trim();
  if (appData) return join(appData, PREFS_DIR_NAME);
  return join(homedir(), "AppData", "Roaming", PREFS_DIR_NAME);
}

export function prefsFile(dir: string = prefsDir()): string {
  return join(dir, PREFS_FILE_NAME);
}

function sanitiseBounds(raw: unknown): Preferences["windowBounds"] {
  if (raw === null || typeof raw !== "object") return null;
  const b = raw as Record<string, unknown>;
  const nums = [b.x, b.y, b.w, b.h];
  if (!nums.every((n) => typeof n === "number" && Number.isFinite(n))) return null;
  const { x, y, w, h } = b as { x: number; y: number; w: number; h: number };
  if (w <= 0 || h <= 0) return null;
  // A window off the far edge of any plausible desktop is worse than no memory.
  if (Math.abs(x) > 32768 || Math.abs(y) > 32768 || w > 8192 || h > 8192) return null;
  return { x, y, w, h };
}

/** Coerces anything into a usable `Preferences`. Never throws. */
export function sanitisePreferences(raw: unknown): Preferences {
  const out: Preferences = { ...DEFAULT_PREFERENCES };
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return out;
  const r = raw as Record<string, unknown>;
  if (isMode(r.lastMode)) out.lastMode = r.lastMode;
  if (typeof r.showAdvanced === "boolean") out.showAdvanced = r.showAdvanced;
  out.windowBounds = sanitiseBounds(r.windowBounds);
  return out;
}

/**
 * Reads preferences. Missing file, unreadable file, invalid JSON, a JSON array
 * and a JSON scalar all produce defaults.
 */
export function loadPrefs(dir: string = prefsDir()): Preferences {
  let text: string;
  try {
    text = readFileSync(prefsFile(dir), "utf8");
  } catch {
    return { ...DEFAULT_PREFERENCES };
  }
  try {
    return sanitisePreferences(JSON.parse(text) as unknown);
  } catch {
    return { ...DEFAULT_PREFERENCES };
  }
}

/**
 * Writes preferences atomically. Throws only if the filesystem refuses the
 * write; the caller logs it. No partial target file is ever left behind: the
 * temp file is either renamed into place or removed.
 */
export function savePrefs(prefs: Preferences, dir: string = prefsDir()): void {
  mkdirSync(dir, { recursive: true });
  const target = prefsFile(dir);
  tempCounter += 1;
  const temp = `${target}.${process.pid}.${tempCounter}.tmp`;
  const body = `${JSON.stringify(sanitisePreferences(prefs), null, 2)}\n`;
  try {
    const fd = openSync(temp, "w", 0o600);
    try {
      writeSync(fd, body);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(temp, target);
  } catch (error) {
    try {
      unlinkSync(temp);
    } catch {
      // The temp file was never created, or is already gone.
    }
    throw error;
  }
}
