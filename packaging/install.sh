#!/bin/sh
# Installs the binaries in BIN_DIR and the files that go with them under DEST/usr.
# Usage: packaging/install.sh BIN_DIR DEST
set -eu

[ $# -eq 2 ] || { echo "usage: $0 BIN_DIR DEST" >&2; exit 2; }
bin=$(cd "$1" && pwd)
mkdir -p "$2"
usr=$(cd "$2" && pwd)/usr
cd "$(dirname "$0")/.."

id=io.github.meatbaalzzz.unlockd
icons=packages/ui/assets/icon

install -Dm755 "$bin"/* -t "$usr/bin"
install -Dm644 packaging/unlockd.service -t "$usr/lib/systemd/user"
install -Dm644 "packaging/$id.desktop" -t "$usr/share/applications"
install -Dm644 "packaging/$id.metainfo.xml" -t "$usr/share/metainfo"
for size in 32 128 256 512; do
    install -Dm644 "$icons/$size.png" "$usr/share/icons/hicolor/${size}x$size/apps/$id.png"
done
install -Dm644 "$icons/icon.svg" "$usr/share/icons/hicolor/scalable/apps/$id.svg"
install -Dm644 LICENSE LICENSE-EXCEPTION.md -t "$usr/share/licenses/unlockd"
install -Dm644 crates/rcheevos-sys/vendor/rcheevos/LICENSE \
    "$usr/share/licenses/unlockd/LICENSE.rcheevos"
