---
title: Notifications
description: Change the style, corner, size, background and sound of the notifications, follow the challenges in progress, and know what to expect on your desktop.
---
Open **Settings**, **Notifications**. The preview changes as you do, and **Show it on my screen** sends a real one to your desktop. The options are in a panel on the right: **Hide options** leaves the preview alone.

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
| Sound | On or off, and how loud. Each style has its own |
| Adaptive sound | Turns the game down to about half while the achievement sounds, and brings it back |

Changes apply at once, even with a game open.

Adaptive sound needs PipeWire with its tools, `pw-dump` and `pw-cli`. In Arch they come with the `pipewire` package. It only touches the game: your music stays as it is.

## Challenges in progress

Some achievements can be failed: beat the boss without being hit, reach the exit in time. While you are at one, its badge stays in a corner. It leaves when you earn it, or when you lose the chance.

In the **Challenges** tab you choose the corner, the style, the background, the size and what to show: only the badge, its name, or all of it.

Unlockd shows the ones their author marked that way on RetroAchievements, as emulators do. Many sets have none, and those you already have do not appear. On GNOME and X11 they are not shown.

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
