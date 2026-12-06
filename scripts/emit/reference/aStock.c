/* origin: new — architecture A: one report per frame, from the parse path. */

#include "emit.h"

int xpd_a_opportunity(xpd_emitter *e, int64_t slot_us, xpd_report *out, int64_t *claim_us, int64_t *src_us) {
	(void)slot_us;
	if (!e->pending) return 0;
	e->pending = 0;
	xpd_build_from_sample(&e->pend, out);
	*claim_us = e->pend.t_us;
	*src_us = e->pend.t_us;
	return 1;
}
