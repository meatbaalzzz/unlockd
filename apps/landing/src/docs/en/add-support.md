---
title: Add support to a port
description: For port developers. Include one header, publish the console's RAM once per frame and test it without the real service.
---
This guide is for people who develop a recomp or a decomp. You include one C header and make four calls. Your port needs no network code, no accounts and no achievement logic.

The header is `unlockd_port.h`: MIT licence, C99 and C++, no dependencies. Outside Linux its functions do nothing.

## 1. Include it

[Download the header](https://github.com/meatbaalzzz/unlockd/tree/main/port-sdk). In one source file, before any other include:

```c
#define UNLOCKD_PORT_IMPLEMENTATION
#include "unlockd_port.h"
```

## 2. Open it once the RAM exists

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

If it fails you get `NULL`. Every function accepts it, so you do not need to check. `unlockd_port_error()` says why.

## 3. Publish every frame

| When | Call |
|---|---|
| At the end of every emulated frame | `unlockd_port_publish(unlockd)` |
| After loading a saved state or resetting | `unlockd_port_notify_reset(unlockd)` |
| On exit | `unlockd_port_close(unlockd)` |

## 4. Check the details that go wrong

- **Addresses.** They are RetroAchievements' own for each console, not the console's bus. The maps are in [`consoleinfo.c`](https://github.com/RetroAchievements/rcheevos/blob/master/src/rcheevos/consoleinfo.c).
- **Byte order.** Use the one emulators with RetroAchievements use. Compare a known value with an emulator before you release.
- **Emulated frames, not drawn ones.** If you interpolate to 144 Hz, still publish 60 times a second. Skip frames from run-ahead or rewind.
- **The right moment.** Publish where the game waits for vertical blank, not in the middle of its update.
- **Decomps.** They have no console RAM. Each frame, build the original layout from your own structures and publish that.

## 5. Test it without the real service

The repository has a simulated RetroAchievements server and a fake game. You need Rust and a C compiler.

1. Start the server:

   ```sh
   cargo run -p unlockd-engine --example mock-ra -- 8099
   ```

2. In another terminal, start the service against it. The other variables keep it away from your real settings:

   ```sh
   export UNLOCKD_RA_HOST=http://127.0.0.1:8099
   export UNLOCKD_RUNTIME_DIR=/tmp/unlockd-test/run
   export UNLOCKD_CONFIG_DIR=/tmp/unlockd-test/config
   export UNLOCKD_DATA_DIR=/tmp/unlockd-test/data
   mkdir -p /tmp/unlockd-test
   cargo run -p unlockd --bin unlockd
   ```

3. In a third one, with the same variables, log in as `demo` with the password `demo` and watch:

   ```sh
   cargo run -p unlockd --bin unlockctl -- login demo
   cargo run -p unlockd --bin unlockctl -- watch
   ```

4. Start the fake game, or your port, with the same variables:

   ```sh
   make -C port-sdk/demo
   port-sdk/demo/demo_port --wait 30
   ```

## What it costs

While Unlockd is not reading, publishing is one atomic store and takes no memory. While it is, it is one copy of your regions and one system call. It never waits.

## Tell us

[Open an issue](https://github.com/meatbaalzzz/unlockd/issues) when your port works, or if something in this guide does not. The exact format is in [the memory contract](https://github.com/meatbaalzzz/unlockd/blob/main/docs/CONTRACT.md).
