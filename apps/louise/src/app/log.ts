/**
 * One-line logger. The app writes to stdout and nowhere else: no file, no
 * network, no telemetry.
 */

export type LogLevel = "info" | "warn" | "error";

export interface Logger {
  (level: LogLevel, message: string): void;
}

export function createLogger(prefix = "louise"): Logger {
  return (level, message) => {
    const stamp = new Date().toISOString();
    const line = `[${stamp}] ${prefix} ${level}: ${message}`;
    if (level === "error") console.error(line);
    else if (level === "warn") console.warn(line);
    else console.log(line);
  };
}

export const silentLogger: Logger = () => {};
