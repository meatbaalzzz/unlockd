CC ?= cc
CFLAGS ?= -O2 -g
override CFLAGS += -std=c99 -Wall -Wextra -Wpedantic

demo_port: demo_port.c ../unlockd_port.h
	$(CC) $(CFLAGS) -o $@ demo_port.c

clean:
	rm -f demo_port

.PHONY: clean
