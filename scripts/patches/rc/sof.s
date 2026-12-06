@ RETIRED & UNSAFE (7dcaae3, CL-120): DO NOT FLASH. Line `ldr r0, [r0]` at 0x0800F634 treats
@ 0x20000628 as a pointer-to-pointer instead of the USB state object base, faulting into B .
@
@ origin: new - Track A, the SOF clock and the arming pulse.
@
@ Hooked at 0x080050EA. The IRQ67 vector at 0x08003800+83*4 is 0x080050E9, whose body is
@
@   080050E8  ldr  r0, =0x20000628   (literal at 0x080050F0, untouched)
@   080050EA  b.w  sub_80052A4       <- becomes  BL sof_tick
@
@ so sof_tick runs at the top of the USB OTG FS interrupt, with r0 = the OTG object, and returns by
@ branching to the handler's own entry. Stock's handler then runs byte for byte, including its SOF
@ branch at 0x080054FE, its call to the registered SOF callback and its write of 8 to GINTSTS that
@ clears SOF. Nothing in the handler is edited.
@
@ WHY SOF IS VISIBLE HERE. sub_800635C programs GINTMSK: it writes 0x80000800, then ORs 0x003C3818
@ and stores again (0x08006370..0x0800637A). Bit 3 of that mask is SOFM, so the controller raises
@ IRQ67 once per 1 ms host frame. GINTSTS is sticky until written, and the handler clears it in the
@ same pass, so reading bit 3 at entry counts exactly one tick per frame: the first interrupt of a
@ frame sees it set, every later interrupt of that frame sees it clear.
@
@ The core base is the OTG object's own first field: [0x20000628] + 0x0C, GINTSTS at +0x14 (the same
@ two loads sub_8006414 makes). An ARM is spent reading it rather than trusting a literal, so the
@ tick follows whatever the driver is actually pointed at.

    .syntax unified
    .thumb

    .equ OTG_OBJ,  0x20000628
    .equ STA,      0x200046E0
    .equ BUSY,     0x20000588
    .equ MAGIC,    0x31504458
    .equ IRQ_BODY, 0x080052A4

    .global  sof_tick

sof_tick:
    push    {r4, r5, r6, lr}
    mov     r4, r0                  @ the OTG object, handed back to the handler untouched

    movw    r5, #0x46E0
    movt    r5, #0x2000

    ldr     r2, [r5, #0x1c]         @ magic: 0x200046E0 sits above the initial SP, so a cold boot
    movw    r3, #0x4458             @ leaves it uninitialised and a stray selector would arm the
    movt    r3, #0x3150             @ endpoint before anyone asked for it
    cmp     r2, r3
    beq     have_state
    movs    r2, #0
    str     r2, [r5]
    str     r2, [r5, #4]
    str     r2, [r5, #8]
    str     r2, [r5, #0xc]
    str     r2, [r5, #0x10]
    str     r2, [r5, #0x14]
    str     r2, [r5, #0x18]
    str     r3, [r5, #0x1c]
have_state:
    movw    r0, #0x0628
    movt    r0, #0x2000
    ldr     r0, [r0]
    cmp     r0, #0
    beq     done                    @ driver not up yet: not a frame we can count
    ldr     r0, [r0, #0xc]
    ldr     r0, [r0, #0x14]         @ GINTSTS
    tst     r0, #8                  @ SOF pending?
    beq     done

    ldrh    r2, [r5, #2]
    adds    r2, #1
    strh    r2, [r5, #2]            @ sofTick++

    ldrb    r2, [r5]                @ mode 0 is stock: no arming pulse at all
    cmp     r2, #0
    beq     done
    movw    r2, #0x0588
    movt    r2, #0x2000
    ldrb    r2, [r2]                @ byte_20000588: a transfer is in flight, leave it alone
    cmp     r2, #0
    bne     done
    mov     r0, r4
    bl      #0x08009F8C             @ the class slot that owns EP 0x83; it decides and sets the flag

done:
    mov     r0, r4
    pop     {r4, r5, r6, lr}
    b.w     #IRQ_BODY
