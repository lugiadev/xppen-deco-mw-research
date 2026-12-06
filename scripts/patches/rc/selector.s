@ origin: new - runtime mode selector for the integrated RC.
@
@ Vendor OUT command 0xB9 sets the mode byte at 0x200046E0.
@
@ Why 0xB9: sub_800A29C dispatches vendor commands 0xB0..0xB8 through a 9-case
@ TBB at 0x0800A2E8 (`SUBS R0,R1,#0xB0 ; CMP R0,#8 ; BHI default`). 0xB9 is
@ outside that switch and currently falls to the default arm, which handles only
@ 0xCC/0xF2/0xFE and otherwise returns without acting. So 0xB9 is unused and
@ safe to claim.
@
@ Hook: 0x0800A2E0 is `SUB.W R0,R1,#0xB0` (4 bytes). Replaced with `B.W cave`.
@ Entry state: R1 = command byte, R4 = the OUT buffer base (callee-saved by the
@ enclosing PUSH {R4-R6,LR}), so the payload byte is [R4,#2].
@
@ Frame the host sends (report ID 2 path): 02 B9 <mode>
@   mode 0..3 = native / 250 Hz / 500 Hz / 1000 Hz   (bits 0..1 = cadence)
@   bit 2     = 1 clears extrapolation
@
@ Return: r0 = 1 and the stock epilogue at 0x0800A36E.

    .syntax unified
    .thumb

    .equ SEL, 0x200046E0

cave:
    cmp     r1, #0xB9
    bne     not_b9
    ldr     r3, =SEL
    ldrb    r2, [r4, #2]
    and     r2, r2, #7          @ only bits 0..2 are read by the emitter
    strb    r2, [r3]
    movs    r0, #1
    b.w     0x0800A36E         @ stock pop {r4-r6,pc}

not_b9:
    sub.w   r0, r1, #0xB0
    b.w     0x0800A2E4         @ stock CMP R0,#8

    .ltorg
