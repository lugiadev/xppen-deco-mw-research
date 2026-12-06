@ RETIRED & UNSAFE (7dcaae3, CL-120): DO NOT FLASH. `refresh` (0x0800F898) and `loadStale`
@ (0x0800F942) push {r4, lr} and return with pop {pc}. Preserved for postmortem study only.
@
@ origin: new - Track A RC, the release-candidate report emitter.
@
@ The emitter cave from scripts/patches/emitter/emitter.s, carried forward with exactly two changes:
@
@   1. `refresh` now reports whether a real sample landed on this pass (r0 = 1) instead of leaking
@      the second ring pop's status. The caller needs it: a report built from a sample that arrived
@      on this tick is a REAL frame and must go on the wire byte for byte; a report that merely
@      re-presents an older sample is SYNTHETIC and is where the resampler is allowed to speak.
@   2. The SYNTHETIC path calls `rc_extrap` (0x0800FC00) after loading the cache, so the position
@      fields advance by a bounded causal prediction. The REAL path does not call it: a fresh frame
@      is the device's own measurement and is never edited.
@
@ Everything else is the shipped emitter's logic, unchanged: stock gate in mode 0, a 4/2/1 SOF
@ divider, the 64-tick stale bound with the contact bit cleared, and stock's `sub_800A140` to send.
@ The cache is still popped into stock's own buffer 0x200015D4 in stock's order.
@
@ Selector 0x200046E0. Bits 0..1 pick the cadence, bit 2 disables extrapolation, bits 3..7 are
@ not read:
@   0 native (stock gate, stock timing, stock bytes, no extrapolation)
@   1 250 Hz | 2 500 Hz | 3 1000 Hz                    <- cadence, extrapolating
@   4 native | 5 250 Hz | 6 500 Hz | 7 1000 Hz         <- the same cadences, extrapolation OFF
@ Bit 2 is the A/B control: modes 5..7 are the shipped emitter's behaviour inside the same image, so
@ a hold-at-cadence run and an extrapolate-at-cadence run never differ by more than one RAM byte.
@
@ State block 0x200046E0 (0x20 B, above the initial SP, outside .bss):
@   +0x00 u8  mode         selector: bits 0..1 cadence, bit 2 hold flag
@   +0x01 u8  prevDt       ticks between the last two real samples; 0 = no previous sample
@   +0x02 u16 sofTick      incremented once per SOF in the IRQ67 hook
@   +0x04 u16 lastEmit     sofTick at the last queued frame
@   +0x06 u8  cacheValid
@   +0x07 u8  reserved
@   +0x08 u16 cacheTick    sofTick when the cache was refreshed
@   +0x0A u16 reserved
@   +0x0C .. +0x17         12-byte cached report
@   +0x18 u16 prevX        X field of the real sample before the cached one
@   +0x1A u16 prevY        Y field of the real sample before the cached one
@   +0x1C u32 magic        0x31504458 "XPD1"; a mismatch zeroes +0x00..+0x1B

    .syntax unified
    .thumb

    .equ STA,       0x200046E0
    .equ REPORT,    0x200015D4
    .equ STALE,     64
    .equ EXTRAP,    0x0800FC00

    .global  rc_emit

rc_emit:
    @ 24 bytes pushed, so SP is 8-byte aligned at every call below.
    push.w  {r4-r9, lr}
    mov     r6, r0                  @ keep the OTG object
    movw    r5, #0x46E0
    movt    r5, #0x2000             @ r5 = 0x200046E0, the state block

    ldrb    r0, [r5]
    ands    r0, r0, #3              @ bits 0..1 are the cadence; bit 2 is the hold flag
    beq.w   native

    movs    r3, #3
    subs    r3, r3, r0              @ 3 - (mode & 3)
    movs    r7, #1
    lsls    r7, r7, r3              @ period: 4, 2, 1 SOF ticks
    b.w     cadence

native:
    mov     r0, r6
    bl      #0x08006B40             @ stock gate and drain, untouched
    cbz     r0, out
    bl      capture                 @ keep the cache warm for a later mode change
    movs    r0, #1
    b.w     out

cadence:
    bl      refresh                 @ r0 = 1 when a real sample landed on this pass
    mov     r4, r0

    ldrh    r2, [r5, #2]
    ldrh    r3, [r5, #4]
    subs    r2, r2, r3              @ ticks since the last queued frame
    cmp     r2, r7
    bcc.w   skip
    ldrh    r2, [r5, #2]
    strh    r2, [r5, #4]            @ lastEmit = sofTick

    ldrb    r0, [r5, #6]
    cbz     r0, skip                @ nothing cached yet: a zeroed frame is not a report

    ldrh    r2, [r5, #2]
    ldrh    r3, [r5, #8]
    subs    r2, r2, r3              @ age of the cached sample
    cmp     r2, #STALE
    bhi.w   stale

    cbz     r4, synthetic           @ no fresh sample: this report is manufactured
    bl      loadCache               @ a real frame: bytes 0..11 are stock's own
    b.w     send

synthetic:
    bl      loadCache
    ldrb    r0, [r5]
    tst     r0, #4                  @ bit 2: hold at the cadence, no extrapolation
    bne.w   send
    bl      #EXTRAP                 @ advance X and Y by the bounded causal prediction
    b.w     send

stale:
    bl      loadStale               @ 64 ticks with no sample: clear the contact bit, never predict
send:
    movw    r0, #0x15D4
    movt    r0, #0x2000
    movs    r1, #0xd
    bl      #0x0800A140             @ stock transmit: staging copy, EP 0x83, FIFO
    b.w     out
skip:
    movs    r0, #0
out:
    pop.w   {r4-r9, pc}

@ ---------------------------------------------------------------- helpers

@ refresh: stock's two ring pops, same order as sub_8006B40 (A at 0x20000038, then B at 0x20000024),
@ both into the report buffer. r0 = 1 when a pop landed and the cache was refreshed, 0 otherwise.
@ The shipped emitter returned the B pop's status, which is always 0 on the branch that reaches it;
@ the REAL/SYNTHETIC split needs the answer for both rings.
refresh:
    push    {r4, lr}
    movw    r0, #0x0038
    movt    r0, #0x2000
    movw    r1, #0x15D4
    movt    r1, #0x2000
    bl      #0x08008784
    cbz     r0, ring_b
    bl      capture
    movs    r0, #1
    pop     {pc}
ring_b:
    movw    r0, #0x0024
    movt    r0, #0x2000
    movw    r1, #0x15D4
    movt    r1, #0x2000
    bl      #0x08008784
    cbz     r0, no_pop
    bl      capture
    movs    r0, #1
    pop     {pc}
no_pop:
    movs    r0, #0
    pop     {pc}

@ capture: 12 bytes from the report buffer into the cache, stamped with the current SOF tick, and
@ the sample it replaces recorded as the previous one. prevDt is the interval that ended at this
@ sample, in SOF ticks, clamped to 255; 0 means "there was no previous sample" and blocks prediction.
capture:
    push    {r4, lr}
    movw    r1, #0x15D4
    movt    r1, #0x2000
    movw    r2, #0x46E0
    movt    r2, #0x2000

    ldrb    r3, [r2, #6]            @ cacheValid
    cbz     r3, cap_first

    ldrh    r3, [r2, #2]            @ sofTick
    ldrh    r4, [r2, #8]            @ cacheTick
    subs    r3, r3, r4              @ interval since the sample being replaced
    cmp     r3, #0xff
    bls     cap_stamp
    movs    r3, #0xff
cap_stamp:
    strb    r3, [r2, #1]            @ prevDt

    ldrh    r3, [r2, #0x0e]         @ the cached X, about to be overwritten
    strh    r3, [r2, #0x18]         @ prevX
    ldrh    r3, [r2, #0x10]         @ the cached Y
    strh    r3, [r2, #0x1a]         @ prevY
    b       cap_copy
cap_first:
    movs    r3, #0
    strb    r3, [r2, #1]            @ prevDt = 0

cap_copy:
    ldr     r3, [r1]
    str     r3, [r2, #0x0c]
    ldr     r3, [r1, #4]
    str     r3, [r2, #0x10]
    ldr     r3, [r1, #8]
    str     r3, [r2, #0x14]

    ldrh    r3, [r2, #2]            @ sofTick
    strh    r3, [r2, #8]            @ cacheTick = sofTick
    movs    r3, #1
    strb    r3, [r2, #6]            @ cacheValid = 1
    pop     {r4, pc}

@ loadCache: the cached report, byte for byte, into the report buffer.
loadCache:
    push    {r4, lr}
    movw    r1, #0x46EC
    movt    r1, #0x2000
    movw    r2, #0x15D4
    movt    r2, #0x2000
    ldr     r3, [r1]
    str     r3, [r2]
    ldr     r3, [r1, #4]
    str     r3, [r2, #4]
    ldr     r3, [r1, #8]
    str     r3, [r2, #8]
    pop     {r4, pc}

@ loadStale: the cached report with the contact bit cleared, so a frozen sample is presented as a
@ release rather than as a pen still held down. Byte 1 bit 0 is the only bit touched.
loadStale:
    push    {r4, lr}
    bl      loadCache
    movw    r2, #0x15D4
    movt    r2, #0x2000
    ldrb    r3, [r2, #1]
    bic     r3, r3, #1
    strb    r3, [r2, #1]
    pop     {pc}
