---
id: XPD-RES-2026-12-09-recovery-fortress
kind: research
title: "IT850B recovery transaction and offline fault injection"
scope: [firmware, recovery, deployment]
lifecycle: active
reviewed: 2026-12-09
date: 2026-12-09
baseline: XA-f6e8eb565043
evidence:
  - "auto: bun run test --timeout 15000 -> 504 passed, including 36 recovery cases"
  - "auto: bun run check -> 0 errors, 0 warnings"
  - "auto: Capstone RC verification -> 270 passed; stock archive -> 0 findings"
  - "static: stock dump 2 and RC identities in inputs.json"
  - "offline: framed mock fault injection and settings CRC transcript reconstruction"
---

## Scope and identity

The engine accepts only a simulated IT850B fixture. It checks a dedicated fixture ID, USB identity, the exact model cmd 1 reply and the bootloader region against the pinned stock artifact. A fixture ID identifies a local simulation checkpoint. Physical unit binding and PCB revision remain unverified for XHW-01. Cmd 1's status and state bytes are fixed by the handler at 0x08002D0A and do not attest the unit or latch.

The engine copies and SHA-256 hashes both full images before use. The artifact paths, digests, sizes and existing manifests are in [inputs.json](inputs.json). The test reproduces RC bytes in memory using the existing stock image and patch registry. It checks the resulting digest against the manifest and can run without a materialized RC binary. Both vectors are checked. The stock SP is 0x200046C0 and the reset vector is 0x08003985. The bootloader and flash from 0x0801F400 onward are outside the mutation plan. The engine checks the pinned tail at entry and at application commit boundaries. The two settings pages are excluded from the image writes.

## State machine

| State | Allowed next state and evidence |
| --- | --- |
| Unbound | Bound after acknowledgement, exact stock identity for both the input artifact and observable application, and bootloader identity checks. |
| Bound | Erase pending after both store fingerprints are committed and source eligibility is checked. |
| Intent recorded | Any mutation may proceed only after its preconditions are checked and its dispatch marker is committed. A restart can proceed from intent alone because the engine could not have sent the command. |
| Erase dispatch recorded | Erase verified after a blank SP and blank CRCs over the entire erase window. An unresolved mismatch can enter rollback eligibility checks. |
| Erase verified / body verified | Next body span pending after an exact blank-SP check. |
| Body span pending | Body span verified after the range independently checks by CRC and the SP remains erased. Restart observes the pending span and does not send it again. |
| All body spans verified | SP pending after a fresh two-byte CRC sweep over the target body, reset vector, blank SP and blank store. |
| SP pending | SP verified after both halves of the SP word check independently. |
| SP verified | Finalize pending after another exact application and blank store sweep. |
| Finalize pending | Complete only if this invocation sent finalize and observed application enumeration and the matching internal simulator mode from the same fixture, followed by an independent comparison of the simulator flash outside the two store pages. A restart with a finalize dispatch marker and no verified outcome stops. |
| Forward mutation recorded | Rollback eligible if the same fixture and exact bootloader are reachable and SP is erased or the entire expected RC still checks. Rollback has its own store fingerprint, one erase slot and the same verify-before-arm sequence, using stock. |
| Forward erase dispatch marker with intact stock | An explicit rollback can verify and finalize the stock application already present. It sends no erase or program and still fingerprints both store pages. |
| Rollback started | Rollback only. A failed rollback mutation may be reconciled by observation. No second rollback erase or blind program retry. |

A stop means no further mutations in that invocation. On re-entry, replay validates event ordering and observations determine whether an open intent can advance. An unrecognized CRC or info reply stops the invocation. A SQLite error or process exit also halts the invocation. Verified events record observations at the time they were made. They do not substitute for the complete application checks at SP and finalize. A completed journal returns the historical status `recorded` while the bound fixture reports application mode. Only the invocation that performed and verified the transition returns `complete`. Historical status carries no fresh application-byte proof.

One versioned SQLite event stream binds both artifact hashes to the fixture and appends intent before each mutation phase. A separate SQLite write lock serializes invocations on the same journal and releases on process exit. Within each step the journal sequence is intent, dispatch and verified. The engine commits the dispatch marker immediately before calling the mock. A crash between that commit and the call is indistinguishable from a delivered mutation without a verified result. A body intent covers a deterministic address range and its ordered frames. The engine does not claim which words landed if a process died mid-span. It verifies the entire pending span and never retransmits a mutation once a dispatch marker exists. Read silence gets three attempts per requested CRC. CRC disagreement stops on the first mismatch. Use the same journal path with the same simulator checkpoint and fixture ID. The journal schema rejects ordinary updates and deletes. It assumes a trusted local filesystem and operator.

## Row 5

The vector is eight bytes containing two separate four-byte words. Disassembly at 0x08002710 checks only `(SP & 0x2FFE0000) == 0x20000000`. It then loads the reset word and branches without validating it. The reset word is written with the body. The SP stays erased until the final standalone four-byte program record. All application body bytes and the reset vector have already passed two-byte CRC checks at this point. An ordinary missed body record therefore cannot arm the gate through this engine.

The gate can pass from the moment a complete or partial SP write satisfies the mask. The no-retry path between writing SP and sending finalize has 58,372 CRC requests, plus journal bookkeeping. It has no physical time bound. The second full sweep can catch corruption that occurred while the SP was written. CRC evidence is sequential, so corruption after the corresponding read can still evade the check. The exact-check claim assumes a fresh reply for each requested two-byte address. Cmd 4 replies carry no address or request identifier. The synchronous mock binds each response to one request, which does not establish response freshness under a physical transport. After finalize, the engine reads the model flash directly to reject late corruption even if the application enumerates. There is no corresponding proven post-finalize assertion on hardware. An autonomous reset or finalize can then enter bad code before the host can recover. An unrecognized armed image blocks rollback, even when the bootloader is visible. A separate exposure exists during the initial erase if the first page keeps the old plausible SP while later code pages and the store are erased, then an autonomous reset takes the application gate. The combined test models this before any host finalize.

## Row 9

Cmd 2 writes a state-3 record before erasing 111 pages of 1 KiB from 0x08003800 through 0x0801F3FF. The store occupies erase indices 98 and 99, counting from zero. Cmd 5 can change the store again before it jumps. The model journals one fingerprint per page before either erase and requires the literal `image-only` acknowledgement. The existing archives contain historical store bytes. They cannot establish the unit's current state.

The command dispatch has no dedicated byte read. Cmd 4 computes CRC over a caller-selected address and 16-bit length. For CRC-16/XMODEM with zero init, all 65,536 two-byte inputs have distinct outputs. The offline reconstruction test decodes 1,024 ordered CRCs into both pages and compares 2,048 bytes against dump 2. A suitable already-recorded short-range transcript can therefore yield an exact snapshot. A pair of whole-page fingerprints cannot. The sprint collected no new transcript from hardware. Rollback reports image-only and does not replay, infer or restore settings.

## Audit corrections and limits

- The application-only `.scratch/fw/work/listing.txt` starts at 0x08003970. The full listing and the pinned stock image cover the bootloader. The archive map identifies bootloader bytes through 0x0800341F and the stock application region through 0x0800AB07. The scatter table begins at 0x0800A810.
- Capstone decodes stock UDIV at 0x08000C9C and 0x0800478E, among other sites. The claim of zero stock divides is false. Static decoding cannot establish which instructions executed on the unit.
- The bootloader HardFault vector handler at 0x08000A2C is a self-branch. A working watchdog or recovery reset that can restore access was not established. The static evidence does not prove a global absence of watchdog activity.
- Cmd 3 reaches the same one-byte response at 0x08002E3A for written and skipped records. Cmd 4 uses `LDRH.W` at 0x08002E1E. A raw 0x20000 length becomes zero and CRC of zero bytes is zero. Cmd 5 branches to the gate and does not return on the passing path.
- The store reader at 0x080026D0 compares a **one-byte** ID and scans the first page in ascending slot order, validating marker and checksum. Page two is the replay journal at 0x08002810. The existing rollback helper's two-byte ID interpretation and its `byte-exact` label for selected record replay do not represent the original two pages. Its hash parameter is optional and externally supplied.
- The RC hook at 0x0800A2E0 targets 0x0800FD00. The cave compares against 0xB9, loads payload byte 2, masks with 7 and stores to 0x200046E0. Artifact sizes, hashes and the 771 changed bytes match the checkpoint. Inflating the stock bootloader scatter entry at 0x08003274 yields the FF00:0001 HID report descriptor at 0x20000000 with 64-byte input and output. The configuration at 0x200001E0 carries 64-byte IN/OUT endpoints. The stock flash contains the USB device IDs 28BD:FFF1 and 28BD:0936. IC 902 is a host tool family label, not an identifier returned by cmd 1.
- The legacy deployment helper accepts any post-finalize identity other than the bootloader identity, including an empty string. The offline recovery engine requires the positive simulated application identity and checks it against the model mode. A 4 KiB verification span covers four erase pages.

## Failure evidence and remaining irreversible conditions

The [machine-readable matrix](../../../scripts/recovery/failureMatrix.json) links all 23 requested scenarios and the additional combinations and regressions to their executable test names and four-axis classifications. [Independent review](review.md) records each Luna round and its disposition. All 23 requested scenarios and 13 additional combinations and regressions passed. An earlier full-suite attempt hit the default five-second timeout in the existing generated-view test. The final run used a 15-second test timeout. Complete coverage of the enumerated scenarios provides no guarantee against every physical failure.

Settings touched by erase or boot-state writes are lost if their prior bytes were never independently recorded. A bad application can become unrecoverable if a plausible SP allows it to start and no bootloader access returns. Loss of bootloader access can also follow permanent power, USB, MCU or flash failure. Stock recovery cannot finish if flash persistently fails to erase or program a required byte, or if the unit's immutable bootloader bytes become unusable. An incorrectly addressed valid record can clear bits at 0x0801F400 through 0x0801FFFF. Cmd 3 allows that range and cmd 2 cannot erase it to restore cleared bits. The tail regression stops before arming when such a write is detected. The engine stops when identity, journal, CRC evidence or enumeration cannot establish a safe transition. A successful modeled restore covers application bytes under the modeled oracle and application enumeration. It provides no byte-exact whole-unit restoration claim.

## What this does not grant

This dossier grants no device operation. The implementation and failure tests execute offline against simulated flash. Deployment readiness remains unverified.
