/**
 * The window host.
 *
 * A Bun HTTP server bound to 127.0.0.1 on an ephemeral port serves the
 * renderer and pushes state over Server-Sent Events. The window is Edge's
 * WebView2 in `--app` mode, i.e. the browser engine already installed on
 * Windows — nothing is downloaded and nothing is installed.
 *
 * Channel contract for `renderer/` (owned by the other worker):
 *
 *   GET  /                    index.html (+ relative assets, same directory)
 *   GET  /api/state           one-shot AppState JSON
 *   GET  /api/events          SSE; `event: state` carries AppState, `event: log`
 *                             carries {level, message} — one JSON object per
 *                             `data:` line, no envelope
 *   POST /api/intent          body = an Intent object from app/session.ts;
 *                             replies 202 {"ok":true} or 400 {"ok":false, error}
 *
 * No telemetry, no outbound request, no binding beyond the loopback interface.
 */

import { existsSync } from "node:fs";
import { join, normalize, relative, resolve, sep } from "node:path";

import type { Intent, Session } from "./session";
import type { LogLevel } from "./log";

export interface HostOptions {
  /** `apps/louise/renderer` — served as-is, read-only. */
  rendererDir?: string;
  /** 0 (default) lets the OS pick a free port. */
  port?: number;
  /** Opens the app window once the server is listening. Default true. */
  openWindow?: boolean;
  log?: (level: LogLevel, message: string) => void;
}

export interface HostHandle {
  port: number;
  url: string;
  /** Which launcher actually opened the window. */
  window: "edge-app" | "default-browser" | "none";
  stop(): void;
}

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

const EDGE_CANDIDATES = [
  join(process.env["PROGRAMFILES(X86)"] ?? "", "Microsoft", "Edge", "Application", "msedge.exe"),
  join(process.env.PROGRAMFILES ?? "", "Microsoft", "Edge", "Application", "msedge.exe"),
  join(process.env.LOCALAPPDATA ?? "", "Microsoft", "Edge", "Application", "msedge.exe"),
];

export function findEdge(): string | null {
  for (const candidate of EDGE_CANDIDATES) {
    if (candidate && existsSync(candidate)) return candidate;
  }
  const onPath = Bun.which("msedge");
  return onPath ?? null;
}

function isLoopbackHost(host: string): boolean {
  const name = host.replace(/:\d+$/, "").toLowerCase();
  return name === "127.0.0.1" || name === "localhost" || name === "[::1]";
}

/** Resolves a request path inside the renderer directory, or null. */
export function resolveStatic(rendererDir: string, pathname: string): string | null {
  const root = resolve(rendererDir);
  const requested = pathname === "/" || pathname === "" ? "index.html" : pathname.replace(/^\/+/, "");
  const target = resolve(root, normalize(decodeURIComponent(requested)));
  const rel = relative(root, target);
  if (rel.startsWith("..") || rel.includes(`..${sep}`) || rel === "") return null;
  return target;
}

interface StreamEntry {
  controller: ReadableStreamDefaultController<Uint8Array>;
  timer: ReturnType<typeof setInterval>;
}

export function startHost(session: Session, options: HostOptions = {}): HostHandle {
  const rendererDir = options.rendererDir ?? resolve(import.meta.dir, "..", "..", "renderer");
  const log = options.log ?? (() => {});
  const streams = new Set<StreamEntry>();
  const encoder = new TextEncoder();

  const broadcast = (event: string, payload: unknown): void => {
    const chunk = encoder.encode(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
    for (const entry of streams) {
      try {
        entry.controller.enqueue(chunk);
      } catch {
        clearInterval(entry.timer);
        streams.delete(entry);
      }
    }
  };

  const unsubscribe = session.subscribe((state) => broadcast("state", state));

  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: options.port ?? 0,
    fetch(request) {
      const url = new URL(request.url);
      const host = request.headers.get("host") ?? "";
      if (!isLoopbackHost(host)) return new Response("loopback only", { status: 403 });

      if (url.pathname === "/api/state") {
        return Response.json(session.state, { headers: { "cache-control": "no-store" } });
      }

      if (url.pathname === "/api/events") {
        let entry: StreamEntry | null = null;
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            const timer = setInterval(() => {
              try {
                controller.enqueue(encoder.encode(": ping\n\n"));
              } catch {
                if (entry) {
                  clearInterval(entry.timer);
                  streams.delete(entry);
                }
              }
            }, 15000);
            entry = { controller, timer };
            streams.add(entry);
            controller.enqueue(encoder.encode(`event: state\ndata: ${JSON.stringify(session.state)}\n\n`));
          },
          cancel() {
            if (entry === null) return;
            clearInterval(entry.timer);
            streams.delete(entry);
          },
        });
        return new Response(stream, {
          headers: {
            "content-type": "text/event-stream; charset=utf-8",
            "cache-control": "no-store",
            connection: "keep-alive",
          },
        });
      }

      if (url.pathname === "/api/intent") {
        if (request.method !== "POST") return new Response("POST only", { status: 405 });
        return (async () => {
          let intent: Intent;
          try {
            intent = (await request.json()) as Intent;
          } catch {
            return Response.json({ ok: false, error: "invalid json" }, { status: 400 });
          }
          if (typeof intent !== "object" || intent === null || typeof (intent as Intent).type !== "string") {
            return Response.json({ ok: false, error: "not an intent" }, { status: 400 });
          }
          void session.handleIntent(intent).catch((error: unknown) => {
            log("warn", `intent ${intent.type} failed: ${String(error)}`);
          });
          return Response.json({ ok: true }, { status: 202 });
        })();
      }

      const file = resolveStatic(rendererDir, url.pathname);
      if (file === null) return new Response("not found", { status: 404 });
      const body = Bun.file(file);
      if (!existsSync(file)) return new Response("not found", { status: 404 });
      const type = MIME[file.slice(file.lastIndexOf("."))] ?? "application/octet-stream";
      return new Response(body, { headers: { "content-type": type, "cache-control": "no-store" } });
    },
  });

  const port = server.port ?? options.port ?? 0;
  const url = `http://127.0.0.1:${port}/`;
  let window: HostHandle["window"] = "none";
  if (options.openWindow !== false) window = openWindow(url, log);

  return {
    port,
    url,
    window,
    stop(): void {
      unsubscribe();
      for (const entry of streams) {
        clearInterval(entry.timer);
        try {
          entry.controller.close();
        } catch {
          // already gone
        }
      }
      streams.clear();
      server.stop(true);
    },
  };
}

/** Edge in app mode, or the default browser. Never downloads anything. */
export function openWindow(url: string, log: (level: LogLevel, message: string) => void = () => {}): HostHandle["window"] {
  const edge = findEdge();
  if (edge !== null) {
    try {
      const profile = join(process.env.LOCALAPPDATA ?? process.cwd(), "Louise", "edge-profile");
      Bun.spawn([edge, `--app=${url}`, `--window-size=420,560`, `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check"], {
        stdout: "ignore",
        stderr: "ignore",
        stdin: "ignore",
      });
      log("info", `window: msedge --app (${edge})`);
      return "edge-app";
    } catch (error) {
      log("warn", `msedge failed to start: ${String(error)}`);
    }
  } else {
    log("warn", "msedge not found; opening the default browser instead");
  }
  try {
    Bun.spawn(["cmd", "/c", "start", "", url], { stdout: "ignore", stderr: "ignore", stdin: "ignore" });
    log("info", `window: default browser at ${url}`);
    return "default-browser";
  } catch (error) {
    log("error", `could not open any window: ${String(error)} — serving at ${url}`);
    return "none";
  }
}
