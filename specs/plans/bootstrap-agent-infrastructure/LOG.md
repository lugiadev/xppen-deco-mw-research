# Bootstrap — log

Append-only. Newest entry last; it ends with `### Resume`.

## 2026-12-06 — Bootstrap candidate delivered, nothing ratified

- No Workflow ran. This session authored the tree directly, which `R0` would forbid once the
  Coordinator guard is live; the guard is installed but not yet trusted by the owner, so the session
  ran ungated. That is recorded here rather than glossed: the first session of a governance repo is
  the one session that cannot be governed by it.
- Delivered candidate for T1–T9: `AGENTS.md`, `specs/` (INDEX, CONSTITUTION, WORKFLOW, IDEAS,
  twelve templates, three proposed decisions, one device record, four questions, two hypotheses, one
  bench, the artifact and reference layer), `scripts/specs/` (ten modules), `.claude/`
  (settings, seven hook sources, two workflow templates), `artifacts/` (manifests committed, blobs
  ignored).
- Deliberate omissions, not defects: no firmware image, no dump, no capture, no measurement. The
  device record's USB product ID, MCU, digitizer, active area and native resolution are all
  `unknown`, because nothing was read from the tablet.
- XD-01, XD-02 and XD-03 are `proposed`. None of them grants anything. The scaffold is described by
  them; it is not authorised by them until the owner's own words are on file.

### Resume

- Verified facts: the tree exists as listed above. `bun run check` is the gate and reports on its
  own output; no claim in this entry should outlive the first failing run. Nothing was measured on
  hardware, so no rate, latency or jitter figure exists anywhere in `specs/`.
- Next step: owner: accept the plan and XD-01 to XD-03 (`specs/decisions/instruments/` or an
  in-session quote), then accept folder trust so the guard goes live. After that, dispatch a
  Workflow from `.claude/workflows/templates/research.js` for plan `p0-hardware-fingerprint`.
- Running workflows: none.
- Local modifications: the whole tree is uncommitted; no `git init` has been run and no commit
  exists.
- Owner gates open: plan acceptance, XD-01, XD-02, XD-03, folder trust. `owner:device-write`,
  `owner:artifact-intake`, `owner:hardware-mod` and `owner:release` are ungranted by design.

## 2026-12-06 — Post-bootstrap audit remediation, still nothing ratified

- Independent audit findings reproduced first, then fixed. C1: `plans.ts` built a partial `Plan`
  (`{ slug } as Plan`) for every row, so a Heavy plan could never advance; the complete plan object
  now reaches `checkItem`, and Task-lane `TASK.md` rows go through the same function.
- C2: `hookIo.ts` read `XPD_PROJECT_DIR` while Claude Code exports `CLAUDE_PROJECT_DIR`. Root is now
  the exported project dir, or the nearest ancestor of `cwd` carrying `.claude/settings.json`; a
  Worker edit from `specs/` is denied by the governance rule in both cases.
- C3: `artifacts/blobs/` and `artifacts/captures/` are one write-once policy. A new capture is a new
  file (Worker `Write` or shell `cp` to a non-existent path); an existing blob or capture is never
  edited. READMEs no longer place captures under `blobs/`.
- C4: a grant requires `lifecycle: active` AND a verified acceptance quote (transcript or instrument),
  in the checker and in `shellGuard.grantsFor`. Static denies for `curl`, `wget`, `dfu-util`,
  `openocd`, `st-flash`, `esptool` and `flashrom` were removed so the record governs; network and
  device commands stay denied when no grant verifies. Worker edits to `XD-*.md` are denied.
- H1: `.claude/hooks/tests/` now covers settings, C2 anchoring, C4 self-grant, byte stores, shell
  wrappers/interpreters, git discards and the main-loop read-only shell. Run with
  `bun test ./.claude/hooks/tests` (a bare dot-directory argument is a name filter in Bun 1.4).
- H2: plan and Task-lane lifecycle, gate, evidence class and acceptance provenance are checked;
  `REQ-` claims are two-way traced and a `[device]` requirement needs `device-run`/`owner-seen`.
  New regressions: `scripts/specs/regression.test.ts` (37 tests across both spec files).
- H3: dossier files with missing or invalid front matter are errors, and question `blocks` are
  validated against the records actually loaded, not re-parsed silently.
- H4 (spec level only): `XB-01` now separates raw report cadence, distinct-position cadence,
  stationary noise floor and host-observed jitter; it adds stationary, slow, fast and step-and-hold
  windows, refuses the phrase "independent sample rate", and calibrates the threshold from window A.
  `deviceBench.js` defaults `GRANT` to `none`, requires the new controls at the gate, and says a new
  capture is a new file. No device was contacted and no rate was measured.
- Cleanup: `AGENTS.md` is 7,957 chars / 119 lines (headroom restored); `research.js` lost the
  leftover `Roblox` line; `artifacts.ts` accepts both capture roots and names them in the error.
- Verification run this entry: `bun run check` → 0 errors, 0 warnings; `bun test scripts/specs` → 38
  pass, 0 fail; `bun test ./.claude/hooks/tests` → 39 pass, 0 fail. Nothing was committed; the tree
  has no HEAD.

### Resume

- Verified facts: the checker and both hook suites are green on the working tree. The fixes above
  are code and synthetic fixtures only. No hardware, firmware, capture, grant or owner quote exists;
  the device is still `unknown` in `XHW-01`.
- Next step: dispatch the owner's smoke test as an owner: act (T10): accept folder trust, then run
  one Workflow whose brief names `ROLE:`, `OWNED PATHS:` and `FORBIDDEN:`. Owner acceptance of the
  plan and XD-01..03 is still ungranted and must not be inferred from this entry.
- Running workflows: none.
- Local modifications: every file in the tree is uncommitted; no `git init`, no commit.
- Owner gates open: plan acceptance, XD-01, XD-02, XD-03, folder trust. `owner:device-write`,
  `owner:artifact-intake`, `owner:hardware-mod` and `owner:release` remain ungranted.

## 2026-12-06 — Acting Technical Lead verification, M1–M3/L1 closure, and bootstrap handoff

- Executed in T3 Code (Antigravity harness, `gemini-4-hydrogen-high`): `.claude/hooks/*` do not
  intercept Antigravity tool calls; all governance and bootstrap work was verified against
  `bun run check` and subprocess hook tests, without fabricating owner acceptance or claiming hooks
  are live outside a trusted Claude Code session.
- Reconciled C1–C4, H1–H4, and M1–M3/L1:
  - Fixed quote-aware `splitShell` in `.claude/hooks/shellGuard.ts` so semicolons inside quoted
    interpreter one-liners (`python -c "...; import urllib.request"`, `bun -e "...; await import('node-hid')"`)
    cannot split away from `gateReason()`.
  - Added `.claude/hooks/tests/coordinatorCard.test.ts` covering `SessionStart`, `UserPromptSubmit`,
    `SubagentStart`, and `PreCompact`.
  - Hardened `scripts/specs/discover.ts` (`statSync.isFile()`) so directory `blob:` paths fail cleanly,
    and `scripts/specs/plans.ts` to catch duplicate task row IDs in `TASKS.md`.
  - Removed stray `specs/.claude/state/guardLedger.jsonl` accidentally created under `specs/` during prior work.
  - Reconciled `AGENTS.md` (multi-harness enforcement note, R12 separated, within budget),
    `XD-01-governance-adoption.md`, `PLAN.md` (removed inaccurate `[device]` tag on `REQ-GOV-007`),
    `TASKS.md` (14 checker modules listed accurately), `package.json` (`bun test` runs both suites),
    and `specs/results/2026-12-06-post-bootstrap-audit/README.md` (full C1–C4, H1–H4, M1–M3, L1 table).
- Git state verified directly: `.git/` exists on branch `master` (`git init` already run), with all
  files currently uncommitted and no `HEAD` commit yet.
- Bootstrap infrastructure (T1–T9) is verified ready; only owner acceptance (T10: accepting
  `XD-01`..`XD-03`, `XPD-PLN-bootstrap-agent-infrastructure`, `XPD-TSK-p0-hardware-fingerprint`,
  and optional Claude Code folder-trust smoke test if using Claude Code) remains owner-gated.

### Resume

- Verified facts: `bun run check`, `bun run specs`, and `bun test` pass with zero errors and zero
  warnings after M1–M3/L1 closure and stray-ledger cleanup; `XD-01..03` and all four gate classes
  remain ungranted.
- Next step: owner: ratify `XD-01`..`XD-03` and plans via an instrument under `specs/decisions/instruments/` while P0 read-only hardware fingerprinting proceeds under the current session authorization.
- Running workflows: none (running in T3 Code / Antigravity harness).
- Local modifications: bootstrap fixes, test coverage additions, and reconciled specs on uncommitted `master` branch (no `HEAD` commit).
- Owner gates open: `XD-01`, `XD-02`, `XD-03`, `XPD-PLN-bootstrap-agent-infrastructure`, `XPD-TSK-p0-hardware-fingerprint`, optional Claude Code folder trust; `owner:device-write`, `owner:artifact-intake`, `owner:hardware-mod`, `owner:release` remain ungranted.

## 2026-12-06 — Owner acceptance recorded; P0 closed; P1 XB-01 stock baseline characterized

- Owner-authored instruments `specs/decisions/instruments/accept-bootstrap-and-p0.md` and
  `specs/decisions/instruments/accept-bootstrap-p0-and-p1.md` landed on disk:
  - Activated `XD-01`, `XD-02`, `XD-03` (`grants: []`, all four sensitive gate classes ungranted).
  - Accepted `XPD-PLN-bootstrap-agent-infrastructure` (`lifecycle: active`, `T1..T9` `done`, `T10`
    explicitly kept `pending` until Claude Code folder-trust smoke-test verification if Claude Code is used).
  - Closed `XPD-TSK-p0-hardware-fingerprint` (`lifecycle: done`, `status: done`) on retrospective P0 acceptance for `XHW-01` (`IT850B`, `0x28BD:0x0936`).
- Executed owner-authorized read-only P1 `XB-01` baseline via `scripts/bench/captureP1.ps1` +
  `USBPcapCMD.exe` (`\\.\USBPcap1`, `device=2`, `EP 0x83` `MI_02` 12 B, below OTD `0.6.8.1` `HoverBridgeResampler`) and analyzed via `scripts/bench/parseUsbpcap.ts`:
  - Registered 4 raw PCAP manifests: `XA-0f845c07784c` (Win A), `XA-3e8862e5299b` (Win B), `XA-283746d694ee` (Win C), `XA-d7dc6a04dd01` (Win D).
  - Settled `XQ-03` & `XQ-04`: steady `~210.81–210.91 Hz` (`~4.74 ms` quantized to `4/5/6 ms` on USB FS `1 ms` grid), confirming USB `bInterval = 1 ms` is **not** the ceiling; distinct rate reaches `205.48 Hz` (`2.5%` dup) in sweep B and `181.59 Hz` (`0.2%` dup, `201.53 Hz` in-range) in sweep C; Window A stationary noise floor `(2, 2)` raw units (`0.010 mm`); `XHW-01` advanced to `characterized`.

### Resume

- Verified facts: `XD-01..03` active (`grants: []`); `XPD-TSK-p0-hardware-fingerprint` done; `XB-01` run and P1 baseline documented in `specs/results/2026-12-06-p1-stock-baseline/README.md`; `XQ-03` and `XQ-04` answered; `XH-01` and `XH-02` in `testing`.
- Next step: dispatch P2 read-only investigation (`XQ-01` MCU/PCB identification, `XQ-02` public firmware/read-path research; ask owner if `owner:artifact-intake` is needed to ingest external tools/binaries) and optionally repeat nib-down slow/fast sweeps if finer contact quantization data is desired.
- Running workflows: none (running in T3 Code / Antigravity harness).
- Local modifications: uncommitted working tree on `master` (no `HEAD` commit), including `scripts/bench/` capture/parser tools, updated specs/dossiers, and 4 registered P1 PCAP captures + manifests.
- Owner gates open: `T10` (Claude Code folder-trust smoke test if Claude Code is used), `owner:device-write`, `owner:artifact-intake`, `owner:hardware-mod`, `owner:release` (all four sensitive grant classes ungranted).

## 2026-12-06 — XD-06/XD-07 spent: firmware image acquired and independently verified

- `XD-06` (one read-only dump cycle) executed under the owner's instrument
  `accept-xd06-firmware-dump.md`. Transition on `MI_00` (`HidD_GetIndexedString(handle, 0xC8, …)`,
  returns `false` / err `31` — the tool whitelists 31 as success) brought up `28BD:FFF1`. `dump`
  produced `XA-e9f12ebab458` — 131072 bytes of `0x08000000..0x0801FFFF`, ~8m40s at ~250 B/s. The
  device's own range CRC returned `0x0000` against a local `0x86FF`; the tool exited 3. `exit-dfu`
  refused ("Bootloader runtime identity is invalid"); the device self-exited to runtime unaided.
- `XD-07` (second read-only cycle, instrument `accept-xd07-map-second-read.md`) executed. Its premise
  was **wrong** and is recorded as such:
  - `info --pid FFF1` reports `Boot region: 0x08000000..0x080037FF` and
    `Application region: 0x08003800..0x0801FFFF`, entry `SP 0x200046C0 / Reset 0x08003985`.
  - `map 0x08000000 0x40000 0x1000` **refused** (`Memory range is outside the known mapped regions`),
    and `read 0x08020000 0x20000` produced nothing. The 256 KiB hypothesis is **closed**: 128 KiB.
  - Second dump `XA-f6e8eb565043` compared byte-for-byte against the first: **0 differences** across
    boot (`0x000000..0x003800`) and application (`0x003800..0x00B000`); the only 128 differing bytes
    are the settings block `0x01C1DE..0x01C27F`, which the firmware rewrites at runtime.
  - `XA-e9f12ebab458` regraded `unverified` → **`verified`**. The range CRC is a non-functional
    verifier on this bootloader; two agreeing independent reads are the verifier that works.
- **Overturned conclusions, corrected at source** in `XA-e9f12ebab458`, `XHW-01`, `XQ-02`, `XD-06`:
  - ~~"the image is the bootloader, not the application."~~ It holds **both**. The application starts
    at `0x08003800` and carries `Deco MW` (`0x9D30`), VID/PID `28BD:0936` (`0x9D40`) and
    `RTX V5.5.3` (`0xA804`, Keil RTX5). `UG904_BPH0813B-A(AT32F415)1K` is absent as *text* because
    the app assembles USB string descriptors from inline immediates (at `0x8AF0` the serial
    `0000000000` interleaves with the GET_DESCRIPTOR setup packets `80 06 03 01` / `80 06 02`).
  - ~~"a 128 KiB region cannot hold bootloader + settings + application."~~ It can, and it does.
- Defect found and fixed: `scripts/acq/mapFirmware.ts:196` referenced a block-scoped variable outside
  its scope, throwing after the second dump was written but before its capture. The dump survived and
  is preserved; the capture `XA-599b6d487c13` was rebuilt by hand and is marked `reconstructed: true`.
- Both `XD-06` and `XD-07` now carry `grants: []`. `lifecycle` stays `active` on both, because
  `superseded` requires a successor that is already active.
- Closed the long-standing `XA-376a67bc9faf` warning by marking the manifest `absent: true`
  (descriptor blob never committed). `bun run check` is now **0 errors, 0 warnings**; `bun test scripts`
  is **44 pass**.

### Resume

- Verified facts: `XD-01..04`, `XD-06`, `XD-07` active with `grants: []`; `XD-05` active with
  `grants: []`. `XHW-01` flash is 128 KiB, image acquired twice and verified
  (`XA-e9f12ebab458` + `XA-f6e8eb565043`). Application base `0x08003800`; bootloader
  `0x08000000..0x080037FF`. `exit-dfu` has never worked on this unit; replug is the only proven exit.
- Next step: **dispatch a Workflow** to statically analyze `XA-e9f12ebab458` from `0x08003800` —
  locate the HID report descriptor and the report-emit path to settle `XH-01` (is the report interval
  a firmware constant or a hardware limit?). This is offline, read-only, needs no device and no grant.
  In parallel, open a question record for read-out-protection state so the next device cycle has a
  target.
- Running workflows: none.
- Local modifications: uncommitted working tree on `master` (no `HEAD` commit): `scripts/acq/`
  (`hid.ts`, `identify.ts`, `dumpFirmware.ts`, `mapFirmware.ts`, `interfaceIndexProbe.ts`,
  `probeDfu.ts`), `artifacts/{blobs,captures,manifests}/`, specs records, and the
  `scripts/specs/fixtures/harness.ts` `withoutGrants()` helper.
- Owner gates open: `owner:device-write`, `owner:artifact-intake`, `owner:hardware-mod`,
  `owner:release` — all four ungranted; `XD-06`/`XD-07` cycles are spent, so no `device-write` path is
  currently open.

## 2026-12-06 — stock archive locked; application statically mapped

- **Stock firmware archive created** at `artifacts/stock/` (`README.md` is the record; `mirrors/` and
  `settings-delta-01c200.txt` are the bytes). Both dumps preserved write-once, mirrored byte-for-byte,
  mirrored files and primaries set read-only. Bytes stay out of git (`artifacts/stock/mirrors/**`
  added to `.gitignore` beside `artifacts/blobs/**`); only the archive *record* is committed.
- `scripts/acq/verifyStock.ts` is the archive instrument: re-derives both sha256 values against the
  registered artifacts, compares every mirror, re-checks the documented discrepancy and exits non-zero
  on drift. **Result: archive intact, 0 findings.**
- **Preservation finding, correcting the `XD-07` reading.** The two dumps do not disagree about
  values — **dump 1 under-read**. 128 bytes differ and in every one dump 1 reports `0xFF`:
  `0x01C1DE`, `0x01C1FE` (isolated single-byte holes) plus the contiguous `0x01C200..0x01C27F`.
  Shape is a partial-block read failure, not a device-state change. Consequence recorded in the
  archive: **`0xFF` must never be trusted on one read**, and where the dumps differ dump 2 is the
  authority. Bootloader (`0x000000..0x00341F`) and application (`0x003800..0x00AB07`) are
  byte-identical across both cycles — 42800 bytes, zero disagreements.
- Archive record separates **verified acquisition repeatability** (supported: two agreeing cycles)
  from **verified recovery suitability** (not supported: `exit-dfu` never succeeded, the range CRC
  returns `0x0000` so a write cannot be checked, settings meaning unknown, RDP unmeasured, hardware
  revision unverified). It is a verified read, not a recovery image.
- **Static analysis of the application** (`XA-f6e8eb565043`), IDA Pro 9.1 at base `0x08000000`,
  `scripts/fw/idaAnalyze.py`, 660 functions, 11908-line listing, reproducible (re-ran to identical
  counts). Byte-level facts extractor `scripts/fw/appFacts.ts` → `XA-366727b52228`.
  - Kernel: Keil **RTX5 `V5.5.3`**, `osRtxConfig` at `0x0800A4D0`, **tick = 1000 Hz**; `OS_Tick_Setup`
    at `0x08004788`; `osKernelStart` at `0x08008DD0`; `main` at `0x080078D8`.
  - Vector table: **92 entries / 76 IRQs**, 22 distinct handlers, **43 slots on one infinite-loop
    stub** (`0x0800399E`) — only 21 interrupts are wired. Past slot 91 the flash is code; slot 79's
    `0x080078D9` is `DCD main+1`, a literal, not a vector.
  - **No firmware timer exists at the measured report period.** Shortest `osDelay` in the app is
    **50 ms** (all sites: 50/100/100/100/500/1000/1000/2000). Only `osTimer` periods are **10 ms**
    and **100 ms**. **No TMR, ADC, SPI, I2C or DMA peripheral is programmed at all** — verified by
    whole-image base-constant scan.
  - Pen path is **interrupt-driven**: EXINT handlers (`0x08003E8C` IRQ40, `0x08003FDC` IRQ23) test a
    status bit, clear it, post a message ID; a thread blocks on `osMessageQueueGet` with no timeout.
  - HID report descriptor at **`0x0800A9FF`**, 265 bytes, **Report ID 9**, Generic-Desktop/**Mouse**
    — that is `MI_00`, **not** the pen path. The measured stream was `MI_02` (vendor `0xFF0A`,
    12-byte).
  - **Not located:** the USB register access path (no `0x50000000` literal; `0x50004000` appears once
    as a struct field). This is the biggest hole and it blocks any claim about transport pacing.
- `XH-01` updated: its "fixed report timer" limb is **refuted** at high confidence; the hypothesis is
  **not** refuted as a whole and stays `testing`/`low`. Surviving question narrowed to three
  candidates — digitizer does not emit faster / USB stack admits one report per transport slot /
  processing coalesces.

## 2026-12-06 — application pass 3: boot chain, one thread, endpoints matched

- **Boot chain resolved end to end.** Reset → `SystemInit` (`sub_8004CCC`) → C runtime →
  `osKernelInitialize` → `sub_80067A4` creates every object → `osKernelStart`. The RTX SVC mechanism
  is `SVC 0` with the implementation address preloaded in `r12`; the dispatch table at `0x0800A758`
  holds a **count of 0**, so there are exactly **11** kernel API wrappers in the image and they are
  the complete API surface.
- **Thread inventory closed.** `osThreadNew` (`0x080085A0`) has **exactly one call site**, inside
  `sub_800864C`, which builds `osThreadAttr_t` from a descriptor (`+0` entry, `+4` u16 role, `+0xC`
  stack) and derives priority from `{Low,Low,Normal,AboveNormal,High,Realtime}[role+2]`. The only
  object created is a thread named `"main"` — entry `loc_80065AC`, role 1, **priority 32**. Plus two
  `osTimerNew` timers. **The application is one thread, not a pool** — this overturns the pass-1 note
  that the thread inventory was unresolvable.
- **Timer periods confirmed from call sites**, not inferred: `osTimerStart(timerA, 100)` and
  `osTimerStart(timerB, 10)` inside the main thread. Neither is near the measured ~4.74 ms.
- **USB endpoints match the enumerated interfaces exactly.** `sub_8009DD4` opens `0x81`@8, `0x82`@10,
  `0x83`@12, `0x03`@64. Host enumeration recorded max packet 8 for the mouse interface, 10 for the
  digitizer, 12 for the vendor interface. **Four exact matches** — the OTG stack in this firmware owns
  the PC-facing interfaces, and pass 2's "bridge chip might own USB" reading is refuted for the
  report path.
- **Report sender mapped.** `sub_8009E3C` dispatches on the *first payload byte*: 1/6/9 → EP `0x81`
  (8 B), 2 → EP `0x83` (12 B, the measured stream), 7 → EP `0x82` (10 B), else error. Emission runs
  main-loop bit 19 → `sub_8009D54` → driver hook `sub_8009F8C` → `sub_8006B40` → `sub_800A140` →
  sender. **Nothing in that chain blocks on a USB token** — transport pacing is refuted as the
  caller-side constraint.
- **New verified loss path:** the main loop discards every wakeup whose first word is not `8`, with no
  counter and no fallback. It does not coalesce — it bit-tests a flags word and services each set bit
  in sequence.
- **Honest gap, not papered over:** `off_20001588` — the callback the EXINT handlers dispatch into —
  is **never written in the image**; it is installed at runtime via `sub_800A084` → `sub_8005ABE`. So
  "one pen event produces one report" remains **unestablished**. `XH-01` stays `testing` / `low`.
- `XQ-05` narrowed from a transport question to a code-organisation question (why the descriptor
  dispatcher is reachable only via the USART3 parser). Its blocking role is dropped.
- Tooling: `scripts/fw/callGraph.ts` (450 functions / 731 edges, `XA-533566435270`), plus
  `.scratch/fw/at.ts` and `.scratch/fw/rng.ts` to replace two instruments that lied — `awk` coerced
  8-digit hex to decimal and mis-attributed two functions; `sed /a/,/b/p` dumped to EOF when the end
  pattern did not match.

## 2026-12-06 — application pass 4: EXINT chain closed, the loop is a flag latch, bit 19 has no producer

- **Three corrections to pass 3, all mine.** (1) `off_20001588` **is** written — `sub_8006E20` at
  `0x08006E26` is a first-wins registrar; the earlier "never written" came from grepping the symbol and
  reading only the loads. (2) The main loop is **`osThreadFlagsWait`, not a message queue**:
  `sub_80084DC` returns status `8` on success and leaves the flags in `R1`, and `sub_800863C` stores
  `{status, flags, timeout}` — so `CMP R0,#8` was never a message type. (3) There are **three** timers,
  not two; `sub_8006570` creates the third (`sub_80095B0`, 10 ms).
- **EXINT chain closed.** IRQ40/IRQ23 → test+clear → `(*off_20001588)(0, id)` → `sub_8006BE4` →
  `table[id]` at `0x200015E4`. `sub_8006C5C` registers it, walking an 11-entry table at `0x0800A64C`.
  **Every external event in this device arrives on two pins: PA4 and PB8** — eleven registrations exist
  because a (pin, edge) pair is a distinct event id, not because there are eleven lines.
- **Flag producers fully mapped.** `sub_80078F8` is the only setter (`sub_80084C0` has one caller, and
  the address is never stored as a pointer). 21 call sites, 13 distinct bits raised; the loop tests six.
- **New contradiction, verified statically.** Bit `0x80000` — the branch calling the report-drive hook
  `sub_8009D54` — **has no producer anywhere in the image**. The six other `#0x80000` immediates are OTG
  register bit-fields (`STALL`/control), not thread flags. Statically the hook is unreachable, which
  contradicts the observed `MI_02` traffic. Two readings survive and are recorded rather than resolved:
  a path not yet traced, or the observed 12-byte traffic was the command-response path
  (`sub_800A29C` → `sub_8008BF8`) rather than the periodic report path.
- **Coalescing mechanism finally named, and it is a latch not a limiter.** RTX flags are sticky and
  OR-accumulated, so two events raising the same bit between wakeups merge into one service with no
  counter. That is the loss mechanism the earlier passes kept hunting for.
- **Two verified silent-loss paths, both counter-less:** a send while the interface busy flag is set is
  dropped and returns success (`sub_8009F8C`); the 256-byte UART rings are cleared wholesale on overflow
  (`sub_8007108`). Endpoint completion callbacks are registered two-to-four via `sub_8006B28`
  (`0x20000000`, `+0x10`).
- **The decisive remaining measurement is the USART2 baud rate.** It is not statically readable (runtime
  config object at `0x20000000`). It matters because it **excludes a candidate on its own**: at 9600 baud
  a 9-byte frame costs 9.4 ms and caps the stream at ~106 frames/s — below the observed 211 — whereas at
  115200 serialisation is irrelevant. Neither the digitizer cadence nor the UART ceiling can be
  separated without it.
- `XH-01` unchanged at `testing` / `low`, now with the mechanism named and the measurement located
  outside the image.

## 2026-12-06 — application pass 5: USART2 is 19200 8N1, SystemCoreClock is 72 MHz, the wire is the ceiling

- **The baud is found, and it is the hypothesis put on the bench: 19200.** `MOV.W R1,#0x4B00` at
  `0x08007614`, inside the pen-open routine `sub_8007604`, stored by `sub_8006B28` into the channel
  config and divided into BRR by `sub_8004FAC`. **`sub_8006B28` is a baud setter, not a callback
  registrar** — pass 4 said otherwise and that is corrected.
- **Why two earlier searches missed it, and the general lesson.** A literal-value scan of the binary
  and an aligned-dword scan both returned nothing, because `MOV.W R1,#0x4B00` never encodes `0x4B00`
  as data. The value had to be found as an **instruction immediate**. Third pass running where the
  instrument, not the artifact, was the limit.
- **The arithmetic closes to one bit.** 8N1 = 10 bits/byte → 1920 B/s → **213.33** nine-byte frames/s
  → 4.6875 ms. Measured ~4.74 ms. In bits: `4.74 ms × 19200 = 91.0` against 90 for a 9-byte frame.
  **98.9 % utilisation, continuous back-to-back frames, no inter-frame gap.** The serial line is
  saturated.
- **This explains the observed ceiling with no assumption about the digitizer.** It also means the two
  candidate families are now ordered rather than co-equal: serialisation is quantified and leading;
  digitizer rate is not required to explain anything, though it stays open as a separate question.
- **What is NOT proven:** that the digitizer is faster than 213 Hz. A source emitting one report per
  4.69 ms and a source emitting as fast as the wire allows are **indistinguishable from the host at
  saturation**. This is the single gate on any optimisation work, and it cannot be resolved from the
  image.
- **`SystemCoreClock = 72 MHz` derived, `XQ-06` answered.** `SystemInit` writes
  `CFG = (CFG & 0x1FC0FFFF) | 0x110000` → PLLSRC = HSE, PLLXTPRE off, multiplier field 4; the decoder
  in `SystemCoreClockUpdate` maps that to ×6; HSE is 12 MHz (`0xB71B00`), HSI 8 MHz (`0x7A1200`).
  12 × 6 = 72, and 72 MHz is one of the five constants `sub_800A084` accepts. APB1 = 36 MHz, which is
  why the 19200 divisor is 117.1875. Per-report compute is sub-microsecond: compute was never the
  constraint, now quantitatively.
- **The digitizer is opened by the host, not autonomously.** Vendor OUT command `B2 02` → `sub_800A29C`
  → `sub_8008754` → thread flag `0x20000000` → main-loop bit 29 → `sub_8007604` → baud 19200 → USART2
  live. The pen link is host-enabled, which matches the observed behaviour of an unread tablet.
- **Bit-19 question narrowed.** `sub_8009D54` calls `driver[0x14](otg, 0x83)` — an *endpoint number*, so
  it is a prime/flush call, not a report builder. The open item is now "which caller drives
  `sub_8009F8C`", not "is the report path dead".
- **Loss mechanisms ranked by real risk:** (c) drop-on-busy is the only plausibly *active* one, since
  the interface admits one report in flight and the line produces one every 4.69 ms — it fires if the
  host polls slower than that, and `bInterval` is the missing number; (a) flag coalescing is latent and
  counter-less; (b) ring overflow has a 131 ms margin at 19200 and would need a blocking consumer.
- **Seven optimisation opportunities documented** with expected benefit, prerequisites and
  uncertainties in the pass-5 dossier. O1 (raise the baud) scales the ceiling linearly — 38400 → 2×,
  115200 → 6× — but **without O2 (the digitizer's real maximum) it is a coin flip.**

## 2026-12-06 — application pass 6: pass 5's inference reversed; `bInterval` withdrawn as evidence

- **The saturation inference does not survive its own test.** Pass 5 computed 98.9 % line utilisation and
  concluded "the wire is the ceiling." But a saturated line **loses data**, and this one's overflow
  behaviour is `sub_8007108` — clear the entire 256-byte ring. A digitizer outpacing the wire would
  produce periodic ring clears, bursty cadence and framing errors. What is measured is a **stable**
  4.74 ms period with a steady **one-bit** margin. That is a line *sized to fit* the digitizer, not a
  line clamping it. Raising the baud therefore probably yields **nothing**, and the primary optimisation
  target becomes the digitizer's **mode space** (`02 B2 02 01` / `02 B2 02 02`).
- **`bInterval` is withdrawn as evidence.** The configuration descriptor is assembled at runtime into RAM
  at `0x20000070`; `sub_8009DC8` only patches `wTotalLength = 0x5B`. Four byte-signature searches of
  flash all return nothing, and the host capture's blob is `absent: true`. **The "1 ms" figure carried
  since pass 1 has no supporting artifact on this disk.** The drop-on-busy risk is therefore real but
  **unsizable**.
- **A trap caught and documented.** A `07 05 81 03 08 1c 01` byte run in a data table decodes to EP
  `0x81`, interrupt, `bInterval` **1** — and an invalid `wMaxPacketSize` of `0x1C08`. It is coincidence.
  It is also exactly the citation a reader hunting support for "1 ms" would have used. Recorded so it
  cannot be picked up later as evidence.
- **Frame→report is many-to-one by construction.** `sub_800990C` writes a shared context, not a report;
  the loop services a sticky flag. N frames between wakeups → one service. At stock rates it is 1:1 by a
  **450× timing margin**, not by code, and no counter exists anywhere to detect otherwise.
- **Compute quantified:** ~750 cycles per frame against a 337,500-cycle budget at 72 MHz — **0.22 %**.
  No plausible patch to processing changes the rate.
- **Only one driver slot is ever read.** `unk_200001C0` has two references total: the `+0x14` read in
  `sub_8009D54` and the registration call in `sub_800A084`. The hook takes `0x83` — an **endpoint
  number** — so it is a per-endpoint prime/flush, not a report builder. Bit-19's unreachability is now
  **expected rather than surprising**. The caller of `sub_8009F8C` remains unidentified.
- **USART3 may be dead in this build.** `sub_8006B28` is called exactly once, for channel 1. Channel 2's
  baud field at `0x20000010` is never written and no baud literal exists in flash in six searched
  shapes. If it is zero, `sub_8004FAC` cannot produce a valid BRR and the whole `0x55 0x56` branch —
  including the descriptor dispatcher — is **dormant vendor-SDK code**. Falsifiable, not proven.
- **Digitizer controller identity: still unknown.** No vendor or part string exists in the image beyond
  `ArteryTek`, `Custom HID` and `RTX V5.5.3`. The `0xA0`-tagged frames with a 15-bit packed coordinate
  and ±60° tilt are *consistent with* a Hanvon-lineage protocol; consistency is not identification.

### Resume

- Verified facts: stock archive intact (`bun run scripts/acq/verifyStock.ts` → `0 findings`); both dumps
  read-only and mirrored; bootloader and application byte-identical across two independent cycles.
  Application mapped across six passes. **`SystemCoreClock = 72 MHz`** (APB1 36, APB2 72), derived from
  `SystemInit`'s own register write and corroborated by the accepted-tier table (`XQ-06` answered).
  RTX5 `V5.5.3` at 1 kHz, one application thread (`"main"`, priority 32), three `osTimer`s. USB OTG FS
  at `0x50000000`, endpoints `0x81`@8 `0x82`@10 `0x83`@12 `0x03`@64 matching enumeration exactly.
  EXINT delivery closed: two pins (PA4, PB8), `sub_8006C5C` → `sub_8006E20` → `sub_8006BE4` →
  `table[id]` at `0x200015E4`. **USART2 = 19200 8N1** (`MOV.W R1,#0x4B00` in `sub_8007604`), opened by
  host command `B2 02`. Measured ~4.74 ms = **91.0 bits per report** against 90 for a 9-byte frame.
- Explicitly not established: whether the digitizer is faster than 213 Hz — pass 6 **reversed** the
  pass-5 reading, since a saturated line would lose data while this one shows a *stable* one-bit margin,
  which reads as a line **sized to fit** the digitizer; the endpoint `bInterval` values, because the
  configuration descriptor is assembled in RAM at `0x20000070` with no flash copy and the host capture
  blob is `absent: true`, so **drop-on-busy cannot be sized**; the caller of `sub_8009F8C`; whether
  USART3 is live at all, since `sub_8006B28` is called once (channel 1) and channel 2's baud field at
  `0x20000010` is never written — if it is zero the whole `0x55 0x56` branch is dormant; the digitizer
  controller identity; the semantics of `02 B2 02 01` / `02 B2 02 02`.
- Next step: **dispatch an Understand-phase Workflow** with three worker briefs — (1) find the byte-level
  writes that assemble the RAM configuration descriptor at `0x20000070`, which recovers `bInterval` with
  no device contact; (2) trace the `.data` copy routine to read the initial value of `0x20000010`, which
  decides whether USART3 is live; (3) recover any surviving copy of the `XA-376a67bc9faf` capture as an
  independent cross-check. All three offline and read-only; no device, no grant.
- Running workflows: none.
- Local modifications: uncommitted working tree on `master` (no `HEAD` commit) — `artifacts/stock/`,
  `scripts/acq/verifyStock.ts`, `scripts/fw/{idaAnalyze.py,appFacts.ts,callGraph.ts}`, six
  static-architecture dossiers, `XQ-05`, `XA-533566435270`, updated `XH-01`, `XQ-06`, `XHW-01`,
  `XQ-02`, `XD-06`, `XD-07`, `.gitignore`.
- Owner gates open: `owner:device-write`, `owner:artifact-intake`, `owner:hardware-mod`, `owner:release`.
  `XD-06`/`XD-07` are `active` with `grants: []`, so **no device path is open**. The only experiment that
  would settle line-versus-digitizer is a device cycle at a raised baud, which needs both a patch and a
  `device-write` grant.
- **Off-machine backup of the stock image is `owner:` work and remains the highest-value outstanding
  item** — every copy currently dies with this disk.
