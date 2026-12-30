---
title: Command line
description: Use Unlockd from a terminal with unlockctl, from adding a game to watching achievements as they unlock.
---
`unlockctl` does the same as the app from a terminal. The service has to be running: open the app once, or run `unlockd`.

## Everyday commands

```sh
unlockctl status                 # account, open games and server
unlockctl games                  # your library
unlockctl achievements "mario"   # a game's set
unlockctl watch                  # what happens, as it happens
```

Where a command takes a game, part of its name is enough.

## Your account

```sh
unlockctl login your_username    # asks for the password without showing it
unlockctl web-key                # asks for your web API key, for the profile
unlockctl profile                # your points and games
unlockctl logout                 # forgets the login and the key
```

## Your library

```sh
unlockctl add "My game" --rom ~/roms/game.sfc --exe ~/games/my-game
unlockctl link "My game" ~/roms/other.sfc
unlockctl launch "My game"
unlockctl unlink "My game"       # its files stay

unlockctl quiver                 # what Quiver has
unlockctl quiver import all
```

## Settings

Without anything else, `settings` shows them all. With a name and a value, it changes one:

```sh
unlockctl settings
unlockctl settings overlay.theme super16
unlockctl settings overlay.position bottom-left
unlockctl preview                # a sample notification
unlockctl autostart on
```

The styles are `unlockd`, `trophy`, `super16`, `dmg`, `cart64` and `arcade`.

## For scripts

Put `--json` first to get the answer as JSON:

```sh
unlockctl --json status
```

To stop the service, use `unlockctl shutdown`.
