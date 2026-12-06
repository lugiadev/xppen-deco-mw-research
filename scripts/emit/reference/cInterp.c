/* origin: new — architecture C: interpolate one frame behind, where the bracket exists. */

#include "emit.h"

int xpd_c_opportunity(xpd_emitter *e, int64_t slot_us, xpd_report *out, int64_t *claim_us, int64_t *src_us) {
	if (e->n == 0) return 0;
	if (xpd_stale(e, slot_us, out, claim_us, src_us)) return 1;
	if (e->n < 2 || e->delay_us <= 0) {
		xpd_build_from_sample(&e->s2, out);
		*claim_us = e->s2.t_us;
		*src_us = e->s2.t_us;
		return 1;
	}

	const int64_t target = slot_us + 1000 - e->delay_us;
	if (target > e->s2.t_us || target < e->s1.t_us) {
		const xpd_sample *h = target > e->s2.t_us ? &e->s2 : &e->s1;
		xpd_build_from_sample(h, out);
		*claim_us = h->t_us;
		*src_us = h->t_us;
		return 1;
	}

	const int32_t dt = (int32_t)(e->s2.t_us - e->s1.t_us);
	const int32_t f = (int32_t)(target - e->s1.t_us);
	const int32_t p_new = e->s2.pressure & 0x1fff;
	const int32_t p_old = e->s1.pressure & 0x1fff;
	const int32_t p = xpd_clamp(xpd_lerp(p_old, p_new, f, dt), 0, 0x1fff);

	out->b[0] = 0x02;
	out->b[1] = e->s2.type;
	const int32_t x = xpd_clamp(xpd_lerp(e->s1.x, e->s2.x, f, dt), 0, 0xffff);
	const int32_t y = xpd_clamp(xpd_lerp(e->s1.y, e->s2.y, f, dt), 0, 0xffff);
	out->b[2] = (uint8_t)(x & 0xff);
	out->b[3] = (uint8_t)((x >> 8) & 0xff);
	out->b[4] = (uint8_t)(y & 0xff);
	out->b[5] = (uint8_t)((y >> 8) & 0xff);
	const uint16_t pressure = (uint16_t)((e->s2.pressure & ~0x1fff) | p);
	out->b[6] = (uint8_t)(pressure & 0xff);
	out->b[7] = (uint8_t)(pressure >> 8);
	const int32_t tx = xpd_clamp(xpd_lerp(e->s1.tilt_x, e->s2.tilt_x, f, dt), -128, 127);
	const int32_t ty = xpd_clamp(xpd_lerp(e->s1.tilt_y, e->s2.tilt_y, f, dt), -128, 127);
	out->b[8] = (uint8_t)tx;
	out->b[9] = (uint8_t)ty;
	out->b[10] = 0;
	out->b[11] = 0;
	*claim_us = target;
	*src_us = e->s2.t_us;
	return 1;
}
