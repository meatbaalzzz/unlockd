/* A fake SNES port. It plays a fixed script on emulated work RAM, one step per
 * frame, so achievements trigger on the same frames every time.
 *
 * SPDX-License-Identifier: MIT */
#define UNLOCKD_PORT_IMPLEMENTATION
#include "../unlockd_port.h"

#include <signal.h>

#define CONSOLE_SNES 3
#define DEFAULT_HASH "0123456789abcdef0123456789abcdef"

/* Work RAM layout of the made-up game. */
enum {
    RAM_STATE = 0x10, /* 0 title, 1 playing, 2 ending */
    RAM_LEVEL = 0x11,
    RAM_COINS = 0x12,
    RAM_LIVES = 0x13,
    RAM_BOSS_HP = 0x14,
    RAM_TIMER = 0x20 /* 16-bit little-endian frame counter */
};
enum { SRAM_SAVED = 0x00 };

static uint8_t wram[0x20000];
static uint8_t sram[0x2000];
static volatile sig_atomic_t stop;

static void on_signal(int signal)
{
    (void)signal;
    stop = 1;
}

/* The whole script: 720 frames, 12 seconds at 60 fps. */
static void step(unsigned long frame)
{
    wram[RAM_TIMER] = (uint8_t)frame;
    wram[RAM_TIMER + 1] = (uint8_t)(frame >> 8);
    if (frame == 60) {
        wram[RAM_STATE] = 1;
        wram[RAM_LIVES] = 3;
        wram[RAM_BOSS_HP] = 5;
    }
    if (frame == 120)
        wram[RAM_LEVEL] = 1;
    if (frame > 120 && frame <= 320 && frame % 20 == 0)
        wram[RAM_COINS]++;
    if (frame == 360)
        sram[SRAM_SAVED] = 1;
    if (frame >= 420 && frame <= 660 && frame % 60 == 0 && wram[RAM_BOSS_HP])
        wram[RAM_BOSS_HP]--;
    if (frame == 720)
        wram[RAM_STATE] = 2;
}

static void nap(long nanoseconds)
{
    struct timespec t;
    t.tv_sec = nanoseconds / 1000000000L;
    t.tv_nsec = nanoseconds % 1000000000L;
    nanosleep(&t, NULL);
}

static int usage(const char *name)
{
    fprintf(stderr,
            "usage: %s [options]\n"
            "  --frames N     stop after N frames (default 900, 0 runs until Ctrl+C)\n"
            "  --fps N        frames per second (default 60, 0 runs flat out)\n"
            "  --wait SECS    hold the script until Unlockd attaches, up to SECS\n"
            "  --hold SECS    stay open without publishing after the last frame\n"
            "  --reset-at N   report a console reset before frame N\n"
            "  --hash HASH    ROM hash to report, or 'none'\n"
            "  --id SLUG      port id (default demo-port)\n"
            "  --name NAME    port name (default Demo Port)\n",
            name);
    return 2;
}

int main(int argc, char **argv)
{
    unsigned long frames = 900, reset_at = 0, frame;
    long fps = 60, wait_seconds = 0, hold_seconds = 0;
    unlockd_port_region regions[2];
    unlockd_port_config config;
    unlockd_port *port;
    struct timespec next;
    long i;

    memset(&config, 0, sizeof(config));
    config.console_id = CONSOLE_SNES;
    config.port_id = "demo-port";
    config.port_name = "Demo Port";
    config.port_version = "1.0.0";
    config.rom_hash = DEFAULT_HASH;

    for (i = 1; i < argc; i += 2) {
        const char *key = argv[i], *value = argv[i + 1];
        if (i + 1 >= argc)
            return usage(argv[0]);
        if (!strcmp(key, "--frames"))
            frames = strtoul(value, NULL, 10);
        else if (!strcmp(key, "--fps"))
            fps = strtol(value, NULL, 10);
        else if (!strcmp(key, "--wait"))
            wait_seconds = strtol(value, NULL, 10);
        else if (!strcmp(key, "--hold"))
            hold_seconds = strtol(value, NULL, 10);
        else if (!strcmp(key, "--reset-at"))
            reset_at = strtoul(value, NULL, 10);
        else if (!strcmp(key, "--hash"))
            config.rom_hash = strcmp(value, "none") ? value : NULL;
        else if (!strcmp(key, "--id"))
            config.port_id = value;
        else if (!strcmp(key, "--name"))
            config.port_name = value;
        else
            return usage(argv[0]);
    }

    signal(SIGINT, on_signal);
    signal(SIGTERM, on_signal);

    regions[0].ra_address = 0x000000; /* work RAM */
    regions[0].size = sizeof(wram);
    regions[0].data = wram;
    regions[1].ra_address = 0x020000; /* cartridge RAM */
    regions[1].size = sizeof(sram);
    regions[1].data = sram;
    config.regions = regions;
    config.region_count = 2;

    port = unlockd_port_open(&config);
    if (!port) {
        fprintf(stderr, "demo_port: %s\n", unlockd_port_error());
        return 1;
    }

    for (i = 0; i < wait_seconds * 100 && !stop && !unlockd_port_attached(port); ++i)
        nap(10000000L);

    clock_gettime(CLOCK_MONOTONIC, &next);
    for (frame = 1; !stop && (frames == 0 || frame <= frames); ++frame) {
        if (frame == reset_at)
            unlockd_port_notify_reset(port);
        step(frame);
        unlockd_port_publish(port);
        if (fps > 0) {
            next.tv_nsec += 1000000000L / fps;
            if (next.tv_nsec >= 1000000000L) {
                next.tv_nsec -= 1000000000L;
                next.tv_sec++;
            }
            clock_nanosleep(CLOCK_MONOTONIC, TIMER_ABSTIME, &next, NULL);
        }
    }
    for (i = 0; i < hold_seconds * 10 && !stop; ++i)
        nap(100000000L);

    unlockd_port_close(port);
    return 0;
}
