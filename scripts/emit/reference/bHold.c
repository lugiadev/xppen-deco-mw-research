/* origin: new — architecture B: forward the newest complete frame at every poll. */

#include "emit.h"

int xpd_b_opportunity(xpd_emitter *e, int64_t slot_us, xpd_report *out, int64_t *claim_us, int64_t *src_us) {
	if (e->n == 0) return 0;
	if (xpd_stale(e, slot_us, out, claim_us, src_us)) {
		if (e->last_oor) return 0; /* one report is the whole message */
		e->last_oor = 1;
		return 1;
	}
	e->last_oor = 0;
	xpd_build_from_sample(&e->s2, out);
	*claim_us = e->s2.t_us;
	*src_us = e->s2.t_us;
	return 1;
}
