/* origin: new — architecture E: predict inside the bound, hold outside it, fill a closed hole once. */

#include "emit.h"

static int32_t iabs32(int32_t v) { return v < 0 ? -v : v; }

int xpd_e_opportunity(xpd_emitter *e, int64_t slot_us, xpd_report *out, int64_t *claim_us, int64_t *src_us) {
	if (e->n == 0) return 0;
	if (xpd_stale(e, slot_us, out, claim_us, src_us)) return 1;
	if (e->n < 2) {
		xpd_build_from_sample(&e->s2, out);
		*claim_us = e->s2.t_us;
		*src_us = e->s2.t_us;
		return 1;
	}

	if (e->hole_pending && e->n == 3 && e->s2.t_us > e->s1.t_us) {
		e->hole_pending = 0;
		const int64_t target = e->s1.t_us + (e->s2.t_us - e->s1.t_us) / 2;
		const int32_t dt = (int32_t)(e->s2.t_us - e->s1.t_us);
		const int32_t f = (int32_t)(target - e->s1.t_us);
		const int32_t p = xpd_clamp(xpd_lerp(e->s1.pressure & 0x1fff, e->s2.pressure & 0x1fff, f, dt), 0, 0x1fff);
		const int32_t x = xpd_clamp(xpd_lerp(e->s1.x, e->s2.x, f, dt), 0, 0xffff);
		const int32_t y = xpd_clamp(xpd_lerp(e->s1.y, e->s2.y, f, dt), 0, 0xffff);
		const int32_t tx = xpd_clamp(xpd_lerp(e->s1.tilt_x, e->s2.tilt_x, f, dt), -128, 127);
		const int32_t ty = xpd_clamp(xpd_lerp(e->s1.tilt_y, e->s2.tilt_y, f, dt), -128, 127);
		const uint16_t pressure = (uint16_t)((e->s2.pressure & ~0x1fff) | p);
		out->b[0] = 0x02;
		out->b[1] = e->s2.type;
		out->b[2] = (uint8_t)(x & 0xff);
		out->b[3] = (uint8_t)((x >> 8) & 0xff);
		out->b[4] = (uint8_t)(y & 0xff);
		out->b[5] = (uint8_t)((y >> 8) & 0xff);
		out->b[6] = (uint8_t)(pressure & 0xff);
		out->b[7] = (uint8_t)(pressure >> 8);
		out->b[8] = (uint8_t)tx;
		out->b[9] = (uint8_t)ty;
		out->b[10] = 0;
		out->b[11] = 0;
		*claim_us = target;
		*src_us = e->s2.t_us;
		return 1;
	}

	const int64_t horizon = slot_us + 1000 - e->s2.t_us;
	const int32_t swing = iabs32(e->vx - e->prev_vx) + iabs32(e->vy - e->prev_vy);
	const int32_t speed = iabs32(e->vx) + iabs32(e->vy);
	const int unstable = swing > speed / 2;
	if (horizon <= 0 || horizon > e->cfg.max_horizon_us || slot_us < e->turn_until_us || unstable) {
		xpd_build_from_sample(&e->s2, out);
		*claim_us = e->s2.t_us;
		*src_us = e->s2.t_us;
		return 1;
	}

	const int32_t cx = xpd_mul_div(e->vx, (int32_t)horizon, 1024);
	const int32_t cy = xpd_mul_div(e->vy, (int32_t)horizon, 1024);
	if (cx <= -e->cfg.bound_units || cx >= e->cfg.bound_units || cy <= -e->cfg.bound_units || cy >= e->cfg.bound_units) {
		xpd_build_from_sample(&e->s2, out);
		*claim_us = e->s2.t_us;
		*src_us = e->s2.t_us;
		return 1;
	}

	out->b[0] = 0x02;
	out->b[1] = e->s2.type;
	const int32_t x = xpd_clamp(e->s2.x + cx, 0, 0xffff);
	const int32_t y = xpd_clamp(e->s2.y + cy, 0, 0xffff);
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
