#!/bin/sh
# Adds the daemon, the CLI and our entry point to the AppDir that Tauri made.
# Usage: packaging/appimage/assemble.sh BIN_DIR APPDIR
set -eu

[ $# -eq 2 ] || { echo "usage: $0 BIN_DIR APPDIR" >&2; exit 2; }
bin=$(cd "$1" && pwd)
appdir=$(cd "$2" && pwd)
cd "$(dirname "$0")/../.."
id=io.github.meatbaalzzz.unlockd

for file in AppRun usr/bin/unlockd-app usr/bin/unlockd-overlay; do
    [ -x "$appdir/$file" ] || { echo "$appdir has no $file" >&2; exit 1; }
done

# The app and the overlay in the AppDir already point at the bundled libraries.
own=$(mktemp -d)
cp "$bin/unlockd" "$bin/unlockctl" "$own"
packaging/install.sh "$own" "$appdir"

mv "$appdir/AppRun" "$appdir/AppRun.app"
install -m755 packaging/appimage/AppRun packaging/appimage/overlay "$appdir"

ln -sf "usr/share/applications/$id.desktop" "$appdir/Unlockd.desktop"
cp packages/ui/assets/icon/256.png "$appdir/$id.png"
ln -sf "$id.png" "$appdir/.DirIcon"
