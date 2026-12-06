// origin: new — static cost of each architecture on the AT32F415, and the budget it is spent from.
//
// The budget is not a guess: EP 0x83 is a single transfer descriptor at bInterval 1, so at most one
// 12-byte report leaves per 1 ms frame, and 72 MHz / 1 kHz = 72 000 cycles are available inside a
// frame. Every architecture here costs under 200 cycles, which is 0.3 % of that budget. Compute is
// therefore NOT the constraint on any of these designs, and a comparison that ranks them by cycles
// is ranking rounding error. It is included because the brief asked and because the number settles
// the argument: nothing here needs the hardware FPU, and nothing here needs the 750-cycle service
// window renegotiated.
//
// Counts are hand-derived from reference/emit.c, statement by statement, and costed with the
// Cortex-M4 cycle figures below (no wait states; the AT32 runs flash with wait states at 72 MHz, so
// a real 1.5–2× multiplier applies to fetch, not to data). The ROM figures are `gcc -Os` sizes,
// printed by `make size` in the reference directory. All of it is static analysis: no device.

export type Op = "ldst" | "alu" | "mul" | "div" | "branch";

/** Cortex-M4, TRM cycle counts, no wait states. `div` is SDIV/UDIV: 2–12, 6 used as the mean. */
export const CYCLE: Record<Op, number> = { ldst: 2, alu: 1, mul: 1, div: 6, branch: 2 };

export interface ArchCost {
	id: string;
	/** Operations executed while building one report, per class. */
	ops: Record<Op, number>;
	/** Bookkeeping that runs once per digitiser frame rather than once per report. */
	perSampleOps: Record<Op, number>;
	/** Reports per frame at 1 kHz emission, used to amortise `perSampleOps`. */
	reportsPerSample: number;
	/** Persistent state, bytes: `scripts/emit/reference/emit_ref ram`, field sizes without padding. */
	ramBytes: number;
	/** Instructions in the compiled decision function, `gcc -Os -S`, whole function including cold paths. */
	staticInstr: number;
	note: string;
}

const Z = (): Record<Op, number> => ({ ldst: 0, alu: 0, mul: 0, div: 0, branch: 0 });

function cost(id: string, reportOps: Partial<Record<Op, number>>, sampleOps: Partial<Record<Op, number>>, ramBytes: number, staticInstr: number, note: string): ArchCost {
	return {
		id,
		ops: { ...Z(), ...reportOps },
		perSampleOps: { ...Z(), ...sampleOps },
		reportsPerSample: 4.7,
		ramBytes,
		staticInstr,
		note,
	};
}

const BUILD = { ldst: 12, alu: 4, branch: 2 }; // 6 halfword loads + 6 halfword stores, pointer tests

/** `staticInstr` and `ramBytes` are read from the reference build; the op counts are the hot path. */
export const COSTS: ArchCost[] = [
	cost("A-stock", { ...BUILD }, {}, 132, 21, "one 12-byte copy, no arithmetic"),
	cost("B-hold", { ...BUILD, alu: 8, branch: 4 }, {}, 108, 35, "copy + staleness test + duplicate suppression"),
	cost("C-interp", { ldst: 20, alu: 22, mul: 5, div: 5, branch: 6 }, { alu: 6, div: 1 }, 111, 130, "five lerps across two samples, one delay estimate per frame"),
	cost("D-predict", { ldst: 16, alu: 24, mul: 2, div: 2, branch: 8 }, { ldst: 4, mul: 2, div: 2 }, 132, 97, "two extrapolations clamped to ±B, velocity once per frame"),
	cost("E-hybrid", { ldst: 18, alu: 34, mul: 2, div: 2, branch: 12 }, { ldst: 6, mul: 4, div: 4 }, 132, 205, "D plus a three-mode selector and a consistency test"),
	cost("F-stamp", { ldst: 2, alu: 3 }, {}, 0, 8, "one shift, one mask, one halfword store; the flag rides in existing state"),
];

export interface Costed {
	id: string;
	cyclesPerReport: number;
	usPerReport: number;
	/** Percent of the 72 000 cycles in one 1 ms USB frame. */
	framePercent: number;
	ramBytes: number;
	staticInstr: number;
}

export function cyclesOf(c: ArchCost): number {
	let n = 0;
	for (const k of Object.keys(c.ops) as Op[]) n += c.ops[k] * CYCLE[k];
	for (const k of Object.keys(c.perSampleOps) as Op[]) n += (c.perSampleOps[k] * CYCLE[k]) / c.reportsPerSample;
	return n;
}

export function costed(): Costed[] {
	return COSTS.map((c) => {
		const cycles = Math.round(cyclesOf(c));
		return {
			id: c.id,
			cyclesPerReport: cycles,
			usPerReport: cycles / 72,
			framePercent: (cycles / 72_000) * 100,
			ramBytes: c.ramBytes,
			staticInstr: c.staticInstr,
		};
	});
}

if (import.meta.main) {
	for (const c of costed()) {
		console.log(
			`${c.id.padEnd(10)} ${String(c.cyclesPerReport).padStart(4)} cyc  ${c.usPerReport.toFixed(2)} µs  ${c.framePercent.toFixed(3)} % frame  ${String(c.staticInstr).padStart(4)} instr  RAM ${c.ramBytes} B`,
		);
	}
}
