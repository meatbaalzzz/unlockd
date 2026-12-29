# Unlockd for snesrecomp ports

Lets a port built on the [snesrecomp](https://github.com/RetroPortingToolKit/snesrecomp)
runtime share its RAM with Unlockd, so the original RetroAchievements set works in it.

**Status: not tested inside a real port yet.** The adapter has its own tests, which use a
stand-in for the runtime, and the patch applies to the commit below. Nobody has built a port
with it or earned an achievement through it. If you try it, open an issue either way.

| File | What it is |
|---|---|
| `unlockd_snes.c`, `unlockd_snes.h` | The adapter. MIT |
| `../../port-sdk/unlockd_port.h` | The Unlockd port SDK, one header. MIT |
| `snesrecomp.patch` | Calls the adapter from the desktop host. Made for snesrecomp `588eb789` |

## Add it to your port

1. Copy `unlockd_snes.c`, `unlockd_snes.h` and `unlockd_port.h` into one folder of your
   port, for example `third_party/unlockd`.
2. In your snesrecomp checkout, run
   `git apply --check snesrecomp.patch` and then `git apply snesrecomp.patch`.
3. In your `CMakeLists.txt`, before the line that includes snesrecomp, add

   ```cmake
   set(SNESRECOMP_UNLOCKD_DIR "${CMAKE_CURRENT_SOURCE_DIR}/third_party/unlockd" CACHE PATH "")
   ```

Without that variable the patch changes nothing in the build. On systems other than Linux
the adapter compiles to calls that do nothing.

To check it, start your port with Unlockd running and look for `unlockd: publishing` in the
runtime's log. `unlockctl status` then lists the game.

## What it publishes

| RetroAchievements address | Source | Size |
|---|---|---|
| `0x000000` | `g_ram`, work RAM | 128 KiB |
| `0x020000` | `g_sram`, cartridge RAM, if the game has any | `g_sram_size`, up to 512 KiB |

The hash is the MD5 of the ROM image without its 512-byte copier header, the same as
rcheevos computes. The patch hashes the image it hands to `SnesInit`. If your `prepare_rom`
or a player's patch changes that image, the hash changes too and RetroAchievements sees a
different game. That is intended: a set only counts for the game it was made for.

## Where it hooks in, and why

The call sits in the main loop of `runner/src/desktop/host_main.c`, after `NoteStateFrame()`
rather than next to `snes_osd_note_frame()`. This comes from reading the source, not from
running it.

| Situation | What the runtime does | What the patch does |
|---|---|---|
| Normal frame | The raster pass runs after `snes_osd_note_frame()` and can run the game's own IRQ code, which writes RAM | Publishes after that pass, when the frame is complete |
| Run-ahead | Runs the real frame and its raster pass, takes a snapshot, speculates, then restores the snapshot before returning | `g_ram` holds the real frame again, so it publishes once and never sees a speculative value |
| Console reset, save state, rewind | `RtlStateGeneration()` goes up | Notices the change and reports a reset before the next frame |
| Run-ahead's own rollback | `RtlStateGeneration()` stays the same | No reset |
| Pause, menus, launcher, rewind strip | The loop skips the frame | Nothing is published |
| Netplay | Rollback runs frames on predicted input and corrects them later | Does not start in a netplay session |

## Limits

- **SA-1 games.** RetroAchievements has the chip's internal RAM at `0x0A0000`. The runtime
  does not expose it, so achievements that use it stay disabled.
- **Mods.** Mods that edit the loaded image or change the game while it runs do not change the
  hash. If yours alter gameplay, do not call `unlockd_snes_open` while they are active.
- **Failed run-ahead restore.** If the runtime cannot restore its snapshot it logs it, turns
  run-ahead off and continues some frames ahead. Unlockd sees that as a small jump.
- **Frame boundary.** The runtime may end a frame at a slightly different point than an
  emulator. Compare a full playthrough of a set with an emulator before you announce support.

## Other hosts

If your port has its own main loop, call the adapter yourself: hash the ROM, open once the
RAM exists, call `unlockd_snes_frame` once per real frame and close on exit. The comments in
`unlockd_snes.h` say what each call needs.

## Test the adapter

```sh
make test
```

It compiles the adapter as C and as C++ with the sanitizers on. It needs no ROM and does not
build snesrecomp.

## Licences

snesrecomp is under the PolyForm Noncommercial License 1.0.0, with
[additional permissions](https://github.com/RetroPortingToolKit/snesrecomp/blob/main/PERMISSIONS.md)
from its author. A port that uses it follows those terms, with or without Unlockd. The
adapter contains none of its code. The added lines in `snesrecomp.patch` are MIT; its few
context lines belong to snesrecomp and stay under
[its licence](https://polyformproject.org/licenses/noncommercial/1.0.0).
