/**
 * Entry point: build the transport, start the session, open the window.
 *
 *   bun run apps/louise/src/app/main.ts            real device if it is there
 *   bun run apps/louise/src/app/main.ts --mock     simulated device
 *
 * Nothing is installed, downloaded or registered. The server is loopback-only
 * and the window is the Edge already on the machine.
 */

import { createTransport } from "../device/factory";
import { startHost } from "./host";
import { createLogger } from "./log";
import { Session } from "./session";

export interface MainOptions {
  mock?: boolean;
  rendererDir?: string;
  openWindow?: boolean;
}

export function main(options: MainOptions = {}): { session: Session; host: ReturnType<typeof startHost>; log: ReturnType<typeof createLogger> } {
  const log = createLogger();
  const choice = createTransport({ preferMock: options.mock ?? false });
  log("info", `transport: ${choice.reason}`);
  if (choice.kind === "mock") {
    log("warn", "running against the simulated device — no real hardware is being addressed");
  }

  const session = new Session({ choice, log });
  session.start();

  const host = startHost(session, { rendererDir: options.rendererDir, openWindow: options.openWindow, log });
  log("info", `serving ${host.url} (window: ${host.window})`);

  const shutdown = async (): Promise<void> => {
    host.stop();
    await session.stop();
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown());
  process.on("SIGTERM", () => void shutdown());

  return { session, host, log };
}

if (import.meta.main) {
  main({ mock: process.argv.includes("--mock") });
}
