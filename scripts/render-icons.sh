#!/bin/sh
# Render the app icon (frontend/assets/icons/app-icon.svg) to the PNG sizes
# the desktop menus, the window and the .deb need. Needs inkscape or
# rsvg-convert; run it again after changing the SVG.
set -eu
here=$(cd "$(dirname "$0")/.." && pwd)
svg="$here/frontend/assets/icons/app-icon.svg"
out="$here/packaging/icons"
mkdir -p "$out"
render() { # size file
    if command -v rsvg-convert >/dev/null 2>&1; then
        rsvg-convert -w "$1" -h "$1" "$svg" -o "$2"
    else
        inkscape "$svg" --export-type=png --export-filename="$2" -w "$1" -h "$1" >/dev/null 2>&1
    fi
}
for size in 16 22 24 32 48 64 128 256 512; do
    render $size "$out/$size.png"
done
cp "$out/512.png" "$here/frontend/assets/icons/icon-512.png"
echo "icons in $out"
