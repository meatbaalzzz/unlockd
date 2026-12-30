---
title: Troubleshooting
description: What to check when a game is not noticed, an achievement does not arrive or notifications do not appear.
---
Start with the light at the bottom left of the app. Next to it, one line says what Unlockd is doing. In a terminal, `unlockctl status` tells you the same.

## Unlockd does not notice my game

- Look at what the game says under its cover. If it says **Port not ready yet**, the port does not share its memory and nothing will unlock. This is the usual reason.
- Check that the service is running. If it is not, the app shows **Start Unlockd**.
- Start Unlockd as the same user that starts the game.

## It says the game has no achievements

RetroAchievements knows games by the fingerprint of their ROM. A hack, a translation or another region has a different one. Link the version the set was made for, which you can see on the game's page on retroachievements.org.

## An achievement did not unlock

- **You loaded a saved state, or opened Unlockd halfway through.** Progress towards achievements that need several steps starts again. Unlockd prefers to miss one than to give you one you did not earn.
- **The app shows lost frames.** The computer was too busy to read every one, and progress starts again for the same reason.
- **It was already yours.** Look at the game's page in your profile.

## I earned it, but it is not in my profile

Unlockd keeps trying while RetroAchievements does not answer. Leave the game open until the connection comes back: an achievement that is still waiting is not saved to disk, so closing the game can lose it.

## Notifications do not appear

1. Open **Settings**, **Notifications** and check that they are on.
2. Press **Show it on my screen**.
3. If nothing appears, check that `gtk-layer-shell` is installed. On GNOME or X11, check that `notify-send` works:

   ```sh
   notify-send "Hello"
   ```

## The background service does not start

Run it in a terminal to read the reason:

```sh
unlockd
```

If it starts with your session, its messages are also here:

```sh
journalctl --user -u unlockd -e
```

## Still stuck

[Open an issue](https://github.com/meatbaalzzz/unlockd/issues) and say which game and port you use, your desktop, and what `unlockctl status` answers. Do not include your password or the file `credentials.json`.
