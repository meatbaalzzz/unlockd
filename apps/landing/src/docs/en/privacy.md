---
title: Privacy
description: What Unlockd sends, what it keeps on your computer and what it never does with your account or your games.
---
Unlockd has no servers and no statistics of its own. It talks to RetroAchievements, and only to do what you see in the app.

## What it sends

| To | What | When |
|---|---|---|
| RetroAchievements | Your username and password | Once, when you connect your account |
| RetroAchievements | Your login token, the fingerprint of the ROM and the achievements you earn | While you play or look at a game |
| RetroAchievements | Your web API key, if you add one | When you look at your profile, a game or an achievement |
| The site that hosts a cover | A request for the image | When Quiver gives one for a game |

It never sends your ROMs, your files or the memory of the game.

## What it keeps on your computer

| File | What is in it |
|---|---|
| `~/.config/unlockd/settings.json` | Your settings |
| `~/.local/share/unlockd/library.json` | Your games and where they are |
| `~/.local/share/unlockd/credentials.json` | Your username, login token and web API key. Only your user can read it |

Your password is never written to disk. **Settings**, **Account**, **Disconnect** deletes the token and the key.

## What it does not do

- It does not save the rules that decide when an achievement unlocks. It downloads them each time you play and forgets them when you close the game.
- It does not open the memory of other programs. Each port decides what to share.
- It does not change your games or your ROMs.

Everything can be checked in [the source code](https://github.com/meatbaalzzz/unlockd).
