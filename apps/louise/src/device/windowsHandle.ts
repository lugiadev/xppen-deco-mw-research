/**
 * One open HID handle on Windows.
 *
 * Reads use overlapped I/O with a manual-reset event so a timeout is a real
 * timeout: on WAIT_TIMEOUT the pending transfer is cancelled with `CancelIoEx`
 * and drained with `GetOverlappedResult(..., bWait = TRUE)` before the buffers
 * are reused. Returning `null` from `read()` therefore means "nothing arrived
 * in this window", never "something broke".
 */

import { ptr } from "bun:ffi";

import { TransportError, type HidHandle, type ReportIdConvention, type WriteMethod } from "./types";
import {
  ERROR_IO_PENDING,
  OVERLAPPED_BYTES,
  OVERLAPPED_EVENT_OFFSET,
  WAIT_OBJECT_0,
  WAIT_TIMEOUT,
  loadWin32,
  readU32,
  writeU32,
  writeU64,
} from "./win32";

const WRITE_TIMEOUT_MS = 2000;
/** ERROR_DEVICE_NOT_CONNECTED, ERROR_INVALID_HANDLE, ERROR_GEN_FAILURE. */
const DISCONNECT_ERRORS = new Set([1167, 6, 31]);

function isInvalid(handle: bigint | number | null): boolean {
  return handle === null || handle === 0 || handle === 0n || handle === 0xffffffffffffffffn;
}

export interface Win32HandleOptions {
  path: string;
  handle: bigint;
  inputReportByteLength: number;
  outputReportByteLength: number;
  reportId: ReportIdConvention;
  writeMethod: WriteMethod;
}

export class Win32HidHandle implements HidHandle {
  readonly path: string;
  readonly outputReportByteLength: number;
  readonly inputReportByteLength: number;

  #handle: bigint;
  #event: bigint;
  #reportId: ReportIdConvention;
  #writeMethod: WriteMethod;
  #closed = false;
  #readBuffer: Uint8Array;
  #written: Uint8Array;

  constructor(options: Win32HandleOptions) {
    const { k32 } = loadWin32();
    const event = k32.CreateEventW(null, 1, 0, null) as bigint | number;
    if (isInvalid(event)) {
      k32.CloseHandle(options.handle);
      throw new TransportError("open-failed", `CreateEventW failed for ${options.path}`);
    }
    this.path = options.path;
    this.#handle = options.handle;
    this.#event = BigInt(event);
    this.inputReportByteLength = options.inputReportByteLength;
    this.outputReportByteLength = options.outputReportByteLength;
    this.#reportId = options.reportId;
    this.#writeMethod = options.writeMethod;
    this.#readBuffer = new Uint8Array(Math.max(options.inputReportByteLength, 64));
    this.#written = new Uint8Array(4);
  }

  /** The exact bytes this handle will hand to the kernel for a frame. */
  frameFor(report: Uint8Array): Uint8Array {
    const payload = this.#reportId === "prepended" ? report : report.subarray(1);
    let out: Uint8Array;
    if (payload.length >= this.outputReportByteLength) {
      out = payload.slice(0, this.outputReportByteLength);
    } else {
      out = new Uint8Array(this.outputReportByteLength);
      out.set(payload);
    }
    return out;
  }

  async write(report: Uint8Array): Promise<void> {
    this.#assertOpen("write");
    const { k32, hid } = loadWin32();
    const frame = this.frameFor(report);

    if (this.#writeMethod === "set-output-report") {
      const ok = hid.HidD_SetOutputReport(this.#handle, ptr(frame), frame.length);
      if (ok === 0) {
        throw new TransportError("write-failed", `HidD_SetOutputReport failed (${k32.GetLastError()})`);
      }
      return;
    }

    const bytes = this.#overlapped((ov, written) =>
      k32.WriteFile(this.#handle, ptr(frame), frame.length, ptr(written), ptr(ov)),
      WRITE_TIMEOUT_MS,
    );
    if (bytes === null) throw new TransportError("write-failed", "write timed out");
  }

  async read(timeoutMs: number): Promise<Uint8Array | null> {
    this.#assertOpen("read");
    if (!(timeoutMs > 0)) return null;
    const { k32 } = loadWin32();
    const buffer = this.#readBuffer;
    const bytes = this.#overlapped(
      (ov, read) => k32.ReadFile(this.#handle, ptr(buffer), buffer.length, ptr(read), ptr(ov)),
      timeoutMs,
    );
    if (bytes === null) return null;
    if (bytes === 0) return null;
    return buffer.slice(0, bytes);
  }

  async close(): Promise<void> {
    if (this.#closed) return;
    this.#closed = true;
    const { k32 } = loadWin32();
    k32.CloseHandle(this.#event);
    k32.CloseHandle(this.#handle);
    this.#event = 0n;
    this.#handle = 0n;
  }

  #assertOpen(what: string): void {
    if (this.#closed) throw new TransportError("closed", `handle ${this.path} is closed (${what})`);
  }

  /**
   * Runs one overlapped call. Returns the transferred byte count, or `null`
   * when the wait timed out and the transfer was cancelled.
   */
  #overlapped(call: (overlapped: Uint8Array, transferred: Uint8Array) => bigint | number, timeoutMs: number): number | null {
    const { k32 } = loadWin32();
    const overlapped = new Uint8Array(OVERLAPPED_BYTES);
    writeU64(overlapped, OVERLAPPED_EVENT_OFFSET, this.#event);
    k32.ResetEvent(this.#event);
    writeU32(this.#written, 0, 0);

    const ok = Number(call(overlapped, this.#written));
    if (ok !== 0) return readU32(this.#written, 0);

    const error = Number(k32.GetLastError());
    if (error !== ERROR_IO_PENDING) {
      if (DISCONNECT_ERRORS.has(error)) {
        throw new TransportError("device-disconnected", `device vanished (error ${error})`);
      }
      throw new TransportError("read-failed", `overlapped call failed with ${error}`);
    }

    const wait = Number(k32.WaitForSingleObject(this.#event, Math.max(1, Math.ceil(timeoutMs))));
    if (wait === WAIT_TIMEOUT) {
      k32.CancelIoEx(this.#handle, ptr(overlapped));
      // Drain until the cancellation has actually completed before the caller
      // reuses the buffers.
      k32.GetOverlappedResult(this.#handle, ptr(overlapped), ptr(this.#written), 1);
      return null;
    }
    if (wait !== WAIT_OBJECT_0) {
      k32.CancelIoEx(this.#handle, ptr(overlapped));
      k32.GetOverlappedResult(this.#handle, ptr(overlapped), ptr(this.#written), 1);
      throw new TransportError("read-failed", `WaitForSingleObject returned ${wait}`);
    }

    const completed = k32.GetOverlappedResult(this.#handle, ptr(overlapped), ptr(this.#written), 0);
    if (Number(completed) === 0) {
      const reread = Number(k32.GetLastError());
      if (DISCONNECT_ERRORS.has(reread)) {
        throw new TransportError("device-disconnected", `device vanished (error ${reread})`);
      }
      throw new TransportError("read-failed", `GetOverlappedResult failed with ${reread}`);
    }
    return readU32(this.#written, 0);
  }
}

export { isInvalid };
