@ origin: new - Track A RC, the bounded causal extrapolator.
@
@ Reached only from the SYNTHETIC path of `rc_emit` (0x0800F800), with the report buffer 0x200015D4
@ already holding a byte-for-byte copy of the cached report. On return the buffer holds either that
@ same report (the prediction declined) or the same report with bytes 2..5 replaced by a predicted
@ X and Y. Nothing else in the 12 bytes is written: pressure, tilt, the report class and the two
@ bytes the descriptor does not name stay exactly as the panel sent them.
@
@ WHAT IS BEING PREDICTED, AND WHY IT IS THIS SHAPE. The cache holds a sample taken `age` ticks ago
@ (1 ms ticks, counted from USB SOF). The pen has moved `d = now - prev` over the `dt` ticks between
@ the last two real samples. A first-order causal estimate of where it is now is `now + d * age/dt`.
@ There is no direction gate and no acceleration term, because neither survives measurement: the turn
@ cosine reads 1.000 at the sample *before* a reversal and only flips one slot later, so a gate fires
@ strictly after the overshoot it was meant to prevent. Suppression is instead a hard distance bound,
@ which is the only thing that can act on a sample that has not arrived.
@
@ THE THREE GATES, IN ORDER, AND NO FOURTH.
@   dt == 0                    -> hold. There is no previous sample, so there is no velocity.
@   dt >  7                    -> hold. 1.6 x the 4.716 ms nominal period is 7.5 ms; a step measured
@                                 across a stall is the average of a pause and a jerk, not a velocity.
@   L1(d) * 5 < dt * 8         -> hold. 8 mm/s at 200 counts/mm is 1.6 counts/ms, so the step has to
@                                 clear 1.6 mm/s worth of counts per tick of interval to count as
@                                 motion. Quantisation noise on a resting pen must not be amplified.
@ Then tau = min(age, 5): one nominal period, rounded to whole ticks, is the furthest forward the
@ estimate is allowed to reach. Past that the pen may have stopped and nothing has told us.
@
@ THE DISTANCE BOUND. The predicted offset is capped so that |eX| + |eY| <= 800 counts. 800 counts
@ at 200 counts/mm is 4 mm, and because L1 >= L2 the cap is a 4 mm radial cap that can only be
@ tighter: 4 mm on an axis, 2.83 mm on a 45-degree diagonal. It binds above roughly 848 mm/s on an
@ axis, so it is inert through the slow three quarters of real motion and only limits the fast
@ quarter, where a hold's own error is already four millimetres.
@
@ ARITHMETIC. Every quantity is an integer. `q = (tau << 8) / dt` is Q8 counts of one sample step;
@ `e = (d * q) >> 8` is an arithmetic shift, so a negative step rounds away from zero by at most one
@ count (0.005 mm). The bound rescale is `(800 << 8) / m` in Q8 and one multiply per axis. The two
@ divides are the only UDIV in the image: they run at most once per emitted report, on a Cortex-M4F
@ (XHW-01) where UDIV is a single-cycle-class instruction.

    .syntax unified
    .thumb

    .equ STA,       0x200046E0
    .equ REPORT,    0x200015D4

    .global  rc_extrap

rc_extrap:
    push.w  {r4-r9, lr}             @ 24 bytes: SP is 8-byte aligned at every call out of here

    movw    r4, #0x46E0
    movt    r4, #0x2000             @ r4 = 0x200046E0, the state block

    ldrb    r1, [r4, #1]            @ prevDt: ticks between the last two real samples
    cmp     r1, #1
    blt.w   ex_hold                 @ 0: there is no previous sample
    cmp     r1, #7
    bgt.w   ex_hold                 @ a stall interval is not a velocity

    ldrh    r2, [r4, #2]            @ sofTick
    ldrh    r3, [r4, #8]            @ cacheTick
    subs    r2, r2, r3              @ age of the cached sample
    beq.w   ex_hold                 @ 0: the buffer already is the sample
    cmp     r2, #5
    bls.w   ex_tau
    movs    r2, #5                  @ horizon: one nominal period, in whole ticks
ex_tau:
    mov     r9, r2                  @ r9 = tau

    movw    r5, #0x15D4
    movt    r5, #0x2000             @ r5 = the report buffer

    ldrh    r2, [r5, #2]
    ldrh    r3, [r4, #0x18]
    subs    r6, r2, r3              @ dX
    ldrh    r2, [r5, #4]
    ldrh    r3, [r4, #0x1a]
    subs    r7, r2, r3              @ dY

    @ speed floor
    asrs    r3, r6, #31
    eors    r0, r6, r3
    subs    r0, r0, r3              @ |dX|
    asrs    r3, r7, #31
    eors    r2, r7, r3
    subs    r2, r2, r3              @ |dY|
    add     r0, r0, r2              @ L1(d)
    movs    r3, #5
    mul     r0, r0, r3              @ L1(d) * 5
    movs    r3, #8
    mul     r3, r3, r1              @ dt * 8
    cmp     r0, r3
    blt.w   ex_hold

    @ q = (tau << 8) / dt, the Q8 fraction of one sample step to travel
    mov     r0, r9
    lsls    r0, r0, #8
    udiv    r8, r0, r1              @ 256..1280

    mul     r6, r6, r8
    asrs    r6, r6, #8              @ eX
    mul     r7, r7, r8
    asrs    r7, r7, #8              @ eY

    @ distance bound
    asrs    r3, r6, #31
    eors    r0, r6, r3
    subs    r0, r0, r3              @ |eX|
    asrs    r3, r7, #31
    eors    r2, r7, r3
    subs    r2, r2, r3              @ |eY|
    add     r0, r0, r2              @ m = L1(e)
    cmp     r0, #800
    ble.w   ex_apply
    movs    r2, #200
    lsls    r2, r2, #10             @ 204800 = 800 << 8
    udiv    r1, r2, r0              @ the Q8 shrink factor, 0..255
    mul     r6, r6, r1
    asrs    r6, r6, #8
    mul     r7, r7, r1
    asrs    r7, r7, #8

ex_apply:
    ldrh    r2, [r5, #2]
    add     r2, r2, r6              @ X' = X + eX
    cmp     r2, #0
    bge.w   ex_xlo
    movs    r2, #0
ex_xlo:
    movw    r3, #40640              @ 203.2 mm at 200 counts/mm
    cmp     r2, r3
    ble.w   ex_xhi
    mov     r2, r3
ex_xhi:
    strh    r2, [r5, #2]

    ldrh    r2, [r5, #4]
    add     r2, r2, r7              @ Y' = Y + eY
    cmp     r2, #0
    bge.w   ex_ylo
    movs    r2, #0
ex_ylo:
    movw    r3, #25400              @ 127.0 mm at 200 counts/mm
    cmp     r2, r3
    ble.w   ex_yhi
    mov     r2, r3
ex_yhi:
    strh    r2, [r5, #4]

    movs    r0, #1
    b.w     ex_out
ex_hold:
    movs    r0, #0
ex_out:
    pop.w   {r4-r9, pc}
