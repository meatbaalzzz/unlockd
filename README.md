<h1 align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset=".github/readme/header.png">
    <img src=".github/readme/header.gif" width="100%" alt="Unlockd. A pixel art hero walks up to a chest in a grey world. The chest opens, the logo and the letters fly out of it, and the world turns to colour.">
  </picture>
</h1>

<p align="center">
  <strong>RetroAchievements for native PC ports on Linux.</strong><br>
  One account for your recomps and decomps. Achievements for games that left the emulator.
</p>

<p align="center">
  <a href="#what-works-today"><img src="https://img.shields.io/badge/status-alpha-ff6b3d?style=flat-square&labelColor=1c1f27" alt="Status: alpha"></a>
  <a href="https://github.com/meatbaalzzz/unlockd/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/meatbaalzzz/unlockd/ci.yml?branch=main&style=flat-square&label=tests&labelColor=1c1f27&color=4ed08a" alt="State of the tests on main"></a>
  <img src="https://img.shields.io/badge/platform-Linux-f4c34e?style=flat-square&labelColor=1c1f27" alt="Platform: Linux">
  <a href="#playing-fair"><img src="https://img.shields.io/badge/mode-casual_only-53b8ea?style=flat-square&labelColor=1c1f27" alt="Mode: casual only"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-GPL--3.0-ece8df?style=flat-square&labelColor=1c1f27" alt="License: GPL-3.0"></a>
</p>

<p align="center">
  <a href="https://meatbaalzzz.github.io/unlockd/">Website</a> •
  <a href="https://meatbaalzzz.github.io/unlockd/docs/">Guides</a> •
  <a href="#which-games-work">Games</a> •
  <a href="#questions">Questions</a> •
  <a href="#do-you-maintain-a-port">For port developers</a> •
  <a href="CONTRIBUTING.md">Contributing</a> •
  <a href="https://github.com/meatbaalzzz/unlockd/issues/new/choose">Suggest a port</a>
</p>

Unlockd is a small service that sleeps until you open a game, and an app where you see your
library and choose how achievements look. Log in once, link your games, and play. When you earn
something, a notification appears over the game.

> [!IMPORTANT]
> **Unlockd is an alpha, and no released port works with it yet.** Today you can connect your account,
> look at your profile and get your library ready. Games will unlock achievements as their ports add
> support. Signing in and your profile work with a real account, but unlocking has only been tested
> against a simulated server so far, and RetroAchievements does not list it among the clients it
> recognises yet.

## Pick how your achievements pop up

<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset=".github/readme/themes.png">
    <img src=".github/readme/themes.gif" width="100%" alt="The six notification styles playing over pixel art levels: Unlockd, Living room '08, Super 16, Pocket, Cartridge and Arcade.">
  </picture>
</p>

Six styles, each one from a different living room: **Unlockd**, **Living room '08**, **Super 16**,
**Pocket**, **Cartridge** and **Arcade**. You choose the corner, the size, the background, the
sound and how loud it is. [Play with them on the website](https://meatbaalzzz.github.io/unlockd/#notifications).

## Install

On Arch Linux, CachyOS and other distributions with pacman:

```sh
mkdir unlockd && cd unlockd
curl -LO https://github.com/meatbaalzzz/unlockd/releases/latest/download/PKGBUILD
makepkg -si
```

On other distributions, download the AppImage from the
[latest release](https://github.com/meatbaalzzz/unlockd/releases/latest). The
[install guide](https://meatbaalzzz.github.io/unlockd/docs/install/) has the details, and how to
build it yourself. It needs a 64-bit system about as recent as Ubuntu 24.04.

**Not ready to install an alpha?** On GitHub, choose **Watch**, **Custom**, **Releases**, and you
will hear about the first game that works.

<p align="center">
  <img src="apps/landing/src/assets/docs/en/library.webp" width="100%" alt="The library: a grid of pixel art covers, each with its progress or the one thing it still needs.">
</p>

<table>
  <tr>
    <td width="50%"><img src="apps/landing/src/assets/docs/en/profile.webp" alt="The profile: the rarest achievements stand framed on a ledge, over the games that are closest to completion."></td>
    <td width="50%"><img src="apps/landing/src/assets/docs/en/game.webp" alt="A game, with what is within reach and a wall of badges framed by rarity: earned ones in colour, the rest in grey."></td>
  </tr>
</table>

<p align="center"><sub>The games in these pictures are invented, and all the art is ours.</sub></p>

## Which games work

None yet. A game works when its port shares its memory with Unlockd, and that is up to each port.

| Your game | With Unlockd |
|---|---|
| **A SNES port made with snesrecomp** | The [adapter](integrations/snesrecomp/README.md) is written. It still has to be tested inside a real port |
| **Another recomp** | Its developer can add the [port SDK](port-sdk/README.md) |
| **A decomp** | Also possible, with more work: the port has to rebuild the console's memory layout |
| **A port with its own RetroAchievements login** | You do not need Unlockd for that one. Sign in inside the game |

Is yours missing? [Suggest it](https://github.com/meatbaalzzz/unlockd/issues/new/choose), with a link
to the port and to its achievement set.

## How it works

| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; | One frame, from the game to your account |
|:-:|---|
| <img src=".github/readme/cartridge.svg" width="48" alt=""> | **The port shares its memory.** Once per frame, it copies the console's RAM into a block of [shared memory](docs/CONTRACT.md). No network, no login, no achievement logic. |
| <img src=".github/readme/lantern.svg" width="48" alt=""> | **Unlockd wakes up.** It identifies the game, downloads its original set from RetroAchievements and checks every frame with [rcheevos](https://github.com/RetroAchievements/rcheevos), the library emulators use. |
| <img src=".github/readme/nothing-left.svg" width="48" alt=""> | **The badge turns to colour.** The unlock goes to your account, in casual mode, and you see it over the game. Close the game and Unlockd goes back to sleep. |

## What works today

Colour means it is built and passes its tests. Grey is still locked.

| &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; | What | State | The fine print |
|:-:|---|---|---|
| <img src=".github/readme/link-cable.svg" width="48" alt=""> | **Memory contract and port SDK** | Built | One C header, MIT. Any port can include it |
| <img src=".github/readme/save-battery.svg" width="48" alt=""> | **From memory to unlock** | Built | Tested end to end with a demo port and a simulated server |
| <img src=".github/readme/hand-drawn-map.svg" width="48" alt=""> | **Desktop app** | Built | Library, profile, achievements by rarity and settings, in English and Spanish |
| <img src=".github/readme/memory-card.svg" width="48" alt=""> | **Import from Quiver** | Built | You can also add games by hand |
| <img src=".github/readme/small-key.svg" width="48" alt=""> | **Desktop notifications** | Built | What you get on GNOME and X11 |
| <img src=".github/readme/four-am.svg" width="48" alt=""> | **First release** | Alpha | AppImage and a package for Arch Linux |
| <img src=".github/readme/channel-three-locked.svg" width="48" alt=""> | **Notifications over fullscreen games** | In progress | For Hyprland, Sway and KDE. Tested only on Sway so far |
| <img src=".github/readme/secret-exit-locked.svg" width="48" alt=""> | **A real game** | Next | There is an [adapter for snesrecomp](integrations/snesrecomp/README.md), not tested inside a real port yet |
| <img src=".github/readme/boss-door-locked.svg" width="48" alt=""> | **Hardcore and leaderboards** | Not planned | Casual mode only. There is no hidden switch |

[The plan](docs/PLAN.md) has the details, in Spanish.

## Playing fair

Achievement sets are the work of the RetroAchievements community. Unlockd is built around these
rules, and a change that breaks one is [not merged](CONTRIBUTING.md#retroachievements-rules):

- **Casual mode only.** Hardcore is off in the code, with no option to turn it on.
- **Always the current set.** It is downloaded again each session and used exactly as published, so
  corrections arrive the next time you play.
- **Achievement logic is never stored or shared.** It stays in memory while you play. It never
  reaches the disk, the logs or the interface.
- **It says who it is.** Requests to RetroAchievements carry `Unlockd/<version>`.
- **Your password is never stored.** It is used once to log in. Only the login token stays, and your
  web API key if you add one, in a file that only your user can read.
- **It never reads another program's memory.** The port decides what to share.
- **You bring the games.** Unlockd does not include, link to or look for games or ROMs.

## Do you maintain a port?

One header, four calls and nothing to link. Your port never finds out what the achievements are.

```c
#define UNLOCKD_PORT_IMPLEMENTATION
#include "unlockd_port.h"

unlockd_port *unlockd = unlockd_port_open(&config);  /* once the game's RAM exists */

unlockd_port_publish(unlockd);       /* at the end of every emulated frame */
unlockd_port_notify_reset(unlockd);  /* after loading a save state or resetting */
unlockd_port_close(unlockd);         /* on exit */
```

When Unlockd is not running, publishing a frame costs one atomic store. Start with the
[port SDK](port-sdk/README.md) and the
[step by step guide](https://meatbaalzzz.github.io/unlockd/docs/add-support/).

You can also build RetroAchievements into the port yourself. Their
[guide for recomps and decomps](https://docs.retroachievements.org/general/recomps-and-decomps)
explains how. This is the difference:

| | Through Unlockd | Built into the port |
|---|---|---|
| **You write** | The memory of the console, once per frame | The same, plus login, network, badges, notifications and settings |
| **You keep up to date** | One header | rcheevos and everything around it |
| **Your players** | Install Unlockd and sign in once, for every port that uses it | Install nothing else, and sign in to each port |
| **Systems** | Linux only | Any |

If your players are mostly on Windows, build it in. If you want achievements on Linux without
looking after a client, use Unlockd.

**Would you like us to write the change?**
[Open an issue](https://github.com/meatbaalzzz/unlockd/issues/new/choose) and say that you maintain the
port. If it fits, we prepare the pull request and you decide whether to merge it.

## Questions

**Can I earn achievements today?** Not in a released game. You can connect your account, see your
profile, prepare your library and try the notifications.

**Does RetroAchievements allow this?** Its
[public rules](https://docs.retroachievements.org/general/recomps-and-decomps) let recomps, decomps and
unofficial ports use existing sets in casual mode. We also asked about a separate app like this one
before building it, and [the rules above](#playing-fair) are the result. Unlockd is not an official
RetroAchievements app.

**What is the "Unknown Emulator" warning?** RetroAchievements shows it for any client that it has not
registered yet, and Unlockd is one of them.

**Why only casual?** RetroAchievements does not accept hardcore unlocks from recomps or decomps.

**Why does it ask for my ROM?** To know which achievements belong to your game. Unlockd reads the file
to work out its fingerprint. It never uploads, copies or changes it.

**Steam Deck? Windows?** Linux only. Nobody has tested it on a Steam Deck yet, so consider that
unknown.

## Try it without an account

The repository has a fake game and a simulated RetroAchievements server, so you can watch the whole
path without touching the real service. You need Linux, stable Rust and a C compiler.

<details>
<summary><strong>Show the commands</strong></summary>

<br>

Build the service, the simulated server and the fake game:

```sh
git clone https://github.com/meatbaalzzz/unlockd.git
cd unlockd
cargo build -p unlockd -p unlockd-engine --bins --examples
make -C port-sdk/demo
```

Start the server and the service. The variables point Unlockd at the simulated server and keep it
away from your own settings:

```sh
export UNLOCKD_RA_HOST=http://127.0.0.1:8099
export UNLOCKD_CONFIG_DIR=$(mktemp -d) UNLOCKD_DATA_DIR=$(mktemp -d) UNLOCKD_RUNTIME_DIR=$(mktemp -d)
target/debug/examples/mock-ra 8099 &
target/debug/unlockd &
```

In the same terminal, log in with the invented account and play:

```sh
echo demo | target/debug/unlockctl login demo
target/debug/unlockctl watch &
port-sdk/demo/demo_port --wait 30
```

Five achievements unlock in about twelve seconds. To finish:

```sh
target/debug/unlockctl shutdown
pkill mock-ra
```

</details>

To open the app against the same server, run `unlockd-app` in that terminal before you finish. The
[install guide](https://meatbaalzzz.github.io/unlockd/docs/install/) says how to get it.

## Contributing

Ideas, bugs and ports are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) explains how to set it up and
what a pull request needs. Security problems go through [SECURITY.md](SECURITY.md).

## License

GPL-3.0, with an [exception](LICENSE-EXCEPTION.md) that allows combining it with the GSAP animation
library. The port SDK in [`port-sdk/`](port-sdk/) is MIT, so any port can embed it.

Unlockd is an independent project. It is not affiliated with or endorsed by RetroAchievements or any
console or game publisher. Trademarks belong to their owners.

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset=".github/readme/footer.png">
  <img src=".github/readme/footer.gif" width="100%" alt="The hero rests by a campfire. Behind, the chest is open.">
</picture>
