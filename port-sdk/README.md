# Unlockd port SDK

One header that lets a PC recomp or decomp earn RetroAchievements through
[Unlockd](../README.md). Your port copies its emulated RAM into shared memory once per
frame. Unlockd reads it, evaluates the original achievement set with rcheevos and talks to
RetroAchievements. Your port needs no network code, no account handling and no achievement
logic.

`unlockd_port.h` is MIT licensed, C99 and C++, with no dependencies. Outside Linux it
compiles to no-ops. The exact protocol is in [CONTRACT.md](../docs/CONTRACT.md).

## Integrate it

In one source file, before any other include:

```c
#define UNLOCKD_PORT_IMPLEMENTATION
#include "unlockd_port.h"
```

Open once the game's RAM exists:

```c
static const unlockd_port_region regions[] = {
    { 0x000000, 0x20000, wram },   /* SNES work RAM */
    { 0x020000, 0x02000, sram },   /* cartridge RAM */
};
unlockd_port_config config = {0};
config.console_id   = 3;                /* RetroAchievements console id */
config.port_id      = "my-game-recomp"; /* never change it once released */
config.port_name    = "My Game Recompiled";
config.port_version = "1.2.0";
config.rom_hash     = NULL;             /* RetroAchievements hash, if you know it */
config.regions      = regions;
config.region_count = 2;

unlockd_port *unlockd = unlockd_port_open(&config);
```

Then:

| When | Call |
|---|---|
| End of every emulated frame | `unlockd_port_publish(unlockd)` |
| After a save state load or console reset | `unlockd_port_notify_reset(unlockd)` |
| On exit | `unlockd_port_close(unlockd)` |

`NULL` is a valid handle everywhere, so you never need to check whether the open worked.
`unlockd_port_error()` says why it did not.

## Get these right

- **Addresses.** `ra_address` is RetroAchievements' own flat address for that console, not
  the console's bus address. The maps are in rcheevos,
  [`consoleinfo.c`](https://github.com/RetroAchievements/rcheevos/blob/master/src/rcheevos/consoleinfo.c).
  Achievements that touch memory you do not publish are disabled.
- **Byte order.** Publish bytes in the order emulators with RetroAchievements support expose
  them. Compare a known value with an emulator before you release.
- **One publish per emulated frame.** Not per rendered frame. Skip frames produced by
  run-ahead, rewind or rollback.
- **A coherent moment.** Publish where the game would wait for vertical blank, not in the
  middle of its update.
- **Decomps** have no console RAM. Build buffers with the original layout from your own
  structures each frame, then publish those.

## Cost

While Unlockd is not reading, a publish is one atomic store and the slots take no memory.
While it is, a publish is one `memcpy` of your regions and one system call. The call never
waits.

## Try it

```sh
make -C demo
./demo/demo_port --wait 30
```

The demo is a fake SNES game that plays a fixed 12 second script. To see it unlock
something without touching the real service, run the mock server from the repository root:

```sh
cargo run -p unlockd-engine --example mock-ra -- 8099
```
