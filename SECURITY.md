# Security

## Report a vulnerability

Use [private vulnerability reporting](https://github.com/meatbaalzzz/unlockd/security/advisories/new).
Only you and the maintainer can see it. Please do not open a public issue.

Say what an attacker can do, which version or commit you used, and how to reproduce it.
Unlockd is maintained by one person in their free time, so an answer can take some days. You
get credit in the advisory unless you prefer not to.

**Never paste your RetroAchievements token or password**, not even in a private report. The
token is in `~/.local/share/unlockd/credentials.json`. If you posted it somewhere by accident,
change your password on the RetroAchievements website.

## Supported versions

Only the newest release gets fixes. Until there is a release, that means `main`.

## What counts

Very interesting:

- a way to read the login token, or to send it anywhere other than RetroAchievements
- a published memory file, a port, a ROM or a Quiver library that makes the daemon misbehave
- another user of the same computer reaching the daemon's socket or files
- a page or an achievement text that runs code in the app or the overlay

Not a vulnerability: programs that already run as you can talk to the daemon, and a modified
port can report false memory. Unlockd supports casual mode only.
