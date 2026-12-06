/* origin: new — shared state, the sample window, and the dispatcher. See emit.h. */

#include "emit.h"

int32_t xpd_mul_div(int32_t a, int32_t b, int32_t d) {
	if (d == 0) return 0;
	return (int32_t)(((int64_t)a * (int64_t)b) / (int64_t)d);
}

int32_t xpd_clamp(int32_t v, int32_t lo, int32_t hi) {
	if (v < lo) return lo;
	if (v > hi) return hi;
	return v;
}

void xpd_build_from_sample(const xpd_sample *s, xpd_report *out) {
	out->b[0] = 0x02;
	out->b[1] = s->type;
	out->b[2] = (uint8_t)(s->x & 0xff);
	out->b[3] = (uint8_t)((s->x >> 8) & 0xff);
	out->b[4] = (uint8_t)(s->y & 0xff);
	out->b[5] = (uint8_t)((s->y >> 8) & 0xff);
	out->b[6] = (uint8_t)(s->pressure & 0xff);
	out->b[7] = (uint8_t)((s->pressure >> 8) & 0xff);
	out->b[8] = (uint8_t)s->tilt_x;
	out->b[9] = (uint8_t)s->tilt_y;
	out->b[10] = 0;
	out->b[11] = 0;
}

int32_t xpd_lerp(int32_t a, int32_t b, int32_t f, int32_t dt) {
	return a + xpd_mul_div(b - a, f, dt);
}

static void push(xpd_emitter *e, const xpd_sample *s) {
	e->s0 = e->s1;
	e->s1 = e->s2;
	e->s2 = *s;
	if (e->n < 3) e->n++;
}

void xpd_init(xpd_emitter *e, uint8_t arch, uint8_t stamped) {
	uint8_t *p = (uint8_t *)e;
	for (uint32_t i = 0; i < sizeof(*e); i++) p[i] = 0;
	e->arch = arch;
	e->stamped = stamped;
	e->cfg.bound_units = 800;
	e->cfg.stale_us = 20000;
	e->cfg.max_horizon_us = 8000;
	e->cfg.gap_us = 4716;
	e->turn_until_us = -1;
}

/* Runs in the RX/parse context. Kept to integer compares and one divide per axis. */
void xpd_on_sample(xpd_emitter *e, const xpd_sample *s) {
	if (e->n >= 1) {
		const xpd_sample *prev = &e->s2;
		const int64_t dt = s->t_us - prev->t_us;
		if (dt > 0) {
			e->prev_vx = e->vx;
			e->prev_vy = e->vy;
			e->vx = xpd_mul_div((int32_t)(s->x - prev->x), 1024, (int32_t)dt);
			e->vy = xpd_mul_div((int32_t)(s->y - prev->y), 1024, (int32_t)dt);
			if (dt > (e->cfg.gap_us * 3) / 2) e->hole_pending = 1;
			if (e->n >= 2) {
				const int32_t dot = (int32_t)(prev->x - e->s1.x) * (int32_t)(s->x - prev->x) +
						    (int32_t)(prev->y - e->s1.y) * (int32_t)(s->y - prev->y);
				if (dot < 0) e->turn_until_us = s->t_us + e->cfg.gap_us;
			}
		}
	}
	if (e->arch == XPD_C_INTERP && e->n >= 1) {
		const int64_t gap = s->t_us - e->s2.t_us;
		if (gap > 0) {
			e->delay_us = e->delay_us == 0 ? (int32_t)gap : e->delay_us + (int32_t)((gap - e->delay_us) / 4);
		}
	}
	if (e->arch == XPD_A_STOCK) {
		e->pending = 1;
		e->pend = *s;
	}
	push(e, s);
}

/* The stale-hover guard. One report, then silence: a lifted pen is not a held position. */
int xpd_stale(xpd_emitter *e, int64_t slot_us, xpd_report *out, int64_t *claim_us, int64_t *src_us) {
	if (e->n == 0) return 0;
	const int64_t wire = slot_us + 1000;
	if (wire - e->s2.t_us <= e->cfg.stale_us) return 0;
	out->b[0] = 0x02;
	out->b[1] = 0xc0;
	out->b[2] = (uint8_t)(e->s2.x & 0xff);
	out->b[3] = (uint8_t)((e->s2.x >> 8) & 0xff);
	out->b[4] = (uint8_t)(e->s2.y & 0xff);
	out->b[5] = (uint8_t)((e->s2.y >> 8) & 0xff);
	out->b[6] = 0;
	out->b[7] = 0;
	out->b[8] = (uint8_t)e->s2.tilt_x;
	out->b[9] = (uint8_t)e->s2.tilt_y;
	out->b[10] = 0;
	out->b[11] = 0;
	*claim_us = wire;
	*src_us = e->s2.t_us;
	return 1;
}

int xpd_opportunity(xpd_emitter *e, int64_t slot_us, xpd_report *out, int64_t *claim_us, int64_t *src_us) {
	int armed = 0;
	switch (e->arch) {
	case XPD_A_STOCK: armed = xpd_a_opportunity(e, slot_us, out, claim_us, src_us); break;
	case XPD_B_HOLD: armed = xpd_b_opportunity(e, slot_us, out, claim_us, src_us); break;
	case XPD_C_INTERP: armed = xpd_c_opportunity(e, slot_us, out, claim_us, src_us); break;
	case XPD_D_PREDICT: armed = xpd_d_opportunity(e, slot_us, out, claim_us, src_us); break;
	case XPD_E_HYBRID: armed = xpd_e_opportunity(e, slot_us, out, claim_us, src_us); break;
	default: armed = 0; break;
	}
	if (!armed) return 0;
	/* Architecture F: two stores and a shift. `claim_us` is a millisecond tick in a 16-bit field,
	 * which wraps at 65.5 s; a receiver reconstructs a 64-bit time from the wraps it observes. */
	if (e->stamped) {
		const uint16_t tick = (uint16_t)((*claim_us / 1000) & 0xffff);
		out->b[10] = (uint8_t)(tick & 0xff);
		out->b[11] = (uint8_t)(tick >> 8);
	}
	return 1;
}

#ifdef XPD_HOST_BUILD
#include <stddef.h>
/* RAM attributable to an architecture: the fields it actually touches. The reference build keeps one
 * struct so that all five can be linked together; a firmware build selects one at compile time and
 * the linker drops the rest. Counting the fields is the only way to compare them. */
size_t xpd_ram_bytes(uint8_t arch) {
	xpd_emitter *e = 0;
	size_t base = sizeof(e->arch) + sizeof(e->stamped) + sizeof(e->cfg) + 3 * sizeof(xpd_sample) + sizeof(e->n);
	switch (arch) {
	case XPD_A_STOCK: return base + sizeof(e->pending) + sizeof(e->pend);
	case XPD_B_HOLD: return base + sizeof(e->last_oor);
	case XPD_C_INTERP: return base + sizeof(e->delay_us);
	case XPD_D_PREDICT:
	case XPD_E_HYBRID:
		return base + sizeof(e->vx) + sizeof(e->vy) + sizeof(e->prev_vx) + sizeof(e->prev_vy) + sizeof(e->turn_until_us) + sizeof(e->hole_pending);
	default: return base;
	}
}
#endif
