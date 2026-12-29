/* SPDX-License-Identifier: MIT
 * Copyright (c) 2026 Unlockd contributors
 *
 * Loads the mod's native library as N64ModernRuntime does and plays the part of Super Mario 64:
 * a frame counter, a change of level and a jump. Usage: runtime LIBRARY SECONDS
 */
#include <dlfcn.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/mman.h>
#include <time.h>

typedef void frame_function(uint8_t *rdram, void *context);

/* A big-endian console on a little-endian computer: words are kept in the computer's order. */
static void write32(uint8_t *ram, uint32_t address, uint32_t value)
{
    *(uint32_t *)(void *)(ram + (address & 0x7FFFFF)) = value;
}

static void write16(uint8_t *ram, uint32_t address, uint16_t value)
{
    *(uint16_t *)(void *)(ram + ((address & 0x7FFFFF) ^ 2)) = value;
}

int main(int argc, char **argv)
{
    const struct timespec vblank = {0, 1000000000 / 60};
    union {
        void *object;
        frame_function *function;
    } frame;
    const uint32_t *api;
    uint8_t *ram;
    void *library;
    int n, frames;

    if (argc != 3)
        return 2;
    library = dlopen(argv[1], RTLD_NOW | RTLD_LOCAL);
    if (!library) {
        fprintf(stderr, "%s\n", dlerror());
        return 1;
    }
    api = (const uint32_t *)dlsym(library, "recomp_api_version");
    frame.object = dlsym(library, "unlockd_n64_frame");
    if (!api || *api != 1 || !frame.object) {
        fprintf(stderr, "the runtime would refuse this library\n");
        return 1;
    }
    ram = (uint8_t *)mmap(NULL, 0x20000000, PROT_READ | PROT_WRITE, MAP_ANON | MAP_PRIVATE | MAP_NORESERVE, -1, 0);
    if (ram == MAP_FAILED)
        return 1;
    write16(ram, 0x8032DDF8, 1);
    frames = atoi(argv[2]) * 60;
    for (n = 0; n < frames; ++n) {
        write32(ram, 0x8032D5D4, (uint32_t)n / 2);
        if (n == frames * 3 / 4)
            write16(ram, 0x8032DDF8, 9);
        if (n == frames * 7 / 8)
            write32(ram, 0x8033B17C, 0x03000880);
        frame.function(ram, NULL);
        nanosleep(&vblank, NULL);
    }
    dlclose(library);
    return 0;
}
