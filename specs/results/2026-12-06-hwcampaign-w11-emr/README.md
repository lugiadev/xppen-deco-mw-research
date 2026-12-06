---
id: XPD-RES-2026-12-06-hwcampaign-w11-emr
kind: research
title: "EMR and AES/active-pen digitiser sampling: physical rate limits, native vs. interpolated rates, selectable modes, and measurement literature"
scope: [research, hardware, emr, aes, report-rate, digitiser, latency]
lifecycle: active
reviewed: 2026-12-06
date: 2026-12-06
evidence:
  - "static: specs/devices/XHW-01-deco-mw.md"
  - "static: specs/results/2026-12-06-campaign-w3-digitiser-protocol/README.md"
  - "static: specs/results/2026-12-06-hwcampaign-w8-hardware/README.md"
  - "static: specs/results/2026-12-06-hwcampaign-w10-altarch/README.md"
  - "external: US4878553A (Wacom, 1989) & EP0967566A2 / CN1246681A (Wacom, 1999) — EMR coil excitation, decay, and digital pressure timing"
  - "external: Wacom Serial Protocol IV / SD-510C Programmer's Manual (1992)"
  - "external: Project Patchouli RE documentation (patchouli.readthedocs.io) — Graphire, Intuos 3/4, X3, Hanvon HW0868, scan_optimization"
  - "external: Open-source tablet CFWs & tools — phibos/gaomon-s620-cfw, WillDevE/h420xfirmware, xCuri0/ic901_firmware_tool, alistair23/linux wacom_i2c.c, tabletvit / tabletfirmware.com / tablet.ears.cat"
  - "external: SevenPens DrawTab documentation (docs.thesevenpens.com) & Kuuube Buying Guide / Wacom Tablet Mastersheet"
  - "external: Hanvon Pentech HW0868/HW0808 datasheet, XP-Pen / Wacom / Huion / Veikk / Xencelabs / Himax HX85200 specs, USI & MPP specifications"
  - "external: Academic literature — Kim et al. (IEEE TIE 2018), Ng et al. (CHI 2014), Annett et al. (GI 2014), Kushnirenko et al. (HCII 2020), An et al. (ISSCC 2017 / JSSC 2018)"
---

# EMR and AES/active-pen digitiser sampling: physics, architecture, and real vs. advertised rates

Every claim below is labeled **FACT** (directly documented in a static repo artifact, datasheet, patent, source code, or cited measurement), **INFERENCE** (engineering deduction from documented parameters), or **NOT MEASURED** (not empirically verified on hardware here). No physical device was contacted, and no files under `artifacts/blobs/` or `artifacts/stock/` were modified.

---

## Summary

- **Binding physical constraint:** In a passive EMR digitiser, the fundamental hardware floor on native coordinate acquisition rate is the **analog per-coil dwell cycle** — specifically the time needed to pump energy into the pen's LC resonator (**TX burst**), wait for TX-coil flyback and pen tank ringdown decay (**settling / dead time** so consecutive loops do not bleed into one another), demodulate/integrate and **ADC-sample** each loop in the local tracking window (`5×5` to `7×7` loops on desktop tablets), plus the **pen telemetry window** for pressure, tilt, and switches. In two-chip tablets like the XP-Pen Deco MW (`XHW-01`), **downstream transport and DSP** often impose an even tighter practical ceiling: a `19,200` baud 8N1 UART caps 9–10 byte records at `192–213.3` records/s (`W3`, `W10`), while stock controllers/MCUs frequently add EMA smoothing and deadzones.
- **Is 200+ Hz genuinely native for this class?** **200–220 Hz native coordinate scanning is genuine for modern mid-range and pro EMR controllers** (consistent with Hanvon Pentech `HW0868`'s documented `220 dots/s` ceiling, Wacom's `200 Hz` Pro line since Intuos3/4, `240 Hz` on Wacom One `CTC-4110WL`, and `300 Hz` on Intuos Pro `PTK-x70`). However, **266–300–467 RPS claims on budget and non-Wacom mid-range tablets are frequently inflated by firmware interpolation/upsampling** (for example, Huion `L310` interpolates `233 Hz` native to `467 Hz` output; XP-Pen `G640` Rev A is reported to sample `~250 Hz` and upscale/interpolate to `266 RPS`) and masked by aggressive EMA/deadzone smoothing (`Veikk S640 V2`/`VO1060` dropping to `40 Hz`, `Huion H420X` EMA `~0.23–0.25`, `IC901` `lowPassIns`/`smoothingDeadzone`). Pushing passive EMR to `500–1,000 Hz` in community custom firmware (`gaomon-s620-cfw`, `h420xfirmware`, `tabletvit`) requires sacrificing ADC oversampling, full-grid or multi-axis simultaneity (alternating X and Y per USB frame), tilt/corner accuracy, or analog pressure resolution.
- **Are selectable sample rates common?** **No.** Modern consumer USB/Bluetooth tablets almost never expose a user- or host-selectable scan rate (`W3 §8` confirms `XHW-01` has zero rate or mode registers on its digitiser UART). Rate changes appear mainly in: (1) legacy serial tablets (Wacom `SD-510C` `100`/`205 pps`), (2) embedded I2C mobile EMR controllers (`W9013` sleep/variable-rate command), (3) wired vs. wireless or stylus-model fallbacks (`PTK-x70`, `Huion L310`, `AES` simultaneous touch), and (4) community custom firmwares (`ic901_firmware_tool`, `gaomon-s620-cfw`, `tablet.ears.cat`, `xstarry.dev`).

---

## 1. How EMR digitisers acquire a sample

### 1.1 Physical mechanism and coil-scan sequence

**FACT (patents & RE docs).** An electromagnetic resonance (EMR) tablet consists of two orthogonal layers of overlapping multi-turn PCB loop antennas (X and Y grids) backed by a magnetic shielding sheet (amorphous alloy or ferrite) to reject PCB eddy currents and concentrate flux upward (`US4878553A`, `docs.thesevenpens.com/drawtab/emr-position-detection.md`). Inside a passive battery-free stylus sits a ferrite-core inductor $L$ and capacitor $C$ forming a parallel resonant tank tuned around the controller's carrier frequency (typically `384–750 kHz`).

A single acquisition cycle has three distinct operational modes (`US4878553A`, `EP0967566A2`, `gaomon-s620-cfw`, Project Patchouli):

1. **Initial acquisition (global / all-coil scan):** When no pen is in range, the controller multiplexes across the entire X and Y loop array (or a coarse strided grid) to detect an echo above a noise threshold. On an `18×12`-inch or even small `17×20`-loop panel, scanning every loop sequentially yields slow hover-entry detection (`60–100 ms` inspection time in `HW0868`; `~81 Hz` for `17+20` coils at `300 µs/coil` per Patchouli `scan_optimization`).
2. **Localized tracking (sector scan):** Once locked, spatial locality lets the controller scan only a **5×5 or 7×7 coil window** centered on the last known peak (`US4878553A` uses `~10` loops around the peak; `ic901_firmware_tool.py` sets a `7×7` coil matrix; `gaomon-s620-cfw` scans **6 loops per axis** — 1 dummy warm-up loop + 5 data loops; Patchouli `scan_optimization` documents `5×5` or `7×7`).
3. **Sub-coil coordinate reconstruction:** Because loop pitch is coarse (typically `~5–8 mm`), the controller samples amplitudes across 3–5 adjacent loops near the peak and fits a parabola / 3-point quadratic (`US4878553A`, `gaomon-s620-cfw` `pentrack.c`) or ratio function (`atan2` / weighted centroid) to resolve physical positions to `2,540` or `5,080` LPI (`0.005 mm`). Tilt (`±60°`) is inferred from asymmetry between the main lobe and secondary/zero-crossing lobes on either side of the peak (`thesevenpens.com/drawtab/emr-tilt-detection.md`).

### 1.2 Per-loop sequence and documented real timings

**FACT (patents, datasheets, and open-source firmware).** Each coil-loop measurement follows a strict blocking analog sequence:

1. **TX Excitation:** An H-bridge or push-pull driver excites a loop at carrier frequency $f_c$ for $N_{\text{TX}}$ cycles so the pen's LC tank builds oscillation amplitude.
2. **Switch / Ringdown Settle (Dead Time):** The TX driver goes high-Z (or clamps/mutes the receiver) while TX-coil flyback decays and the pen settles into free oscillation.
3. **RX Demodulation & Integration:** An analog synchronous detector (quadrature mixer / rectifier + RC integrator) or envelope ADC captures the signal induced back from the pen's ringing LC tank into an RX coil.
4. **ADC Conversion & Reset:** The integrator output is digitized (or averaged over multiple bursts) and discharged before stepping the analog multiplexer to the next coil.

Documented real-world timings span four decades of hardware:

| Implementation / Reference | Carrier $f_c$ | Per-Loop TX / Settle / RX Timing | Tracking Loops / Frame | Telemetry / Pressure Method | Resulting Frame Period / Rate | Source & Claim Type |
|---|---|---|---|---|---|---|
| **Wacom `US4878553A` (1989 analog)** | `500 kHz` | `32 µs` TX + `32 µs` RX = `64 µs/cycle` × `7` repeats = **`448 µs/coil`** | `48` coils/axis global; `~10` coils/axis tracking | Phase/frequency shift of LC tank (variable $C$/$L$ ferrite core) | `~9 ms` tracking (~110 Hz inferred; `48`-coil global `~43 ms`) | `US4878553A` (`measured`/documented patent spec) |
| **Wacom `EP0967566A2` / `CN1246681A` (`W4023F`/`W6005S`, Intuos1/GD)** | `460.8` or `384.0 kHz` | TX `≥50 µs` to saturate tank; RX decay `~100 µs`; `4.4 µs` integrator clear + `2.2 µs` mute | Fixed TX burst + simultaneous X/Y RX in **`1.2 ms`** window | Digital ASK/OOK: `≥2.0 ms` charging (`≥512` carrier cycles) + `1.8 ms` (`12 bits × 150 µs/bit`) = **`3.8 ms`** | **`5.0 ms` (`200–203 pps`)** total frame | `EP0967566A2` / `CN1246681A` (documented patent timing) |
| **Wacom Graphire (`ET-0405`, `W4025S`)** | `750 kHz` | `~1 ms` shift-register `RES` reset + `~250 µs` sync pulse | X/Y coordinate + OOK bit train | Pen ASIC (`W4025S`) capacitive CDC, `8-bit` OOK via coil shorting | **`100 Hz`** USB report rate | Patchouli `WACOM_Graphire` & Kuuube Wacom sheet (RE/vendor spec) |
| **Hanvon `HW0868` AIO IC** | `167–667 kHz` (8 discrete steps) | Not published (`32 KiB` code, `92` configurable scan points, `<60 ms` analog / `<100 ms` digital pen detect) | Unknown subset of `92` points | Analog (`2048` lvl) or Digital (`MSP430`-class pen, e.g. XP-Pen X3 `8192` lvl) | **`220 dots/s` ceiling** | Hanvon Pentech datasheet & Patchouli `HW0868`/`XP-Pen_X3` (`vendor-claim` / RE) |
| **Gaomon S620 CFW (`emr.c`, `settings.h` on `GD32` `72 MHz`)** | Pen LC resonant (~`375–500 kHz`) | Cross-scan (Y-TX/X-RX, X-TX/Y-RX): `18` TX cycles + `18 µs` `settle_a` + `18 µs` `settle_b` + `12 MHz` ADC window = **`130 µs` fixed period/coil** (`24` TX + `27+30 µs` for global search) | `6` coils/axis (`1` dummy + `5` data = `~780 µs/axis`); **alternates X and Y per 1 ms USB frame** | Binary tip (`PRESSURE_GRADED=0`): 3-freq shift probed once every `6` frames; analog pressure lowers rate | **`1,000 Hz` USB** (`500 Hz` per-axis refresh) | `phibos/gaomon-s620-cfw` source code (`src/emr.c`, `src/settings.h`) (`measured`/open source) |
| **Huion H420X clean-room CFW (`GD32`)** | Pen resonant | `28` TX pulses + ADC sample; **`7` total coil reads per `1 ms` frame** | `1` Y-prep + `3` Y-data + `3` X-data (drops X-prep read!) | **Disabled** (no pressure, no tip switch, no pen buttons) | **`999.9 Hz`** (`0` gaps `>1.5 ms` over `214k+` reports) | `WillDevE/h420xfirmware` README (`measured` via OTD / clean-room FW) |
| **Samsung / Kim et al. EMR ROIC (2018 academic)** | `561.8 kHz` (`TX` adaptive charge pump) | Sequential / time-interleaved 9-bit `2 MS/s` flash-SAR ADC across `56×70` channels | Full `56×70` panel scan demonstrated | Active/EMR stylus resonance readout (`39.5 dB` SNR) | **`300 Hz` frame rate** | Kim et al., *IEEE Trans. Ind. Electron.* 65(6), 2018 (`measured` silicon) |

**FACT (pen telemetry overhead).** How the pen transmits pressure and button data strongly impacts frame budget (`docs.thesevenpens.com/drawtab/active-emr-vs-passive-emr.md`, `emr-pressure-detection.md`, Patchouli `WACOM_Intuos3`/`WACOM_Intuos4`):
- **Analog (FM/passive LC) pens** (e.g., legacy Wacom UD/SD, Huion `PW100`/`PW507`, XP-Pen `P01`/`PA1`, `gaomon-s620-cfw`) shift the tank's resonant frequency slightly under nib force (e.g. `~10–30 kHz` downward as pressure increases). Reading pressure requires exciting/probing at `2–3` frequencies or measuring phase drift across coil reads.
- **Digital (active-TX / powered-by-EMR) pens** (e.g., Wacom Graphire `W4025S`, Intuos3/4/5/Pro `W90xx`/3-PSK, XP-Pen `X3` with `MSP430F1121A`) rectify energy harvested during a multi-millisecond TX charging burst, run an internal ADC inside the pen, and modulate serial bits back via OOK, FSK, or 3-PSK (`~1.8–3.8 ms` per telemetry packet in `EP0967566A2`). That overhead explains why early Intuos tablets settled at `200 pps` (`5 ms` = `3.8 ms` telemetry + `1.2 ms` X/Y scan) and why `HW0868` documents `<60 ms` analog vs. `<100 ms` digital initial pen lock.

---

## 2. What physically limits EMR sample rate

**FACT & INFERENCE.** Sample-rate limits come from two stacked layers: the **physical analog front-end (AFE) floor** inside the digitiser ASIC/controller, and **system-level transport and DSP ceilings** downstream of acquisition.

| Constraint Factor | Physical / Circuit Mechanism | Quantitative Magnitude | Binding? |
|---|---|---|---|
| **1. TX energy build-up & LC ringdown / settling time** | Each coil needs enough TX cycles for pen tank voltage to stabilize (`≥50 µs` in `EP0967566A2`, `18–28` cycles in `GD32` CFWs), plus dead time (`settle_a + settle_b = 36–57 µs` in `gaomon-s620-cfw`; `~100 µs` RX decay in `EP0967566A2`) so the TX flyback and **previous-coil pen ringing** decay before the next coil is measured. | **`~130–300 µs` per coil loop** in single-channel sequential scans (`gaomon-s620-cfw` warns `<130 µs` causes coil-crossover position jumps from leftover ringing). | **PRIMARY BINDING PHYSICAL CONSTRAINT** (sets hard SNR/linearity floor per read). |
| **2. Antenna loop count & tracking geometry** | Total scan time scales linearly with coils scanned per frame. Full-grid scans take `(N_x + N_y) × t_coil` (`37 × 300 µs ≈ 11.1–12 ms` = `~81 Hz` even on a tiny `17×20` board); local sector tracking bounds it to `5×5` (`10` reads) or `7×7` (`14` reads) plus dummy prep reads. | `6+6 = 12` reads (`~1.56 ms`) in `gaomon-s620-cfw`; `7` reads (`<1 ms`) in `h420xfirmware`; `56×70` in mobile full-panel ROICs requires parallel ADCs. | **Co-binding with #1** unless hardware adds multi-channel RX parallelism (Wacom/XP-Pen ASICs run dual X+Y RX channels for `2×` speedup per Patchouli `scan_optimization`). |
| **3. Excitation frequency ($f_c$)** | Sets the carrier period ($1/f_c = 1.33–2.6 µs$ at `384–750 kHz`). Higher $f_c$ packs the same number of excitation cycles into fewer microseconds, but coil/shield losses, eddy heating, and FCC radiated emissions cap $f_c$ below `~1 MHz` (`HW0868` `167–667 kHz`, Graphire `750 kHz`). | `18` cycles = `45 µs` at `400 kHz` vs. `27 µs` at `667 kHz` (`~18 µs` saved/coil). **Note (`W8`):** `HW0868`'s `167–667 kHz` set is a carrier-tuning option for pen resonance matching, *not* a report-rate setting. | **Secondary** (modulates TX duration by tens of µs/coil, cannot break ringdown physics). |
| **4. ADC conversion & oversampling (`adcSampleCount`)** | Each coil read requires ADC sample-and-hold + averaging to hit `12–16` bit coordinate stability (5080 LPI across `~6 mm` pitch needs `>10` bits SNR). High-speed SAR ADCs (`2–12 MS/s`) convert in `<1 µs`, but stock firmware often averages tens of bursts (`IC901` `adcSampleCount ~50`). | `~0.1 ms` hardware ADC vs. **multi-ms** when `adcSampleCount` averages `~20–50` cycles (`ic901_firmware_tool.py`). | **Not physically binding at 1 MS/s+**, *unless* firmware mandates high `adcSampleCount` for hover jitter suppression. |
| **5. Pen telemetry (pressure / tilt / ID)** | Digital pen charging + ASK/3-PSK bit transmission (`3.8 ms` in `EP0967566A2`) or multi-frequency FM sweeps directly subtract from the frame budget. | `1.5–3.8 ms` per full digital pressure/ID cycle; dropping pressure in `h420xfirmware` is what frees the `1 ms` budget. | **Co-binding on full-featured frames** (coordinates + 8192/16384 pressure + tilt). |
| **6. Controller-to-MCU UART link (dual-chip tablets)** | In split architectures like `XHW-01` (`W3`, `W8`, `W10`), the digitiser ASIC streams fixed binary records over asynchronous UART (`19,200` baud 8N1 = `1,920 bytes/s`) with no hardware flow control. | At `19,200` baud, a 9-byte record takes `4.6875 ms` (`≤213.3` records/s); a 10-byte record takes `5.208 ms` (`≤192.0` records/s). | **HARD SYSTEM CEILING on `XHW-01`** regardless of whether the AFE scans faster (unverified on hardware). |
| **7. USB polling & firmware DSP** | USB Full-Speed Interrupt IN `bInterval = 1 ms` caps host polling at `1,000 Hz`. Stock firmware EMA/low-pass filters and anti-chatter deadzones (`IC901`, Veikk `40 Hz`, H420X) intentionally throttle *effective* coordinate updates far below USB rate. | `1.0 ms` USB floor; `40–166 Hz` effective in heavily filtered budget firmware. | **Caps host visibility / effective motion bandwidth.** |

**INFERENCE (binding constraint summary):** For **native sensor acquisition**, the binding physical constraint is the **analog coil-dwell + pen-ringdown + telemetry time budget** (`t_TX + t_settle + t_RX` per loop × loops in the tracking window + pressure/ID interrogation). As Project Patchouli (`scan_optimization`) notes, parallelizing X and Y RX channels allows two axes to be read concurrently during a shared TX burst (`2×` speedup), and adding more parallel RX front-ends could theoretically push native EMR above `1,000 Hz` — at linear silicon cost and power draw. On **split-MCU tablets like the Deco MW (`XHW-01`)**, however, `19,200` baud UART (`W3`) acts as an independent hard serial bottleneck near `~211–213` frames/s even before analog parallelism is considered.

---

## 3. AES / active-pen sampling architectures and comparison with EMR

**FACT (standards & vendor/RE docs).** Active Electrostatic (**Wacom AES**), Microsoft Pen Protocol (**MPP**), and Universal Stylus Initiative (**USI**) all eliminate the separate rear EMR coil PCB and instead share the display's **projected-capacitive (PCAP) ITO touch sensor grid** (`docs.thesevenpens.com/drawtab/aes.md`, `mpp.md`, `usi.md`). Inside the battery/supercap-powered stylus sits an active oscillator/transmitter driving an electrostatic AC waveform onto the conductive pen tip (typically `10–40 V` peak-to-peak in USI, compared with passive EMR reflection).

Because display driving (LCD/OLED `VCOM`/gate lines), capacitive finger touch scanning, and stylus uplink/downlink all share the same glass electrode array, active pens operate strictly via **Time-Division Multiplexing (TDM)** synchronized to display blanking / Long Horizontal Blanking (**LHB**) slots:

- **Wacom AES 1.0 (`2014`) & AES 2.0 (`2017`):** AES 1.0 is predominantly **one-way** (stylus continuously transmits tip-pressure/button bursts picked up by the PCAP controller), typically running **`133–200 Hz`** (`133 Hz` when finger touch runs simultaneously, `200 Hz` pen-only in documented AES/hybrid specs). **AES 2.0** adds **bidirectional** two-way synchronization and dual-ring tip/tilt TX antennas, advertising **`240 Hz`** report rate, `4,096` pressure levels, tilt, and `~20–30 ms` OEM-targeted latency (down from `30–35 ms` on AES 1.0) (`thesevenpens.com/drawtab/aes.md`).
- **Microsoft Pen Protocol (MPP 1.5 / 2.0 / 2.6):** Uses an interleaved TDM frame of **`15.0134 ms`** (`~66.6 Hz` frame clock) synced to a `60 Hz`/display-derived timing window. Within each `15.0134 ms` frame, the digitiser schedules **4 pen position transmissions** (`4 / 0.0150134 s ≈ 266.4 Hz`, marketed as **`266 Hz`** in MPP 2.0) alongside finger touch slots, dual-beacon tilt estimation, and pressure telemetry (`thesevenpens.com/drawtab/mpp.md`, Surface/MPP architecture notes).
- **Universal Stylus Initiative (USI 1.0 / 2.0):** Bidirectional TDM protocol (`thesevenpens.com/drawtab/usi.md`). The display touch controller broadcasts a **DSSS** (Direct-Sequence Spread Spectrum) uplink synchronization beacon (`0.1–20 Vpp` on panel electrodes) into idle/hovering styluses, assigning dedicated time slots. The stylus replies via **PWM / ASK / FSK / PSK** downlink (`10–40 Vpp`). USI 1.0/2.0 mandates configurable **position polling from `40 Hz` to `300 Hz`**, pressure polling `≥60 Hz`, and `≤10 ms` initial inking contact latency. Production single-chip OLED on-cell TDDI controllers such as **Himax `HX85200`** (supporting USI 2.0, MPP 2.5, LPP, HPP) specify **`240 Hz` max active stylus report rate** alongside `120–240 Hz` touch. (Public **Himax `HX83132`** LTDI summaries omit a published stylus Hz figure — `NOT MEASURED`).

### Are AES / MPP / USI faster than EMR?

**FACT & INFERENCE: No — in shipped commercial hardware, active electrostatic protocols run at comparable (`200–266 Hz`) or slightly lower rates than top-end EMR (`240–480 Hz`), not faster.**

| Dimension | Commercial EMR (Desktop & Mobile) | Commercial Active Pen (AES 2.0 / MPP 2.0 / USI 2.0) | Academic Upper Bound |
|---|---|---|---|
| **Commercial report rate** | `133–300 Hz` desktop (`CTL-472` `133`, `PTH-x60` `200`, `CTC` `240`, `PTK-x70` `300`); **`360–480 circuits/s`** Samsung S-Pen mobile EMR | `133–200 Hz` (AES 1.0), `240 Hz` (AES 2.0, USI `HX85200`), `266 Hz` (MPP 2.0), up to `300 Hz` in USI spec | EMR ROIC: `300 Hz` (`Kim et al. 2018`)<br>Capacitive active pen IC: **`3.9 kHz`** (`An et al. ISSCC 2017 / JSSC 2018` via MFDM + FFT across `104×64` channels) |
| **Why it isn't faster in products** | Analog TX+ringdown+RX+telemetry per coil (`130–448 µs/coil`) unless parallelized | **TDM slot contention** with LCD/OLED display refresh & finger touch; low stylus battery budget (`AAAA`/Li-ion); high-voltage step-up efficiency; multi-frame noise/display-EMI rejection | Requires multi-frequency parallel TX (`MFDM`) and dedicated FFT DSP silicon (`An et al.`), or sacrificing pressure/filtering (`CFW`) |

**INFERENCE:** Active pens have one major architectural advantage for raw position speed — they only need to *listen* passively on a parallel capacitive row/column array rather than inductively *charging* a coil tank one loop at a time — which explains why An et al. could push a lab capacitive active-stylus AFE to **`3.9 kHz`** using frequency-division multiplexing (`MFDM`) across all rows/columns simultaneously. In consumer laptops and tablets, however, shared display blanking windows (`15.01 ms` frames, `60/120 Hz` OLED EMI gating) and battery constraints lock AES/MPP/USI down to `200–266 Hz`.

---

## 4. Documented sample rates by class, native vs. interpolated behavior, and smoothing

### 4.1 Comparative table of documented sample rates

Claim types strictly distinguish: **`measured`** (host/logic/OTD empirical measurement or published silicon characterization), **`vendor-claim`** (official product datasheet/spec sheet), and **`inferred`** (deduced from firmware constants, baud ceilings, or RE notes without independent oscilloscope/motion ground truth).

| Device / Technology | Class | Advertised / Target Rate | Measured / Effective Behavior | Smoothing / Interpolation / Architecture Notes | Source | Claim Type |
|---|---|---|---|---|---|---|
| **Wacom `SD-510C` / `UD` (RS-232 / ADB)** | Legacy Pro EMR | `205 pps` (serial) / `140 Hz` (ADB) | `100` or `205 pps` selectable (serial DIP/cmd); `140 Hz` ADB | Legacy `IV` ASCII/binary serial protocol (`9600–19200` baud) | Wacom Programmer's Manual (`1992`); Kuuube Wacom Mastersheet | `vendor-claim` / documented spec |
| **Wacom Graphire (`CTE-430`/`440`) & Bamboo (`CTF`)** | Legacy Consumer EMR | `100 Hz` | `100 Hz` | `750 kHz` TX; `W4025S` `8-bit` OOK pen (`1 ms` reset) | Kuuube Wacom Mastersheet; Patchouli `WACOM_Graphire` | `measured` (OTD/community) & RE |
| **Wacom Intuos (`CTL-472` / `CTL-4100` / `CTL-490`)** | Budget / Mid Consumer EMR | `133 Hz` | `133 Hz` native (hover drops/smooths on `490`/`4100`) | `CTL-472`: minimal firmware smoothing (popular for osu!); `CTL-490`/`4100` add heavy anti-chatter smoothing (reduced when pressing tip on `490`) | Kuuube Buying Guide & Wacom Mastersheet; `thesevenpens.com` `ctlx72-notes` | `measured` (community OTD logs) |
| **Veikk `S640`** | Budget EMR | `250 RPS` | `~250 Hz` hover → **`166 Hz` when pressure applied** | Drops rate under pen-down pressure interrogation | Kuuube Tablet Buying Guide | `measured` (community OTD logs) |
| **Veikk `S640 V2` / `VO1060`** | Budget EMR | `290 RPS` (`VO1060`) | Drops to **`40 Hz`** on slow movement | Aggressive firmware anti-chatter / deadzone filtering | Kuuube Tablet Buying Guide | `measured` (community OTD logs) |
| **Gaomon `S620`** | Budget EMR | `266 PPS` | `~266 Hz` stock (`~1,000 Hz` USB / `500 Hz/axis` in CFW) | Stock firmware smooths heavily; `gaomon-s620-cfw` reaches `1 kHz` by alternating X/Y axes and disabling graded pressure | Kuuube Buying Guide; `phibos/gaomon-s620-cfw` (`emr.c`, `settings.h`) | `vendor-claim` (266) / `measured` (CFW) |
| **Huion `H420X`** | Budget EMR | `>300 PPS` | **`~400 PPS`** observed in stock FW (`999.9 Hz` CFW) | Stock applies strong hardware EMA smoothing (`Reconstructor` EMA `~0.23–0.25`); `h420xfirmware` achieves `999.9 Hz` only by dropping pressure, buttons & X-prep read | Kuuube Buying Guide (`osu-recs`); `WillDevE/h420xfirmware` | `vendor-claim` (`>300`) / `measured` (`~400` stock, `999.9` CFW) |
| **Huion `H640P`** | Budget / Mid EMR | **Conflict:** `233 PPS` vs. `266 PPS` (regional/rev specs) | `~233`–`266` host reports (hardware revision dependent) | Documented vendor/spec revision split; early vs. newer firmware differences | Kuuube Buying Guide; Huion regional datasheets | `vendor-claim` (conflicting) |
| **Huion `L310` (Inspiroy Frego S)** | Mid-Range EMR | `>300 PPS` wired / `>133 PPS` BT | **`233 Hz` native interpolated to `467 Hz` output** wired | Explicit firmware **2× interpolation** uncovered during L310 CFW RE; rate drops to `>133 PPS` on Bluetooth | Kuuube Buying Guide; Huion `L310` spec; L310 CFW findings (`thesevenpens.com`) | `measured` (`233→467`) / `vendor-claim` (`>300`) |
| **XP-Pen `G640` Rev A vs. Rev B** | Budget EMR | `266 RPS` | **Rev A:** `~250 Hz` native (community notes `266 RPS` interpolated/low EMA)<br>**Rev B:** **`~200 Hz` cap** | **Hardware revision regression:** Rev B throttled to `~200 Hz` with heavy smoothing; Rev A used `UG901`/`IC901`-family controller | Kuuube Buying Guide; `ic901_firmware_tool.py`; `thesevenpens.com` | `measured` (community OTD) & RE |
| **XP-Pen `Deco MW` (`IT850B`, `XHW-01`)** | Mid-Range EMR | `200 RPS` | **`210.81–210.91 Hz`** USB interrupt cadence on `MI_02` (`4.77 ms` mean, `79.3%` duplicate payloads in 1 window); **native scan `NOT MEASURED`** | Best-candidate digitiser `HW0868` documents `220 dots/s` max; AT32 `USART2` runs at `19,200` baud (`≤213.3` 9-byte records/s); `19,200` baud cannot sustain `>213.3` records/s | `specs/results/2026-12-06-p2-public-architecture/README.md`, `W3`, `W8`, `W10`; XP-Pen Deco MW manual | `vendor-claim` (`200`) / `measured` (`~211` USB host) / `inferred` (`220` IC, `213.3` UART) |
| **Wacom One (`CTC-4110WL` / `6110WL`)** | Mid-Range EMR | `240 Hz` | `240 Hz` wired | Native `240 Hz` Wacom EMR (lower `12-bit` `4096` pressure tier) | Kuuube Wacom Mastersheet; Wacom One spec | `vendor-claim` / `measured` |
| **Xencelabs `Pen Tablet Small`** | Mid/Pro EMR | `>200 RPS` | **`40 Hz` pressure scan rate** observed | Slow pressure sampling causes missed fast taps despite `>200 Hz` hover/XY | Kuuube Buying Guide | `measured` (community testing) |
| **Wacom `Intuos Pro` (`PTH-460`/`660`/`860`, 2017)** | High-End EMR | `200 Hz` | `200 Hz` wired / **`100 Hz` wireless & touch** | Uninterpolated native coordinate scan; slight firmware smoothing present | Kuuube Wacom Mastersheet; `thesevenpens.com/wacom-pthx60-notes` | `vendor-claim` & `measured` |
| **Wacom `Intuos Pro` (`PTK-470`/`670`/`870`, 2025)** | High-End EMR | `300 Hz` | **`300 Hz`** wired (`Pro Pen 3`); **`260 Hz`** wireless; `245 Hz` (`S Pen`); `200–260 Hz` (`Pro Pen 2`) | Uninterpolated native scan; minor firmware smoothing (`~8 ms` latency per `shav.it`, toggleable in driver) | Kuuube Wacom Mastersheet; `thesevenpens.com/wacom-ptkx70-notes`; `shav.it/osu/tablet/` | `measured` & `vendor-claim` |
| **XP-Pen `Artist Pro 16 Gen 2` (`MD160QH`)** | High-End Display EMR | `200 RPS` (often listed `220 RPS` on 19/22/24 Gen 2) | `~200–220 Hz` (varies by specific Gen 2 panel) | Uses X3 Pro smart chip (`16,384` pressure levels); SevenPens notes minor driver/FW pointer lag typical of 200 RPS displays | `thesevenpens.com/xppen-md160qh-notes`; XP-Pen Gen 2 specs | `vendor-claim` |
| **Samsung Galaxy `S22 Ultra` (Wacom Mobile EMR)** | Flagship Mobile EMR | `480 circuits/s` (`2.8 ms` latency) | Upgraded from `360` (Note 20 Ultra) to **`480 Hz`** EMR + AI prediction | Combines `480 Hz` hardware scan with GRU/multi-point trajectory prediction to reach `2.8 ms` end-to-end on `120 Hz` OLED | Samsung Electronics Newsroom (Feb 2022); Kushnirenko et al. (HCII 2020) | `vendor-claim` & academic disclosure |
| **Wacom `AES 1.0` / `AES 2.0`** | Active Electrostatic | `133–200 Hz` (`1.0`) / `240 Hz` (`2.0`) | `133–240 Hz` (drops to `133 Hz` during simultaneous touch on some panels) | Bidirectional sync in AES 2.0; `20–30 ms` OEM target latency (`30–35 ms` on AES 1.0) | `docs.thesevenpens.com/drawtab/aes.md`; Wacom tech briefs | `vendor-claim` |
| **Microsoft `MPP 2.0` / `2.6`** | Active Electrostatic | `266 Hz` | `4` pen TX slots per `15.0134 ms` frame (`266.4 Hz`) | Synchronized TDM with display touch slots | `docs.thesevenpens.com/drawtab/mpp.md`; MPP architecture docs | `vendor-claim` / spec math |
| **USI `1.0` / `2.0` & Himax `HX85200` TDDI** | Active Electrostatic | `40–300 Hz` spec (`240 Hz` `HX85200`) | `40–300 Hz` configurable XY (`≥60 Hz` pressure); `≤10 ms` contact latency | DSSS uplink beacon + `10–40 V` ASK/FSK/PSK downlink; `HX85200` OLED on-cell caps at `240 Hz` | USI specification summary; Himax `HX85200` brief; `thesevenpens.com/drawtab/usi.md` | `vendor-claim` (standard/IC spec) |

### 4.2 Is 200+ Hz genuinely native, and what is interpolated or smoothed?

**FACT (firmware & RE evidence).** Across `docs.thesevenpens.com/drawtab/ultra-high-report-rates.md`, `thesevenpens.com/drawtab/firmware.md`, `ic901_firmware_tool.py`, and Kuuube's spreadsheets, three distinct tiers emerge:

1. **Genuine ~200–300 Hz native EMR:**
   - Wacom has delivered uninterpolated `200 Hz` native EMR scanning since Intuos3/4 (`EP0967566A2` `5.0 ms` frame = `200–203 pps`), `240 Hz` on Wacom One (`CTC-4110WL`), and `300 Hz` on Intuos Pro `PTK-x70` (with Pro Pen 3).
   - Hanvon Pentech's `HW0868` EMR ASIC specifies a **`220 dots/s`** ceiling, matching XP-Pen's `200–220 RPS` mid-range/pro specification (`Deco MW`, `Artist Pro Gen 2`).
   - **Important epistemic caveat for `XHW-01` (Deco MW):** While `200–220 Hz` native acquisition is consistent with `HW0868` and P1's `~211 Hz` USB interrupt rate (`4.77 ms` mean), P1 also saw `79.3%` consecutive duplicate payloads in one capture window and **native digitiser scan rate remains `NOT MEASURED`** (`W10`).
2. **Firmware interpolation / upsampling (`>250–467 Hz` stock claims):**
   - **Huion `L310`:** Advertised at `>300 PPS`, stock firmware natively scans at **`233 Hz`** and **interpolates 2× to `467 Hz`** USB output (`Kuuube Buying Guide`).
   - **Huion `H420X`:** Advertised `>300 PPS`, emits **`~400 PPS`** with strong hardware EMA smoothing (`~0.23–0.25`) that `OpenTabletDriver`'s `Reconstructor` filter can partially invert (`osu-recs.md`).
   - **XP-Pen `G640` Rev A:** Advertised `266 RPS`, community measurements place native sampling around `~250 Hz` with `266 RPS` upscaling/low EMA smoothing (`Kuuube Buying Guide`), whereas **Rev B** degrades to `~200 Hz` with heavy smoothing.
   - **Gaomon `S620` CFW & Huion `H420X` CFW (`~1,000 Hz`):** Prove that `72 MHz` Cortex-M3/GD32 controllers *can* run the physical EMR coil loop near `1 kHz`, **not** by running a clean full-featured `1 kHz` scan, but by cutting `adcSampleCount`, dropping pressure to binary (`gaomon-s620-cfw`) or zero (`h420xfirmware`), shrinking the tracking window, and/or **alternating X and Y axes across consecutive `1 ms` frames** (yielding `500 Hz` effective per-axis refresh).
3. **Internal firmware smoothing / anti-chatter DSP (`IC901` RE evidence):**
   - Open-source patcher [`ic901_firmware_tool.py`](https://github.com/xCuri0/ic901_firmware_tool) directly exposes the exact parameters inside UGEE/XP-Pen `IC901`/`UG901` tablet firmware:
     - **`lowPassIns`:** Embedded low-pass filter strength applied to coordinates before USB emission.
     - **`smoothingDeadzone`:** Stationary coordinate deadzone (`0–10` raw units) to suppress hover jitter (patcher reduces/zeroes it to stop "sticky"/stepped initial movement).
     - **`adcSampleCount`:** Number of ADC samples accumulated per loop (stock values around `~50`, trading speed for SNR).
     - **USB `bInterval`:** Stock descriptors frequently use `2–4 ms` polling on older units; modding sets `bInterval = 1 ms`.
   - `thesevenpens.com/drawtab/tablet-reports.md` and `measuring-report-rate.md` stress that counting USB reports with `bInterval = 1 ms` can easily report `266`, `400`, or `1,000 RPS` even when underlying independent position updates occur at `40–233 Hz`.

---

## 5. Selectable rates, operating modes, and trade-offs

**FACT.** Host- or user-selectable scan rates are **rare in modern commercial drawing tablets**:
- **Confirmed absent on `XHW-01`:** Static disassembly of `XA-f6e8eb565043` (`W3 §8`) proves the AT32F415 configures USART2 at `19,200` baud once, sends a fixed `31`-byte literal (`HW08 AA 55 55 AA ...`) plus two 4-byte session commands (`02 B2 02 01` / `02`), and exposes **no operating-mode, sample-rate, resolution, or active-area register** on the digitiser link.
- **Documented commercial exceptions:**
  1. **Legacy Wacom RS-232 (`SD-510C` / Wacom IV):** Offered hardware DIP-switch and serial-command selection between `100 pps` and `205 pps` (`SU00`/`SU01`, `AL` command — *Wacom Programmer's Manual*).
  2. **Embedded I2C Wacom EMR (`W9013`):** Linux/RE reverse engineering (`alistair23` / `TinLethax` "Wac0m Rip0ff") documents vendor I2C sleep/wake and sample-rate control commands (`200+ Hz` active vs. lower-power idle states).
  3. **Automatic transport / stylus fallbacks (not user-toggled):** `PTK-x70` drops from `300 Hz` wired to `260 Hz` wireless (or `200 Hz` with Pro Pen 2); `Huion L310` drops from `>300` wired (`233 Hz` native) to `>133 PPS` Bluetooth; Wacom `PTH-x60` drops from `200 Hz` wired to `100 Hz` wireless; `AES` panels drop from `200 Hz` pen-only to `133 Hz` when finger touch is active.
  4. **Toggleable firmware smoothing (distinct from scan rate):** Newer Wacom Intuos Pro (`PTK-x70`) drivers expose a toggle for minor anti-chatter smoothing (`~8 ms` delay reduction when off per `shav.it`).
- **Community CFW mode trade-offs:** Projects like `gaomon-s620-cfw` (`MAX_RATE`), `WillDevE/h420xfirmware`, `xCuri0/ic901_firmware_tool.py`, `shav.it/osu/tablet/` (`tabletvit`), `xstarry.dev`, and `tablet.ears.cat` (`250–1,000 Hz`) demonstrate the exact physical price of pushing scan rate up on fixed analog hardware:
  - **Pressure loss or noise:** Dropping from 8192-level analog sweeps to binary tip detection (`PRESSURE_GRADED=0` in S620, zero pressure in H420X) or experiencing noisy/blobby curves when `adcSampleCount` is slashed (`ic901`).
  - **Hover jitter & deadzone removal:** Lowering `adcSampleCount` / TX pulses and setting `smoothingDeadzone = 0` exposes raw AFE thermal noise (`1–3+` coordinate units of shimmer).
  - **Axis interleaving & prep-read artifacts:** Reading only X or Y per `1 ms` USB frame halves per-axis refresh (`500 Hz` X, `500 Hz` Y in S620), while omitting the dummy prep coil read creates `~0.2 mm` X-coil crossover steps (`h420xfirmware`), and shrinking coil dwell `<130 µs` creates leftover-ringing jumps (`gaomon-s620-cfw` `emr.c`).
  - **Edge / corner throttling & reduced scan window:** `CTL-472` high-rate mods drop toward `~450 Hz` in corners where extra search reads trigger; shrinking `7×7` to `5×5` compromises extreme `±60°` tilt reconstruction.

---

## 6. Academic literature and empirical measurement studies

**FACT (peer-reviewed papers & community measurement protocols).**

1. **EMR ROIC hardware ceiling — Kim et al. (*IEEE Trans. Ind. Electron.*, 2018):**
   Sang-Yun Kim et al. ("A High-SNR Touch Readout IC for Electromagnetic Resonance Stylus Panels," *IEEE TIE* 65(6), pp. 5001–5011, DOI `10.1109/TIE.2017.2772145`) fabricated a dedicated `56×70`-channel EMR readout IC with an adaptive charge-pump TX (`561.8 kHz`), offset/mismatch calibration, and a `9-bit` `2 MS/s` time-interleaved flash-SAR ADC. Even with custom silicon scanning all `56×70` channels, it achieved **`300 Hz` frame rate** at `39.5 dB` SNR — establishing a clean peer-reviewed benchmark for modern multi-channel EMR silicon.
2. **Active-stylus physical upper bound — An et al. (*ISSCC 2017* / *IEEE JSSC 2018*):**
   Jae-Sung An et al. (DOI `10.1109/ISSCC.2017.7870314` / `10.1109/JSSC.2017.2759191`) built a **`3.9-kHz` frame-rate**, `61.0-dB` SNR active capacitive stylus AFE IC across a `104×64` panel using simultaneous **Multiple-Frequency Driving Method (MFDM)** and hardware **FFT** demodulation — proving capacitive active-stylus sensing is not inherently limited to `240 Hz`, though commercial tablets stay at `200–266 Hz` due to display TDM and power budgets.
3. **Human perception of stylus latency — Ng et al. (*CHI '14*) & Annett et al. (*GI 2014*):**
   Albert Ng et al. ("The Effect of Latency on Inkjet-Style and Stylus Interaction" / *CHI '14*, pp. 1103–1112, DOI `10.1145/2556288.2557037`) built the **High Performance Stylus System (`HPSS`)** reaching **`~1 ms` end-to-end latency** and compared it against commercial devices (`65–120 ms` total system lag). They found users could perceive latency down to **`~1–2 ms` during fast dragging** and `~7–40 ms` during scribbling (with Annett et al., *Graphics Interface 2014*, measuring writing JNDs around `~50 ms`). Wait-for-next-scan alone (`2.37 ms` mean at `211 Hz` vs. `0.50 ms` at `1,000 Hz`, `W10`) is therefore small compared with typical `20–80 ms` OS/display/driver pipelines, yet sits near the dragging JND floor once display latency is minimized.
4. **Trajectory prediction to mask scan + display lag — Kushnirenko et al. (*HCII 2020*) & Samsung S22 Ultra (2022):**
   Roman Kushnirenko et al. (Samsung Research, *HCII 2020*) trained a GRU-CNN predictor using position, tilt, orientation, and pressure, achieving `0.07 mm` mean error at `16.6 ms` lookahead, `0.24 mm` at `33.3 ms`, and `0.47 mm` at `50 ms`. Samsung paired a **`360 Hz` → `480 circuits/s`** Wacom EMR upgrade with multi-point AI coordinate prediction on the Galaxy S22 Ultra to cut perceived app-ink latency from `9 ms` (Note 20 Ultra) down to **`2.8 ms`** on a `120 Hz` AMOLED display.
5. **Empirical report-rate vs. physical-motion studies (`SevenPens`, `Kuuube`, `OpenTabletDriver`):**
   SevenPens' [`measuring-report-rate.md`](https://docs.thesevenpens.com/drawtab/guides/measuring-report-rate.html) and [`tablet-reports.md`](https://docs.thesevenpens.com/drawtab/concepts/tablet-reports.html) document why USB packet counting (`bInterval` / OTD packet inspector) systematically overstates native sample rate whenever firmware upsamples (`Huion L310` `233→467 Hz`), holds/repeats identical payloads (`XHW-01` P1 `79.3%` duplicates in one window), or suppresses slow motion (`Veikk` `40 Hz`). True native scan measurement requires steady high-velocity diagonal motion (where every distinct coil read produces a delta above deadzone) or direct oscilloscope/logic capture of the analog TX/RX coil multiplexers and digitiser UART lines.

---

## 7. Implications for `XHW-01` (Deco MW) and open questions

- **FACT (`W3`, `W8`, `W10`):** On `XHW-01`, the vendor claims `200 RPS`, `HW0868` (best candidate, unconfirmed) specifies `220 dots/s`, P1 measured `~211 Hz` USB interrupts (`4.77 ms` mean, `79.3%` duplicate payloads in one window), and `USART2` runs at `19,200` baud (`≤213.3` 9-byte frames/s) with zero mode/rate registers.
- **INFERENCE:** `~200–213 Hz` on `XHW-01` is *consistent* with genuine native EMR acquisition near `HW0868`'s `220 dots/s` ceiling **capped by a matched `19,200` baud UART**, rather than gross interpolation up from `100 Hz` — *however*, whether the `~211 Hz` USB stream carries `211` fresh non-smoothed scans/s during motion, or fewer scans heavily smoothed/held in the digitiser chip, cannot be known from static firmware alone.
- **NOT MEASURED:** Actual analog coil-scan frequency on `XHW-01`, exact UART inter-frame idle time and payload-change cadence under controlled constant-velocity motion, and end-to-end motion-to-HID latency on `XHW-01`.

---

## What this does not grant

**FACT (scope & authority).** This is an offline external and static research dossier only. It grants no permission for physical device contact, active probing, baud or command injection, firmware modification or flashing, hardware teardown/probing, or artifact extraction. Neither native analog scan rate nor internal UART wire occupancy has been measured on `XHW-01`.
