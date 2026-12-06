# Incident Postmortem — RC Deployment, HardFault Brick, and Recovery

**Device:** `XHW-01` — XP-Pen Deco MW, model `IT850B` (`28BD:0936` runtime / `28BD:FFF1` resident bootloader), Artery `AT32F415` (Cortex-M4F, 128 KiB flash).  
**Baseline stock image:** `artifacts/blobs/deco-mw/ic902-main-f6e8eb565043.bin` (`XA-f6e8eb565043`, SHA-256 `f6e8eb5650433c5fb9589d985b1989c0181dbd65c37b0250d865e3aaaaf4c850`).  
**Faulty build:** `artifacts/builds/rc-e8443d821d31.bin` (`rc-e8443d821d31`, SHA-256 `e8443d821d314bda1a86e462dff63ec877f4db5c0c98e7a7baabdd39e72ee33c`).  
**Current state:** Stock firmware restored and verified (`a03d448`, `28BD:0936` with all five HID collections); zero hardware damage occurred.

> **Timestamp note:** Capture journals and git commit metadata carry machine wall-clock dates on `2026-12-06` (UTC `15:03–16:46Z`, local UTC+7 `22:03–23:47`), whereas several spec folders (`specs/results/2026-12-09-*`, `XD-08`, `XD-09`, `XA-2ebae73ecb04`) carry `2026-12-09` as their record date. Both are preserved verbatim below with timezone indicated.

---

## 1. Chronology

### 1.1 DFU transport errors and classifier bugs (`21:55–22:04` local)

1. **Error 31 (`ERROR_GEN_FAILURE`) misclassified as "not delivered" (`4a9c482`, `21:55:58` local):**  
   The vendor DFU trigger issues `HidD_GetIndexedString(handle, 0xC8, ...)` on `MI_00` (`UP=0x0001/U=0x0002`, `dwDesiredAccess = 0`). Probing indices on live `XHW-01` showed indices `0x00`/`0x01`/`0x02` returning `"Љ"`, `"Hanvon Ugee"`, and `"Deco MW"` in `~0.14–0.15 ms`, while `0xC8` returned Win32 error 31 (`ERROR_GEN_FAILURE`) in `~0.18 ms`. Because `0xC8` is not a valid string descriptor, the device **STALLs** `GET_DESCRIPTOR(STRING, 0xC8)`, which Windows surfaces as `ERROR_GEN_FAILURE`. Binary verification of `ic902-main-f6e8eb565043.bin` confirms the firmware path: string handler `0x08005D82` calls `sub_8009FB0`, where the `0xC8` arm at `0x08009FFE` (`cmp r1, #0xc8 ; mov.w r0, #0x40000000`) posts event bit 30 (`0x40000000`), disconnects USB, writes boot state `1`, and requests a system reset (`4a9c482`, CL-119). Windows' `Microsoft-Windows-Kernel-PnP/Device Management` journal recorded **ten** `28BD:0936 ↔ 28BD:FFF1` transitions in 22 minutes, each bootloader window lasting **~10.75 s** rather than the earlier assumed 8–10 minutes (CL-119).

2. **`Bun.sleepSync` event-loop deadlock (`3398897`, `22:04:09` local):**  
   `LiveBootloaderTransport` originally polled asynchronous HID Promises inside a `Bun.sleepSync(1)` spin loop. Because `Bun.sleepSync` blocks the Bun event loop, Promise callbacks could not execute until the spin loop expired, causing every wait to report a timeout after the underlying Windows I/O had already succeeded. Fixed in `3398897` by adding blocking `writeSync` and `readSync` in `scripts/bootloader/liveHid.ts` using `WaitForSingleObject` and `GetOverlappedResult`.

3. **First live bootloader round trip (`3398897`):**  
   With synchronous I/O in place, `cmd 1` (`info`) returned `[1, 1, 0]` (`reportId = 0x00`), and `cmd 4` (`rangeCrc`) matched the archived stock image (`0x3268` over the 1 KiB span at `0x08003800`, confirmed against `ic902-main-f6e8eb565043.bin`).

### 1.2 Silent `cmd 2` erase and initial stock restore (`22:03–22:10` local)

1. **Two aborted RC deploy attempts (`rc-deploy-journal.log`, `rc-deploy-journal-2.log`):**  
   - `2026-12-06T15:03:41.731Z` (`22:03:41` local): `liveDeploy` passed precheck on `rc-e8443d821d31`, bound `28BD:FFF1`, sent `cmd 2` (`0x08003800..0x0801F3FF`) at `15:03:41.760Z`, and stopped at `15:03:42.139Z` with `stopped erase no reply to cmd 2: erase outcome unknown`.  
   - `2026-12-06T15:03:56.772Z` (`22:03:56` local): a second run stopped identically at `15:03:57.179Z` (`3398897`).
2. **Read-only span map proves erase completed (CL-119):**  
   A read-only `cmd 4` sweep across all `32 × 4 KiB` spans showed `0x08000000..0x08002FFF` matched stock (bootloader intact), `0x08003000` straddled the bootloader tail and erased app head, `0x08004000..0x0800AFFF` was all `0xFF`, and `0x0801C000` (settings store) was erased. **`cmd 2` completes and never sends a reply.**
3. **Initial stock restoration (`restore-stock-journal.log`, `e4bb459`, `22:09–22:10` local):**  
   Because flash was already blank, the archived stock image was programmed directly without a second erase:  
   - `15:09:19.951Z` (`22:09:19` local): `attempt program body 0x8003808..0x800ab07` (39 frames per `e4bb459`)  
   - `15:09:24.953Z`: `ok program-body`  
   - `15:09:25.015Z`: `ok verify-body` (every 4 KiB span matched stock); `attempt arm-sp` (reset vector at `+4`, SP at `0x08003800` last)  
   - `15:09:25.039Z`: `ok verify-head`, `ok arm-sp`  
   - `finalize` (`cmd 5`) caused the device to leave the bus (Win32 error 1167 on next read) and re-enumerate as `28BD:0936` with all five collections. The owner confirmed the tablet was fully functional before proceeding.

### 1.3 Authorization (`XD-08` / `XD-09`) and `cmd 2` fix (`21:05–22:17` local)

- `XD-08` (`c4dcacf`, `21:05:42` local) granted `device-write` for one forward deployment of `rc-e8443d821d31.bin` after the owner archived `artifacts/` to Google Drive (`artifacts.rar`) and signed an `image-only` acknowledgement (`specs/decisions/instruments/accept-xd08-rc-deployment.md`). That single-transaction cycle was consumed by the aborted `cmd 2` erase and subsequent stock restoration.
- `XD-09` (`6805103`, `22:17:12` local) issued a fresh single-transaction `device-write` grant (`specs/decisions/instruments/accept-xd09-rc-deployment-retry.md`) alongside the `liveDeploy.ts` fix for silent `cmd 2`: send `cmd 2` once, treat silence as expected, and verify blank flash via `cmd 4` over both the program range and `0x0801C000`. *(Note: at closure handoff, `XD-08` still retained `lifecycle: active` alongside `XD-09`, causing `DeviceWriteGrant.fromRepository()` to return both citations and fail `liveTransport.test.ts:39`. During Project Closure, `XD-08` was marked `superseded` by `XD-09` and `XD-09` withdrew `grants: []`.)*

### 1.4 Byte-verified RC installation (`22:17–22:22` local)

1. `rc-deploy-final.log` (`15:17:24.214Z`–`15:17:24.629Z` = `22:17:24` local) and `rc-deploy-final2.log` (`15:18:07.851Z`–`15:18:12.290Z` = `22:18:07` local): both sent `cmd 2` once and stopped in `verify-blank` (`no reply reading 0x8003800`) because `cmd 4` ran immediately or after 4000 ms while the device had left/stalled on blank polling. (`643b543` added `eraseSettleMs` defaulting to `4000` and 4 `cmd 4` retry attempts.)
2. `rc-install-journal.log` (`15:19:22.738Z`–`15:19:31.371Z` = `22:19:22`–`22:19:31` local; commit `643b543` at `22:22:06` local):  
   - Blank verified by `cmd 4` (`0xc084` at `0x08003800` and `0x0801C000`, matching 1 KiB `0xFF` CRC-16/XMODEM).  
   - `15:19:22.738Z`: `attempt program body 0x8003808..0x800fd1f` (39 frames recorded in `643b543`)  
   - `15:19:31.241Z`: `ok program-body`  
   - `15:19:31.347Z`: `ok verify-body` (every 4 KiB span matched `rc-e8443d821d31.bin`); `attempt arm-sp`  
   - `15:19:31.371Z`: `ok verify-head`, `ok arm-sp`  
   - `finalize` (`cmd 5`) sent -> device re-enumerated as `28BD:0936` with all five HID collections, including the 12-byte pen interface.

### 1.5 Functional failure and wrong diagnoses (`22:22–22:28` local)

At `22:22:49` local, Windows Kernel-PnP logged event `1010` for `USB\VID_28BD&PID_0936` — the **last successful enumeration** on the patched firmware (`specs/results/2026-12-09-incident-report/README.md`). Immediately afterward:
- OpenTabletDriver `v0.6.8.1` detected no tablet; pen motion produced no cursor movement.
- Host writes to `MI_02` timed out with Win32 error 121 (`ERROR_SEM_TIMEOUT`).
- Subsequent reconnects logged PnP event `1011` with `USB\VID_0000&PID_0002` at **`22:23:13`**, **`22:27:21`**, and **`22:27:54`** local (electrically present, failing `GET_DESCRIPTOR(DEVICE)`). `Get-PnpDevice` showed `VID_28BD` nodes as `Present = False` (`CM_PROB_PHANTOM`), and both tablet LEDs flashed continuously.

Before root cause was found, the orchestrator advanced **two wrong diagnoses** (`7dcaae3`, CL-120):
1. **"Host-side transport issue":** Claimed `WriteFile` error 121 was a host problem and "enumeration is not function cut both ways." In reality, `ERROR_SEM_TIMEOUT` occurred because the firmware's USB interrupt handler never returned.
2. **"Uninitialised selector RAM at `0x200046E0`":** Hypothesised that garbage RAM above initial SP caused `rc_emit` to read an invalid mode. Disproven by `0x0800F60C..0x0800F62A`, which checks `*(0x200046FC) == 0x31504458` (`"XPD1"`) and zero-fills the 7 words at `0x200046E0..0x200046F8` before writing the magic value on first entry.

---

## 2. Instruction-Level Root Cause (`7dcaae3`, `22:28:53` local; CL-120)

Found during independent post-incident binary investigation (`7dcaae3`) and verified against `rc-e8443d821d31.bin` and `ic902-main-f6e8eb565043.bin` using Capstone 5.0.7. *(Attribution note: secondary closure handoff notes credit `GPT-6.2 Sol` for the RCA and PA15 investigations, whereas committed `specs/` and `git log` records for `7dcaae3`, `d09a64e`, and `1039e70` do not name a model; see [`docs/orchestration.md`](orchestration.md).)*

### 2.1 Primary defect: pointer dereference in `sof_tick` (`0x0800F634`)

The RC replaced the 4-byte branch at the IRQ67 (`USBFS`) vector body `0x080050EA`:

```text
stock  0x080050EA:  00 f0 db b8   b.w  0x080052a4   ; -> stock USB OTG FS dispatcher
RC     0x080050EA:  0a f0 89 ba   b.w  0x0800f600   ; -> sof_tick (with r0 = 0x20000628)
```

Immediately preceding `0x080050EA`, `0x080050E8` executes `ldr r0, [pc, #4]`, setting `r0 = 0x20000628` (the USB OTG state object itself). Stock firmware at `0x08006414` expects `r0` to **already be the object base**:

```text
stock 0x08006414:  c0 68         ldr  r0, [r0, #0xc]   ; OTG MMIO base (0x50000000)
      0x08006416:  01 21         movs r1, #1
      0x08006418:  40 69         ldr  r0, [r0, #0x14]  ; GINTSTS
```

The patch in `scripts/patches/rc/sof.s` misread `[0x20000628] + 0x0C` as a pointer indirection and inserted an extra dereference `ldr r0, [r0]` at `0x0800F634`:

```text
RC    0x0800F62C:  40 f2 28 60   movw r0, #0x628
      0x0800F630:  c2 f2 00 00   movt r0, #0x2000      ; r0 = 0x20000628 (object base)
      0x0800F634:  00 68         ldr  r0, [r0]         ; FAULT: loads config word *(0x20000628)
      0x0800F636:  00 28         cmp  r0, #0
      0x0800F638:  14 d0         beq  0x0800f664       ; safe exit only while *(0x20000628) == 0
      0x0800F63A:  c0 68         ldr  r0, [r0, #0xc]   ; dereferences config word as pointer
      0x0800F63C:  40 69         ldr  r0, [r0, #0x14]  ; wild address read -> HardFault
```

**Why the tablet enumerated and then wedged:**
1. At application reset, scatter entry 1 (`0x0800A4C0`) zero-fills `.bss` (`0x20000488..0x200046BF`), leaving `*(0x20000628) == 0`. Early USB interrupts hit `cmp r0, #0 ; beq 0x0800f664`, bypass the bad loads, and allow enumeration as `28BD:0936` to complete.
2. Stock USB initialization (`0x08006474` `strb r2, [r0, #2]` writing `1`, `0x0800648A` `strh r1, [r0]` writing `0x0408`) populates the config fields at `0x20000628` (`0x00010408`, nonzero).
3. On the very next USB interrupt (including any `SETUP` packet, SOF, or transfer), `0x0800F63A` dereferences that config value as a pointer, triggering a fault into `HardFault_handler` at `0x08000A2C` (`fe e7` -> `b #0x8000a2c`).
4. Because `0x080050EA` sits at the top of the only OTG global interrupt (`IRQ67`), *every* USB event (bus reset, enumeration, EP0 `SETUP`, SOF, RX, suspend) hits `sof_tick` first. No watchdog is armed, `IRQ42` (`0x080050F4`, EXINT line 18 wakeup) only clears the pending bit and returns, `NMI` (`0x080046EE`) executes `bx lr`, neither can preempt an active HardFault, and the software reset routine at `0x0800654C` (`SCB->AIRCR`) is unreachable (`a31b5c4`, `1039e70`).

### 2.2 Secondary defects in `rc_emit` and `rc_extrap` (`emit.s`, `extrap.s`)

Disassembly of `rc-e8443d821d31.bin` also confirmed two stack bugs in the cadence path (unreached during the crash because `sof_tick` faulted first in every mode, including mode 0):
- **Register-pop mismatch (`refresh` and `loadStale`):**  
  - `refresh` (`0x0800F898`) begins with `push {r4, lr}` (`10 b5`), but all three return sites (`0x0800F8B6`, `0x0800F8D4`, `0x0800F8D8`) execute `pop {pc}` (`00 bd`), loading saved `r4` into `PC` and leaving `LR` on the stack.  
  - `loadStale` (`0x0800F942`) similarly begins with `push {r4, lr}` (`10 b5`) and exits at `0x0800F958` with `pop {pc}` (`00 bd`).
- **SP alignment error (`rc_emit` and `rc_extrap`):**  
  Both `rc_emit` (`0x0800F800`) and `rc_extrap` (`0x0800FC00`) begin with `push.w {r4, r5, r6, r7, r8, sb, lr}` (`2d e9 f0 43`), commented in `emit.s` and `extrap.s` as `"24 bytes pushed, so SP is 8-byte aligned"`. Seven 32-bit registers push **28 bytes**, not 24, misaligning an 8-byte-aligned SP by 4 bytes across `BL` calls inside `rc_emit` (`sub_8006B40`, `sub_800A140`, `rc_extrap`). (Both functions do match their prologue with `pop.w {r4, r5, r6, r7, r8, sb, pc}` at `0x0800F894` and `0x0800FCE4`.)

---

## 3. Failed Replug and Express-Key Attempts, and Successful Recovery (`22:31–23:47` local)

1. **Software recovery ruled out (`f7e9029`, `22:31:06` local):**  
   Since `HidD_GetIndexedString(0xC8)` requires USB enumeration (`SETUP` on EP0 serviced by IRQ67), no software DFU entry is possible once `HardFault_handler` wedges the MCU.
2. **PA15 boot-gate discovery and failed 8-key reconnects (`d09a64e`, `a56090e`, `22:48–23:00` local):**  
   Inspection of the intact resident bootloader (`0x08002A2A..0x08002A44`) showed that with the settings store erased (`0x0801C000`), `PA15` low at reset bypasses `sub_8002710` and enters DFU. The owner held all eight express keys across USB reconnects, producing three `USB\VID_0000&PID_0002` PnP `1011` failures instead of `28BD:FFF1`.  
   **Why those tests proved nothing:** The Deco MW is battery-powered, with firmware-controlled power hold (`PA5` driven high at `0x08006AE4` and low on shutdown at `0x08006776`). Unplugging USB did not guarantee an MCU reset while the core was wedged in HardFault; PnP `1010`/`1011` events recorded USB hub attach/detach state, not MCU resets, so `0x08002A32` likely never executed during the key holds (`a56090e`).
3. **Exhaustive search (`1039e70`, `23:39:48` local):**  
   Six alternative recovery paths (Bluetooth RF SoC on `USART3`, USB dongle, `UgeeBootLoader.exe`, external button combo, `IRQ42`, hidden command/watchdog) were evaluated against survival under enumeration failure; none survived.
4. **Successful DFU capture and one-pass stock restore (`a03d448`, `23:45–23:47` local):**  
   A host monitoring window logged:
   ```text
   [22:59:30.022] USB enumeration ...
   [23:43:02.894] Device absent
   [23:45:38.537] DFU DETECTED!
   ```
   The device enumerated as `28BD:FFF1` (`ff00:1 in=65 out=65`, `1:6 in=8`). Restoration executed immediately (`artifacts/captures/emergency-stock-restore.log`, `XA-2ebae73ecb04`):
   - `2026-12-06T16:46:41.703Z` (`23:46:41.703` local): `cmd 1` OK; `cmd 2` erase sent once (silent), every 1 KiB span of `0x08003800..0x0800AB07` verified blank (`0xC084`); 39 frames programmed (`0x08003808..0x0800AB07`), every 4 KiB span verified against stock; reset vector written at `+4`, SP at `0x08003800` written last, head verified.
   - `16:46:52.028Z` (`23:46:52.028` local): `finalize` (`cmd 5`) sent.
   - `16:46:52.593Z` (`23:46:52.593` local): `complete 0936` — re-enumerated as `28BD:0936` with all five stock HID collections (`1:2 in=8 | 1:2 in=8 | d:2 in=10 | ff0a:1 in=12 | 1:6 in=8`).

---

## 4. Consolidated Mistakes

| # | Mistake | Root Error | Consequence |
|---:|---|---|---|
| 1 | Read Win32 error 31 (`ERROR_GEN_FAILURE`) as "not delivered" | Treated STALL of invalid string index `0xC8` as transport failure | Wasted a session; masked 10 successful DFU transitions in PnP logs |
| 2 | Used `Bun.sleepSync(1)` in Promise spin-wait | Blocked Bun event loop so Promise callbacks could not settle | Every bootloader poll timed out after I/O had already succeeded |
| 3 | Read `cmd 2` erase silence as failure | Assumed absence of a reply meant erase outcome unknown | Nearly triggered a second destructive erase on an already-erased tablet |
| 4 | Diagnosed post-flash failure as "host-side transport issue" | Blamed `WriteFile` error 121 on host USB instead of wedged device IRQ | Delayed instruction-level root-cause analysis |
| 5 | Proposed uninitialised selector RAM (`0x200046E0`) as cause | Missed magic guard at `0x0800F60C..0x0800F62A` | Chased a non-existent initialization bug |
| 6 | Treated Windows PnP `1010`/`1011` events as MCU resets | Conflated USB hub attach/detach with AT32F415 reset on battery-powered unit | Invalidated three replugs and eight express-key recovery tests |
| 7 | Treated 660 passing unit tests and 270 Capstone checks as correctness | Neither suite executed the interrupt handler or checked stack balance | Shipped an unexecuted `ldr r0, [r0]` fault directly to silicon |
| 8 | Treated modelled RC figures as performance evidence | Evaluated `fwModel.ts` over captured streams without hardware execution | Claimed gains (and `~9,500` extra reports) were never measured on hardware |

Mistakes 1, 2, 3, and 6 share one failure pattern: **interpreting the absence of an expected signal (or a hub/OS proxy for a signal) as negative proof about device state.**
