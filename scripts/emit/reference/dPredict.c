/* origin: new — architecture D: bounded causal prediction. The correction is clamped, never scaled. */

#include "emit.h"

int xpd_d_opportunity(xpd_emitter *e, int64_t slot_us, xpd_report *out, int64_t *claim_us, int64_t *src_us) {
	if (e->n == 0) return 0;
	if (xpd_stale(e, slot_us, out, claim_us, src_us)) return 1;
	if (e->n < 2) {
		xpd_build_from_sample(&e->s2, out);
		*claim_us = e->s2.t_us;
		*src_us = e->s2.t_us;
		return 1;
	}

	const int64_t horizon = slot_us + 1000 - e->s2.t_us;
	if (horizon <= 0 || horizon > e->cfg.max_horizon_us || slot_us < e->turn_until_us) {
		xpd_build_from_sample(&e->s2, out);
		*claim_us = e->s2.t_us;
		*src_us = e->s2.t_us;
		return 1;
	}

	const int32_t cx = xpd_mul_div(e->vx, (int32_t)horizon, 1024);
	const int32_t cy = xpd_mul_div(e->vy, (int32_t)horizon, 1024);
	const int32_t bx = xpd_clamp(cx, -e->cfg.bound_units, e->cfg.bound_units);
	const int32_t by = xpd_clamp(cy, -e->cfg.bound_units, e->cfg.bound_units);

	out->b[0] = 0x02;
	out->b[1] = e->s2.type;
	const int32_t x = xpd_clamp(e->s2.x + bx, 0, 0xffff);
	const int32_t y = xpd_clamp(e->s2.y + by, 0, 0xffff);
	out->b[2] = (uint8_t)(x & 0xff);
	out->b[3] = (uint8_t)((x >> 8) & 0xff);
	out->b[4] = (uint8_t)(y & 0xff);
	out->b[5] = (uint8_t)((y >> 8) & 0xff);
	out->b[6] = (uint8_t)(e->s2.pressure & 0xff);
	out->b[7] = (uint8_t)(e->s2.pressure >> 8);
	out->b[8] = (uint8_t)e->s2.tilt_x;
	out->b[9] = (uint8_t)e->s2.tilt_y;
	out->b[10] = 0;
	out->b[11] = 0;
	*claim_us = slot_us + 1000;
	*src_us = e->s2.t_us;
	return 1;
}
