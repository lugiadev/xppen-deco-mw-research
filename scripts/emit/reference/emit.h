/* origin: new — reference implementation of the report-emission architectures.
 *
 * Target: AT32F415 (Cortex-M4F), 72 MHz, integer only. The FPU is never enabled in the stock image
 * and nothing here enables it: every multiply is 32x32->64 (SMULL, one cycle) and every divide is a
 * truncating integer divide on a small operand.
 *
 * Not RTOS-aware, not USB-driver-aware, and not wired to any address. It is the decision logic only:
 * given a frame, given a free endpoint, decide what 12 bytes to arm. The stock firmware reaches the
 * equivalent decision from the class slot +0x1C through sub_8009F8C; this replaces the body, not the
 * plumbing.
 *
 * Two entry points, and the split matters:
 *   xpd_on_sample()      — RX/parse context, one per digitiser frame, must be short.
 *   xpd_opportunity()    — endpoint-free context, one per USB frame, builds the report.
 */
#ifndef XPD_EMIT_H
#define XPD_EMIT_H

#include <stdint.h>

typedef struct {
	int64_t t_us;
	int16_t x, y;
	uint16_t pressure; /* bytes 6..7 verbatim: 13-bit pressure plus status bits */
	int8_t tilt_x, tilt_y;
	uint8_t type;
} xpd_sample;

typedef struct {
	uint8_t b[12]; /* [0] reserved, [1] type, [2..3] X, [4..5] Y, [6..7] P, [8..9] tilt, [10..11] free */
} xpd_report;

enum {
	XPD_A_STOCK = 0,
	XPD_B_HOLD = 1,
	XPD_C_INTERP = 2,
	XPD_D_PREDICT = 3,
	XPD_E_HYBRID = 4,
	XPD_ARCH_COUNT = 5
};

typedef struct {
	/* Raw units, 200 per mm. 800 = 4.0 mm, the operating point from the bound sweep. */
	int32_t bound_units;
	/* No frame for this long and the emitter stops claiming contact. */
	int64_t stale_us;
	/* Never extrapolate across a hole longer than this. */
	int64_t max_horizon_us;
	/* One digitiser frame: the interpolation delay and the turn-hold window. */
	int64_t gap_us;
} xpd_cfg;

typedef struct {
	uint8_t arch;
	uint8_t stamped; /* architecture F: fill bytes 10..11 with the claim instant */
	xpd_cfg cfg;

	/* Shared three-deep sample history. Every architecture keeps it so the RAM delta is the
	 * estimator's, not the buffer's. */
	xpd_sample s0, s1, s2;
	uint8_t n;

	/* A */
	uint8_t pending;
	xpd_sample pend;
	/* B */
	uint8_t last_oor;
	/* C */
	int32_t delay_us;
	/* D, E */
	int32_t vx, vy, prev_vx, prev_vy;
	int64_t turn_until_us;
	uint8_t hole_pending;
} xpd_emitter;

void xpd_init(xpd_emitter *e, uint8_t arch, uint8_t stamped);
void xpd_on_sample(xpd_emitter *e, const xpd_sample *s);
/* Returns 1 when `out` holds a report to arm; `claim_us` is the instant it asserts. */
int xpd_opportunity(xpd_emitter *e, int64_t slot_us, xpd_report *out, int64_t *claim_us, int64_t *src_us);

/* Shared helpers, exported for the per-architecture translation units. */
int32_t xpd_mul_div(int32_t a, int32_t b, int32_t d);
int32_t xpd_clamp(int32_t v, int32_t lo, int32_t hi);
void xpd_build_from_sample(const xpd_sample *s, xpd_report *out);
int xpd_stale(xpd_emitter *e, int64_t slot_us, xpd_report *out, int64_t *claim_us, int64_t *src_us);
int32_t xpd_lerp(int32_t a, int32_t b, int32_t f, int32_t dt);

int xpd_a_opportunity(xpd_emitter *e, int64_t slot_us, xpd_report *out, int64_t *claim_us, int64_t *src_us);
int xpd_b_opportunity(xpd_emitter *e, int64_t slot_us, xpd_report *out, int64_t *claim_us, int64_t *src_us);
int xpd_c_opportunity(xpd_emitter *e, int64_t slot_us, xpd_report *out, int64_t *claim_us, int64_t *src_us);
int xpd_d_opportunity(xpd_emitter *e, int64_t slot_us, xpd_report *out, int64_t *claim_us, int64_t *src_us);
int xpd_e_opportunity(xpd_emitter *e, int64_t slot_us, xpd_report *out, int64_t *claim_us, int64_t *src_us);

#endif
