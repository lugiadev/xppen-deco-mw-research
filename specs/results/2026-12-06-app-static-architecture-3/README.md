---
id: XPD-RES-2026-12-06-app-static-architecture-3
kind: research
title: "IT850B application, pass 3: boot chain, the single application thread, USB endpoint open sizes matching the enumerated interfaces, and the report sender"
scope: [firmware, report-rate, transport]
lifecycle: active
reviewed: 2026-12-06
date: 2026-12-06
baseline: XA-f6e8eb565043
evidence:
  - "static: artifacts/manifests/XA-366727b52228-deco-mw-app-facts.md"
  - "static: artifacts/manifests/XA-533566435270-deco-mw-app-callgraph.md"
  - "static: specs/results/2026-12-06-app-static-architecture-2/README.md"
  - "device: artifacts/manifests/XA-b9089ba167c4-deco-mw-identity.md"
---

Grades as before: **verified** (read from disassembly, arithmetic closed), **inference**,
**unknown**. The unknown section is longer than I would like and it is stated plainly.

---

## 1. Boot chain — **verified, complete**

```
Reset_handler  0x08003984
  └─ SystemInit            sub_8004CCC      (clock tree; see pass 2 §6)
  └─ loc_8003970 → 0x08003978 → sub_80078D8  = C runtime init
        ├─ sub_8009528, sub_8004BD8, sub_80075A8, sub_8008634(=sub_800792C) = osKernelInitialize
        ├─ sub_80067A4   ← create threads and timers
        └─ sub_8008638 (=sub_8007958)          = osKernelStart
```

The RTX SVC mechanism is now established: the dispatch table at `0x0800A758` holds a **count of 0**
(`DCD 0`), so every kernel API arrives as `SVC 0` with the implementation address already in `r12`.
`SVCall_handler` (`0x080039A8`) reloads `r12` from the exception frame and does `BLX r12`. **There are
exactly 11 such wrappers in the image** — that is the complete set of RTX APIs this application calls.

| Wrapper | Thunk | Identity | Basis |
|---|---|---|---|
| `0x08007908` | `sub_8008630` | `osDelay` | called with `0x3E8` in main loop; guard returns `0xFFFFFFFA` from ISR |
| `0x0800792C` | `sub_8008634` | `osKernelInitialize` | called before object creation |
| `0x08007958` | `sub_8008638` | `osKernelStart` | called after; `sub_8008DD0` passes SysTick handler `0x08003A24` into `OS_Tick_Setup` |
| `0x080085A0` | — | **`osThreadNew`** | returns 0 on failure; sole caller builds an `osThreadAttr_t` |
| `0x080085C4` | — | `osTimerNew`-class | 4 args |
| `0x080086B4` | — | `osTimerStart` | called as `(timer, period_ms)` |
| others | — | queue/flags set | signatures not individually closed |

`sub_800863C(buf, 0, 0xFFFFFFFF)` is the blocking wait in the main loop: it forwards to
`sub_80084DC(0, osWaitForever)` and stores **three** words into `buf`. It is a message/flag wait, not a
delay. **The third word's meaning is unknown**, which matters in §3.

---

## 2. Thread inventory — the hole is now mostly closed

`osThreadNew` (`0x080085A0` → `sub_80091EC`, 470 bytes) has **exactly one call site** in the entire
application: `0x08008686`, inside the spawn helper `sub_800864C`. **verified**

`sub_800864C(descriptor, name)` builds an `osThreadAttr_t` on the stack and derives its fields from a
descriptor struct:

| Descriptor offset | Attr field | Meaning |
|---|---|---|
| `+0x00` | — (passed as `func`) | thread entry point |
| `+0x04` (u16) | `+0x18` | **priority**, via `table[role + 2]`, clamped to `8` when `role + 2 > 5` |
| `+0x0C` | `+0x14` | stack size |

Priority table at `0x08008694`: `{8, 8, 0x18, 0x20, 0x28, 0x30}` = `{Low, Low, Normal(24),
AboveNormal(32), High(40), Realtime(48)}`.

`sub_80067A4` creates:

1. `off_800A7B8` → `sub_80086AC` → stored at `0x20000570` — an **`osTimerNew`**
2. `off_800A7C0` → `sub_80086AC` → stored at `0x20000574` — an **`osTimerNew`**
3. `off_800A780` → `sub_800864C(desc, "main")` → stored at `0x20000568` — **the only thread**

The string `"main"` is passed as the thread name (`ADR R1, aMain`) and its descriptor at `0x0800A780`
holds `loc_80065AC` as the entry point with role `1` → **priority 32 (`osPriorityAboveNormal`)**.

**This overturns the pass-1 position that the thread inventory was unresolvable.** The application is
**one thread plus two timer callbacks**, not a thread pool. The 26 unresolved indirect calls in the
call graph are RTX internals and driver hooks, not hidden threads.

---

## 3. The application thread body — `loc_80065AC`

```asm
  BL   sub_8006594
  LDR  R0,[ctx,#0x14] ; MOVS R1,#0x64 ; BL sub_80086B4   ; osTimerStart(timerA, 100 ms)
  LDR  R0,[ctx,#0x18] ; MOVS R1,#0xA  ; BL sub_80086B4   ; osTimerStart(timerB,  10 ms)
  ; GPIOA init
loop:
  MOV  R0,SP+4 ; MOVS R1,#0 ; MOV R2,#0xFFFFFFFF
  BL   sub_800863C                     ; wait, osWaitForever
  LDR  R0,[SP,#4]                      ; word 0
  CMP  R0,#8
  BNE  loop                            ; ← DISCARD anything that is not 8
  LDR  R5,[SP,#8]                      ; word 1 = a FLAGS BITFIELD
  LSLS R0,R5,#0xE ; BPL ...            ; bit 17 → sub_800759C / sub_800A084
  LSLS R0,R5,#0xC ; IT MI : BLMI ...   ; bit 19 → sub_8009D54  ← report drive hook
  LSLS R0,R5,#0x2 ; IT MI : BLMI ...   ; bit 29 → sub_8007604
  LSLS R0,R5,#0x15; BPL ...            ; bit 10 → sub_8007504 / sub_8008B0C
  LSLS R0,R5,#0x3 ; BPL ...            ; bit 28 → osDelay(1000) / sub_8009524
  LSLS R0,R5,#0xF ; BPL loop           ; bit 16 → the pen sub-path
```

**verified.** Two consequences worth naming:

- **The event word is a bitfield, not a type.** One wakeup can carry several subsystem flags, and each
  is serviced in sequence in the same iteration. A single wakeup therefore imposes the sum of all
  selected handlers as latency before the loop can block again.
- **Everything that is not `type == 8` is dropped on the floor.** No counter, no log, no fallback. If
  a producer posts any other type, that event is lost silently. This is a verified loss path — the
  first one found in the application that is not a ring-buffer overflow.

Timer periods are now **confirmed from the call sites**, not inferred from a config block:
**100 ms** and **10 ms**. Neither is anywhere near the measured ~4.74 ms.

---

## 4. USB endpoints — the firmware's sizes match the enumerated interfaces exactly

`sub_8009DD4` opens the endpoints:

```
sub_800515E(otg, 0x81, 8,  3)
sub_800515E(otg, 0x82, 0xA, 3)
sub_800515E(otg, 0x83, 0xC, 3)
sub_800515E(otg, 0x03, 0x40, 3)
```

Compared with `XHW-01` and `XA-b9089ba167c4` as enumerated on the wire:

| EP | Firmware size | Enumerated interface | Enumerated max packet | Match |
|---|---|---|---|---|
| `0x81` IN | 8 | `MI_00` mouse, `UP=0x0001` | 8 | **exact** |
| `0x82` IN | 10 | `MI_01` digitizer, `UP=0x000D` | 10 | **exact** |
| `0x83` IN | 12 | `MI_02` vendor, `UP=0xFF0A` | 12 | **exact** |
| `0x03` OUT | 64 | `MI_02` vendor OUT | 33 reported as payload | capacity ≥ payload |

**This closes the central ambiguity of pass 2.** The OTG stack does not merely exist — it opens
endpoints sized precisely as the host enumerated them. The PC-facing link is the USB device stack in
this firmware. `XQ-05`'s reading (b) — "a bridge chip owns USB and this MCU only speaks USART3" — is
**refuted** for the report path.

What remains open in `XQ-05` is narrower: why the descriptor dispatcher is reachable only from the
USART3 parser. That is now a *code-organisation* question, not a transport question.

---

## 5. The report sender — channel byte inside the payload selects the endpoint

`sub_8009E3C(otg, data, ignored)` copies into staging `0x20001524` and dispatches on **`data[0]`**:

| `data[0]` | Endpoint | Length |
|---|---|---|
| 1, 6, 9 | `0x81` | 8 |
| 2 | `0x83` | **12** (the measured `MI_02` stream) |
| 7 | `0x82` | 10 (the pen interface) |
| other | — | returns 2 (error) |

then `sub_8005146(ep)` and `sub_80051F8(ep, buf, len)`. **verified**

`sub_800A140(data, unused)` is the guarded entry: it checks `byte_20000533` (USB-configured flag) and
calls the sender. Its only caller is `sub_8006B40`, which sends a **13-byte** buffer at
`0x200015D4`.

`sub_8006B40` is called only from `sub_8009F8C`, which is **not called directly anywhere** — it is
installed as the driver hook at `unk_200001C0 + 0x14` and invoked from the main loop through
`sub_8009D54` (`LDR R2,[R0,#0x14]; BX R2`). **verified**

So the emission path is: main loop → bit 19 of the event word → `sub_8009D54` → driver hook
`sub_8009F8C` → `sub_8006B40` → `sub_800A140` → `sub_8009E3C` → `sub_80051F8` → FIFO.

---

## 6. The interrupt-to-application linkage — **still not closed, and it is the honest gap**

`sub_8003E8C` (IRQ 40) and `sub_8003FDC` (IRQ 23) are EXINT dispatchers with an identical shape:

```
test flag N  →  clear flag N  →  load fn ptr from off_20001588  →  if non-null, call fn(0, N)
```

Sixteen flags are walked per handler, each mapping to a distinct message id (15, 14, 13, 12, …).

**`off_20001588` is never written anywhere in the image.** It is installed at runtime through the
driver registration in `sub_800A084` → `sub_8005ABE(otg, 1, &dword_2000026C, &unk_200001C0,
&unk_20000250)`. The registration is visible; the field it lands in is not resolvable statically from
the image alone.

**Therefore the sentence "one pen event produces one report" is not established.** What is
established is that the EXINT handlers hand a message id to a callback pointer, and that the report
sender is driven by a bit in an event word that the main thread receives from the blocking wait.

---

## 7. Where the ceiling lives, after pass 3

| Candidate | Change since pass 2 |
|---|---|
| **B1 digitizer event rate** | **Strengthened.** The firmware contains no periodic path to the report sender at all. Nothing samples; everything is driven by interrupts and one 10 ms / one 100 ms timer. |
| **B5 UART ring overflow** | Unchanged. 256-byte rings, `0xFF` flush, silent clear on overflow (`sub_8007108`). |
| **B7 consumer coalescing** | **Weakened as a rate limiter, strengthened as a loss path.** One thread with priority 32; the loop cannot merge events, but it *does* drop everything that is not `type == 8`. |
| **B2 USB frame pacing** | **Confirmed irrelevant to the caller side.** The sender is invoked from a bit in an event word, not from an IN-completion interrupt. Nothing in the emit path waits on a USB token. |
| **B6 RTOS tick** | Refuted as a cause. Confirmed again: 1000 Hz, shortest delay 50 ms. |
| **B3 / B4** | Unchanged: real, small, not the ceiling. |

The shape that survives is uncomfortable but consistent: **the firmware has no mechanism that would
prevent faster reports, and no mechanism that would produce them.** Every path to the endpoint is
event-triggered. That points at the digitizer (B1) or at a producer that never fires faster — and
neither is visible in this image.

---

## 8. XH-01 status

Unchanged in lifecycle `testing`, confidence `low`, but the candidate set has shifted again:

- **Refuted, high confidence:** a firmware timer at the measured period. Re-confirmed a third time.
- **Refuted, high confidence:** USB transport pacing as *the caller-side* limit. Nothing in the emit
  path waits on a USB token; the hook is invoked from an event bit.
- **Weakened:** coalescing at the consumer. One thread, and it does not merge — it discards other
  types, which loses events rather than pacing them.
- **Standing:** the digitizer's own event rate, and the untraced `off_20001588` callback that decides
  what the EXINT handlers actually deliver.

The honest summary is that the application is *downstream* of the phenomenon. It cannot explain
~211 Hz because nothing in it is capable of pacing anything.

---

## 9. Method notes

- `bun scripts/fw/at.ts <addr>` resolves an address to its enclosing function by numeric comparison.
  The earlier `awk` version coerced 8-digit hex to decimal and mis-attributed two functions.
- `bun .scratch/fw/rng.ts <lo> <hi>` dumps an address range. The earlier `sed /a/,/b/p` form dumped to
  EOF when the end pattern did not match.
- The listing is CRLF; every `$`-anchored regex needs normalising first.
- `funcs.tsv` says 660 functions; `callGraph.ts` recovers 450. The difference is vector-table stubs
  with no body — not a loss.

---

## What this does not grant

No device operation, no write, no protection change, no hardware modification. Everything above is
derived from a preserved artifact. `XD-06` and `XD-07` remain `active` with `grants: []`; all four
sensitive gate classes remain ungranted. The stock archive is unmodified and
`bun run scripts/acq/verifyStock.ts` still reports `archive intact — 0 findings`.
