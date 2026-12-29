/* SPDX-License-Identifier: MIT
 * Copyright (c) 2026 Unlockd contributors
 *
 * The native half of the mod. The game calls unlockd_n64_frame at every VBlank, through the
 * mod system of N64ModernRuntime, and this publishes the console's RAM for Unlockd.
 */
#define UNLOCKD_PORT_IMPLEMENTATION
#include "unlockd_port.h"

#include "game.h"

#define CONSOLE_NINTENDO_64 2
/* With the Expansion Pak, which is what RetroAchievements' map for the console covers. */
#define RDRAM_SIZE 0x800000u

#define EXPORT __attribute__((visibility("default")))

/* The version of the runtime's interface for native libraries. */
EXPORT uint32_t recomp_api_version = 1;

EXPORT void unlockd_n64_frame(uint8_t *rdram, void *context);

static unlockd_port *port;

__attribute__((destructor)) static void finish(void)
{
    unlockd_port_close(port);
    port = NULL;
}

void unlockd_n64_frame(uint8_t *rdram, void *context)
{
    static int tried;

    (void)context;
    if (!tried) {
        /* The runtime keeps RAM as 32-bit words in the computer's own order. Emulators do the
         * same and RetroAchievements' addresses count on it, so nothing has to be swapped. */
        const unlockd_port_region ram = {0, RDRAM_SIZE, rdram};
        unlockd_port_config config = {0};

        config.console_id = CONSOLE_NINTENDO_64;
        config.port_id = GAME_PORT_ID;
        config.port_name = GAME_PORT_NAME;
        config.port_version = UNLOCKD_MOD_VERSION;
        config.rom_hash = GAME_ROM_HASH;
        config.regions = &ram;
        config.region_count = 1;
        port = unlockd_port_open(&config);
        tried = 1;
    }
    unlockd_port_publish(port);
}
