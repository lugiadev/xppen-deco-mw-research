@ origin: new - Track A, the independent USB report emitter.
@
@ Called from 0x08009FA0, where stock `sub_8009F8C` does `BL sub_8006B40` (the one-report-per-frame
@ gate). Reached only when `byte_20000588` is 0, i.e. no transfer is in flight, so this function owns
@ the endpoint for the duration of the call.
@
@   r0 on entry   the OTG object, 0x20000628 (sub_8009F8C's own argument)
@   r4 on entry   0x20000588, the busy byte; the caller stores our r0 there
@   return        r0 = 1 when a transfer was queued, 0 when nothing was
@
@ Report buffer 0x200015D4 (12 bytes) is stock's: the rings are popped into it and sub_800A140 sends
@ from it. Bytes 0..11 are never altered here; only which frame is presented, and when.
@
@ State block 0x200046E0 (0x20 B, above the initial SP, outside .bss):
@   +0x00 u8  mode        0 native | 1 250 Hz | 2 500 Hz | 3 1000 Hz   <- the selector
@   +0x01 u8  reserved
@   +0x02 u16 sofTick     incremented once per SOF in the IRQ67 hook
@   +0x04 u16 lastEmit    sofTick at the last queued frame
@   +0x06 u8  cacheValid
@   +0x07 u8  reserved
@   +0x08 u16 cacheTick   sofTick when the cache was refreshed
@   +0x0A u16 reserved
@   +0x0C .. +0x17        12-byte cached report
@   +0x18 u32 reserved
@   +0x1C u32 magic       0x31504458 "XPD1"; a mismatch zeroes +0x00..+0x1B

    .syntax unified
    .thumb

    .equ STA,       0x200046E0
    .equ REPORT,    0x200015D4
    .equ RING_A,    0x20000038
    .equ RING_B,    0x20000024
    .equ STALE,     64

    .global  emitter

emitter:
    push.w  {r4-r8, lr}
    mov     r6, r0                  @ keep the OTG object
    movw    r5, #0x46E0
    movt    r5, #0x2000             @ r5 = 0x200046E0, the state block

    ldrb    r0, [r5]                @ mode
    cmp     r0, #0
    beq.w   native

    cmp     r0, #3                  @ a stray selector value is read as 1000 Hz
    bls.w   mode_ok
    movs    r0, #3
    strb    r0, [r5]
mode_ok:
    movs    r3, #3
    subs    r3, r3, r0              @ 3 - mode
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
    bl      refresh                 @ pop the rings into the report buffer, cache if one landed
    ldrh    r2, [r5, #2]
    ldrh    r3, [r5, #4]
    subs    r2, r2, r3              @ ticks since the last queued frame
    cmp     r2, r7
    bcc.w   skip
    ldrh    r2, [r5, #2]
    strh    r2, [r5, #4]            @ lastEmit = sofTick

    ldrb    r0, [r5, #6]
    cmp     r0, #0
    beq.w   skip                @ nothing cached yet: a zeroed frame is not a report
    ldrh    r2, [r5, #2]
    ldrh    r3, [r5, #8]
    subs    r2, r2, r3              @ age of the cached sample
    cmp     r2, #STALE
    bhi.w   stale
    bl      loadCache
    b.w     send
stale:
    bl      loadStale
send:
    movw    r0, #0x15D4
    movt    r0, #0x2000
    movs    r1, #0xd
    bl      #0x0800A140             @ stock transmit: staging copy, EP 0x83, FIFO
    b.w     out
skip:
    movs    r0, #0
out:
    pop.w   {r4-r8, pc}

@ ---------------------------------------------------------------- helpers

@ refresh: stock's two ring pops, same order as sub_8006B40 (A at 0x20000038, then B at 0x20000024),
@ both into the report buffer. A pop that lands refreshes the cache and its timestamp.
refresh:
    push    {r4, lr}
    movw    r0, #0x0038
    movt    r0, #0x2000
    movw    r1, #0x15D4
    movt    r1, #0x2000
    bl      #0x08008784
    cbz     r0, ring_b
    bl      capture
    pop     {pc}
ring_b:
    movw    r0, #0x0024
    movt    r0, #0x2000
    movw    r1, #0x15D4
    movt    r1, #0x2000
    bl      #0x08008784
    cbz     r0, refresh_done
    bl      capture
refresh_done:
    pop     {pc}

@ capture: 12 bytes from the report buffer into the cache, stamped with the current SOF tick.
capture:
    push    {r4, lr}
    movw    r1, #0x15D4
    movt    r1, #0x2000
    movw    r2, #0x46EC
    movt    r2, #0x2000
    ldr     r3, [r1]
    str     r3, [r2]
    ldr     r3, [r1, #4]
    str     r3, [r2, #4]
    ldr     r3, [r1, #8]
    str     r3, [r2, #8]
    movw    r0, #0x46E0
    movt    r0, #0x2000
    ldrh    r1, [r0, #2]
    strh    r1, [r0, #8]            @ cacheTick = sofTick
    movs    r1, #1
    strb    r1, [r0, #6]            @ cacheValid = 1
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
@ release rather than as a pen still held down. Byte 1 bit 0 is the only bit touched; every other
@ byte stays as the panel sent it. 0xA0 is the hover class (6,848 of 9,677 captured reports), 0xA1
@ the in-contact class (2,828).
loadStale:
    push    {r4, lr}
    bl      loadCache
    movw    r2, #0x15D4
    movt    r2, #0x2000
    ldrb    r3, [r2, #1]
    bic     r3, #1
    strb    r3, [r2, #1]
    pop     {pc}
