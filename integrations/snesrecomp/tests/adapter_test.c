/* Drives unlockd_snes.c the way the patched host loop does, with a stand-in guest, and
 * reads the shared memory back as the daemon would. Needs an empty UNLOCKD_RUNTIME_DIR.
 * No part of snesrecomp and no ROM is involved.
 *
 * SPDX-License-Identifier: MIT */
#define _GNU_SOURCE
#include "../unlockd_snes.h"

#include <dirent.h>
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <sys/stat.h>
#include <unistd.h>

#define CHECK(x) \
    do { \
        if (!(x)) { \
            fprintf(stderr, "%s:%d: %s\n", __FILE__, __LINE__, #x); \
            exit(1); \
        } \
    } while (0)

/* Stand-in for the runtime. */
static uint8_t g_ram[UNLOCKD_SNES_WRAM_SIZE], g_sram[0x800];
static uint64_t generation; /* RtlStateGeneration() */
static int run_ahead;

static void guest_frame(void) { ++g_ram[0x100]; }
static void raster_irq(void) { g_ram[0x101] = g_ram[0x100]; }

/* One iteration of the loop: a real frame, its raster pass, speculation undone, hook. */
static void host_frame(void)
{
    guest_frame();
    raster_irq();
    if (run_ahead) {
        uint8_t saved[2];
        int i;
        memcpy(saved, g_ram + 0x100, 2);
        for (i = 0; i < run_ahead; ++i) {
            guest_frame();
            raster_irq();
        }
        memcpy(g_ram + 0x100, saved, 2); /* a rollback keeps the generation */
    }
    unlockd_snes_frame(generation);
}

/* The daemon's side. */
static char path[4096];

static int find_file(void)
{
    char dir[2048];
    int count = 0;
    struct dirent *e;
    DIR *d;
    snprintf(dir, sizeof(dir), "%s/ports", getenv("UNLOCKD_RUNTIME_DIR"));
    d = opendir(dir);
    if (!d)
        return 0;
    while ((e = readdir(d)) != NULL) {
        if (e->d_name[0] == '.')
            continue;
        snprintf(path, sizeof(path), "%s/%s", dir, e->d_name);
        ++count;
    }
    closedir(d);
    return count;
}

static uint32_t u32(const uint8_t *map, size_t offset)
{
    uint32_t v;
    memcpy(&v, map + offset, 4);
    return v;
}

static const uint8_t *slot(const uint8_t *map, uint32_t frame)
{
    const uint8_t *s = map + u32(map, 40) + (size_t)(frame % u32(map, 32)) * u32(map, 36);
    CHECK(u32(s, 0) == frame && u32(s, 4) == frame);
    return s;
}

static uint8_t *map_file(void)
{
    struct stat st;
    void *map;
    const int fd = open(path, O_RDWR);
    CHECK(fd >= 0 && fstat(fd, &st) == 0);
    map = mmap(NULL, (size_t)st.st_size, PROT_READ | PROT_WRITE, MAP_SHARED, fd, 0);
    CHECK(map != MAP_FAILED);
    close(fd);
    return (uint8_t *)map;
}

static void check_hash(void)
{
    /* Expected values come from Python's hashlib. */
    static const struct {
        size_t size;
        const char *hash;
    } cases[] = {
        {32768, "a2e3e955447c4dfbfa823a458e6cde89"},
        {1, "93b885adfe0da089cdf634904fd59f71"},
        {55, "8d24280288a696559fd8d5aa1b6d8c6e"},
        {56, "ef2c72b7254c92459e498eddd4ace573"},
        {63, "c4c8c6d513f4e1604eb18508a1769364"},
        {64, "a2fcb39a253b9b785b1f97518fa37683"},
        {65, "e49fe82d0bb12967a196c85de313e446"},
        {119, "1640deea49ebb258ec6ede18d4b2d2d7"},
        {120, "05f879f7b542a7ebf0605adff67d4423"},
    };
    static uint8_t image[512 + 0x8000];
    uint8_t *rom = image + 512;
    char hash[33];
    size_t i;
    for (i = 0; i < 0x8000; ++i)
        rom[i] = (uint8_t)(i * 7 + (i >> 8));
    memset(image, 0xAA, 512);
    for (i = 0; i < sizeof(cases) / sizeof(cases[0]); ++i) {
        unlockd_snes_hash_rom(rom, cases[i].size, hash);
        CHECK(strcmp(hash, cases[i].hash) == 0);
    }
    /* The copier header is ignored. */
    unlockd_snes_hash_rom(image, sizeof(image), hash);
    CHECK(strcmp(hash, cases[0].hash) == 0);
    unlockd_snes_hash_rom(NULL, 100, hash);
    CHECK(hash[0] == '\0');
    unlockd_snes_hash_rom(image, 512, hash);
    CHECK(hash[0] == '\0');
}

int main(void)
{
    static const char hash[] = "0123456789abcdef0123456789abcdef";
    unlockd_snes_config config;
    uint8_t *map, *big;
    const uint8_t *s;
    uint32_t frame;

    check_hash();

    /* Nothing is open yet: every call is harmless. */
    unlockd_snes_frame(0);
    unlockd_snes_close();

    memset(&config, 0, sizeof(config));
    config.port_id = "-- Super Mario World: Co-op! --";
    config.port_name = "Super Mario World Co-op";
    config.port_version = "dev";
    config.rom_hash = hash;
    CHECK(unlockd_snes_open(&config) != NULL); /* no WRAM */
    CHECK(find_file() == 0);

    /* A cartridge without RAM publishes only WRAM. */
    config.wram = g_ram;
    CHECK(unlockd_snes_open(&config) == NULL);
    CHECK(find_file() == 1);
    map = map_file();
    CHECK(u32(map, 28) == 1);

    /* Opening again replaces the first one. */
    config.cart_ram = g_sram;
    config.cart_ram_size = sizeof(g_sram);
    CHECK(unlockd_snes_open(&config) == NULL);
    CHECK(find_file() == 1);
    map = map_file();
    CHECK(u32(map, 24) == 3);
    CHECK(strcmp((char *)map + 48, hash) == 0);
    CHECK(strcmp((char *)map + 88, "super-mario-world-co-op") == 0);
    CHECK(u32(map, 28) == 2);
    CHECK(u32(map, 256) == 0 && u32(map, 260) == 0x20000);
    CHECK(u32(map, 272) == 0x20000 && u32(map, 276) == 0x800);

    /* A state loaded before the first frame is not a jump. */
    generation = 5;
    host_frame();
    CHECK(u32(map, 384) == 1 && u32(map, 392) == 0);

    /* Attached: the slot holds the real state after the raster pass. */
    map[388] = 1;
    g_sram[3] = 0x42;
    g_ram[0x1FFFF] = 0x99;
    host_frame();
    s = slot(map, 2);
    CHECK(s[u32(map, 264) + 0x100] == 2 && s[u32(map, 264) + 0x101] == 2);
    CHECK(s[u32(map, 264) + 0x1FFFF] == 0x99);
    CHECK(s[u32(map, 280) + 3] == 0x42);

    /* Run-ahead: still one publish per real frame, never a speculative value, no reset. */
    run_ahead = 3;
    for (frame = 3; frame <= 10; ++frame) {
        host_frame();
        CHECK(u32(map, 384) == frame);
        CHECK(slot(map, frame)[u32(map, 264) + 0x100] == frame);
    }
    CHECK(u32(map, 392) == 0);

    /* Rewind, save state or console reset: one reset, then frames as usual. */
    ++generation;
    g_ram[0x100] = 50;
    host_frame();
    CHECK(u32(map, 392) == 1 && u32(map, 384) == 11);
    CHECK(slot(map, 11)[u32(map, 264) + 0x100] == 51);
    host_frame();
    CHECK(u32(map, 392) == 1 && u32(map, 384) == 12);

    unlockd_snes_close();
    CHECK(u32(map, 396) == 1);
    CHECK(find_file() == 0);
    host_frame();

    /* Cartridge RAM larger than RetroAchievements' map is cut, not refused. */
    big = (uint8_t *)calloc(1, 0x100000);
    CHECK(big);
    config.cart_ram = big;
    config.cart_ram_size = 0x100000;
    CHECK(unlockd_snes_open(&config) == NULL && find_file() == 1);
    map = map_file();
    CHECK(u32(map, 276) == 0x80000);
    unlockd_snes_close();
    free(big);

    puts("ok");
    return 0;
}
