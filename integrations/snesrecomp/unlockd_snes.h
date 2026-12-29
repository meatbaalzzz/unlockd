/* unlockd_snes.h - lets a port built on the snesrecomp runtime publish its RAM to Unlockd.
 *
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 Unlockd contributors
 *
 * One port per process, always called from the thread that runs the guest. Every
 * function is safe to call when nothing was opened, and does nothing outside Linux.
 */
#ifndef UNLOCKD_SNES_H
#define UNLOCKD_SNES_H

#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

#define UNLOCKD_SNES_WRAM_SIZE 0x20000u

typedef struct unlockd_snes_config {
    const char *port_id;      /* any text; turned into a slug such as "super-mario-world" */
    const char *port_name;    /* shown to the player, UTF-8 */
    const char *port_version; /* shown to the player, or NULL */
    const char *rom_hash;     /* from unlockd_snes_hash_rom */
    const uint8_t *wram;      /* UNLOCKD_SNES_WRAM_SIZE bytes, g_ram in snesrecomp */
    const uint8_t *cart_ram;  /* g_sram, or NULL */
    int cart_ram_size;        /* g_sram_size, or 0 */
} unlockd_snes_config;

/* Writes the RetroAchievements hash of a SNES ROM: the MD5 of the image without its
 * 512-byte copier header, as 32 lowercase hex digits. Empty if there is no image. */
void unlockd_snes_hash_rom(const uint8_t *rom, size_t size, char out[33]);

/* Starts publishing. The memory must stay where it is until unlockd_snes_close.
 * Returns NULL, or the reason why Unlockd is not available, for the log. */
const char *unlockd_snes_open(const unlockd_snes_config *config);

/* Call once per real guest frame, after the guest code of its raster pass has run.
 * `timeline` is any number that changes when the guest jumps to another point in time
 * (reset, save state, rewind) and only then: RtlStateGeneration() in snesrecomp. */
void unlockd_snes_frame(uint64_t timeline);

void unlockd_snes_close(void);

#ifdef __cplusplus
}
#endif

#endif /* UNLOCKD_SNES_H */
