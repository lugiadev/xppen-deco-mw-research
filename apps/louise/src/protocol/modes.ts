/**
 * The mode table from `apps/louise/CONTRACT.md`, transcribed once.
 *
 * Payload byte 2 is masked to bits 0..2 by the RC code cave: bit 2 is
 * "extrapolation OFF", bits 0..1 select the cadence. Mode 0 is the stock gate
 * (bit 2 clear, native cadence, no extrapolation) — see `extrapolation` below,
 * which is NOT derivable from the bit alone.
 */

/** The only vendor command this application may ever send. */
export const VENDOR_COMMAND = 0xb9;

/** Report ID of the vendor collection (MI_02, usage page 0xff0a). */
export const VENDOR_REPORT_ID = 0x02;

/** The RC cave does `and r2, r2, #7` before storing the selector. */
export const MODE_PAYLOAD_MASK = 0x07;

export type Mode = 0 | 1 | 2 | 3 | 5 | 6 | 7;

export interface ModeSpec {
  readonly mode: Mode;
  /** Cadence the firmware is expected to emit, from the contract table. */
  readonly rateHz: number;
  /** Bits 0..1 of the selector. */
  readonly cadenceBits: number;
  /** Bit 2 of the selector: 1 means extrapolation OFF. */
  readonly payload: number;
  /**
   * Not observable on the wire. Always rendered as `requested`, never
   * `confirmed`.
   */
  readonly extrapolation: boolean;
  readonly label: string;
}

function spec(mode: Mode, rateHz: number, extrapolation: boolean): ModeSpec {
  return {
    mode,
    rateHz,
    cadenceBits: mode & 0x03,
    payload: mode & MODE_PAYLOAD_MASK,
    extrapolation,
    label: mode === 0 ? `${rateHz} Hz (stock)` : `${rateHz} Hz`,
  };
}

export const MODE_TABLE: Readonly<Record<Mode, ModeSpec>> = Object.freeze({
  0: Object.freeze(spec(0, 211, false)),
  1: Object.freeze(spec(1, 250, true)),
  2: Object.freeze(spec(2, 500, true)),
  3: Object.freeze(spec(3, 1000, true)),
  5: Object.freeze(spec(5, 250, false)),
  6: Object.freeze(spec(6, 500, false)),
  7: Object.freeze(spec(7, 1000, false)),
});

/** Ascending, frozen. The order the UI renders the selector in. */
export const MODES: readonly Mode[] = Object.freeze([0, 1, 2, 3, 5, 6, 7]);

/** Mode 0 is the stock gate — the cadence a stock device sits at. */
export const DEFAULT_MODE: Mode = 0;

/**
 * Expected rate for a mode. Used by `measure/` and by the compat inference in
 * `app/`. Throws for a mode outside the table: an unknown mode is a
 * programming error, not a device condition.
 */
export function expectedRateHz(mode: number): number {
  const spec = MODE_TABLE[mode as Mode];
  if (!spec) throw new RangeError(`mode ${mode} is not in the mode table`);
  return spec.rateHz;
}

export function isMode(value: unknown): value is Mode {
  return typeof value === "number" && MODES.includes(value as Mode);
}

export function modeSpec(mode: number): ModeSpec {
  const spec = MODE_TABLE[mode as Mode];
  if (!spec) throw new RangeError(`mode ${mode} is not in the mode table`);
  return spec;
}

/**
 * Every mode whose expected rate sits within `tolerance` (a fraction) of `hz`.
 * Two entries mean the measurement cannot separate them — see
 * `measure/rateMeter.ts` for the 211/250 case.
 */
export function modesWithin(hz: number, tolerance: number): Mode[] {
  return MODES.filter((mode) => {
    const expected = MODE_TABLE[mode].rateHz;
    return Math.abs(hz - expected) <= Math.abs(expected) * tolerance;
  });
}
