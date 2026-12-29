# N64: Recompiled games

A mod that lets Unlockd work with games built on
[N64ModernRuntime](https://github.com/N64Recomp/N64ModernRuntime), without changing the game.
It uses the mod system those games already have: a hook on the function that handles the VBlank
calls a small native library, which publishes the console's RAM.

| Game | Folder | State |
|---|---|---|
| [Super Mario 64: Recompiled](https://github.com/n64hub/super-mario-64-recomp) | `sm64` | Works with v0.1.16 on Linux and a simulated RetroAchievements server |

## Build

You need `clang` with the MIPS target, `ld.lld`, Python 3, `RecompModTool` from
[N64Recomp](https://github.com/N64Recomp/N64Recomp) and the game's symbol file.

```sh
make GAME=sm64 MOD_TOOL=/path/to/RecompModTool SYMS=/path/to/sm64.us.syms.toml
make GAME=sm64 test
```

Copy both files of `build/sm64/out` that start with `unlockd` to the game's `mods` folder. For
Super Mario 64 that is `~/.config/SuperMario64Recompiled/mods`.

## Add a game

Copy `sm64` and change `game.h` and `mod.toml`. You need the RetroAchievements hash of the ROM
the game accepts, and a function that runs once per VBlank on a game thread.
