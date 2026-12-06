---
id: XPD-RES-2026-12-06-hwcampaign-w9-adversarial
kind: research
title: "What the host captures can establish about the stock pen link"
scope: [report-rate, firmware, transport]
lifecycle: draft
reviewed: 2026-12-06
date: 2026-12-06
baseline: XA-f6e8eb565043
evidence:
  - "offline: USBPcap P1 A–D, XA-0f845c07784c, XA-3e8862e5299b, XA-283746d694ee, XA-d7dc6a04dd01"
  - "static: XA-f6e8eb565043 offsets 0x7614, 0x8824, 0xa810 and 0xa830"
---

# What the host captures can establish about the stock pen link

## Scope and result

This review attacks the six claims and questions a–d verbatim from the W9 parent dispatch (T3 parent thread `hw-campaign-w9-adversarial-v1`, user message at position 0). The wording is preserved below so each finding can be matched directly. Hardware attribution is limited to XHW-01, XP-Pen Deco MW model IT850B, PCB revision unverified (`specs/devices/XHW-01-deco-mw.md:2–11`).

**INFERENCE.** The captures support an approximately 200/s host USB completion stream in these four windows. They do not establish a fixed digitiser sample rate, serial-line saturation, or that the digitiser owns the 19200 baud setting. The shared-clock conclusion is not sound as a deduction from the listed premises. Its alternatives are several, and the 31-byte init blob remains opaque.

## Claims under test

The original claim set is:

1. “The device emits a fixed-rate HID report stream at ~211 Hz (measured, 182-211 across four capture windows).”
2. “Inter-report gaps are USB-frame-quantised at 4/5/6 ms with a 4.77 ms mean, giving 91.6 bit-times against 90 for a nine-byte frame at 19200 baud 8N1.”
3. “The MCU talks to a digitiser controller over a 3-wire UART at 19200 8N1 with NO flow control (no RTS/CTS pins connected, CR3 RTSE/CTSE never set), NO software flow control, and NO polling/request from the MCU.”
4. “The protocol contains no command that sets a rate, mode, or period on the digitiser.”
5. “CONCLUSION UNDER TEST: because the MCU's baud is programmable but the digitiser's is not, the MCU configures 19200 to MATCH the digitiser, so 19200 is a shared clock owned by the digitiser. Under this reading ‘the wire is the bottleneck’ and ‘the digitiser is the bottleneck’ are the same constraint, and raising only the MCU baud would desynchronise the link rather than increase throughput.”
6. “Supporting: the device does NOT suppress duplicate reports (79.3% of one capture window is byte-identical to its predecessor, longest identical run 283), so 211 Hz is an emission rate, not a distinct-sample rate.”

The original questions are:

- **a.** “Is claim 5's inference sound? Enumerate every way it could be wrong. Consider at minimum: UART auto-baud detection; the digitiser deriving its baud from a clock the MCU supplies; a mode word inside the 31-byte ‘HW08’ init blob that silently sets the rate; the digitiser having a wider tolerance than assumed; the MCU's default 115200 for that channel (present in initialised data, then lowered to 19200 at pen-open) being evidence AGAINST the shared-clock reading; oversampling/mismatch margins.”
- **b.** “Is there an alternative explanation for a 91.6-bit-period stream that is not ‘the digitiser's UART’? Consider: MCU-side software pacing, an intermediate buffer, USB frame coalescing in the host stack, a 4.77 ms scheduler artifact, sensor integration time.”
- **c.** “What observation would falsify claim 5, and can any of it be obtained offline from the artifacts in this repo?”
- **d.** “Identify which of the six claims rest on measurement, which on inference, and which on assumption. Flag any that are presented with more confidence than their evidence supports.”

## Capture method and corrected counts

**FACT (offline).** The instrument was `scripts/bench/parseUsbpcap.ts`, which reads PCAP USBPcap records, selects successful interrupt-IN completions with data, decodes 12-byte endpoint 0x83 pen packets and separates out-of-range packets (`scripts/bench/parseUsbpcap.ts:82–111,130–150`). The windows are A–D from the four P1 files named in the evidence list. Pen completion rate is (N−1)/T over the first and last decoded pen completion timestamps. Changed-payload rate counts unequal adjacent 12-byte payloads over T. Duplicate pairs are exact byte equality between adjacent pen payloads. The run length includes the first packet. These are host completion measurements, not independent sensor samples.

| Window / artifact hash prefix | Pen reports | Out-of-range | Window (s) | Pen completions/s | Changed payloads/s | Equal adjacent payloads | Longest equal run | Mean gap (ms) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| A / XA-0f845c07784c | 2534 | 0 | 12.01 | 210.91 | 43.55 | 2010 (79.3%) | 283 | 4.741 |
| B / XA-3e8862e5299b | 2531 | 0 | 12.00 | 210.81 | 205.48 | 64 (2.5%) | 16 | 4.744 |
| C / XA-283746d694ee | 2184 | 1 | 11.99 | 182.01 | 181.59 | 5 (0.2%) | 2 | 5.494 |
| D / XA-d7dc6a04dd01 | 2427 | 0 | 12.00 | 202.25 | 137.64 | 775 (31.9%) | 206 | 4.944 |

**FACT (offline).** The mean gap is calculated from pen-only timestamps. Window C has one out-of-range completion and must not count it as a pen report. The previous baseline's C row reports 2185 pen packets and a 4.90 ms mean (`specs/results/2026-12-06-hwcampaign-baseline-reaudit/README.md:39–46,76–86`). The replay yields 2184 pen packets and 5.494 ms, so the baseline figures need correction. Window C's unfiltered pen completion rate still rounds to 182.01/s, which explains why the rate itself is unaffected at displayed precision.

**FACT (offline).** These host timestamps do not prove the physical device emitted at those exact instants. They record host-side completion timing. The claims of USB-frame quantisation and a 4.77 ms underlying interval are stronger than the measurement: host scheduling/coalescing is not ruled out. The four windows also do not share a 4.77 ms mean, as the table shows.

## a. Is claim 5's inference sound?

**INFERENCE.** No. The premises can support “the MCU operates USART2 at 19200 during pen-open.” They do not establish that the digitiser baud is fixed, that the MCU chose 19200 to match it, that both sides share a clock, or that raising only the MCU divisor must desynchronise rather than be accommodated.

1. **Auto-baud.** The peer could detect the MCU's baud from the init sequence or a sync pattern, then adapt. The static firmware cannot reveal a peer feature absent a documented controller identity. The captured USB stream has no UART waveform, so auto-baud is neither supported nor excluded.
2. **Clock supplied by the MCU.** The digitiser may derive its bit timing from an MCU-provided clock or synchronisation signal. The current static interpretation calls GPIOA7 a strobe, not a clock (`specs/results/2026-12-06-campaign-w3-digitiser-protocol/README.md:500–508`), but no physical pin capture verifies its electrical role or timing relation. If an external clock is supplied, baud ownership is not inferred from the UART configuration alone.
3. **HW08 init blob.** A 31-byte blocking write to USART2 at pen-open is established, and the blob begins `48 57 30 38` (“HW08”). Its bytes at offsets 14–15 are `10 4b`, or 0x4B10, close to 19200. The prior static analysis calls that a low-confidence possible 16× oversampling divider and explicitly grades what the blob sets as unknown (`specs/results/2026-12-06-campaign-w3-digitiser-protocol/README.md:359–378`). It could select a baud or mode indirectly. Since the peer’s command semantics are unknown, neither that possibility nor its negation is proved offline.
4. **Wide baud tolerance.** Even without auto-baud, a peer may tolerate a range of rates. A 19200 configuration does not prove that a different MCU rate cannot work. The UART sampling tolerance depends on both endpoints’ clocks, oversampling and frame properties. No endpoint clock error budget or peer datasheet is present.
5. **115200 initial value.** The decompressed initialised data sets the USART2 config baud field to 115200, and pen-open later writes 19200 (`scripts/fw/scatterLoad.ts:100–121`; `.scratch/fw/work/listing.txt:6693–6697`; firmware XA-f6e8eb565043 offsets 0xa810 and 0xa830). This weakens the claim that 19200 is the only natural or immutable operating point. It does not prove the peer accepts 115200 because the initialized value may precede port setup and the pen-open path may intentionally replace it before any communication.
6. **Oversampling and mismatch margins.** At 16× oversampling, a one-step divisor difference near 19200 can be only about 16 baud, roughly 0.083%. That observation is consistent with a divider field encoded in the blob, but it is not proof of the peer clock. Ordinary clock mismatch tolerance also means “not exactly equal” does not entail desynchronization. The needed clocks and receiver sampling details are absent.
7. **Other possibilities.** A fixed peer at 19200 remains possible, but so do a mode chosen by the opaque init blob, a peer preset shared across product variants, an initially high MCU config that gets changed for compatibility, or a serializer whose output is independent of the MCU’s bit clock. None is selected by the current evidence.

Claim 5 therefore overstates both cause and consequence. “Raising only the MCU baud desynchronises the link” is a prediction only under a fixed-baud, no-auto-baud, no externally supplied timing and narrow-tolerance model. That model has not been established.

## b. Alternative explanations for the 91.6-bit-period comparison

**FACT.** 4.77 ms × 19200 bit/s = 91.6 bit-times is arithmetic. Ninety bit-times is the serialization time for nine 8N1 bytes. The comparison assumes the USB gap equals the UART frame-arrival period, each USB report corresponds to one nine-byte UART frame, there are no dropped or merged frames, and the timestamps reflect device timing. These assumptions are not measured by the P1 USBPcap files.

- **MCU-side pacing.** The static reports find no 4.7 ms software timer and place report emission in an interrupt path, which makes an explicit 4.7 ms firmware delay less likely (`specs/results/2026-12-06-app-static-architecture-6/README.md:133–161`). But host USB intervals alone do not identify the upstream stage. Interrupt-side gating or readiness state may still affect which report is emitted. The exact 91.6-bit fit is not enough to exclude pacing.
- **Intermediate buffering or coalescing.** The UART receive ring and shared report context can lose multiplicity. The main-loop thread flags are sticky, and multiple arrivals may merge before service (`specs/results/2026-12-06-app-static-architecture-6/README.md:84–100`). A queue, latest-value buffer or consumer scheduling can therefore break a one-USB-report-per-UART-frame interpretation.
- **Host USB scheduling/coalescing.** The P1 captures are host USBPcap data. They do not record UART arrival times. An endpoint interval of 1 ms gives host polling opportunities, not proof of exact device report creation time or uninterrupted bus service. Host completion timestamps can quantize gaps even if device-side timing differs.
- **Scheduler artifact.** A host-side 1 ms timing basis can generate integer-millisecond gaps. It does not by itself explain a 4.77 ms average, and the corrected four-window means vary, but scheduler or capture timestamp behavior remains a viable contribution. The existing evidence does not establish that 4.77 ms is a hardware cadence.
- **Sensor integration.** A sensor may integrate over a period near 4.7 ms and deliver a new point at that rate, or may scan faster and expose only selected/filtered values. Neither integration time nor raw scan timing is observable in host HID reports.

Thus the comparison can describe a possible UART serialization budget, but does not establish the UART as the source of the USB cadence or as the binding bottleneck.

## c. Falsifier for claim 5 and offline limits

**Strongest falsifier.** A time-aligned logic-analyser record on the same identified unit showing the digitiser’s TX emitting valid frames at a second bit rate while the MCU remains at 19200 would directly refute the “digitiser baud is fixed at 19200” premise. The frame decoder must validate framing and payload, and the measurement must identify which physical transmitter produced the bytes. A successful peer response after changing only the MCU baud would also falsify the predicted inevitable desynchronization, but it requires a device intervention.

**Offline availability.** The repository’s USBPcap captures contain host-side USB completions, not USART2 TX/RX waveforms or digitiser clock pins. The firmware image, listing and the static-analysis dossier can show what the MCU configures and transmits. They cannot show the peer’s actual baud, auto-baud behavior, tolerance, externally supplied clock use, or what the HW08 blob makes the peer do. Therefore none of the direct falsifiers is present in these artifacts. The only useful offline result is that claim 5 is underdetermined, with the 115200 initial value and opaque 31-byte blob as concrete reasons not to treat the shared-clock model as established.

## d. Evidence grades for all six claims

| Claim | Grade | Adversarial assessment |
|---|---|---|
| 1. Fixed-rate HID stream at ~211 Hz | **FACT, offline** for host completion rates in the four windows; **INFERENCE** for fixed device emission | The captures show 182.01–210.91 pen completions/s. They do not establish fixed cadence across conditions, source-side emission times, or an independent sample rate. “Fixed-rate” is stronger than the host evidence. |
| 2. USB-frame-quantised gaps, 4.77 ms mean, 91.6 vs 90 bit-times | **FACT** for measured host gaps where directly calculated; **INFERENCE** for USB-frame quantisation and UART link | The corrected pen-only means are 4.741, 4.744, 5.494 and 4.944 ms. Claim 2’s single 4.77 ms mean is not accurate for all four windows. The bit-time conversion is arithmetic contingent on the gaps being UART-frame intervals, which is unproven. |
| 3. 3-wire 19200 8N1, no flow control, no polling/request | **FACT, static** for MCU firmware configuration and identified paths; **INFERENCE** for all physical wiring and peer behavior | Static firmware supports USART2 configured at 19200 8N1, no RTSE/CTSE in its config, no software flow-control handling found, and no identified poll/request. The claim that exactly three wires are physically connected and pin assignments are as interpreted needs board or electrical evidence. A hidden request encoded in the opaque init blob cannot be excluded by source absence. |
| 4. No command sets digitiser rate/mode/period | **FACT, static** about identified code paths; **NOT MEASURED** for peer semantics | No explicit rate register or period command is identified in the firmware. The 31-byte blob is opaque and may encode such a setting. The two 02 B2 02 xx messages have unresolved semantics in the protocol dossier (`specs/results/2026-12-06-campaign-w3-digitiser-protocol/README.md:420–426,472–496`). Absence of a decoded command is not proof the peer has no rate control. |
| 5. 19200 is a shared clock owned by the digitiser; changing only MCU baud desynchronizes | **INFERENCE, unsupported as stated** | The MCU divisor is programmable and is set to 19200 at pen-open. Peer fixed baud, shared clock ownership and inevitable desynchronization are assumptions. Auto-baud, external clocking, init-blob configuration and baud tolerance remain open. |
| 6. Duplicate reports prove 211 Hz is emission, not distinct-sample rate | **FACT, offline** for duplicate host payloads in capture A; **INFERENCE** for device emission and sample meaning | Exact duplicate packets are present, including 283 identical consecutive payloads. This disproves unconditional suppression before the host-visible endpoint. It does not prove the device emitted each packet at that instant, and neither changed payload nor unique coordinates identify independent sensor conversions. |

## Conclusions on a–d

- **a — INFERENCE.** Claim 5 is not sound from its premises. Auto-baud, an MCU-supplied clock, the HW08 blob, wider tolerance, the initial 115200 config and oversampling margins each undermine the inference or its desynchronization prediction.
- **b — INFERENCE.** MCU or endpoint scheduling, intermediate buffers, host USB completion timing and sensor integration can separate the measured USB cadence from UART serialization. The fit to a nine-byte UART frame is suggestive arithmetic, not stage attribution.
- **c — NOT MEASURED offline.** Direct falsification needs a physical UART/clock capture or a controlled two-baud device run. No repository artifact contains that observation.
- **d — FACT / INFERENCE / NOT MEASURED.** The capture rates and duplicate bytes are offline measurements of host completions. MCU baud and code paths are static facts. Source attribution, shared-clock ownership, device scan rate and peer configuration are inferences or unknowns. Claims 1, 2, 4, 5 and 6 use stronger language than the underlying evidence supports in the ways listed above.

**Single strongest objection.** Claim 5 makes an ownership and causality conclusion about the peer’s clock while observing only the MCU’s configured divisor and host USB output. The peer-side signal and behavior are absent, and the opaque 31-byte init blob plus the 115200 initial setting leave plausible competing models. The shared-clock story may be right, but the available measurements cannot distinguish it from those alternatives.

## What this does not grant
