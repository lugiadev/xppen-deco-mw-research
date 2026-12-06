import { afterEach, describe, expect, test } from "bun:test";

import { buildModeReport } from "../protocol/index";
import { MOCK_BOOTLOADER_PATH, MOCK_OUTPUT_REPORT_BYTE_LENGTH, MOCK_RUNTIME_PATH, MockTransport, VirtualClock, releaseAllClocks } from "./mock";
import { TransportError } from "./types";

/**
 * Read until `count` reports have arrived, with the virtual clock advanced by the
 * caller.
 *
 * The read must never be left outstanding when the test ends: `handle.read` parks on a
 * `VirtualClock` timer, and once the test stops advancing that clock the promise can
 * never settle. An un-awaited task then keeps the bun process alive forever, which is
 * exactly how this file used to hang after reporting 13 passes.
 *
 * Two guards, because one is not enough: the caller must await `task`, and the task
 * itself gives up after `deadlineMs` of virtual time.
 */
// A reader parked on the virtual clock when a test ends keeps the process alive.
// Releasing every clock between tests makes the file exit deterministically.
afterEach(() => {
  releaseAllClocks();
});

async function collect(
  transport: MockTransport,
  handle: { read: (ms: number) => Promise<Uint8Array | null> },
  count: number,
  timeoutMs = 50,
  deadlineMs = 5000,
) {
  const stamps: number[] = [];
  const reports: Uint8Array[] = [];
  const start = transport.clock.now();
  const task = (async () => {
    for (let i = 0; i < count; i += 1) {
      if (transport.clock.now() - start > deadlineMs) break;
      const bytes = await handle.read(timeoutMs);
      if (bytes === null) continue;
      stamps.push(transport.clock.now());
      reports.push(bytes);
    }
    // Release the parked read so nothing is left awaiting a clock that will not move.
    await handle.close?.();
  })();
  return { task, stamps, reports };
}

function deltas(stamps: number[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < stamps.length; i += 1) out.push(stamps[i]! - stamps[i - 1]!);
  return out;
}

describe("VirtualClock", () => {
  test("sleepers resolve at their exact due time", async () => {
    const clock = new VirtualClock(100);
    const seen: number[] = [];
    void clock.sleep(5).then(() => seen.push(clock.now()));
    void clock.sleep(15).then(() => seen.push(clock.now()));
    await clock.advance(20);
    expect(seen).toEqual([105, 115]);
    expect(clock.now()).toBe(120);
  });

  test("a zero sleep resolves without a timer", async () => {
    const clock = new VirtualClock();
    await clock.sleep(0);
    expect(clock.pending).toBe(0);
  });

  test("advancing past a timer runs the work it queued", async () => {
    const clock = new VirtualClock();
    const trail: number[] = [];
    void (async () => {
      trail.push(clock.now());
      await clock.sleep(10);
      trail.push(clock.now());
      await clock.sleep(10);
      trail.push(clock.now());
    })();
    await clock.advance(30);
    expect(trail).toEqual([0, 10, 20]);
  });
});

describe("mock device", () => {
  test("absent means no device is listed and nothing can be opened", async () => {
    const transport = new MockTransport({ clock: new VirtualClock(), scenario: "absent" });
    expect(await transport.list()).toEqual([]);
    await expect(transport.open(MOCK_RUNTIME_PATH)).rejects.toThrow(TransportError);
  });

  test("bootloader enumerates with PID 0xFFF1 and never streams", async () => {
    const clock = new VirtualClock();
    const transport = new MockTransport({ clock, scenario: "bootloader" });
    const devices = await transport.list();
    expect(devices).toHaveLength(1);
    expect(devices[0]!.productId).toBe(0xfff1);
    expect(devices[0]!.path).toBe(MOCK_BOOTLOADER_PATH);

    const handle = await transport.open(MOCK_BOOTLOADER_PATH);
    let result: Uint8Array | null | "pending" = "pending";
    void handle.read(50).then((bytes) => {
      result = bytes;
    });
    await clock.advance(49);
    expect(result).toBe("pending");
    await clock.advance(2);
    expect(result).toBeNull();
  });

  test("runtime declares the vendor collection and its report lengths", async () => {
    const transport = new MockTransport({ clock: new VirtualClock() });
    const [device] = await transport.list();
    expect(device!.vendorId).toBe(0x28bd);
    expect(device!.productId).toBe(0x0936);
    expect(device!.usagePage).toBe(0xff0a);
    expect(device!.inputReportByteLength).toBe(12);
    expect(device!.outputReportByteLength).toBe(33);
    expect(MOCK_OUTPUT_REPORT_BYTE_LENGTH).toBe(33);
  });

  test("opening a path that is not present fails", async () => {
    const transport = new MockTransport({ clock: new VirtualClock() });
    await expect(transport.open(MOCK_BOOTLOADER_PATH)).rejects.toThrow(/is not present/);
  });

  test("mode 0 streams at ~211 Hz and mode 3 at ~1000 Hz", async () => {
    for (const [mode, expected] of [
      [0, 211],
      [3, 1000],
    ] as const) {
      const clock = new VirtualClock();
      const transport = new MockTransport({ clock, initialMode: mode });
      const handle = await transport.open(MOCK_RUNTIME_PATH);
      const { task, stamps } = await collect(transport, handle, 60);
      await clock.advance(600);
      await task;
      const list = deltas(stamps);
      const mean = list.reduce((a, b) => a + b, 0) / list.length;
      expect(Math.abs(1000 / mean - expected) / expected).toBeLessThan(0.02);
    }
  });

  test("0xB9 changes the cadence on a compatible device", async () => {
    const clock = new VirtualClock();
    const transport = new MockTransport({ clock, initialMode: 0 });
    const handle = await transport.open(MOCK_RUNTIME_PATH);
    await handle.write(buildModeReport(3));
    expect(transport.reportedMode).toBe(3);
    const { task, stamps } = await collect(transport, handle, 40);
    await clock.advance(200);
    await task;
    const mean = deltas(stamps).reduce((a, b) => a + b, 0) / (stamps.length - 1);
    expect(Math.abs(1000 / mean - 1000)).toBeLessThan(20);
  });

  test("0xB9 is accepted and ignored on stock firmware", async () => {
    const clock = new VirtualClock();
    const transport = new MockTransport({ clock, scenario: "stock-firmware" });
    const handle = await transport.open(MOCK_RUNTIME_PATH);
    await handle.write(buildModeReport(3));
    expect(transport.reportedMode).toBe(0);
    expect(transport.writes).toHaveLength(1);
  });

  test("0xB9 is accepted and ignored when the device silently ignores it", async () => {
    const clock = new VirtualClock();
    const transport = new MockTransport({ clock, ignoreVendorCommand: true });
    const handle = await transport.open(MOCK_RUNTIME_PATH);
    await handle.write(buildModeReport(2));
    expect(transport.writes).toHaveLength(1);
    expect(transport.reportedMode).toBe(0);
  });

  test("a stuck device reports at its own rate whatever is asked", async () => {
    const clock = new VirtualClock();
    const transport = new MockTransport({ clock, stuckMode: 2 });
    const handle = await transport.open(MOCK_RUNTIME_PATH);
    await handle.write(buildModeReport(3));
    expect(transport.reportedMode).toBe(2);
  });

  test("a write other than 0xB9 is recorded but changes nothing", async () => {
    const transport = new MockTransport({ clock: new VirtualClock() });
    const handle = await transport.open(MOCK_RUNTIME_PATH);
    const bogus = new Uint8Array(33);
    bogus[0] = 2;
    bogus[1] = 0xb0;
    bogus[2] = 7;
    await handle.write(bogus);
    expect(transport.reportedMode).toBe(0);
    expect(transport.writes).toHaveLength(1);
  });

  test("disconnect mid-read throws device-disconnected", async () => {
    const clock = new VirtualClock();
    const transport = new MockTransport({ clock });
    const handle = await transport.open(MOCK_RUNTIME_PATH);

    // Park a read on the virtual clock, then pull the device out from under it.
    const reading = handle.read(50);
    reading.catch(() => {}); // never unhandled; asserted below

    transport.disconnect();
    await clock.advance(10);

    // Asserted by hand rather than through `.rejects`, which wedged the reporter on a
    // promise that settles during a clock advance.
    let thrown: unknown = null;
    try {
      await reading;
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(TransportError);
    expect((thrown as TransportError).message).toMatch(/disconnected/);
  });

  test("a write to a disconnected device fails", async () => {
    const clock = new VirtualClock();
    const transport = new MockTransport({ clock });
    const handle = await transport.open(MOCK_RUNTIME_PATH);
    transport.disconnect();
    await expect(handle.write(buildModeReport(3))).rejects.toThrow(/gone/);
  });

  test("a closed handle refuses further reads", async () => {
    const transport = new MockTransport({ clock: new VirtualClock() });
    const handle = await transport.open(MOCK_RUNTIME_PATH);
    await handle.close();
    await expect(handle.read(10)).rejects.toThrow(/closed/);
  });

  test("writes are recorded as copies, not references", async () => {
    const transport = new MockTransport({ clock: new VirtualClock() });
    const handle = await transport.open(MOCK_RUNTIME_PATH);
    const frame = buildModeReport(3);
    await handle.write(frame);
    frame[2] = 0;
    expect(transport.writes[0]![2]).toBe(3);
  });
});
