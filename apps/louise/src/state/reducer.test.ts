import { describe, expect, test } from "bun:test";

import type { Action } from "./reducer";
import { canSetMode, checkInvariants, reduce } from "./reducer";
import { initialState } from "./types";
import type { AppState, Compat, DeviceInfo, Link } from "./types";

const RUNTIME_DEVICE: DeviceInfo = {
  path: "\\\\?\\hid#vid_28bd&pid_0936&mi_02#test",
  vendorId: 0x28bd,
  productId: 0x0936,
  product: "Deco MW",
  manufacturer: "Hanvon Ugee",
};

const BOOTLOADER_DEVICE: DeviceInfo = { ...RUNTIME_DEVICE, productId: 0xfff1, product: "bootloader" };

function base(overrides: Partial<AppState> = {}): AppState {
  return { ...initialState(), ...overrides };
}

function runtime(overrides: Partial<AppState> = {}): AppState {
  return base({ link: "runtime", compat: "compatible", device: RUNTIME_DEVICE, ...overrides });
}

function withConfirmation(overrides: Partial<AppState> = {}): AppState {
  return runtime({
    requested: { mode: 3 },
    confirmed: { mode: 3, hz: 1000, windowMs: 500 },
    verdict: "confirmed",
    ...overrides,
  });
}

const VALID_MODES = new Set([0, 1, 2, 3, 5, 6, 7]);

const ACTIONS: Action[] = [
  { type: "hydrated", prefs: { lastMode: 2, showAdvanced: true, windowBounds: null } },
  { type: "prefs", patch: { showAdvanced: true } },
  { type: "prefs", patch: { lastMode: 6 } },
  { type: "prefs", patch: { lastMode: 4 } },
  { type: "attached", device: RUNTIME_DEVICE, link: "runtime" },
  { type: "attached", device: BOOTLOADER_DEVICE, link: "bootloader" },
  { type: "detached" },
  { type: "compat", compat: "compatible" },
  { type: "compat", compat: "stock-firmware" },
  { type: "attempt", mode: 3 },
  { type: "attempt", mode: 4 },
  { type: "sent" },
  { type: "checking" },
  { type: "settle" },
  { type: "observed", sample: { atMs: 10, count: 120, hz: 240, windowMs: 500 } },
  { type: "measured", mode: 3, verdict: "confirmed", hz: 1000, windowMs: 500, count: 500, atMs: 10 },
  { type: "measured", mode: 3, verdict: "conflict", hz: 500, windowMs: 500, count: 250, atMs: 10 },
  { type: "measured", mode: 2, verdict: "confirmed", hz: 500, windowMs: 500, count: 250, atMs: 10 },
  { type: "measured", mode: 3, verdict: "no-traffic", hz: null, windowMs: 0, count: 0, atMs: 10 },
  { type: "fail", code: "x", message: "y" },
  { type: "clearError" },
];

describe("reducer invariants under every action from every state", () => {
  const links: Link[] = ["absent", "runtime", "bootloader", "unknown"];
  const compats: Compat[] = ["unknown", "compatible", "stock-firmware", "unsupported"];

  for (const link of links) {
    for (const compat of compats) {
      test(`link=${link} compat=${compat}`, () => {
        const clean = base({
          link,
          compat,
          device: link === "absent" ? null : link === "bootloader" ? BOOTLOADER_DEVICE : RUNTIME_DEVICE,
          requested: { mode: 3 },
        });
        expect(checkInvariants(clean)).toEqual([]);

        for (const action of ACTIONS) {
          const next = reduce(clean, action);
          expect(checkInvariants(next)).toEqual([]);
          // Nothing can invent a confirmation. Only a matching `confirmed`
          // measurement may.
          const confirming = action.type === "measured" && action.verdict === "confirmed";
          if (!confirming || action.mode !== 3) {
            expect(next.confirmed).toBeNull();
          }
          if (action.type === "sent") {
            // A write returning without error changes nothing at all.
            expect(next).toBe(clean);
            expect(next.confirmed).toBeNull();
          }
        }
      });
    }
  }

  test("the same matrix starting from a confirmed state keeps invariants", () => {
    // A confirmation is only reachable where the vendor command is honoured, so the
    // confirmed-state matrix crosses only those compats. The impossible pair is
    // asserted separately below rather than smuggled in as a fixture.
    for (const compat of ["unknown", "compatible"] as Compat[]) {
      const clean = withConfirmation({ compat });
      expect(checkInvariants(clean)).toEqual([]);
      for (const action of ACTIONS) {
        expect(checkInvariants(reduce(clean, action))).toEqual([]);
      }
    }
  });

  test("a confirmation on stock firmware is itself an invalid state", () => {
    // Not a fixture: a statement that the pair cannot exist.
    const impossible = withConfirmation({ compat: "stock-firmware" });
    expect(checkInvariants(impossible)).toContain("confirmed set on stock firmware");
  });

  test("confirmed survives only the actions that do not falsify it", () => {
    const clean = withConfirmation();
    for (const action of ACTIONS) {
      const next = reduce(clean, action);
      const clears =
        action.type === "detached" ||
        action.type === "attached" ||
        (action.type === "attempt" && VALID_MODES.has(action.mode)) ||
        action.type === "fail" ||
        action.type === "hydrated" ||
        (action.type === "compat" && (action.compat === "stock-firmware" || action.compat === "unsupported")) ||
        // Saving a different *valid* last-mode changes what is being asked for, and a
        // confirmation of the previous request cannot survive that. An invalid mode is
        // dropped whole (see the preferences tests), so it changes nothing at all.
        (action.type === "prefs" &&
          action.patch.lastMode !== undefined &&
          VALID_MODES.has(action.patch.lastMode) &&
          action.patch.lastMode !== clean.requested?.mode) ||
        (action.type === "measured" && action.verdict !== "confirmed");
      if (clears) expect(next.confirmed).toBeNull();
    }
    for (const keep of [
      { type: "observed", sample: { atMs: 1, count: 1, hz: null, windowMs: 0 } } as Action,
      { type: "sent" } as Action,
      { type: "settle" } as Action,
      { type: "checking" } as Action,
      { type: "prefs", patch: { showAdvanced: true } } as Action,
    ]) {
      expect(reduce(clean, keep).confirmed).not.toBeNull();
    }
  });
});

describe("the confirmation path", () => {
  test("a confirmed measurement of the requested mode sets confirmed", () => {
    const next = reduce(runtime({ requested: { mode: 3 }, busy: true }), {
      type: "measured",
      mode: 3,
      verdict: "confirmed",
      hz: 998.5,
      windowMs: 500,
      count: 499,
      atMs: 900,
    });
    expect(next.confirmed).toEqual({ mode: 3, hz: 998.5, windowMs: 500 });
    expect(next.busy).toBe(false);
    expect(next.observed).toEqual({ atMs: 900, count: 499, hz: 998.5, windowMs: 500 });
  });

  test("a confirmed measurement of some other mode sets nothing", () => {
    const next = reduce(runtime({ requested: { mode: 3 } }), {
      type: "measured",
      mode: 2,
      verdict: "confirmed",
      hz: 500,
      windowMs: 500,
      count: 250,
      atMs: 900,
    });
    expect(next.confirmed).toBeNull();
  });

  test("a confirmed measurement with no request sets nothing", () => {
    const next = reduce(runtime({ requested: null }), {
      type: "measured",
      mode: 3,
      verdict: "confirmed",
      hz: 1000,
      windowMs: 500,
      count: 500,
      atMs: 1,
    });
    expect(next.confirmed).toBeNull();
  });

  test("a confirmation cannot land while the link is not runtime", () => {
    const boot = base({ link: "bootloader", device: BOOTLOADER_DEVICE, requested: { mode: 3 } });
    const next = reduce(boot, {
      type: "measured",
      mode: 3,
      verdict: "confirmed",
      hz: 1000,
      windowMs: 500,
      count: 500,
      atMs: 1,
    });
    expect(next.confirmed).toBeNull();
  });

  test("a confirmation cannot land on stock firmware", () => {
    const stock = runtime({ compat: "stock-firmware", requested: { mode: 3 } });
    const next = reduce(stock, {
      type: "measured",
      mode: 3,
      verdict: "confirmed",
      hz: 1000,
      windowMs: 500,
      count: 500,
      atMs: 1,
    });
    expect(next.confirmed).toBeNull();
  });

  test("a non-positive rate cannot confirm", () => {
    for (const hz of [0, -1, Number.NaN]) {
      const next = reduce(runtime({ requested: { mode: 3 } }), {
        type: "measured",
        mode: 3,
        verdict: "confirmed",
        hz,
        windowMs: 500,
        count: 500,
        atMs: 1,
      });
      expect(next.confirmed).toBeNull();
    }
  });

  test("a conflict clears an older confirmation", () => {
    const next = reduce(withConfirmation(), {
      type: "measured",
      mode: 3,
      verdict: "conflict",
      hz: 500,
      windowMs: 500,
      count: 250,
      atMs: 1000,
    });
    expect(next.confirmed).toBeNull();
    expect(next.observed).not.toBeNull();
  });
});

describe("link transitions", () => {
  test("absent -> runtime -> compat check", () => {
    let state = base();
    expect(state.link).toBe("absent");
    state = reduce(state, { type: "attached", device: RUNTIME_DEVICE, link: "runtime" });
    expect(state.link).toBe("runtime");
    expect(state.compat).toBe("unknown");
    state = reduce(state, { type: "compat", compat: "compatible" });
    expect(state.compat).toBe("compatible");
  });

  test("absent -> bootloader records 0xFFF1 and keeps it after detach", () => {
    let state = reduce(base(), { type: "attached", device: BOOTLOADER_DEVICE, link: "bootloader" });
    expect(state.link).toBe("bootloader");
    expect(state.bootloaderPid).toBe(0xfff1);
    state = reduce(state, { type: "detached" });
    expect(state.link).toBe("absent");
    expect(state.bootloaderPid).toBe(0xfff1);
  });

  test("bootloaderPid stays 0 until a bootloader is actually seen", () => {
    const state = reduce(base(), { type: "attached", device: RUNTIME_DEVICE, link: "runtime" });
    expect(state.bootloaderPid).toBe(0);
  });

  test("disconnect clears confirmed and observed but preserves requested", () => {
    const next = reduce(withConfirmation({ observed: { atMs: 1, count: 2, hz: 1000, windowMs: 500 } }), {
      type: "detached",
    });
    expect(next.link).toBe("absent");
    expect(next.confirmed).toBeNull();
    expect(next.observed).toBeNull();
    expect(next.requested).toEqual({ mode: 3 });
    expect(next.device).toBeNull();
    expect(next.busy).toBe(false);
  });

  test("attach clears a confirmation from the previous connection", () => {
    const next = reduce(withConfirmation(), { type: "attached", device: RUNTIME_DEVICE, link: "runtime" });
    expect(next.confirmed).toBeNull();
    expect(next.compat).toBe("unknown");
  });

  test("attaching a different device clears the previous error", () => {
    const errored = base({ lastError: { code: "open-failed", message: "gone" } });
    const next = reduce(errored, { type: "attached", device: RUNTIME_DEVICE, link: "runtime" });
    expect(next.lastError).toBeNull();
  });
});

describe("mode changes", () => {
  test("bootloader offers no mode change", () => {
    const boot = base({ link: "bootloader", device: BOOTLOADER_DEVICE });
    expect(canSetMode(boot)).toBe(false);
    const next = reduce(boot, { type: "attempt", mode: 3 });
    expect(next.requested).toBeNull();
    expect(next.busy).toBe(false);
    expect(next.lastError!.code).toBe("mode-change-blocked");
    expect(next.lastError!.message).toContain("bootloader");
  });

  test("stock firmware disables mode change", () => {
    const stock = runtime({ compat: "stock-firmware" });
    expect(canSetMode(stock)).toBe(false);
    const next = reduce(stock, { type: "attempt", mode: 3 });
    expect(next.requested).toBeNull();
    expect(next.lastError!.message).toContain("stock");
  });

  test("unsupported firmware disables mode change", () => {
    expect(canSetMode(runtime({ compat: "unsupported" }))).toBe(false);
  });

  test("an unknown compat still allows an attempt — the attempt is the probe", () => {
    expect(canSetMode(runtime({ compat: "unknown" }))).toBe(true);
  });

  test("an attempt sets requested, clears confirmed and raises busy", () => {
    const next = reduce(withConfirmation(), { type: "attempt", mode: 2 });
    expect(next.requested).toEqual({ mode: 2 });
    expect(next.confirmed).toBeNull();
    expect(next.busy).toBe(true);
    expect(next.lastError).toBeNull();
  });

  test("a second attempt while busy is refused", () => {
    const busy = runtime({ busy: true });
    const next = reduce(busy, { type: "attempt", mode: 3 });
    expect(next.requested).toBeNull();
    expect(next.lastError!.code).toBe("mode-change-blocked");
  });

  test("an invalid mode is refused without touching requested", () => {
    for (const mode of [4, 8, -1, 256]) {
      const next = reduce(runtime({ requested: { mode: 2 } }), { type: "attempt", mode });
      expect(next.requested).toEqual({ mode: 2 });
      expect(next.busy).toBe(false);
      expect(next.lastError!.code).toBe("invalid-mode");
    }
  });

  test("canSetMode is false with no device even on a runtime link", () => {
    expect(canSetMode(base({ link: "runtime", device: null }))).toBe(false);
  });

  test("settle clears busy without confirming", () => {
    const next = reduce(runtime({ requested: { mode: 3 }, busy: true }), { type: "settle" });
    expect(next.busy).toBe(false);
    expect(next.confirmed).toBeNull();
  });

  test("a failure clears busy and any confirmation", () => {
    const next = reduce(withConfirmation({ busy: true }), { type: "fail", code: "write-failed", message: "no" });
    expect(next.busy).toBe(false);
    expect(next.confirmed).toBeNull();
    expect(next.lastError).toEqual({ code: "write-failed", message: "no" });
  });
});

describe("preferences in the reducer", () => {
  test("hydrate restores a non-stock request", () => {
    const next = reduce(base(), { type: "hydrated", prefs: { lastMode: 7, showAdvanced: true, windowBounds: null } });
    expect(next.requested).toEqual({ mode: 7 });
    expect(next.prefs.showAdvanced).toBe(true);
  });

  test("hydrate does not invent a request for the stock mode", () => {
    const next = reduce(base(), { type: "hydrated", prefs: { lastMode: 0, showAdvanced: false, windowBounds: null } });
    expect(next.requested).toBeNull();
  });

  test("a prefs patch updates requested and the prefs together", () => {
    const next = reduce(base(), { type: "prefs", patch: { lastMode: 5 } });
    expect(next.prefs.lastMode).toBe(5);
    expect(next.requested).toEqual({ mode: 5 });
  });

  test("an invalid lastMode patch is ignored entirely", () => {
    const next = reduce(runtime({ requested: { mode: 2 } }), { type: "prefs", patch: { lastMode: 4 } });
    expect(next.prefs.lastMode).toBe(0);
    expect(next.requested).toEqual({ mode: 2 });
  });

  test("window bounds round-trip through the reducer", () => {
    const bounds = { x: 10, y: 20, w: 420, h: 560 };
    const next = reduce(base(), { type: "prefs", patch: { windowBounds: bounds } });
    expect(next.prefs.windowBounds).toEqual(bounds);
  });
});

describe("identity and purity", () => {
  test("clearError is a no-op when there is nothing to clear", () => {
    const state = runtime();
    expect(reduce(state, { type: "clearError" })).toBe(state);
  });

  test("reducing never mutates the input", () => {
    const state = withConfirmation();
    const snapshot = JSON.stringify(state);
    for (const action of ACTIONS) reduce(state, action);
    expect(JSON.stringify(state)).toBe(snapshot);
  });

  test("the reducer is deterministic", () => {
    const state = runtime({ requested: { mode: 3 } });
    for (const action of ACTIONS) {
      expect(reduce(state, action)).toEqual(reduce(state, action));
    }
  });
});
