---
id: XPD-RES-2026-12-06-p23-otd-comparison
kind: research
title: "Host versus firmware resampling: OpenTabletDriver's filter chain is where the arithmetic belongs, it is off by default, and the two osu! consumers that matter never see it"
scope: [resampling, filters, drivers, latency, otd, firmware, community]
lifecycle: active
reviewed: 2026-12-06
date: 2026-12-06
baseline: "9c4619b"
method: "public-source read of OpenTabletDriver 0.6.x (HEAD a755839), its official plugin registry across seven releases, the filter plugins it hosts, and osu-framework master; no device contact, no write"
evidence:
  - "static: .scratch/p10-community/OpenTabletDriver_OpenTabletDriver @ a755839 (branch 0.6.x) — OpenTabletDriver.Plugin/Output/{OutputMode,AsyncPositionedPipelineElement,PipelinePosition}.cs, OpenTabletDriver/Devices/DeviceReader.cs, OpenTabletDriver/InputDeviceTree.cs, OpenTabletDriver.Daemon/DriverDaemon.cs, OpenTabletDriver.Desktop/{Profiles/Profile,Interop/Timer/WindowsTimer,Binding/PressureRewriteFilter}.cs, OpenTabletDriver.UX/Windows/Tablet/TabletDebugger.cs"
  - "static: .scratch/tdflt — OpenTabletDriver/TabletDriverFilters @ depth 1: HawkuFilters/Smoothing.cs, HawkuFilters/NoiseReduction.cs, DevocubFilters/AntiChatter.cs"
  - "static: .scratch/voidpl — Kuuuube/VoiDPlugins @ depth 1: src/Filter/MeL/{Core/MLCore,Filter/MeLFilter,Interpolator/MeLAsync}.cs, src/Filter/Reconstructor/Reconstructor.cs"
  - "static: .scratch/temporal — shmkle/TemporalResampler @ depth 1: TemporalResampler/TemporalResampler.cs, README.md"
  - "static: .scratch/plugrepo — OpenTabletDriver/Plugin-Repository @ depth 1, Repository/0.5.0.0 … 0.6.8.0 (plugin names and versions)"
  - "static: .scratch/p10-community/hawku_TabletDriver — TabletDriverService/TabletFilterPeak.cpp, README.md"
  - "external: https://raw.githubusercontent.com/wiki/Kuuuube/VoiDPlugins/{MeL,MeLInterp,MeLFilter,Reconstructor}.md"
  - "external: https://github.com/ppy/osu-framework master — osu.Framework/Input/Handlers/Tablet/{OpenTabletDriverHandler,AbsoluteTabletMode}.cs, osu.Framework/Input/Handlers/InputHandler.cs"
  - "external: https://opentabletdriver.net/Wiki/FAQ/WindowsAppSpecific (osu! section, read 2026-12-06)"
  - "static: %LOCALAPPDATA%/OpenTabletDriver/Backup/hoverbridge-src/HoverBridgeResampler.cs — the resampler the owner's live profile runs"
  - "static: specs/devices/XHW-01-deco-mw.md §'Reconciliation: IT850B vs Deco M / Deco MW Report Format & Host OTD Config' — HoverBridge.HoverBridgeResampler at 1000.0 Hz on the live profile"
  - "static: specs/benches/XB-01-report-rate.md — 210.91 / 210.81 / 182.01 / 202.25 Hz, duplicate and jitter rows"
  - "static: specs/results/2026-12-06-p4-latency-decomposition/README.md — wire 4.7414 ms, host stack 0.52 ms, floor 5.25 ms"
  - "static: specs/results/2026-12-06-p3-motion-degradation/README.md — 14.12 % of slots absent in window C, 182.01 Hz information"
  - "static: specs/results/2026-12-06-p21-resample-algorithms/README.md — cursor-error and overshoot tables, emitter discipline, R4 refutation"
  - "static: specs/results/2026-12-06-p22-resample-feasibility/README.md — 28–73 cy/report, 0.21–0.84 %, ~72 B RAM, 250–900 B flash, 1.53 % of the FS frame"
  - "static: specs/results/2026-12-06-p10-community-firmware/README.md — no public XP-Pen/Ugee patch touches the digitiser link"
---

# Host versus firmware resampling, where each one can actually reach

Grades: **FACT** = read at a named path in a named tree, or closed by arithmetic on cited numbers;
**INFERENCE** = follows from facts with the assumption stated; **NOT MEASURED** = the instrument for it
does not exist on this bench, and the reason is given. Nothing here was run on the tablet.

## 0. Answer

**FACT — OTD's default path does no resampling at all.** A fresh profile is
`filters = new PluginSettingStoreCollection()` (`Profiles/Profile.cs`), so `outputMode.Elements` is
`[PressureRewriteFilter, BindingHandler]` and nothing else (`DriverDaemon.SetOutputModeElements`). With
no user-added element the chain is a matrix multiply and a `SetPosition` call. Added latency: **0 by
construction, NOT MEASURED in ms** — no capture above OTD's filters exists on this disk; `XB-01` was
taken *below* them by design.

**FACT — every resampler in the OTD ecosystem is a plugin, and every one of them is off until a user
turns it on.** The registry carried, across seven releases: `BezierInterpolator`, `SpringInterpolator`,
`jaaakb's ScuffedInter-Extrapolator`, `Temporal Resampler`, `MeL` / `MeL Async`, `OnTake's
Frenet-Serret Frame Predictor`, `Spectral Reconstructor`, `Reconstructor`, `HawkuFilters`,
`DevocubFilters`, `AbstractQbit's Radial Follow Smoothing`, `Adryzz's Custom Filter`,
`Tablet Debounce`, `Hover Distance Limiter`. Interpolation, prediction, smoothing, EMA and
reconstruction are all already implementable host-side; the firmware would be the *fourth*
implementation of an argument the host settled.

**FACT — the only resampler that adds latency on a tick is the async family, and at 1000 Hz that tick
costs half a millisecond, not a sample.** `AsyncPositionedPipelineElement` defaults to
`Frequency = 1000.0`, `Scheduler.Interval = 1000/f`, and holds exactly one `State` slot with no queue.
A report arriving at phase `δ` leaves on the next tick: added latency `(1−δ)·T`, mean `0.5·T` = **0.5 ms**
at the default. The same element in firmware that *brackets* two samples to interpolate pays **one
information period = 4.72 ms** — **9.4×** the host's tick, paid by every consumer of the device.

**FACT — the tick only exists when a plugin asks for it.** No default profile constructs one. This is
the whole of OTD's built-in "resampling": nothing, until a user installs a filter.

**Verdict: host-side, off by default, per-profile — and for this device, nowhere is a defensible
answer too.** Firmware resampling adds ≥ 4.72 ms before the wire if it interpolates, adds nothing but
overshoot if it extrapolates (`R4` refuted the direction-change gate), cannot be turned off without a
`device-write` cycle, and can only be *seen* by consumers that bypass OTD — which is the one consumer
group that also gets no benefit from any host-side work. §8 names the single case where firmware wins
and §9 the firmware lever that is actually worth a decision.

---

## 1. Method, versions, and what could not be reached

**FACT.** Trees cloned `--depth 1` into `.scratch/` and read at source: OTD `0.6.x` (`a755839`, the
branch `origin/HEAD` points at), `TabletDriverFilters`, `VoiDPlugins`, `TemporalResampler`,
`Plugin-Repository` (all seven release directories), `hawku_TabletDriver` (already on disk from P10).
osu-framework files were fetched raw from `master`. The owner's `HoverBridgeResampler.cs` was read from
the OTD backup directory. No repository, no artifact and no device was modified.

**NOT MEASURED.** OTD's own add to the latency budget, in milliseconds. `P4` measured up to the URB
completion (`f`) and named `f′` (completion → application) and `g` (application consumption) as
unmeasured; a daemon-side filter sits in `g`. Any claim that "OTD adds X ms" would be invented. What can
be said is arithmetic and shape: a passthrough stage is a matrix multiply; an async stage is bounded by
its own tick.

**NOT MEASURED.** Pre-0.6.3 plugin versions: the registry records names, versions and hashes, not
sources. Where a plugin's algorithm is quoted below it is because a source tree was read; where only the
name exists, it is named as a registry entry only.

**FACT.** `Deco MW.json` in this tree still declares `InputReportLength 14`, `OutputReportLength 33`,
`OutputInitReport ["ArAE"]`, `40640 × 25400`, `MaxPressure 8191`, and the parser branches on
`report.Length >= 12`; `XHW-01` negotiates `In = 12`. That contradiction is `XL-05` and is not this
dossier's business — but it fixes what the host is decoding: 12 B on `EP 0x83`, 200 counts/mm on the
wire, at 212 Hz (`P3`, `P21`).

## 2. Where the pipeline actually is

```
HID ReadFile (blocking, thread "…Device Reader", AboveNormal)        DeviceReader.Main
  └─ Parser.Parse(data)  → IDeviceReport                              XP_PenOffsetPressureReportParser
      └─ InputDeviceTree.HandleReport  [lock]                         one report at a time
          └─ OutputMode.Read → entryElement chain                     OutputMode.Read
              ├─ profile filters                      Internal        user order
              ├─ PressureRewriteFilter                PreTransform   always present, first in its group
              ├─ profile filters                      PreTransform (Raw)  user order
              ├─ OutputMode (this)                    transform       matrix multiply / area clip
              ├─ profile filters                      PostTransform (Pixels)
              └─ BindingHandler                       appended        buttons/keys
                  └─ OnOutput → Pointer.SetPosition → SendInput, then Flush  (synchronous pointer)
```

**FACT — the pipeline is synchronous and unbuffered, except where a plugin makes it otherwise.**
`HandleReport` holds a lock across `OutputMode.Read`; each element calls `Emit` inline. There is no
queue in the core, no ring, no lookahead. The only stage with time in it is an
`AsyncPositionedPipelineElement`, which stores one `State` and re-emits on a timer.

**FACT — `Raw` is an alias, not a separate stage.** `PipelinePosition.Raw = PreTransform` and
`Pixels = PostTransform` (`PipelinePosition.cs`), so a plugin declaring `Raw` — `TemporalResampler`,
`HoverBridgeResampler` — lands in the pre-transform group. Filter order within a position is decided by
the order in the user's settings file; the source says so in a remark, and calls it accidental in v0.6.

**FACT — the async base is where "resampling" comes from, and it is a hold, not an interpolation.**
`UpdateState` runs on the scheduler; `Consume` overwrites `State`. At `f = 1000` against a 212 Hz
device, each real sample is re-emitted ≈ 4.7 times. No new information, no new sample: a sample-and-hold
on a 1 ms grid. What the flag buys is a *uniform dispatch grid* downstream (the pointer call and the
game's poll), not a denser signal.

**FACT — the timer is a Windows multimedia timer, and non-integer rates fall off it.**
`WindowsTimer.IsSupportedNatively(interval)` requires `interval == (int)interval` and uses
`timeSetEvent`; anything else silently becomes `FallbackTimer`, a `ThreadPriority.AboveNormal` spin
thread that logs *"Expect high CPU usage. Please use 1000hz, 500hz, 250hz or 125hz instead."* The
`Frequency` setter logs the same list below 101 Hz. **A 212 Hz target is not on that list**; 250, 500 and
1000 are. That is the menu the ticket's three cadences map onto, and it is a menu chosen by the host.

**FACT — one built-in safety rail matters for any resampler.** `PenIsInRange()` is
`elapsed < max(3 ms, 1.5 × avg period)`; at 212 Hz the threshold is `7.08 ms`. An async element stops
emitting once no report has arrived inside that window, so it cannot extrapolate through a missing
report. Window C loses 14.12 % of its slots in runs of 2–25 periods (`P3`); this rail is why an OTD-side
resampler produces a *hold* there instead of a hallucination. The owner's own plugin extends that
deliberately and boundedly (§6).

## 3. The catalogue: what exists, what it does, what it costs

Latency column: `+T` = one async tick, `mean 0.5 ms` at `Frequency = 1000`; `+P` = one information
period, `4.72 ms` at 212 Hz. Every row is **off by default** — there is no row where that is not true.

| Plugin (registry name) | Family | Algorithm (source read) | Defaults | Added latency | Evidence |
| --- | --- | --- | --- | --- | --- |
| *(core, no plugin)* | passthrough | matrix transform, `Pointer.SetPosition` | — | **0** by construction | FACT, §2; ms **NOT MEASURED** |
| `Temporal Resampler` | async inter/extrapolator | per-axis Kalman (`KalmanVector2(4, …)`, 6 internal states) for velocity, then a constant-acceleration trajectory through the last three points with arc-length reparameterisation, re-emitted on the tick | Prediction Ratio `0.5`, Follow Radius `0`, Smoothing Latency `0`, Reverse EMA `1`, Maximize Frequency `true`, `Frequency 1000` | `(1−ratio)·P` = **2.36 ms** at 212 Hz by default; `0` at ratio `1.0` | FACT, `TemporalResampler.cs`; its own logger computes `(1−frameShift)/rps + 0.5/(F+extra·rps) + latency` |
| `HoverBridgeResampler` *(owner's fork of the above — same property set, same `TemporalResampler` log tag)* | async inter/extrapolator + hover bridge | same, plus: during a hover dropout with the tip up, glide along the last velocity with `exp` decay, only if the two preceding intervals were regular, never with the tip down | Bridge Decay `30 ms`, Max Bridge `60 ms`, rest as above | as above; bridge adds **≤ 60 ms** of manufactured motion *only* while hovering and only inside a dropout | FACT, owner's `HoverBridgeResampler.cs` |
| `MeL Async` / `MeLInterp` | async predictor | weighted least-squares polynomial (`Fit.PolynomialWeighted`), degree `Complexity`, evaluated at `t = now − oldest + offset` | Samples `20`, Complexity `2`, Weight `1.4`, offset `0`; wiki calls it "upscale report rate to specified target" | wiki: *"does not add any additional latency … except the computation itself that runs less than a millisecond"*; plus `+T` | FACT, `MLCore.cs`, wiki `MeLInterp` |
| `MeLFilter` | sync predictor | same core, evaluated at `Position` + offset `ms` | offset `0` recommended; positive predicts ahead | 0 at offset 0; a positive offset *removes* latency and *adds* overshoot | FACT, `MLCore.cs`, wiki `MeLFilter` |
| `Reconstructor` | inverse filter | algebraic inverse of an EMA: `x = (S − S₋₁)/w + S₋₁` | EMA Weight `0.5` | **0** (uses only the current sample); noise gain `1/w` = **2×** at default | FACT, `Reconstructor.cs`, wiki |
| `Hawku Smoothing Filter` | async smoother | EMA in mm-space; weight solved so the step response reaches 63 % at `Latency` | Latency `2 ms`; tooltip: *"lower than 4 ms isn't recommended… better to disable"*, *"recommended maximum for osu! is around 50 ms"* | ≈ `Latency` + `+T` = **2.5 ms** at default | FACT, `Smoothing.cs` |
| `Hawku Noise Reduction` | sync smoother | geometric median of a ring buffer, blended toward the target by a distance ratio | Buffer `10`, Threshold `0.5 mm`; tooltip: 10 at 133 RPS = **75 ms** max | window `10 × 4.72` = **47.2 ms** at 212 Hz (INFERENCE: linear scaling of a stated 133 RPS figure) | FACT, `NoiseReduction.cs` |
| `Devocub Antichatter` | async smoother + predictor | speed-gated smoothing `y=((x+ox)^(−s))·m+oy` plus a `1/cosh` prediction bump | Latency `~5–50 ms` by preset, Strength `2–3`, Multiplier `1`, OffsetY `1` | ≥ `Latency` at low speed, less as speed rises; plus `+T` | FACT, `AntiChatter.cs` |
| `BezierInterpolator` | interpolator | spline through raw points, midpoints as curve endpoints | registry entry only (0.5.0.0–0.6.0.0) | ≥ `+P`: a curve drawn between two points cannot precede the second | INFERENCE from the README description; **NOT MEASURED** |
| `SpringInterpolator` | interpolator | damped harmonic oscillator | Stiffness `1.5`, Damping `3.0`, StepSize `40` | ≥ `+P` and growing with damping | INFERENCE; **NOT MEASURED** |
| `Tablet Debounce`, `Hover Distance Limiter` | gates | hold/park input under a condition | — | held frames, by design | FACT, registry + Kuuuube READMEs |
| `TabletFilterPeak` *(Hawku driver, 2019)* | spike hold | if the step from the previous position exceeds `10` units, **hold the previous position** and reset the buffer | length `3`, threshold `10` | up to `+P` per suppressed jump | FACT, `TabletFilterPeak.cpp` |

**FACT — the ancestor already had the failure the ticket asks about.** `TabletFilterPeak` is an osu!
driver's answer to jitter: it *delays* the cursor whenever the pen moves more than 10 units between
reports. It cannot be tuned away from a jump; it either runs or it does not. That filter is the shape of
a firmware resampler: a policy baked below the user, chosen for the median user, paid for by everyone.

## 4. Where the latency lands, in one ledger

| Stage | Cost | Grade |
| --- | ---: | --- |
| digitiser sense → frame ready | `(0, 4.7414] ms` | **NOT MEASURED** (`P4` a) |
| USART2 serialisation 9 B @ 19200 | 4.6875 ms serial, 4.7414 observed period | **FACT** (`P4` b) |
| USB poll wait, `bInterval 1` | `[0, 1.0)` ms, mean 0.50 | **FACT** bound (`P4` e) |
| host stack to URB completion | 0.0130 / 0.0190 / 0.221 ms p50/p95/max | **FACT** (`P4` f) |
| OTD passthrough (parse, lock, matrix, `SetPosition`) | unmeasured; no time-based stage | **NOT MEASURED** (`P4` f′/g) |
| OTD async tick, `f = 1000` | mean 0.50 ms, max 1.0 ms | **FACT** arithmetic from `AsyncPositionedPipelineElement` |
| OTD bracketed interpolator | `+P` = 4.72 ms | **FACT** by construction; `P21` measured the consequence |
| OTD causal extrapolator, ratio 0.5 | residual `(1−0.5)·P` = 2.36 ms | **FACT** from its own formula |
| firmware bracketed resampler | `+P` = 4.72 ms **before** the wire, paid by every consumer | **FACT** by construction |
| firmware causal resampler | 0 buffered, but its predict-ahead must include an unobservable `≥ 5.25 ms` of transit | **INFERENCE** from `P4` floor |

**FACT.** `P4`'s realistic floor is **5.25 ms mean**, of which the wire is 90 %. Against that same
floor, the host's tick is **9.5 %** and a firmware interpolation is **90 %** — one wire period again,
paid a second time. There is no reading of these numbers under which buffering at the source is cheap.

## 5. The comparison, on the six axes the ticket names

**(a) Added latency — host wins, strictly.** The host already holds the report; its delay is a tick it
chose (`0.5 ms` mean at 1000 Hz) or nothing. The firmware must either hold a report until the next one
arrives to interpolate (`4.72 ms`) or guess forward. It cannot do the one thing the host can do: measure
when the report was *consumed* and extrapolate to that instant. The MCU knows sample times and its own
clock; it does not know the USB poll phase, the host's URB re-arm, the filter's tick, or the game's
frame boundary. A firmware extrapolation therefore carries a `≥ 5.25 ms` unmodelled horizon, while the
host's horizon is bounded by its own tick.

**(b) Information content — a tie at zero.** Neither creates a sample. At 212 Hz nominal, 210.81 Hz
measured (window B) and 182.01 Hz measured (window C), a 1000 Hz stream carries 212 Hz of information,
4.73 duplicates per real sample (`R10`). The only question either implementation can answer is *where on
the path between the last two measurements is the pen now*, and `P21` priced that at
**0.10–2.36 mm of cursor error** in smooth motion, going **net negative at a hard reversal below
1000 mm/s** (400 mm/s: −1.168 mm lag, +1.411 mm overshoot). Both implementations earn the same number,
because they run the same arithmetic on the same reports.

**(c) Who benefits — this is decisive, and it splits three ways.**

| Consumer | Gets OTD daemon filters? | Gets firmware resampling? |
| --- | --- | --- |
| osu!stable / any app using the OS pointer (OTD `AbsoluteMode` → `SendInput`) | **yes**, per-profile, toggleable | yes, unavoidably |
| osu!lazer | **no** — see below | yes, unavoidably |
| a program opening `\\?\hid#vid_28bd&pid_0936` itself | **no** | yes |

**FACT — lazer embeds OTD as a library and builds a bare output mode.** `OpenTabletDriverHandler`
calls `TabletDriver.Create()`, listens to `DeviceReported`, and assigns
`device.OutputMode = new AbsoluteTabletMode(this)`; `AbsoluteTabletMode` is an `AbsoluteOutputMode`
subclass with a `Pointer` and nothing else, so `Elements` stays empty, `Passthrough` stays `true`, and
**no filter element is ever constructed**. Every resampler named in §3 is invisible to lazer. Its
`SetPosition` and `SetPressure` `enqueueInput` into `InputHandler.PendingInputs`, a
`ConcurrentQueue` drained by `CollectPendingInputs` once per frame — so at a 240 Hz frame, ~3 of every
4 reports of a 1000 Hz stream are superseded before they are applied (**INFERENCE** from
`InputHandler.cs` + `OpenTabletDriverHandler.cs`; the per-frame drain is the mechanism, not a
measurement).

**(d) Testability — host wins, and this is not close.** A host filter is a JSON entry with
`"Enable": true/false`, per profile, per tablet, reorderable, and A/B-able in one session; its settings
are logged on load (`DriverDaemon` writes `Filter Settings …`). `USBPcap` sees below all of it, which is
how `XB-01` captured the raw stream *underneath* the owner's resampler — a firmware change has no
equivalent: the only instrument below it is the same wire capture, and the only way to compare two
builds is two flashes.

**(e) Risk — host wins.** The `R4` result is the one that matters: a firmware "adaptive" predictor that
disables prediction on a direction change **cannot be built** — the turn cosine is `1.000` at the turn
and `−1.000` one slot later, so the gate fires after the damage. That leaves firmware with two honest
settings, always-on interpolation (latency) or always-on extrapolation (overshoot), neither of which a
user can decline. Host-side, the same failure is a checkbox and a slider, and the ecosystem has already
built the guard rails: `PenIsInRange`, `Reverse EMA` at `1.0` = no effect, `Prediction Ratio` at `0.0` =
"one rps of latency" instead of overshoot, `Max Bridge 60 ms` bounding the owner's hover glide.

**(f) Cost of being wrong — host wins.** A bad host filter costs a settings edit. A bad firmware
resampler costs a `device-write` (gate class `device-write`, `XD-02` unresolved for this unit until
recovery is established), on a device with **no public stock dump** (`XL-04`), whose updater IC `904` is
outside `xppen-tools`' dump support (`XL-07`). The asymmetry is total.

## 6. Does OTD already do this? Yes — and one instance is running on this machine right now

**FACT.** The live profile in `XHW-01` carries `Filters: HoverBridge.HoverBridgeResampler`,
`Frequency: 1000.0`, `hoverBridge: true`, `reverseSmoothing: 1.0`, `extraFrames: true`. Its source is a
fork of `TemporalResampler` with the Kalman + cubic trajectory intact and a bounded hover bridge added:
it bridges only while hovering (`pressure == 0` on the two previous samples), only when
`PenIsInRange()` is false (upstream would otherwise stop), only when the two preceding intervals were
regular (`< 1.5/rps`), and never longer than `Max Bridge`; during the bridge it forces
`Pressure = 0` so a glide can never be a stroke. That is a host-side resampler that has already
considered, and coded, the exact failure modes a firmware version would have no setting for.

**FACT — `P21`'s captures were taken below it.** All four `XB-01` pcap runs were `USBPcap` on
`EP 0x83`, underneath the resampler, the output mode and vmulti. So the measured 210.91 / 210.81 /
182.01 / 202.25 Hz are the *device's* rates, untouched by host resampling, which is exactly why they can
be used to price a host resampler and a firmware one with the same numbers.

**So: yes, on the OTD path the benefit is already available, and it is opt-in.** For the daemon/pointer
path, a firmware resampler would be a second implementation of a solved problem, upstream, with strictly
less information about the quantity that matters (time-to-consumption), gated behind a flash. It would
not help a single OTD user who cannot already help themselves with a checkbox.

## 7. What the tablet community actually uses

**FACT.** The osu!-facing tablet driver that predates OTD — Hawku's `TabletDriver` — says, in its own
README, *"This driver has not been updated for latest Windows versions! Please, use OpenTabletDriver."*
The lineage's own author points at OTD.

**FACT.** OTD's Windows app-specific FAQ treats filters as a remedy, not a default: for a shaky cursor it
says the shakiness is *"perfectly normal"* unless it is EMI, and *"if … you still wanna remove the
shakiness, try one of the many smoothing plugins that OpenTabletDriver and its community has to offer."*
The same page's osu! entry tells users to **disable** *"Map raw input to osu! window"* when driving the
game through OTD's `SendInput` pointer — the host is injecting mouse motion, not passing a device
through.

**FACT.** The upstream default is zero filters (`Profiles/Profile.cs`), and every plugin in §3 ships
disabled. The community's own tooltips state the cost in the parameter name: Hawku's smoother has a
property called **`Latency`**, its tooltip says below 4 ms *don't bother*, and it caps osu! use at
~50 ms; `Temporal Resampler` expresses its trade as *"one rps of latency"* → *"no added latency"*; `MeL`'s
wiki says its defaults are *"optimized for 250+ hz tablet devices with hardware smoothing"*.
**INFERENCE.** The community preference is legible from the artefacts: filters are opt-in, latency is
named as the price, and the ecosystem's response to a slow tablet is host-side prediction, never a
firmware resampler. No public XP-Pen/Ugee patch touches the digitiser link at all (`P10`: zero hits for
baud/UART strings across five projects) — the community changes the host, and changes firmware only where
a kernel-level lever exists.

**NOT MEASURED.** What fraction of osu! players run OTD versus a vendor driver versus raw HID. Reddit
JSON, DuckDuckGo and `grep.app` were unreachable from this bench (`P10` §1); download counters are not
accessible without the GitHub UI. Nothing here rests on a usage share, and nothing should.

## 8. Verdict

**Resampling belongs host-side, off by default, per profile.** Not because the algorithm is better there
(same arithmetic, same `P21` numbers), but because the host is the only place that knows *when the value
will be consumed*, and because every failure is reversible there with a checkbox. This is also where the
project's own rule puts it: `R10` requires a rate to name its instrument, and a user-toggleable filter
with a settings dump is an instrument; a flashed policy is a rumour.

**Firmware resampling belongs nowhere on this machine, with one labelled exception.** The exception is a
consumer that is (i) raw HID, (ii) on a host that cannot run a user-space filter, and (iii) not
modifiable. That is a closed appliance, a console, or another OS's stock HID class driver — not a
Windows box with OTD on it. Even there the honest recommendation is a host-side predictor where one can
be installed at all, because a firmware resampler buys `4.72 ms` of latency and zero bits of information
for the privilege. And note what the exception costs everyone else: firmware latency is paid by
**lazer**, by **osu!stable**, and by the **owner's own tuned profile** simultaneously, without any of
them opting in.

**If a firmware change is worth a decision on this device, it is not a resampler.** It is a **device-side
sample timestamp** in the report, which would let every host-side predictor drop the 1 ms URB
quantisation and the ~15 ppm host-vs-frame offset that `P3`/`P4` had to work around. That adds no
latency, invents no samples, and improves the resampler that already exists — and it is a report-format
change, so it needs its own record and its own gate before anyone writes a line of it.

## 9. What would change the verdict

1. **A measured OTD filter-path latency above the wire's own jitter.** If `f′`+`g`+tick were measured on
   this machine and came back above, say, 2 ms, the host's latency advantage narrows to nothing and the
   argument falls back to reversibility and testability alone. Instrument: a matched pair of captures,
   one above the filters (a hook or a debug build), one below (`USBPcap`).
2. **A firmware timestamp that beats host arrival time.** If reports carried a device-side tick, §8's
   "the host knows more" would need re-checking for the extrapolation case specifically.
3. **Evidence that a raw-HID consumer is the actual target.** If the aim is a closed host, §8's exception
   stops being an exception.
4. **A `P21` re-run showing a positive exchange at 500 Hz.** Today the bracketed family is a 250 Hz
   ceiling that only falls from there; a different result would reopen interpolation as a firmware
   candidate rather than a host one, but not change *where* it belongs.

## What this does not grant

No device operation, no write, no flash, no protection change, no hardware modification, no change to
any OTD profile or plugin on this machine. Results are evidence: implementation runs from an accepted
plan, never from a result. Nothing here authorises touching `XHW-01`, and the one firmware idea §8
raises (a device-side timestamp) is named as a decision candidate, not as work.
