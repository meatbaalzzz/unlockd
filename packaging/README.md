# Packaging

Notes for the maintainer. Nothing here needs money or a server.

| Path | What it is |
|---|---|
| `build.sh`, `install.sh` | Build the four programs, and install them with their files. Everything below uses them |
| `appimage/` | Turns the build into an AppImage |
| `aur/` | The two Arch packages |
| `unlockd.service` | systemd user unit |
| `*.desktop`, `*.metainfo.xml` | Menu entry and app description |

## Make a release

1. In a pull request, set the version in the root `Cargo.toml` and add a `<releases>` entry to
   the metainfo file. Merge it.
2. Tag that commit on `main` and push the tag:

   ```sh
   git tag -a v0.1.0 -m "Unlockd 0.1.0"
   git push origin v0.1.0
   ```

3. The `Release` workflow builds everything and leaves a **draft** on the Releases page. Only
   people with write access see it.
4. Download the AppImage and try it. Then write the notes and press Publish.

Before the first public release, the `Unlockd/<version>` User-Agent has to be registered with
RetroAchievements (see [the plan](../docs/PLAN.md)).

Use versions with numbers and dots only, such as `0.1.0`. makepkg does not accept `-rc1`.

## Publish to the AUR

Once: create an account at <https://aur.archlinux.org>, add your public SSH key to it, and
register the packages by cloning them. An empty repository is normal the first time.

```sh
git clone ssh://aur@aur.archlinux.org/unlockd-bin.git
git clone ssh://aur@aur.archlinux.org/unlockd-git.git
```

For `unlockd-bin`, after each **published** release (the download link does not work while it
is a draft):

1. Download the `PKGBUILD` attached to the release into your clone. It already has the version
   and the checksum. By hand, it is `packaging/aur/update-bin.sh 0.1.0 SHA256SUMS`.
2. In the clone:

   ```sh
   makepkg -f                          # downloads, checks the sum and builds
   makepkg --printsrcinfo > .SRCINFO
   git add PKGBUILD .SRCINFO
   git commit -m "0.1.0"
   git push
   ```

`unlockd-git` follows `main` by itself. Push it once, and again only when its dependencies or
build steps change. Copy `PKGBUILD` and `.SRCINFO` from `aur/unlockd-git`.

The AUR wants a contact in the `# Maintainer:` line. A username is enough if you prefer not to
publish an email address.

## AppImage and the daemon

An AppImage installs nothing, so its entry point takes care of the daemon:

| Command | What it does |
|---|---|
| `Unlockd.AppImage` | Starts the daemon if none is running, then opens the app |
| `Unlockd.AppImage daemon` | Runs only the daemon |
| `Unlockd.AppImage ctl status` | Runs `unlockctl` |

The daemon started that way has its own copy of the AppImage mounted, so it keeps running
after the window closes. It does not come back by itself after a reboot. After replacing the file with a newer version, run
`Unlockd.AppImage ctl shutdown` once so that the new daemon takes over.

**Start at login does not work from the AppImage yet.** `autostart.rs` writes the path of the
running program to the unit, and for an AppImage that is a mount that is gone after a reboot.
Until it uses the `APPIMAGE` variable, this is the unit that works, in
`~/.config/systemd/user/unlockd.service`:

```ini
[Unit]
Description=Unlockd, RetroAchievements for PC ports

[Service]
ExecStart="/full/path/to/Unlockd.AppImage" daemon
Restart=on-failure
RestartSec=5
KillMode=process

[Install]
WantedBy=default.target
```

Then run `systemctl --user daemon-reload` and `systemctl --user enable --now unlockd`.

## Check the files

```sh
desktop-file-validate packaging/*.desktop
appstreamcli validate --no-net packaging/*.metainfo.xml
systemd-analyze --user verify packaging/unlockd.service
```

The last one complains that `/usr/bin/unlockd` is missing unless Unlockd is installed.
