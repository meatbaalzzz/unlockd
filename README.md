# Unlockd

RetroAchievements for native PC ports. Unlockd connects one RetroAchievements account to
your recomps and decomps on Linux: log in once, link your games, and play.

**Status: early development.** There is no release yet. See [the plan](docs/PLAN.md) (Spanish).

## How it works

1. A port publishes its emulated RAM once per frame through a small shared-memory
   [contract](docs/CONTRACT.md).
2. The `unlockd` daemon, asleep until then, wakes up, identifies the game and loads its
   original set from RetroAchievements with [rcheevos](https://github.com/RetroAchievements/rcheevos).
3. When you earn something, an overlay shows it on top of the game.

The port never touches the network and Unlockd never reads another program's memory.
A port has to support the contract to work, so if you maintain one, start with
[docs/CONTRACT.md](docs/CONTRACT.md).

## What it does not do

- Hardcore mode or leaderboards. RetroAchievements allows casual mode only on ports.
- Store your password, or keep achievement logic on disk.
- Provide games or ROMs. You need your own copy.

## License

GPL-3.0, with an [exception](LICENSE-EXCEPTION.md) that allows combining it with the GSAP
animation library. The port SDK in `port-sdk/` is MIT so any port can embed it.

Unlockd is an independent project. It is not affiliated with or endorsed by
RetroAchievements or any console or game publisher.
