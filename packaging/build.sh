#!/bin/sh
# Builds the four release binaries and copies them to a folder.
# Usage: packaging/build.sh OUT_DIR
set -eu

[ $# -eq 1 ] || { echo "usage: $0 OUT_DIR" >&2; exit 2; }
mkdir -p "$1"
out=$(cd "$1" && pwd)
cd "$(dirname "$0")/.."

cargo build --release --locked -p unlockd
npm ci --no-audit --no-fund
# Not plain cargo: Tauri's CLI also builds the web part and embeds it in the binaries.
npm run tauri --workspace @unlockd/desktop -- build --no-bundle -- --locked

target=$(cargo metadata --no-deps --format-version 1 |
    node -p 'JSON.parse(require("fs").readFileSync(0, "utf8")).target_directory')
for bin in unlockd unlockctl unlockd-app unlockd-overlay; do
    install -m755 "$target/release/$bin" "$out/$bin"
done
