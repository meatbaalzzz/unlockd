---
title: Install Unlockd
description: How to build and install Unlockd on Arch Linux and other distributions, update it and remove it.
---
There is no release yet. Until there is one, the only way to try Unlockd is to build it yourself.

> **Do not connect your account to a build of your own yet.** RetroAchievements has to recognise Unlockd first. You can look at everything else without an account: press **Skip** on the first screen.

## Arch Linux, CachyOS, Manjaro

The repository has a recipe that builds a normal package, so pacman can update and remove it.

1. Install the build tools:

   ```sh
   sudo pacman -S --needed base-devel git
   ```

2. Download the recipe into an empty folder:

   ```sh
   mkdir unlockd-git && cd unlockd-git
   curl -O https://raw.githubusercontent.com/meatbaalzzz/unlockd/main/packaging/aur/unlockd-git/PKGBUILD
   ```

3. Build and install. It takes a few minutes and downloads what it needs:

   ```sh
   makepkg -si
   ```

Unlockd is now in your applications menu. To update it, run `makepkg -si` again in the same folder.

## Other distributions

You need stable Rust, a C compiler, Node.js 22 or newer, and the development files of WebKitGTK 4.1 and gtk-layer-shell.

1. Get the code:

   ```sh
   git clone https://github.com/meatbaalzzz/unlockd.git
   cd unlockd
   ```

2. Build the four programs into a folder, then arrange them for your system:

   ```sh
   packaging/build.sh out/bin
   packaging/install.sh out/bin out/root
   ```

3. `out/root/usr` now has everything Unlockd installs. To try it without installing anything, run `out/bin/unlockd-app`.

## What gets installed

| Program | What it does |
|---|---|
| `unlockd` | The service that watches for games. It uses no processor time while it waits |
| `unlockd-app` | The app you open from the menu |
| `unlockd-overlay` | Draws the notifications over the game. It only runs while a game does |
| `unlockctl` | Does the same from a terminal. See [Command line](../command-line/) |

## Remove it

```sh
unlockctl autostart off
unlockctl shutdown
sudo pacman -R unlockd-git
```

Your settings and library stay in `~/.config/unlockd` and `~/.local/share/unlockd`. Delete both folders if you do not want them. Your achievements are in your RetroAchievements account, so they are safe.
