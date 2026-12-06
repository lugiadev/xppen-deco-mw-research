/**
 * Device layer contract. The app talks to `HidTransport` and nothing else, so
 * the mock and the Win32 implementation are interchangeable for tests and for
 * the demo.
 */

export type TransportErrorCode =
  | "unsupported-platform"
  | "transport-unavailable"
  | "device-not-found"
  | "device-disconnected"
  | "open-failed"
  | "read-failed"
  | "write-failed"
  | "closed";

export class TransportError extends Error {
  readonly code: TransportErrorCode;

  constructor(code: TransportErrorCode, message: string) {
    super(message);
    this.name = "TransportError";
    this.code = code;
  }
}

/** An enumerated HID interface. No filtering is applied by the transport. */
export interface RawDevice {
  /** Windows device interface path: `\\?\hid#vid_28bd&pid_0936...`. */
  path: string;
  vendorId: number;
  productId: number;
  product: string;
  manufacturer: string;
  /** Top-level collection usage page / usage, when the platform reports it. */
  usagePage: number | null;
  usage: number | null;
  /** Declared output report length in bytes, report ID included. */
  outputReportByteLength: number | null;
  /** Declared input report length in bytes, report ID included. */
  inputReportByteLength: number | null;
}

export interface HidHandle {
  readonly path: string;
  /** Bytes per output report the handle expects, report ID included. */
  readonly outputReportByteLength: number;
  /** Writes one output report. Resolves when the write completed. */
  write(report: Uint8Array): Promise<void>;
  /** Reads one input report; `null` on timeout. A timeout is not an error. */
  read(timeoutMs: number): Promise<Uint8Array | null>;
  close(): Promise<void>;
}

export interface HidTransport {
  list(): Promise<RawDevice[]>;
  open(path: string): Promise<HidHandle>;
}

/**
 * Which byte layout the kernel expects at the head of an output report.
 *
 * `prepended`  — the buffer starts with the report ID. Required when the
 *                descriptor declares report IDs, which this device's does
 *                (MI_02: input 12 bytes incl. ID, output 32 bytes incl. ID).
 * `absent`     — the buffer is payload only and the kernel supplies the ID from
 *                `HIDD_ATTRIBUTES`/the collection. Only correct for a
 *                descriptor that declares no report IDs at all.
 *
 * Default is `prepended`. It is exposed rather than hard-coded because it
 * cannot be settled offline: see `docs` in `windowsHid.ts`.
 */
export type ReportIdConvention = "prepended" | "absent";

/** Kernel path used to deliver the report. */
export type WriteMethod = "output-report" | "set-output-report";
