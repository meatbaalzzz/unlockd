#!/bin/sh
# Fills in the version and checksum of the unlockd-bin PKGBUILD.
# Usage: packaging/aur/update-bin.sh VERSION SHA256SUMS [OUTPUT]
set -eu

[ $# -ge 2 ] || { echo "usage: $0 VERSION SHA256SUMS [OUTPUT]" >&2; exit 2; }
version=$1
sum=$(awk -v name="unlockd-$version-x86_64-linux.tar.gz" '$2 == name { print $1 }' "$2")
file=$(dirname "$0")/unlockd-bin/PKGBUILD
output=${3:-$file}

case $version in
*[!0-9.]* | '') echo "not a version makepkg accepts: $version" >&2; exit 1 ;;
esac
[ ${#sum} -eq 64 ] || { echo "$2 has no checksum for version $version" >&2; exit 1; }

text=$(sed "s/^pkgver=.*/pkgver=$version/; s/^pkgrel=.*/pkgrel=1/; s/^sha256sums=.*/sha256sums=('$sum')/" "$file")
printf '%s\n' "$text" >"$output"
