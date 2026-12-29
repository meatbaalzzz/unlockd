# make GAME=sm64 MOD_TOOL=/path/to/RecompModTool SYMS=/path/to/sm64.us.syms.toml
# Leaves the mod in build/GAME/out: copy both files to the game's mods folder.
GAME ?= sm64
MOD_TOOL ?= RecompModTool
CC ?= cc
MIPS_CC ?= clang
MIPS_LD ?= ld.lld
CFLAGS ?= -O2

B := build/$(GAME)
VERSION := $(shell sed -n 's/^version = "\(.*\)"/\1/p' $(GAME)/mod.toml)
INCLUDES := -I$(GAME) -I../../port-sdk
MIPS_FLAGS := -target mips -mips2 -mabi=32 -O2 -G0 -mno-abicalls -mno-odd-spreg \
	-fomit-frame-pointer -ffunction-sections -nostdinc -Wall -Wextra

all: $(B)/out/unlockd.nrm $(B)/out/unlockd_$(GAME).so

$(B)/out/unlockd_$(GAME).so: unlockd_n64.c $(GAME)/game.h ../../port-sdk/unlockd_port.h Makefile
	@mkdir -p $(@D)
	$(CC) -std=c99 $(CFLAGS) -Wall -Wextra -Werror -fPIC -shared -fvisibility=hidden -Wl,-z,defs \
		-DUNLOCKD_MOD_VERSION='"$(VERSION)"' $(INCLUDES) $< -o $@

$(B)/mod.elf: mod.c mod.ld $(GAME)/game.h Makefile
	@mkdir -p $(@D)
	$(MIPS_CC) $(MIPS_FLAGS) -I$(GAME) -c $< -o $(B)/mod.o
	$(MIPS_LD) $(B)/mod.o -nostdlib -T mod.ld --unresolved-symbols=ignore-all --emit-relocs -e 0 \
		--no-nmagic -gc-sections -o $@

$(B)/out/unlockd.nrm: $(B)/mod.elf $(GAME)/mod.toml enable.py
	@mkdir -p $(@D)
	cp $(SYMS) $(B)/syms.toml
	$(MOD_TOOL) $(GAME)/mod.toml $(@D)
	python3 enable.py $@

clean:
	rm -rf build

.PHONY: all clean

# Without a game: the library in a stand-in for the runtime.
$(B)/runtime: tests/runtime.c Makefile
	@mkdir -p $(@D)
	$(CC) -std=gnu99 $(CFLAGS) -Wall -Wextra -Werror $< -o $@ -ldl

test: $(B)/runtime $(B)/out/unlockd_$(GAME).so
	$(B)/runtime $(B)/out/unlockd_$(GAME).so 1
.PHONY: test
