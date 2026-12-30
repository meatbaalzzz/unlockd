---
title: Notifications
description: Change the style, corner, size, background and sound of the notifications, and know what to expect on your desktop.
---
Open **Settings**, **Notifications**. The preview at the top changes as you do, and **Show it on my screen** sends a real one to your desktop.

![Notification settings, with a preview over a pixel art level](../../assets/docs/en/notifications.webp)

## What you can change

| Setting | What it does |
|---|---|
| Show notifications over the game | Turns them on or off. Achievements are earned either way |
| Style | Six of them, each with its own look, movement and sound |
| Position | One of six places on the screen |
| Background | How solid it is. Only the background fades, so the text stays readable |
| Size | From 75% to 150% |
| Time on screen | From 2 to 10 seconds |
| Sound | On or off. Each style has its own |

Changes apply at once, even with a game open.

## The six styles

| Style | What it reminds you of |
|---|---|
| Unlockd | Ours. The badge fills with colour |
| Living room '08 | A thin pill that opens from the icon |
| Super 16 | A blue window that types itself out |
| Pocket | Four shades of green and nothing else |
| Cartridge | Drops in and clicks into the slot |
| Arcade | The tube warms up and the text blinks |

You can try all of them on [the home page](../../#notifications).

## Which desktops show them over a fullscreen game

- **Hyprland, Sway and KDE Plasma on Wayland:** over the game, without taking clicks or keys from it. This needs the `gtk-layer-shell` library, which the Arch package installs.
- **GNOME, and X11 sessions:** as ordinary desktop notifications. The system decides where they appear and whether a fullscreen game covers them. This needs the `notify-send` program.
