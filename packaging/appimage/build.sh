#!/bin/bash
# Turns the binaries from packaging/build.sh into an AppImage. Made for Ubuntu 24.04.
# Usage: packaging/appimage/build.sh BIN_DIR OUTPUT.AppImage
set -euo pipefail

[ $# -eq 2 ] || { echo "usage: $0 BIN_DIR OUTPUT.AppImage" >&2; exit 2; }
bin=$(realpath "$1")
output=$(realpath -m "$2")
cd "$(dirname "$0")/../.."

tool_url=https://github.com/AppImage/appimagetool/releases/download/1.9.1/appimagetool-x86_64.AppImage
tool_sha=ed4ce84f0d9caff66f50bcca6ff6f35aae54ce8135408b3fa33abfc3cb384eb0
runtime_url=https://github.com/AppImage/type2-runtime/releases/download/20251108/runtime-x86_64
runtime_sha=2fca8b443c92510f1483a883f60061ad09b46b978b2631c807cd873a47ec260d

work=$(mktemp -d)
curl -fsSL --retry 3 -o "$work/appimagetool" "$tool_url"
curl -fsSL --retry 3 -o "$work/runtime" "$runtime_url"
sha256sum -c - <<SUMS
$tool_sha  $work/appimagetool
$runtime_sha  $work/runtime
SUMS
chmod +x "$work/appimagetool"

# Tauri collects GTK and WebKit around the app and the overlay.
npm run tauri --workspace @unlockd/desktop -- build --bundles appimage -- --locked
target=$(cargo metadata --no-deps --format-version 1 |
    node -p 'JSON.parse(require("fs").readFileSync(0, "utf8")).target_directory')
appdir=$target/release/bundle/appimage/Unlockd.AppDir

# The overlay opens this library while running, so linuxdeploy cannot know about it.
install -m644 "$(readlink -f /usr/lib/x86_64-linux-gnu/libgtk-layer-shell.so.0)" \
    "$appdir/usr/lib/libgtk-layer-shell.so.0"

# WebKit plays the sound of the notifications with these. Without them it stays silent.
for plugin in app audioconvert audioresample autodetect interleave pulseaudio; do
    [ -f "$appdir/usr/lib/gstreamer-1.0/libgst$plugin.so" ] ||
        { echo "the AppImage has no GStreamer plugin: $plugin" >&2; exit 1; }
done

packaging/appimage/assemble.sh "$bin" "$appdir"
ARCH=x86_64 APPIMAGE_EXTRACT_AND_RUN=1 "$work/appimagetool" --no-appstream \
    --runtime-file "$work/runtime" "$appdir" "$output"
