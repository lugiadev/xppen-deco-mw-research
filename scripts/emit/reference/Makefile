CC ?= cc
CFLAGS ?= -O2 -std=c11 -Wall -Wextra -Wconversion -Wsign-conversion -Werror
# No FPU, no libc on the target: the reference is integer-only and allocates nothing. The host build
# adds stdio in host.c and nothing else.
SRC = emit.c aStock.c bHold.c cInterp.c dPredict.c eHybrid.c

emit_ref: $(SRC) host.c emit.h
	$(CC) $(CFLAGS) -o $@ $(SRC) host.c

# Size of the decision logic alone, at -Os, per translation unit. Not a linker map against the
# stock image: nothing here has been laid out against 0x08003970.
size: $(SRC) emit.h
	$(CC) $(CFLAGS) -Os -c $(SRC)
	size $(SRC:.c=.o)

clean:
	rm -f emit_ref *.o

.PHONY: size clean
