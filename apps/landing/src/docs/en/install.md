---
title: Install Unlockd
description: How to install Unlockd on Arch Linux and other distributions, build it yourself, update it and remove it.
---
Unlockd runs on 64-bit Linux. It is an alpha: RetroAchievements does not list it among the clients it recognises yet, and no released port works with it so far.

## Arch Linux, CachyOS, Manjaro

Each release brings a `PKGBUILD`, the recipe of a normal package. It downloads the release, checks it and hands it to pacman.

1. Install the packaging tools if you do not have them:

   ```sh
   sudo pacman -S --needed base-devel
   ```

2. Download the recipe into an empty folder and install:

   ```sh
   mkdir unlockd && cd unlockd
   curl -LO https://github.com/meatbaalzzz/unlockd/releases/latest/download/PKGBUILD
   makepkg -si
   ```

Unlockd is now in your applications menu. To update it, repeat the last two commands in the same folder.

It is not in the AUR yet, because the AUR is not accepting new accounts at the moment. Any package with this name there is not ours.

## Other distributions: AppImage

1. Download the file that ends in `.AppImage` from the [latest release](https://github.com/meatbaalzzz/unlockd/releases/latest).
2. Allow it to run. In most file managers that is in its **Properties**. In a terminal:

   ```sh
   chmod +x Unlockd-*.AppImage
   ```

3. Open it. To update, download the new file, replace the old one and run `./Unlockd-*.AppImage ctl shutdown` once.

It needs a system about as recent as Ubuntu 24.04.

## Build it yourself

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
sudo pacman -R unlockd-bin
```

With the AppImage, put its file in front, such as `./Unlockd-*.AppImage ctl shutdown`, and then delete it.

Your settings and library stay in `~/.config/unlockd` and `~/.local/share/unlockd`. Delete both folders if you do not want them. Your achievements are in your RetroAchievements account, so they are safe.
