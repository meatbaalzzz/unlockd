/* SPDX-License-Identifier: MIT
 * Copyright (c) 2026 Unlockd contributors
 *
 * The half that runs as console code. The section names are how N64Recomp's mod tool knows
 * what each function is for.
 */
#include "game.h"

/* From the mod's own native library. */
__attribute__((noinline, weak, used, section(".recomp_import.."))) void unlockd_n64_frame(void) {}

/* The game handles one VBlank after another here, 60 times a second, which is also how often
 * emulators check achievements. The runtime never runs two game threads at once, so no other
 * one is writing to RAM meanwhile. */
__attribute__((retain, section(".recomp_hook." GAME_VBLANK_FUNCTION))) void unlockd_on_vblank(void)
{
    unlockd_n64_frame();
}
