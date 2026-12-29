/* SPDX-License-Identifier: MIT
 * Copyright (c) 2026 Unlockd contributors */
#define UNLOCKD_PORT_IMPLEMENTATION
#include "unlockd_port.h"

#include "unlockd_snes.h"

#include <string.h>

#define CONSOLE_SNES 3u
#define RA_CART_RAM 0x020000u     /* RetroAchievements' address for cartridge RAM */
#define RA_CART_RAM_MAX 0x080000u /* the room its map has for it */

static unlockd_port *port;
static uint64_t last_timeline;
static int published;

/* MD5 (RFC 1321). */

static const uint32_t md5_k[64] = {
    0xd76aa478, 0xe8c7b756, 0x242070db, 0xc1bdceee, 0xf57c0faf, 0x4787c62a, 0xa8304613, 0xfd469501,
    0x698098d8, 0x8b44f7af, 0xffff5bb1, 0x895cd7be, 0x6b901122, 0xfd987193, 0xa679438e, 0x49b40821,
    0xf61e2562, 0xc040b340, 0x265e5a51, 0xe9b6c7aa, 0xd62f105d, 0x02441453, 0xd8a1e681, 0xe7d3fbc8,
    0x21e1cde6, 0xc33707d6, 0xf4d50d87, 0x455a14ed, 0xa9e3e905, 0xfcefa3f8, 0x676f02d9, 0x8d2a4c8a,
    0xfffa3942, 0x8771f681, 0x6d9d6122, 0xfde5380c, 0xa4beea44, 0x4bdecfa9, 0xf6bb4b60, 0xbebfbc70,
    0x289b7ec6, 0xeaa127fa, 0xd4ef3085, 0x04881d05, 0xd9d4d039, 0xe6db99e5, 0x1fa27cf8, 0xc4ac5665,
    0xf4292244, 0x432aff97, 0xab9423a7, 0xfc93a039, 0x655b59c3, 0x8f0ccc92, 0xffeff47d, 0x85845dd1,
    0x6fa87e4f, 0xfe2ce6e0, 0xa3014314, 0x4e0811a1, 0xf7537e82, 0xbd3af235, 0x2ad7d2bb, 0xeb86d391,
};
static const uint8_t md5_shift[4][4] = {{7, 12, 17, 22}, {5, 9, 14, 20}, {4, 11, 16, 23}, {6, 10, 15, 21}};

static void md5_block(uint32_t state[4], const uint8_t *p)
{
    uint32_t a = state[0], b = state[1], c = state[2], d = state[3], w[16];
    unsigned i;

    for (i = 0; i < 16; ++i, p += 4)
        w[i] = (uint32_t)p[0] | (uint32_t)p[1] << 8 | (uint32_t)p[2] << 16 | (uint32_t)p[3] << 24;
    for (i = 0; i < 64; ++i) {
        const unsigned s = md5_shift[i / 16][i % 4];
        uint32_t f;
        unsigned g;
        switch (i / 16) {
        case 0: f = (b & c) | (~b & d); g = i; break;
        case 1: f = (d & b) | (~d & c); g = (5 * i + 1) % 16; break;
        case 2: f = b ^ c ^ d; g = (3 * i + 5) % 16; break;
        default: f = c ^ (b | ~d); g = (7 * i) % 16; break;
        }
        f += a + md5_k[i] + w[g];
        a = d;
        d = c;
        c = b;
        b += f << s | f >> (32 - s);
    }
    state[0] += a;
    state[1] += b;
    state[2] += c;
    state[3] += d;
}

static void md5_hex(const uint8_t *data, size_t size, char out[33])
{
    static const char hex[] = "0123456789abcdef";
    uint32_t state[4] = {0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476};
    uint8_t tail[128] = {0};
    const size_t rest = size % 64;
    const size_t tail_size = rest < 56 ? 64 : 128;
    const uint64_t bits = (uint64_t)size * 8;
    size_t i;

    for (i = 0; i + 64 <= size; i += 64)
        md5_block(state, data + i);
    memcpy(tail, data + i, rest);
    tail[rest] = 0x80;
    for (i = 0; i < 8; ++i)
        tail[tail_size - 8 + i] = (uint8_t)(bits >> (8 * i));
    for (i = 0; i < tail_size; i += 64)
        md5_block(state, tail + i);
    for (i = 0; i < 16; ++i) {
        const uint8_t byte = (uint8_t)(state[i / 4] >> (8 * (i % 4)));
        out[2 * i] = hex[byte >> 4];
        out[2 * i + 1] = hex[byte & 15];
    }
    out[32] = '\0';
}

void unlockd_snes_hash_rom(const uint8_t *rom, size_t size, char out[33])
{
    out[0] = '\0';
    if (!rom)
        return;
    /* The same test rcheevos uses. */
    if (size % 0x2000 == 512) {
        rom += 512;
        size -= 512;
    }
    if (size)
        md5_hex(rom, size, out);
}

/* "Super Mario World" becomes "super-mario-world". */
static void slug(char out[64], const char *text)
{
    size_t n = 0;
    for (; text && *text && n < 63; ++text) {
        char c = *text;
        if (c >= 'A' && c <= 'Z')
            c = (char)(c - 'A' + 'a');
        if ((c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '.' || c == '_')
            out[n++] = c;
        else if (n && out[n - 1] != '-')
            out[n++] = '-';
    }
    while (n && out[n - 1] == '-')
        --n;
    out[n] = '\0';
}

const char *unlockd_snes_open(const unlockd_snes_config *config)
{
    unlockd_port_region regions[2];
    unlockd_port_config c;
    char id[64];

    unlockd_snes_close();
    memset(regions, 0, sizeof(regions));
    memset(&c, 0, sizeof(c));
    slug(id, config->port_id);

    regions[0].size = UNLOCKD_SNES_WRAM_SIZE;
    regions[0].data = config->wram;
    c.region_count = 1;
    if (config->cart_ram && config->cart_ram_size > 0) {
        const uint32_t size = (uint32_t)config->cart_ram_size;
        regions[1].ra_address = RA_CART_RAM;
        regions[1].size = size < RA_CART_RAM_MAX ? size : RA_CART_RAM_MAX;
        regions[1].data = config->cart_ram;
        c.region_count = 2;
    }
    c.console_id = CONSOLE_SNES;
    c.port_id = id;
    c.port_name = config->port_name;
    c.port_version = config->port_version;
    c.rom_hash = config->rom_hash;
    c.regions = regions;

    published = 0;
    port = unlockd_port_open(&c);
    return port ? NULL : unlockd_port_error();
}

void unlockd_snes_frame(uint64_t timeline)
{
    if (published && timeline != last_timeline)
        unlockd_port_notify_reset(port);
    last_timeline = timeline;
    published = 1;
    unlockd_port_publish(port);
}

void unlockd_snes_close(void)
{
    unlockd_port_close(port);
    port = NULL;
}
