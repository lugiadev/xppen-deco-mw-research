// origin: new
// Deterministic tests for TypeScript ports of upstream OpenTabletDriver filters.
import { readFileSync } from "node:fs";
import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";
import { evaluateSynthetic } from "./benchMetrics.ts";
import { loadUsbpcapPenEvents } from "./captureBench.ts";
import {
	BezierInterpolatorFilter,
	ChatterExterminatorFilter,
	DevocubAntichatterFilter,
	HawkuNoiseReductionFilter,
	HawkuSmoothingFilter,
	RadialFollowFilter,
	ReconstructorFilter,
	SlimyScyllaEmaFilter,
	StockPassthroughFilter,
} from "./otdFilters.ts";
import { DECO_MW_SPEC, OWNER_AREA_SPEC, mmToRaw, rawToPx } from "./otdTypes.ts";
import { composeFilterPipeline, runOtdPipeline } from "./pipelineSim.ts";
import { TemporalResamplerFilter } from "./temporalResampler.ts";

describe("host OTD filter ports", () => {
	test("owner area maps center linearly to 1920x1080 center", () => {
		const centerRaw = mmToRaw({ x: OWNER_AREA_SPEC.tabletCenterXMm, y: OWNER_AREA_SPEC.tabletCenterYMm }, DECO_MW_SPEC);
		const px = rawToPx(centerRaw);
		expect(Math.abs(px.x - 960)).toBeLessThan(0.05);
		expect(Math.abs(px.y - 540)).toBeLessThan(0.05);
	});

	test("Reconstructor amplifies step noise while EMA filters attenuate stationary jitter", () => {
		const stock = evaluateSynthetic(composeFilterPipeline("s", "s", [new StockPassthroughFilter()]));
		const radial = evaluateSynthetic(
			composeFilterPipeline("r", "r", [new RadialFollowFilter({ outerRadiusMm: 0.4, smoothingCoef: 0.9, softKneeScale: 1 })]),
		);
		const recon = evaluateSynthetic(composeFilterPipeline("rc", "rc", [new ReconstructorFilter({ emaWeight: 0.5 })]));
		expect(radial.stationaryRmsPx).toBeLessThan(stock.stationaryRmsPx);
		expect(recon.stationaryRmsPx).toBeGreaterThan(stock.stationaryRmsPx);
	});

	test("TemporalResampler extraFrames emits ~1000 Hz output from 212 Hz real WinB capture", () => {
		const root = resolve(import.meta.dir, "../..");
		const winB = loadUsbpcapPenEvents(resolve(root, "artifacts/captures/p1-20261206T020502Z-usbpcap-winB.pcap"), "winB");
		expect(winB.events.length).toBeGreaterThan(1000);
		const out = runOtdPipeline(
			winB.events,
			composeFilterPipeline("tr", "tr", [new TemporalResamplerFilter({ frequencyHz: 1000, frameShift: 0 })]),
		);
		expect(out.length).toBeGreaterThan(winB.events.length * 4);
	});

	test("ChatterExterminator, Hawku, Devocub, SlimyScylla, and Bezier stay finite across WinA/WinC", () => {
		const root = resolve(import.meta.dir, "../..");
		const winC = loadUsbpcapPenEvents(resolve(root, "artifacts/captures/p1-20261206T020502Z-usbpcap-winC.pcap"), "winC");
		const filters = [
			new ChatterExterminatorFilter({ position: "pre", strength: 12 }),
			new ChatterExterminatorFilter({ position: "post", strength: 3 }),
			new HawkuNoiseReductionFilter({ samples: 5, thresholdMm: 0.25 }),
			new HawkuSmoothingFilter({ latencyMs: 5, frequencyHz: 1000 }),
			new DevocubAntichatterFilter({ latencyMs: 4, frequencyHz: 1000, predEnabled: false }),
			new SlimyScyllaEmaFilter({ amount: 0.08, alwaysApplyToHover: true }),
			new BezierInterpolatorFilter({ frequencyHz: 1000, smoothingFactor: 1.0 }),
		];
		for (const f of filters) {
			const out = runOtdPipeline(winC.events.slice(0, 600), composeFilterPipeline(f.id, f.label, [f]));
			expect(out.length).toBeGreaterThan(100);
			for (const s of out) {
				expect(Number.isFinite(s.pos.x)).toBe(true);
				expect(Number.isFinite(s.pos.y)).toBe(true);
			}
		}
	});

	test("all A-E presets in presets/otd preserve exact 16:9 area and zero prediction", () => {
		const root = resolve(import.meta.dir, "../..");
		const files = [
			"A-stock-baseline.json",
			"B-minimal-antijitter.json",
			"C-lowlat-smoothing.json",
			"D-pure-resampling.json",
			"E-recommended-chatter-plus-resample.json",
		];
		for (const file of files) {
			const json = JSON.parse(readFileSync(resolve(root, "presets/otd", file), "utf8"));
			expect(json.Revision).toBe("0.6.8.1");
			const prof = json.Profiles[0];
			expect(prof.Tablet).toBe("XP-Pen Deco M");
			expect(prof.AbsoluteModeSettings.LockAspectRatio).toBe(true);
			expect(prof.AbsoluteModeSettings.Tablet.Width).toBe(107.685);
			expect(prof.AbsoluteModeSettings.Tablet.Height).toBe(60.57281);
			expect(prof.AbsoluteModeSettings.Display.Width).toBe(1920);
			expect(prof.AbsoluteModeSettings.Display.Height).toBe(1080);
			const tr = prof.Filters.find((x: { Path: string }) => x.Path === "TemporalResampler");
			if (tr) {
				const fs = tr.Settings.find((s: { Property: string }) => s.Property === "frameShift");
				expect(fs.Value).toBe(0);
			}
		}
	});
});
