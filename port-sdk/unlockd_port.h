/* unlockd_port.h - publish a port's emulated RAM so Unlockd can evaluate
 * RetroAchievements sets against it. Version 1 of the Unlockd memory contract.
 *
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 Unlockd contributors
 *
 * In exactly one source file, before any other include:
 *
 *     #define UNLOCKD_PORT_IMPLEMENTATION
 *     #include "unlockd_port.h"
 *
 * Everywhere else just include it. C99 and C++11 or later, GCC or Clang.
 * On anything but Linux every function is a no-op. Every function accepts a
 * NULL handle, so a failed open needs no special handling. Calls on one handle
 * must not run at the same time.
 */
#ifndef UNLOCKD_PORT_H
#define UNLOCKD_PORT_H

#if defined(UNLOCKD_PORT_IMPLEMENTATION) && defined(__linux__) && !defined(_GNU_SOURCE)
#define _GNU_SOURCE /* strict -std=c99 hides the POSIX calls otherwise */
#endif

#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

#define UNLOCKD_PORT_ABI_VERSION 1
#define UNLOCKD_PORT_MAX_REGIONS 8

typedef struct unlockd_port unlockd_port;

typedef struct unlockd_port_region {
    uint32_t ra_address; /* address in RetroAchievements' flat map for the console */
    uint32_t size;       /* bytes */
    const void *data;    /* read on every publish; must stay valid until close */
} unlockd_port_region;

typedef struct unlockd_port_config {
    uint32_t console_id;      /* RetroAchievements console id, e.g. 3 for SNES */
    const char *port_id;      /* stable slug, [a-z0-9._-], at most 63 bytes */
    const char *port_name;    /* shown to the player, UTF-8 */
    const char *port_version; /* shown to the player */
    const char *rom_hash;     /* RetroAchievements hash (32 hex digits), or NULL */
    const unlockd_port_region *regions;
    uint32_t region_count; /* 1..8 */
    uint32_t slot_count;   /* frames buffered, 2..16; 0 means 8 */
} unlockd_port_config;

/* Starts publishing. NULL means "not available"; the game carries on as usual. */
unlockd_port *unlockd_port_open(const unlockd_port_config *config);

/* Call once per emulated frame, when RAM is coherent. Never blocks. While Unlockd
 * is not attached this is a single store. */
void unlockd_port_publish(unlockd_port *port);

/* Call after a console reset or a save state load, before the next publish. */
void unlockd_port_notify_reset(unlockd_port *port);

/* Non-zero while Unlockd is reading frames. */
int unlockd_port_attached(const unlockd_port *port);

/* Stops publishing and frees the handle. */
void unlockd_port_close(unlockd_port *port);

/* Why the last unlockd_port_open returned NULL. Never NULL, for logs only. */
const char *unlockd_port_error(void);

#ifdef __cplusplus
}
#endif

#endif /* UNLOCKD_PORT_H */

#ifdef UNLOCKD_PORT_IMPLEMENTATION
#ifndef UNLOCKD_PORT_IMPLEMENTATION_DONE
#define UNLOCKD_PORT_IMPLEMENTATION_DONE

#ifndef __linux__

#ifdef __cplusplus
extern "C" {
#endif

unlockd_port *unlockd_port_open(const unlockd_port_config *config)
{
    (void)config;
    return 0;
}
void unlockd_port_publish(unlockd_port *port) { (void)port; }
void unlockd_port_notify_reset(unlockd_port *port) { (void)port; }
int unlockd_port_attached(const unlockd_port *port)
{
    (void)port;
    return 0;
}
void unlockd_port_close(unlockd_port *port) { (void)port; }
const char *unlockd_port_error(void) { return "Unlockd needs Linux"; }

#ifdef __cplusplus
}
#endif

#else /* __linux__ */

#include <errno.h>
#include <fcntl.h>
#include <limits.h>
#include <linux/futex.h>
#include <stddef.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/file.h>
#include <sys/mman.h>
#include <sys/stat.h>
#include <sys/syscall.h>
#include <sys/types.h>
#include <time.h>
#include <unistd.h>

#ifdef __cplusplus
extern "C" {
#endif

#define UNLOCKD__HEADER_SIZE 512u
#define UNLOCKD__SLOT_HEADER 64u
#define UNLOCKD__PATH_MAX 4096

typedef struct unlockd__region {
    uint32_t ra_address, size, slot_offset, reserved;
} unlockd__region;

typedef struct unlockd__header {
    char magic[8];
    uint32_t abi_version, header_size, total_size, pid;
    uint32_t console_id, region_count, slot_count, slot_stride;
    uint32_t slots_offset, flags;
    char rom_hash[40];
    char port_id[64];
    char port_name[64];
    char port_version[32];
    uint8_t reserved0[8];
    unlockd__region regions[UNLOCKD_PORT_MAX_REGIONS];
    uint32_t frame, reader, reset_count, closed;
    uint8_t reserved1[112];
} unlockd__header;

/* Compile-time check of the contract's layout. */
typedef char unlockd__check_layout[(sizeof(unlockd__header) == UNLOCKD__HEADER_SIZE &&
                                    offsetof(unlockd__header, regions) == 256 &&
                                    offsetof(unlockd__header, frame) == 384)
                                       ? 1
                                       : -1];

struct unlockd_port {
    unlockd__header *header;
    uint8_t *base;
    size_t total_size;
    uint32_t frame;
    /* Private copies: the port never trusts what it reads back from shared memory. */
    uint32_t region_count, slot_count, slot_stride;
    unlockd__region regions[UNLOCKD_PORT_MAX_REGIONS];
    int slots; /* 0 not allocated yet, 1 ready, -1 no memory left */
    int fd;
    const void *data[UNLOCKD_PORT_MAX_REGIONS];
    char path[UNLOCKD__PATH_MAX];
};

static const char *unlockd__error = "no error";

static unlockd_port *unlockd__fail(const char *reason)
{
    unlockd__error = reason;
    return NULL;
}

const char *unlockd_port_error(void) { return unlockd__error; }

/* Copies as much of src as fits without cutting a UTF-8 sequence in half. */
static void unlockd__copy_text(char *dst, size_t size, const char *src)
{
    size_t n = src ? strlen(src) : 0;
    if (n >= size) {
        n = size - 1;
        while (n > 0 && ((unsigned char)src[n] & 0xC0) == 0x80)
            --n;
    }
    if (n)
        memcpy(dst, src, n);
    dst[n] = '\0';
}

static int unlockd__valid_slug(const char *s)
{
    size_t i;
    if (!s || !s[0])
        return 0;
    for (i = 0; s[i]; ++i) {
        const char c = s[i];
        if (i >= 63 || !((c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '.' || c == '_' || c == '-'))
            return 0;
    }
    return 1;
}

/* Writes the hash in lowercase. Returns 0 if it is not 32 hex digits. */
static int unlockd__copy_hash(char *dst, const char *src)
{
    size_t i;
    for (i = 0; i < 32; ++i) {
        char c = src[i];
        if (c >= 'A' && c <= 'F')
            c = (char)(c - 'A' + 'a');
        if (!((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f')))
            return 0;
        dst[i] = c;
    }
    return src[32] == '\0';
}

/* Creates the rendezvous directory and writes its path. */
static int unlockd__directory(char *out, size_t size)
{
    const char *base = getenv("UNLOCKD_RUNTIME_DIR");
    int n;
    if (base && base[0]) {
        n = snprintf(out, size, "%s", base);
    } else {
        base = getenv("XDG_RUNTIME_DIR");
        if (!base || !base[0])
            return 0;
        n = snprintf(out, size, "%s/unlockd", base);
    }
    if (n < 0 || (size_t)n + sizeof("/ports") > size)
        return 0;
    if (mkdir(out, 0700) != 0 && errno != EEXIST)
        return 0;
    memcpy(out + n, "/ports", sizeof("/ports"));
    return mkdir(out, 0700) == 0 || errno == EEXIST;
}

static uint32_t unlockd__random(void)
{
    uint32_t value = 0;
    if (syscall(SYS_getrandom, &value, sizeof(value), 1 /* GRND_NONBLOCK */) != (long)sizeof(value)) {
        struct timespec now = {0, 0};
        clock_gettime(CLOCK_MONOTONIC, &now);
        value = (uint32_t)now.tv_nsec * 2654435761u ^ (uint32_t)now.tv_sec;
    }
    return value;
}

static void unlockd__wake(unlockd_port *port)
{
    syscall(SYS_futex, &port->header->frame, FUTEX_WAKE, INT_MAX, NULL, NULL, 0);
}

unlockd_port *unlockd_port_open(const unlockd_port_config *config)
{
    unlockd_port *port;
    unlockd__header *h;
    uint64_t stride = UNLOCKD__SLOT_HEADER, total;
    uint32_t slot_count, i;
    char tmp[UNLOCKD__PATH_MAX];
    size_t dir_length;
    void *map;

    if (!config)
        return unlockd__fail("no configuration");
    slot_count = config->slot_count ? config->slot_count : 8;
    if (config->console_id < 1 || config->console_id > 255)
        return unlockd__fail("console_id must be a RetroAchievements console id");
    if (!unlockd__valid_slug(config->port_id))
        return unlockd__fail("port_id must be 1 to 63 characters of [a-z0-9._-]");
    if (!config->regions || config->region_count < 1 || config->region_count > UNLOCKD_PORT_MAX_REGIONS)
        return unlockd__fail("region_count must be 1 to 8");
    if (slot_count < 2 || slot_count > 16)
        return unlockd__fail("slot_count must be 2 to 16");
    for (i = 0; i < config->region_count; ++i) {
        const unlockd_port_region *r = &config->regions[i];
        if (!r->data || !r->size || (uint64_t)r->ra_address + r->size > 0x100000000ull)
            return unlockd__fail("a region has no data, no size or an address out of range");
        stride += ((uint64_t)r->size + 63) & ~(uint64_t)63;
    }
    total = UNLOCKD__HEADER_SIZE + stride * slot_count;
    if (total > 0x7FFFFFFFu)
        return unlockd__fail("regions are too large");

    port = (unlockd_port *)calloc(1, sizeof(*port));
    if (!port)
        return unlockd__fail("out of memory");
    port->fd = -1;
    port->total_size = (size_t)total;

    if (!unlockd__directory(tmp, sizeof(tmp))) {
        free(port);
        return unlockd__fail("no runtime directory");
    }
    dir_length = strlen(tmp);
    if (dir_length + 32 > sizeof(tmp)) {
        free(port);
        return unlockd__fail("runtime directory path is too long");
    }
    for (i = 0; i < 8 && port->fd < 0; ++i) {
        const uint32_t tag = unlockd__random();
        memcpy(port->path, tmp, dir_length);
        snprintf(port->path + dir_length, 32, "/%ld-%08x.umc", (long)getpid(), (unsigned)tag);
        snprintf(tmp + dir_length, 32, "/%ld-%08x.tmp", (long)getpid(), (unsigned)tag);
        port->fd = open(tmp, O_RDWR | O_CREAT | O_EXCL | O_CLOEXEC | O_NOFOLLOW, 0600);
    }
    if (port->fd < 0) {
        free(port);
        return unlockd__fail("cannot create the shared memory file");
    }

    /* Only the header gets memory now. Slots get theirs when Unlockd attaches, and a
     * full filesystem then means "not available" instead of a SIGBUS in the game. */
    if (flock(port->fd, LOCK_EX | LOCK_NB) != 0 || ftruncate(port->fd, (off_t)total) != 0 ||
        posix_fallocate(port->fd, 0, UNLOCKD__HEADER_SIZE) != 0) {
        unlink(tmp);
        close(port->fd);
        free(port);
        return unlockd__fail("cannot size the shared memory file");
    }
    map = mmap(NULL, port->total_size, PROT_READ | PROT_WRITE, MAP_SHARED, port->fd, 0);
    if (map == MAP_FAILED) {
        unlink(tmp);
        close(port->fd);
        free(port);
        return unlockd__fail("cannot map the shared memory file");
    }

    port->base = (uint8_t *)map;
    port->header = h = (unlockd__header *)map;
    memcpy(h->magic, "UNLOCKD", 8);
    h->abi_version = UNLOCKD_PORT_ABI_VERSION;
    h->header_size = UNLOCKD__HEADER_SIZE;
    h->total_size = (uint32_t)total;
    h->pid = (uint32_t)getpid();
    h->console_id = config->console_id;
    h->region_count = port->region_count = config->region_count;
    h->slot_count = port->slot_count = slot_count;
    h->slot_stride = port->slot_stride = (uint32_t)stride;
    h->slots_offset = UNLOCKD__HEADER_SIZE;
    if (config->rom_hash && !unlockd__copy_hash(h->rom_hash, config->rom_hash))
        memset(h->rom_hash, 0, sizeof(h->rom_hash));
    unlockd__copy_text(h->port_id, sizeof(h->port_id), config->port_id);
    unlockd__copy_text(h->port_name, sizeof(h->port_name), config->port_name ? config->port_name : config->port_id);
    unlockd__copy_text(h->port_version, sizeof(h->port_version), config->port_version);
    stride = UNLOCKD__SLOT_HEADER;
    for (i = 0; i < config->region_count; ++i) {
        const unlockd_port_region *r = &config->regions[i];
        port->regions[i].ra_address = r->ra_address;
        port->regions[i].size = r->size;
        port->regions[i].slot_offset = (uint32_t)stride;
        port->data[i] = r->data;
        stride += ((uint64_t)r->size + 63) & ~(uint64_t)63;
    }
    memcpy(h->regions, port->regions, sizeof(h->regions));

    if (rename(tmp, port->path) != 0) {
        unlink(tmp);
        munmap(map, port->total_size);
        close(port->fd);
        free(port);
        return unlockd__fail("cannot publish the shared memory file");
    }
    unlockd__error = "no error";
    return port;
}

void unlockd_port_publish(unlockd_port *port)
{
    unlockd__header *h;
    uint8_t *slot;
    uint32_t n, i;

    if (!port)
        return;
    h = port->header;
    n = ++port->frame;
    if (!port->slots && __atomic_load_n(&h->reader, __ATOMIC_ACQUIRE))
        port->slots = posix_fallocate(port->fd, 0, (off_t)port->total_size) == 0 ? 1 : -1;
    if (port->slots <= 0 || !__atomic_load_n(&h->reader, __ATOMIC_ACQUIRE)) {
        __atomic_store_n(&h->frame, n, __ATOMIC_RELEASE);
        return;
    }

    slot = port->base + UNLOCKD__HEADER_SIZE + (size_t)(n % port->slot_count) * port->slot_stride;
    __atomic_store_n((uint32_t *)(void *)slot, n, __ATOMIC_RELAXED);
    /* seq_begin must be visible before any byte of the new frame. */
    __atomic_thread_fence(__ATOMIC_RELEASE);
    for (i = 0; i < port->region_count; ++i)
        memcpy(slot + port->regions[i].slot_offset, port->data[i], port->regions[i].size);
    __atomic_store_n((uint32_t *)(void *)(slot + 4), n, __ATOMIC_RELEASE);
    __atomic_store_n(&h->frame, n, __ATOMIC_RELEASE);
    unlockd__wake(port);
}

void unlockd_port_notify_reset(unlockd_port *port)
{
    if (port)
        __atomic_fetch_add(&port->header->reset_count, 1, __ATOMIC_RELEASE);
}

int unlockd_port_attached(const unlockd_port *port)
{
    return port && __atomic_load_n(&port->header->reader, __ATOMIC_ACQUIRE) != 0;
}

void unlockd_port_close(unlockd_port *port)
{
    if (!port)
        return;
    __atomic_store_n(&port->header->closed, 1, __ATOMIC_RELEASE);
    unlockd__wake(port);
    /* An attached daemon keeps its own descriptor, so it can still read the last frames. */
    unlink(port->path);
    munmap(port->base, port->total_size);
    close(port->fd);
    free(port);
}

#ifdef __cplusplus
}
#endif

#endif /* __linux__ */
#endif /* UNLOCKD_PORT_IMPLEMENTATION_DONE */
#endif /* UNLOCKD_PORT_IMPLEMENTATION */
