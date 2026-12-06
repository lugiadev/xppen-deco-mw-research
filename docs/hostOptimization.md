# Beyond Firmware: Host-Side Input Optimization (XP-Pen Deco MW)

> **Scope and hardware state:** The XP-Pen Deco MW (`IT850B`, hardware unit `XHW-01`, MI_02 12-byte interface) remains on **original stock firmware**. No firmware patches, DFU transfers, or device clock writes are performed in Phase II. All host-side optimizations run strictly inside **OpenTabletDriver (OTD) 0.6.8.1** on Windows for **osu!lazer** (`180 Hz` display).

---

## 1. Executive Summary & Prior Firmware Constraints

Phase I reverse engineering (`P1`, `P23`, `TA2`, `P3`, `P4`, and the `K8` recovery) established the physical ceiling of the stock Deco MW digitizer (`XHW-01`, matched by OTD's `"XP-Pen Deco M"` 12-byte configuration):

- **Physical resolution & native cadence:** `203.2 × 127.0 mm` (`40640 × 25400` counts = `200 counts/mm`, `5080 LPI`), reporting at **`~211 Hz`** (`4.716 ms` median report period) on `EP 0x83`.
- **Stationary noise & quantization floor:** `WinA` static hover captures exhibit `noiseFloor = 2–3` raw counts (`0.010–0.015 mm`) and `79.35%` duplicate payloads (`longest run = 283`). Mapped onto the active `107.685 × 60.57281 mm -> 1920 × 1080 px` (`17.83 px/mm`) 16:9 area, stationary hover RMS jitter in unfiltered OTD is **`0.283 px`** (`p99 = 0.571 px`).
- **Hover dropouts (`WinC`):** Continuous hover sweeps drop `14.1%` of report slots (`2–25` consecutive slots) cleanly as OOR/idle gaps.
- **No heavy hardware EMA smoothing:** Unlike Wacom CTL/CTH tablets, stock `IT850B` firmware delivers raw/lightly filtered coordinates directly from the scan loop. Anti-hardware-smoothing filters (`Reconstructor`) therefore differentiate quantization noise rather than recovering hidden signal.
- **R10 Measurement Honesty:** Upsampling `211 Hz` HID reports to `~1000 Hz` host pointer events **does not** create new physical sensor samples. On a `180 Hz` display (`5.556 ms` refresh period), a `211 Hz` zero-order hold produces beat aliasing and staircase contour lag (`5.51 px` RMS zero-lag error on a `220 mm/s` circle). Pure non-predictive curve interpolation eliminates the inter-frame staircase (`2.04 px` RMS, `2.7×` reduction) in exchange for exactly one report period of geometric lookback delay (`+3.50 ms` on fast sweeps).

---

## 2. Competitive Legitimacy & Game Pipeline Rules

### 2.1 osu! Rules & Policy Compliance

Per upstream `ppy/osu-wiki` (`Rules/en.md`), gameplay modifications are strictly limited to authentic 1:1 user-driven pointer transforms:
- **Allowed / Benign:** Coordinate smoothing, anti-chatter deadening, EMA noise reduction, non-predictive curve interpolation (`Temporal Resampler` at `Prediction Ratio = 0.0`, `BezierInterpolator` at `Smoothing Factor = 1.0`, `Radial Follow`, `Chatter Exterminator`, `Hawku Filters`), and resolution/area mapping.
- **Rejected / Avoided for Ranked Play:**
  - **Predictive / extrapolative modes** (`Temporal Resampler` with `Prediction Ratio > 0`, `Devocub Prediction = on`, `Frenet-Serret Frame Predictor`, `MeL` positive prediction offset) manufacture synthetic future coordinates using velocity/acceleration models. Our benchmarks also prove they introduce severe overshoot (`43.8%–79.6%` on steps, `8.25–16.59 px` on 90° turns) and amplify stationary jitter (`0.37–2.10 px`).
  - **Unindexed local `Hover Bridge` fork:** Manufactures synthetic glide trajectory for up to `60 ms` during real tablet hover dropouts (`P4`/`Phase I` artifact). Removed from the live OTD installation (backup preserved locally).
  - **Drawing / non-gaming utilities (`Stroke Snapping`, `Slimy Scylla` Pulled String):** Intended for illustration or alter physical-to-cursor topology (`Stroke Snapping` snaps strokes together); `Slimy Scylla` also defaults `always_apply_to_hover = false` so hover aiming is bypassed.
  - Note: community thread `https://osu.ppy.sh/community/forums/topics/2254092` is behind a Cloudflare anti-bot challenge and could not be fetched directly; manual browser review is noted as an open item below.

### 2.2 Critical osu!lazer Input Conflict Warning (`OpenTabletDriverHandler`)

Inspecting upstream `ppy/osu-framework` (`OpenTabletDriverHandler.cs`, `PenHandler.cs`, `InputHandler.cs`) and local osu!lazer (`2026.1117.0-lazer`) configuration revealed an active pipeline hazard:
- `osu!lazer` ships an **embedded OpenTabletDriver instance** (`OpenTabletDriverHandler`) whose `Enabled` bindable defaults to `true`. In the active game configuration, `IgnoredInputHandlers` is empty (`""`).
- If osu!lazer's built-in **Tablet** handler remains enabled alongside external `OpenTabletDriver.Daemon.exe`, external daemon filters are **bypassed or overridden** (`P23`).
- **Required osu!lazer setting:** Disable **Settings -> Input -> Tablet** (internal OTD) inside osu!lazer (`IgnoredInputHandlers`) so osu!lazer consumes pointer events exclusively from external OTD (`WinInkAbsoluteMode` via `SDL3Window`/`PenHandler`, or `AbsoluteMode` via `SendInput`/`MouseHandler`), keeping `Raw Input` on or off per preference with `CursorSensitivity = 1.0` and `MapAbsoluteInputToWindow = False`.
- **Windows Ink vs `AbsoluteMode` (`SendInput`):** The owner's active profile intentionally uses `VoiDPlugins.OutputMode.WinInkAbsoluteMode` (`Sync: false`, `ForcedSync: false`) plus `WindowsInkButtonHandler` (`Eraser Tip`) and `SmoothScroll` bindings so both desktop/creative work and osu! function seamlessly. Note that OTD's Wiki FAQ (`WindowsAppSpecific`) recommends disabling Windows Ink primarily for `osu!stable` Raw Input; for `osu!lazer` with internal OTD disabled, either `WinInkAbsoluteMode` or pure `AbsoluteMode` works cleanly with external OTD filters.

---

## 3. Comprehensive Plugin Survey (`OpenTabletDriver/Plugin-Repository`)

All plugins below were audited from upstream source code and official `OpenTabletDriver/Plugin-Repository` manifests:

| Plugin | Maintainer / Version | Target OTD | Stage & Algorithm | Maintenance & License | Deco MW Suitability & Verdict |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Kuuube's CHATTER EXTERMINATOR** | `Kuuuube` `v1.1.1.0` | `0.6.0.0` | `PreTransform` (`SMOOTH`, counts) & `PostTransform` (`RAW`, px); degree-19 distance-gated EMA | Active (`2024-09`), `GPL-3.0` | **Approved (Profile B & E).** Zero added lag above chatter floor; $10\times$ (`RAW`) or $3.5\times$ (`SMOOTH`) noise drop. |
| **Temporal Resampler** | `shmkle` `v1.5.1` | `0.6.4.0` | `PreTransform` async (`1000 Hz`); arc-length quadratic trajectory + optional 6-state Kalman predictor (`frameShift`) | Active (`2025-06`), `GPL-3.0` | **Approved ONLY at `Prediction Ratio = 0.0` & `extraFrames = false` (Profile D & E).** Eliminates `211 Hz -> 180 Hz` staircase without extrapolation overshoot. |
| **Radial Follow Smoothing** | `AbstractQbit` `v0.3.0.0` | `0.6.0.0` | `PreTransform` (`mm`) or `PostTransform` (`px`); outer follow-leash + soft knee curve, `50 ms` idle reset | Active (`2026-09`), `GPL-3.0` | **Approved (Profile C).** Hard-bounds max cursor lag to `OuterRadius` (`0.25–0.35 mm`); preserves micro-movements. |
| **BezierInterpolator** | `AbstractQbit` `v0.3.1.0` | `0.6.0.0` | `PostTransform` async (`1000 Hz`); optional EMA + midpoint quadratic Bezier | Active (`2026-09`), `GPL-3.0` | **Approved Alternative (Profile D2).** Lowest circular contour RMS (`1.77 px`) & lowest jerk; requires `Frequency = 1000` due to upstream `alpha` scaling quirk (`Elapsed.TotalSeconds * Frequency / reportMsAvg`). |
| **HawkuFilters** (`Smoothing`, `Noise Reduction`) | `OpenTabletDriver` `v0.3.1.0` | `0.6.0.0` | `PreTransform`; geometric-median ring buffer / `1000 Hz` EMA (`THRESHOLD = 0.63`) | Legacy port (`2023-06`), `GPL-3.0` | **Viable baseline.** `Noise Reduction` (`buf=5, 0.25mm`) adds `0 ms` fast lag (`12 ms` slow ramp lag). |
| **DevocubFilters** (`Antichatter`) | `OpenTabletDriver` `v0.3.1.0` | `0.6.0.0` | `PreTransform` async (`1000 Hz`); inverse-power speed-gated EMA + optional `1/cosh` prediction | Legacy port (`2023-06`), `GPL-3.0` | **Not recommended.** At `4 ms` (`OffsetY=1, S=3`), crushes `0.35 mm` micro-moves (`64.8%`); `Prediction=on` adds `+15%` overshoot & `2.10 px` stat noise. |
| **Reconstructor** | `X9VoiD` `v0.4.1` | `0.6.1.0` | `PreTransform` sync; algebraic EMA inverse `((c - l) / w) + l` | Unmaintained (`2024-06`), `GPL-3.0` | **Rejected.** Stock Deco MW lacks matching hardware EMA; amplifies noise `2.3×` (`0.647 px`) and causes `79.6%` overshoot. |
| **MeL** | `X9VoiD` `v0.4.1` | `0.6.1.0` | `PreTransform` / async; sliding-window weighted least-squares polynomial | Unmaintained (`2024-06`), `GPL-3.0` | **Rejected.** Positive prediction offsets overshoot quantized `211 Hz` noise. |
| **Slimy Scylla** | `Kuuuube` `v0.1.8.0` | `0.6.8.0` | `PreTransform`; drawing EMA / MA / Pulled String (hover disabled by default) | Active (`2026-10`), `GPL-3.0` | **Rejected for osu!.** Designed for drawing (`Pressure > 0`); forces hover bypass unless overridden; `11.5 px` corner rounding. |
| **Spectral Reconstructor** | `Vestaia` `v1.1.5.0` | `0.6.7.0` | Async 4-sample spectral anti-chatter & resampler | Active (`2026-09`), **`SUL-1.0`** | **Excluded.** Non-commercial `SUL-1.0` license; 4-sample default buffering (`~19 ms` base delay). |
| **Frenet-Serret Predictor** | `make-42` `v1.1.0` | `0.6.7.0` | Extrapolative curve predictor | `2026-05`, `MIT` | **Rejected.** Pure cursor extrapolation (`PR`-style competitive and overshoot risks). |
| **ScuffedInter-Extrapolator** | `asrfggafgsdf` `v1.1.1` | `0.6.3.0` | Velocity/acceleration extrapolation | Stale (`2024-02`), **No license** | **Rejected.** Extrapolative + unmaintained + no upstream license file. |
| **SpringInterpolator** | `imkunet` `v0.2.0` | `0.6.0.0` | `PreTransform` async damped spring | Stale (`2022-01`), `GPL-3.0` | **Rejected.** Second-order spring oscillation / overshoot risk on sharp snaps. |
| **Stroke Snapping** | `nahkd123` `v1.1.0.0` | `0.6.6.0` | Stroke endpoint snapping | `2024`, `GPL-3.0` | **Rejected.** Drawing-assistance tool only. |

---

## 4. Offline Replay & Synthetic Benchmark Results

All filter ports ([otdFilters.ts](../scripts/host/otdFilters.ts), [temporalResampler.ts](../scripts/host/temporalResampler.ts)) and pipeline simulations ([pipelineSim.ts](../scripts/host/pipelineSim.ts)) were evaluated deterministically using:
1. **Synthetic ground-truth trajectories** (`212 Hz` + `0.35 ms` USB jitter + `2.2` raw-count hover noise on the exact `1920 × 1080` owner area, evaluated on a **`180 Hz` = `5.556 ms` display frame grid**).
2. **Real `P1` USBPcap captures** ([parseUsbpcap.ts](../scripts/bench/parseUsbpcap.ts), `winA` stationary, `winB` rapid drag, `winC` hover with real packet dropouts, `winD` mixed).

> **Metrological boundary (R10):** Values below measure host-side algorithmic response on synthetic ground truth and captured `WinA–D` USBPcap streams. End-to-end physical stylus-to-photon monitor latency was **not** measured (requires high-speed optical instrumentation).

### 4.1 Individual Filter Sweep (180 Hz Display Grid & Real Captures)

| Filter Candidate | Stat RMS (`px`) | 90° Turn (`px`) | Circle Lag (`ms`) | Slow `18 mm/s` Lag (`ms`) | Circle Contour RMS (`px`) | `0.35 mm` Micro (`%`) | Step Overshoot (`%`) | WinB Rate (`Hz`) | CPU (`us/rpt`) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `stock` (Baseline passthrough) | 0.283 | 0.54 | 2.25 | 2.5 | 5.51 | 99.9% | 0.02% | 210.9 | 0.20 |
| `chatter-smooth-s12` | **0.081** | **0.54** | **2.25** | **2.5** | 5.51 | **100.0%** | **0.00%** | 210.9 | 0.41 |
| `chatter-raw-s2` | **0.028** | **0.54** | **2.25** | 4.5 | 5.51 | **100.1%** | **0.00%** | 210.9 | 0.45 |
| `radial-tablet-r0.25` (`c=0.80, k=2`) | 0.088 | 3.32 | 3.50 | 11.0 | 5.50 | **100.0%** | 0.01% | 210.9 | 0.30 |
| `radial-tablet-r0.35` (`c=0.85, k=2`) | 0.074 | 3.10 | 4.00 | 14.0 | 5.50 | **100.0%** | 0.01% | 210.9 | 0.39 |
| `radial-tablet-default` (`1.0mm, c=0.95`) | 0.038 | 10.47 | 7.00 | 32.0 | 5.60 | 99.0% | 0.00% | 210.9 | 0.28 |
| `hawku-nr-b5-t0.25` | 0.120 | **0.54** | **2.25** | 12.0 | 5.51 | **100.0%** | 0.01% | 210.9 | 0.76 |
| `hawku-smooth-5ms` | 0.162 | 7.37 | 7.25 | 7.5 | 1.88 | 100.0% | 0.01% | 994.8 | 0.77 |
| `devocub-4ms-nopred` | 0.088 | 6.71 | 6.25 | 27.5 | 3.22 | **64.8%** | 0.00% | 994.8 | 1.12 |
| `devocub-15ms-pred` | **2.096** | 7.91 | 7.25 | 35.0 | 1.98 | **54.0%** | **+15.1% (1.2mm)** | 994.8 | 1.14 |
| `reconstructor-w0.5` | **0.647** | **16.59** | -2.25 | -2.5 | 5.64 | 99.8% | **79.60%** | 210.9 | 0.43 |
| `slimy-ema-a0.08` (`hover=true`) | 0.150 | 11.48 | 7.75 | 8.0 | 5.64 | 100.0% | 0.01% | 210.9 | 0.24 |
| `bezier-1000hz-s1` | 0.204 | 3.37 | 7.50 | 7.5 | **1.77** | **100.0%** | 0.02% | 994.8 | 0.93 |
| `tr-pr0.0-extra0` (`lat=0, rev=1`) | 0.242 | 2.06 | 5.75 | 7.5 | **2.04** | **100.0%** | 0.02% | 994.8 | 5.54 |
| `tr-pr0.0-extra1` (`extra=true`) | 0.242 | 2.06 | 5.75 | 7.5 | **2.00** | **100.0%** | 0.02% | 1205.4 | 6.56 |
| `tr-pr0.5-lat0` | 0.370 | 8.25 | 3.50 | 5.0 | 2.08 | 100.0% | **43.77%** | 1205.4 | 18.62 |
| `tr-pr1.0-lat0` | 0.516 | **16.59** | 1.00 | 3.0 | 2.32 | 100.0% | **79.60%** | 1205.4 | 18.52 |
| `tr-hoverbridge-pr0.5` (local fork) | 0.370 | 8.25 | 3.50 | 5.0 | 2.08 | 100.0% | **43.77%** | 1210.5 | 18.43 |

### 4.2 Five Candidate Profiles Compared (`A–E`)

| Profile | Filters (Exact Stage & Order) | Stat RMS (`px`) | 90° Turn (`px`) | Fast / Slow Lag (`ms`) | 180 Hz Contour (`px`) | Overshoot (`%`) | Micro `0.35 mm` (`%`) | Role |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| **A: Stock Baseline** | None (`Filters: []`) | 0.283 | **0.54** | **2.25 / 2.5** | 5.51 | 0.02% | 99.9% | Zero-filter reference; shows `5.51 px` ZOH staircase on 180 Hz sweeps. |
| **B: Minimal Anti-Jitter** | `Chatter Exterminator SMOOTH` (`S = 12`) | **0.081** | **0.54** | **2.25 / 2.5** | 5.51 | **0.00%** | **100.0%** | Lowest-latency option (`+0.00 ms` lag); eliminates hover rattle (`3.5×`) with zero corner distortion. |
| **C: Low-Latency Smoothing** | `Radial Follow Tablet` (`Outer=0.25mm, c=0.80, Knee=2`) | 0.088 | 3.32 | 3.50 / 11.0 | 5.50 | 0.01% | **100.0%** | Bounded max lag (`0.25 mm` leash) for softer hand tremor control without resampler delay. |
| **D: Pure Resampling** | `Temporal Resampler` (`1000 Hz, PR=0.0, Lat=0, Rev=1.0, extra=false`) | 0.242 | 2.06 | 5.75 / 7.5 | **2.04** | 0.02% | **100.0%** | Best single-plugin choice for 180 Hz contour fluidity (`2.7×` smoother circles, zero prediction). |
| **D2: Alternative Resampling** | `BezierInterpolator` (`1000 Hz, s=1.0`) | 0.204 | 3.37 | 7.50 / 7.5 | **1.77** | 0.02% | **100.0%** | Lowest display jerk (`1.64M px/s²` vs `2.77M` on `winC`), `+1.75 ms` slower than D. |
| **E: Recommended Active** | 1. `Chatter Exterminator SMOOTH` (`S=12`) -> 2. `Temporal Resampler` (`1000 Hz, PR=0.0, extra=false`) | **0.081** | **2.06** | **5.75 / 7.5** | **2.04** | **0.00%** | **100.0%** | **Best overall balance:** combines B's `0.081 px` quiet hover with D's `2.04 px` 180 Hz smoothness and **zero penalty** to corners, lag, or overshoot. |

Why **`Chatter Exterminator SMOOTH (S=12)`** goes **strictly before** **`Temporal Resampler (PR=0.0)`** in Profile **E**:
- Placing `Chatter Exterminator` in `PreTransform` Slot 1 lets its degree-19 gate see native `211 Hz` raw digitizer steps (`~2–4` count static noise vs `> 11` count real motion), quieting static noise before quadratic spline fitting (`statRms`: `0.242 -> 0.081 px`). Once moving faster than `~10.6 mm/s`, the gate stays wide open (`weight = 1.0`), adding **`0.00 ms`** lag or corner distortion beyond `Temporal Resampler` alone.
- Reversing the order or placing `Chatter Exterminator RAW` *after* `1000 Hz` upsampling would shrink per-tick movement `~4.7×`, causing slow sliders to fall under the chatter threshold.
- Setting `extraFrames = false` avoids redundant synchronous+async double emissions `< 0.1 ms` apart (`995 Hz` clean tick spacing vs `1205 Hz` irregular double-ticks).

---

## 5. Installed Plugins, Presets, Verification & Rollback

### 5.1 Verified Installed Plugin Releases (`%LocalAppData%\OpenTabletDriver\Plugins\`)

All four upstream ZIPs were downloaded from official `OpenTabletDriver/Plugin-Repository` URLs and verified byte-for-byte via SHA-256 before installation; the unindexed local `Hover Bridge` fork was removed from live `Plugins/` (full pre-change backup saved outside git).

| Plugin | Version | SHA-256 | Repository |
| :--- | :--- | :--- | :--- |
| **Temporal Resampler** | `1.5.1` | `b9214ab071166fbeb93ab067f7fadea929fe43c600ebe52d7cde50ff43b29f6b` | `https://github.com/shmkle/TemporalResampler` |
| **Kuuube's CHATTER EXTERMINATOR** | `1.1.1.0` | `0ea7be05183858e1e504bf0153dc8dd695321cd8a4708612fc98c23006129139` | `https://github.com/Kuuuube/Kuuube-s-CHATTER-EXTERMINATOR` |
| **AbstractQbit's Radial Follow Smoothing** | `0.3.0.0` | `d3f5b0200015e6e90948ee5d7870742ac28d82922cc745e9f1f78527e59f8160` | `https://github.com/AbstractQbit/AbstractOTDPlugins` |
| **BezierInterpolator** | `0.3.1.0` | `9e0e57bb1aad3ba4c17318e6f3bb7095bf20b17c5c711821a2e105d61bee4c44` | `https://github.com/AbstractQbit/AbstractOTDPlugins` |

Pre-existing owner plugins preserved intact: `Windows Ink` (`0.5.5`), `Smooth Scroll`, and `QuickTabletArea` (disabled).

### 5.2 Reproducible Presets (`presets/otd/` -> `%LocalAppData%\OpenTabletDriver\Presets\`)

All five presets preserve the active area (`107.685 × 60.57281 mm` @ `(103.03615, 60.26008)`, `0°`, `16:9` locked to `1920 × 1080`), `WinInkAbsoluteMode` output mode, and all pen/aux bindings:
- [A-stock-baseline.json](../presets/otd/A-stock-baseline.json)
- [B-minimal-antijitter.json](../presets/otd/B-minimal-antijitter.json)
- [C-lowlat-smoothing.json](../presets/otd/C-lowlat-smoothing.json)
- [D-pure-resampling.json](../presets/otd/D-pure-resampling.json)
- [E-recommended-chatter-plus-resample.json](../presets/otd/E-recommended-chatter-plus-resample.json) (**Active in `%LocalAppData%\OpenTabletDriver\settings.json`**)

### 5.3 Rollback & Switching Procedure

- **GUI switch:** OpenTabletDriver UX -> **File -> Load Settings...** -> pick any file in `%LocalAppData%\OpenTabletDriver\Presets\` -> **Apply** -> **Save**.
- **CLI rollback / switch (while daemon runs):**
  ```powershell
  & "E:\OpenTabletDriver-0.6.8.1_win-x64\OpenTabletDriver.Console.exe" loadsettings "$env:LOCALAPPDATA\OpenTabletDriver\Presets\A-stock-baseline.json"
  ```
- **Offline cold rollback (daemon stopped):** Copy any preset JSON (or the pre-Phase-II backup copy) over `%LocalAppData%\OpenTabletDriver\settings.json`.

---

## 6. Firmware vs. Host Optimization & Unresolved Questions

- **What firmware could never safely change on `XHW-01` vs. host filters:** Firmware modifications risked permanent bricking (`K8` recovery) for modest native timing margins around `~211 Hz`, whereas host-side OTD plugins safely adapt the `211 Hz` stream to the `180 Hz` display without touching flash, bootloader, or stock `IT850B` stability.
- **Unresolved items (not fabricated):**
  1. `https://osu.ppy.sh/community/forums/topics/2254092` could not be inspected automatically due to Cloudflare human verification.
  2. Live osu!lazer physical optical cursor-to-photon latency across Profiles A–E remains unmeasured in-game pending owner playtesting (with osu!lazer's internal **Tablet** toggle disabled).
