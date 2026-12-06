/* origin: new — host harness for the reference emitter. Not firmware.
 *
 * Reads one digitiser frame per line (`t_us type x y pressure tilt_x tilt_y`) and writes one line
 * per armed transfer (`slot_us claim_us src_us arch type x y p tx ty aux_hex`). Frames are delivered
 * when `t_us <= slot_us`, exactly as scripts/emit/usb.ts does, so the two implementations see the
 * same schedule and their outputs can be diffed byte for byte.
 *
 *   emit_ref <arch> <stamped> < tail_ms
 *
 * Build with `make`. Nothing here is linked into anything that runs on the tablet.
 */
#include <stddef.h>
#include <stdio.h>
#include <string.h>
#include <stdlib.h>

#include "emit.h"

#ifdef XPD_HOST_BUILD
size_t xpd_ram_bytes(uint8_t arch);
#endif

int main(int argc, char **argv) {
	if (argc > 1 && strcmp(argv[1], "ram") == 0) {
		for (int a = 0; a < XPD_ARCH_COUNT; a++) printf("%d %zu\n", a, xpd_ram_bytes((uint8_t)a));
		return 0;
	}
	const int arch = argc > 1 ? atoi(argv[1]) : 0;
	const int stamped = argc > 2 ? atoi(argv[2]) : 0;

	static xpd_sample s[200000];
	size_t n = 0;
	while (n < sizeof(s) / sizeof(s[0])) {
		long long t;
		int type, x, y, pressure, tx, ty;
		if (scanf("%lld %d %d %d %d %d %d", &t, &type, &x, &y, &pressure, &tx, &ty) != 7) break;
		s[n++] = (xpd_sample){(int64_t)t, (int32_t)x, (int32_t)y, (uint16_t)pressure, (int8_t)tx, (int8_t)ty, (uint8_t)type};
	}
	if (n == 0) return 0;

	static xpd_emitter e;
	xpd_init(&e, (uint8_t)arch, (uint8_t)stamped);

	const int64_t from = (s[0].t_us / 1000) * 1000;
	const int64_t to = s[n - 1].t_us + 50000;
	size_t i = 0;
	for (int64_t slot = from; slot <= to; slot += 1000) {
		while (i < n && s[i].t_us <= slot) {
			xpd_on_sample(&e, &s[i]);
			i++;
		}
		xpd_report r;
		int64_t claim = 0, src = 0;
		if (!xpd_opportunity(&e, slot, &r, &claim, &src)) continue;
		printf("%lld %lld %lld %d %d %d %d %d %d %d %d\n", (long long)slot, (long long)claim, (long long)src, arch, r.b[1],
		       r.b[2] | (r.b[3] << 8), r.b[4] | (r.b[5] << 8), r.b[6] | (r.b[7] << 8), (int8_t)r.b[8], (int8_t)r.b[9],
		       r.b[10] | (r.b[11] << 8));
	}
	return 0;
}
