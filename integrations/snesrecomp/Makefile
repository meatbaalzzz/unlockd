# Tests the adapter on its own. It does not build snesrecomp.
SDK ?= ../../port-sdk
CC ?= cc
CXX ?= c++
CFLAGS ?= -g -O1 -fsanitize=address,undefined
WARN = -Wall -Wextra -Wpedantic -Werror
DEPS = unlockd_snes.c unlockd_snes.h tests/adapter_test.c $(SDK)/unlockd_port.h

# Each run gets a new, empty runtime directory inside build/.
test: build/test_c99 build/test_cxx
	for t in $^; do UNLOCKD_RUNTIME_DIR=$$(mktemp -d $(CURDIR)/build/run.XXXXXX) $$t || exit 1; done

build/test_c99: $(DEPS)
	mkdir -p build
	$(CC) -std=c99 $(WARN) $(CFLAGS) -I$(SDK) -o $@ unlockd_snes.c tests/adapter_test.c

# The adapter compiled as C++, for ports that build everything that way.
build/test_cxx: $(DEPS)
	mkdir -p build
	$(CXX) -x c++ -std=c++17 $(WARN) $(CFLAGS) -I$(SDK) -c -o build/adapter_cxx.o unlockd_snes.c
	$(CC) -std=c99 $(WARN) $(CFLAGS) -c -o build/test.o tests/adapter_test.c
	$(CXX) $(CFLAGS) -o $@ build/adapter_cxx.o build/test.o

.PHONY: test
