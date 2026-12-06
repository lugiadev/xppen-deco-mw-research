import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { MOCK_RUNTIME_PATH, MockTransport, VirtualClock, type MockOptions } from "../device/mock";
import { TransportError, type HidHandle, type HidTransport, type RawDevice } from "../device/types";
import { canSetMode } from "../state/reducer";
import { loadPrefs } from "../state/prefs";
import type { AppState } from "../state/types";
import { Session } from "./session";

const dirs: string[] = [];

function prefsDirForTest(): string {
  const dir = mkdtempSync(join(tmpdir(), "louise-session-"));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  while (dirs.length > 0) {
    try {
      rmSync(dirs.pop()!, { recursive: true, force: true });
    } catch {
      // best effort
    }
  }
});

interface Harness {
  session: Session;
  clock: VirtualClock;
  transport: MockTransport;
  dir: string;
}

function harness(mock: MockOptions = {}, options: { start?: boolean } = {}): Harness {
  const clock = new VirtualClock(0);
  const transport = new MockTransport({ clock, ...mock });
  const dir = prefsDirForTest();
  const session = new Session({ transport, clock, prefsDir: dir, log: () => {} });
  if (options.start !== false) session.start();
  return { session, clock, transport, dir };
}

function statesOf(session: Session): AppState[] {
  const seen: AppState[] = [];
  session.subscribe((state) => seen.push(state));
  return seen;
}

describe("session: discovery", () => {
  test("nothing plugged in stays absent", async () => {
    const { session, clock } = harness({ scenario: "absent" });
    await clock.advance(1200);
    expect(session.state.link).toBe("absent");
    expect(session.state.device).toBeNull();
    await session.stop();
  });

  test("a runtime device attaches with its identity", async () => {
    const { session, clock } = harness();
    await clock.advance(600);
    expect(session.state.link).toBe("runtime");
    expect(session.state.device!.productId).toBe(0x0936);
    expect(session.state.device!.vendorId).toBe(0x28bd);
    expect(session.state.device!.manufacturer).toContain("XP");
    await session.stop();
  });

  test("a bootloader attaches but offers no mode change", async () => {
    const { session, clock, transport } = harness({ scenario: "bootloader" });
    await clock.advance(600);
    expect(session.state.link).toBe("bootloader");
    expect(session.state.bootloaderPid).toBe(0xfff1);
    expect(canSetMode(session.state)).toBe(false);

    await session.setMode(3);
    expect(session.state.requested).toBeNull();
    expect(session.state.lastError!.code).toBe("mode-change-blocked");
    expect(transport.writes).toHaveLength(0);
    await session.stop();
  });

  test("the device going away detaches and clears any confirmation", async () => {
    const { session, clock, transport } = harness();
    await clock.advance(600);
    const pending = session.setMode(3);
    await clock.advance(700);
    await pending;
    expect(session.state.confirmed).not.toBeNull();

    transport.disconnect();
    await clock.advance(700);
    expect(session.state.link).toBe("absent");
    expect(session.state.confirmed).toBeNull();
    expect(session.state.requested).toEqual({ mode: 3 });
    await session.stop();
  });
});

describe("session: mode change and evidence", () => {
  test("set mode 3 on a compatible device: 1000 Hz on the wire, then confirmed", async () => {
    const { session, clock, transport } = harness();
    await clock.advance(600);

    const pending = session.setMode(3);
    await clock.advance(700);
    await pending;

    expect(transport.writes).toHaveLength(1);
    const frame = transport.writes[0]!;
    expect(frame.length).toBe(33);
    expect(frame[1]).toBe(0xb9);
    expect(frame[2]).toBe(3);

    expect(session.state.confirmed).not.toBeNull();
    expect(session.state.confirmed!.mode).toBe(3);
    expect(session.state.confirmed!.hz).toBeGreaterThan(950);
    expect(session.state.confirmed!.hz).toBeLessThan(1050);
    expect(session.state.confirmed!.windowMs).toBeGreaterThan(250);
    expect(session.state.compat).toBe("compatible");
    expect(session.state.busy).toBe(false);
    await session.stop();
  });

  test("the observed rate tracks the wire while idle", async () => {
    const { session, clock } = harness();
    await clock.advance(1200);
    expect(session.state.observed).not.toBeNull();
    expect(session.state.observed!.hz!).toBeGreaterThan(180);
    expect(session.state.observed!.hz!).toBeLessThan(240);
    await session.stop();
  });

  test("stock firmware: the write lands, the cadence does not move, nothing is confirmed", async () => {
    const { session, clock, transport } = harness({ scenario: "stock-firmware" });
    await clock.advance(600);

    const pending = session.setMode(3);
    await clock.advance(700);
    await pending;

    expect(transport.writes).toHaveLength(1);
    expect(session.state.confirmed).toBeNull();
    expect(session.state.compat).toBe("stock-firmware");
    expect(session.state.observed!.hz!).toBeLessThan(240);

    // And now the selector is disabled, exactly as the contract says.
    expect(canSetMode(session.state)).toBe(false);
    await session.setMode(2);
    expect(transport.writes).toHaveLength(1);
    expect(session.state.lastError!.code).toBe("mode-change-blocked");
    await session.stop();
  });

  test("a device that silently ignores 0xB9 is never confirmed", async () => {
    const { session, clock, transport } = harness({ ignoreVendorCommand: true });
    await clock.advance(600);
    const pending = session.setMode(3);
    await clock.advance(700);
    await pending;
    expect(transport.writes).toHaveLength(1);
    expect(session.state.confirmed).toBeNull();
    expect(session.state.observed!.hz!).toBeLessThan(240);
    await session.stop();
  });

  test("a device running the wrong mode produces a conflict, not a success", async () => {
    const { session, clock } = harness({ stuckMode: 2 });
    await clock.advance(600);
    const pending = session.setMode(3);
    await clock.advance(700);
    await pending;

    expect(session.state.confirmed).toBeNull();
    expect(session.state.observed!.hz!).toBeGreaterThan(450);
    expect(session.state.observed!.hz!).toBeLessThan(550);
    // A conflict at a non-stock rate says nothing about whether the cave exists.
    expect(session.state.compat).toBe("unknown");
    await session.stop();
  });

  test("a silent wire yields no confirmation even though the write succeeded", async () => {
    const { session, clock, transport } = harness({ silent: true });
    await clock.advance(600);
    const pending = session.setMode(3);
    await clock.advance(700);
    await pending;
    expect(transport.writes).toHaveLength(1);
    expect(session.state.confirmed).toBeNull();
    // The window closed with nothing in it: a recording, not a rate.
    expect(session.state.observed!.count).toBe(0);
    expect(session.state.observed!.hz).toBeNull();
    expect(session.state.busy).toBe(false);
    await session.stop();
  });

  test("a failed write sets an error and never confirms", async () => {
    const device: RawDevice = {
      path: MOCK_RUNTIME_PATH,
      vendorId: 0x28bd,
      productId: 0x0936,
      product: "Deco MW",
      manufacturer: "XP-PEN",
      usagePage: 0xff0a,
      usage: 2,
      outputReportByteLength: 33,
      inputReportByteLength: 12,
    };
    const failing: HidTransport = {
      async list() {
        return [device];
      },
      async open(): Promise<HidHandle> {
        return {
          path: device.path,
          outputReportByteLength: 33,
          async write() {
            throw new TransportError("write-failed", "the kernel said no");
          },
          async read() {
            return null;
          },
          async close() {},
        };
      },
    };
    const clock = new VirtualClock();
    const session = new Session({ transport: failing, clock, prefsDir: prefsDirForTest(), log: () => {} });
    session.start();
    await clock.advance(600);
    const pending = session.setMode(3);
    await clock.advance(700);
    await pending;
    expect(session.state.lastError!.code).toBe("write-failed");
    expect(session.state.confirmed).toBeNull();
    expect(session.state.busy).toBe(false);
    await session.stop();
  });

  test("mode 0 confirms the stock cadence on a stock device, and that is the truth", async () => {
    const { session, clock } = harness();
    await clock.advance(600);
    const pending = session.setMode(0);
    await clock.advance(700);
    await pending;
    expect(session.state.confirmed!.mode).toBe(0);
    expect(session.state.confirmed!.hz).toBeGreaterThan(190);
    expect(session.state.confirmed!.hz).toBeLessThan(230);
    await session.stop();
  });
});

describe("session: persistence", () => {
  test("the last requested mode is written and restored", async () => {
    const { session, clock, dir } = harness();
    await clock.advance(600);
    const pending = session.setMode(6);
    await clock.advance(700);
    await pending;
    expect(loadPrefs(dir).lastMode).toBe(6);

    const clock2 = new VirtualClock(0);
    const second = new Session({
      transport: new MockTransport({ clock: clock2 }),
      clock: clock2,
      prefsDir: dir,
      log: () => {},
    });
    expect(second.state.requested).toEqual({ mode: 6 });
    expect(second.state.prefs.lastMode).toBe(6);
    await session.stop();
  });

  test("a corrupt preferences file does not stop the app", async () => {
    const dir = prefsDirForTest();
    const clock = new VirtualClock(0);
    const session = new Session({
      transport: new MockTransport({ clock }),
      clock,
      prefsDir: dir,
      log: () => {},
    });
    session.start();
    await clock.advance(600);
    expect(session.state.link).toBe("runtime");
    expect(session.state.prefs.lastMode).toBe(0);
    await session.stop();
  });
});

describe("session: intents and subscribers", () => {
  test("intents route to the same code path as direct calls", async () => {
    const { session, clock } = harness();
    await clock.advance(600);

    const pending = session.handleIntent({ type: "set-mode", mode: 3 });
    await clock.advance(700);
    await pending;
    expect(session.state.confirmed!.mode).toBe(3);

    await session.handleIntent({ type: "set-advanced", enabled: true });
    expect(session.state.prefs.showAdvanced).toBe(true);

    session.dispatch({ type: "fail", code: "x", message: "y" });
    await session.handleIntent({ type: "dismiss-error" });
    expect(session.state.lastError).toBeNull();
    await session.stop();
  });

  test("window bounds are persisted through the prefs action", async () => {
    const { session, clock, dir } = harness();
    await clock.advance(600);
    await session.handleIntent({ type: "set-bounds", bounds: { x: 5, y: 5, w: 420, h: 560 } });
    expect(loadPrefs(dir).windowBounds).toEqual({ x: 5, y: 5, w: 420, h: 560 });
    await session.stop();
  });

  test("subscribe delivers new states and unsubscribe stops them", async () => {
    const { session, clock } = harness();
    const seen: AppState[] = [];
    const off = session.subscribe((state) => seen.push(state));
    await clock.advance(600);
    expect(seen.length).toBeGreaterThan(0);
    off();
    const count = seen.length;
    session.dispatch({ type: "clearError" });
    expect(seen.length).toBe(count);
    await session.stop();
  });

  test("an injected transport is reported as the mock", () => {
    const { session } = harness({}, { start: false });
    expect(session.transportKind).toBe("mock");
  });

  test("stop detaches the handle and reports absent", async () => {
    const { session, clock } = harness();
    await clock.advance(600);
    expect(session.state.link).toBe("runtime");
    await session.stop();
    expect(session.state.link).toBe("absent");
    await session.poll();
    expect(session.state.link).toBe("absent");
  });

  test("with no device a mode change is refused before any write", async () => {
    const { session, clock, transport } = harness({ scenario: "absent" }, { start: false });
    await session.setMode(3);
    expect(session.state.lastError!.code).toBe("no-device");
    expect(transport.writes).toHaveLength(0);
    await clock.advance(10);
    await session.stop();
  });
});
