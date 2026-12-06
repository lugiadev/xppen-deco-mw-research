# `scripts/patches/rc/` — **RETIRED & UNSAFE (DO NOT FLASH)**

> **WARNING:** The Performance Release Candidate (`rc-e8443d821d31` and prior `rc-*` builds) is
> **permanently retired and unsafe**. Never flash any image built from this directory to a physical
> tablet.

## Why It Is Retired

1. **Fatal USB IRQ67 pointer dereference (`sof.s`, `0x0800F634`, `CL-120`):**
   `sof_tick` executes `ldr r0, [r0]` on `0x20000628` (treating a configuration field as a pointer)
   and dereferences `[r0, #0x0C]` -> `[r0, #0x14]`. Once stock USB initialization writes a non-zero
   value to `0x20000628`, the next USB interrupt enters `HardFault_handler` (`0x08000A2C`, `B .`) in
   **every mode, including Mode 0**.
2. **Unbalanced stack returns (`emit.s`):**
   `refresh` (`0x0800F898`) and `loadStale` (`0x0800F942`) execute `push {r4, lr}` and return with
   `pop {pc}`, popping saved `r4` into `PC` and leaking `LR`.
3. **SP alignment error (`emit.s`, `extrap.s`):**
   `rc_emit` and `rc_extrap` execute `push.w {r4-r9, lr}` (7 registers = 28 bytes) despite comments
   claiming 24 bytes for 8-byte SP alignment.
4. **Assembler drift (`assemble.py --check`):**
   `selector.s` (`0x0800FD00`, 32 B) was appended to `rcBytes.ts` in commit `b323fb3` without
   updating `assemble.py`, so `py scripts/patches/rc/assemble.py --check` exits `1`.

These files are preserved strictly for postmortem and offline analysis. See
[`docs/incident.md`](../../../docs/incident.md) and
[`docs/verification.md`](../../../docs/verification.md).
