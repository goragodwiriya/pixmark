#!/bin/sh
# Build a Debian package from build/bin/pixmark (run `make build` first):
#
#   sh scripts/package-deb.sh <version>      → build/pixmark_<version>_<arch>.deb
#
# MAINTAINER="Name <email>" overrides the maintainer. Needs dpkg-deb; dpkg-shlibdeps
# (package dpkg-dev) works out the library versions when it is there.
set -eu

version=${1:?version required}
here=$(cd "$(dirname "$0")/.." && pwd)
bin="$here/build/bin/pixmark"
[ -x "$bin" ] || { echo "no $bin: run make build first" >&2; exit 1; }
arch=$(dpkg --print-architecture)
maint=${MAINTAINER:-"Goragod Wiriya <admin@goragod.com>"}
out="$here/build/pixmark_${version}_${arch}.deb"

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
root="$work/root"
doc="$root/usr/share/doc/pixmark"

install -Dm755 "$bin" "$root/usr/bin/pixmark"
install -Dm644 "$here/packaging/pixmark.desktop" "$root/usr/share/applications/pixmark.desktop"
for size in 16 22 24 32 48 64 128 256 512; do
    install -Dm644 "$here/packaging/icons/$size.png" "$root/usr/share/icons/hicolor/${size}x${size}/apps/pixmark.png"
done
install -Dm644 "$here/frontend/assets/icons/app-icon.svg" "$root/usr/share/icons/hicolor/scalable/apps/pixmark.svg"
install -Dm644 "$here/packaging/pixmark-mime.xml" "$root/usr/share/mime/packages/pixmark.xml"
install -d "$root/usr/share/metainfo" "$root/usr/share/man/man1" "$doc"
sed -e "s/@VERSION@/$version/g" -e "s/@DATE@/$(date +%F)/g" "$here/packaging/pixmark.metainfo.xml" \
    > "$root/usr/share/metainfo/io.github.goragodwiriya.pixmark.metainfo.xml"
gzip -9n < "$here/packaging/pixmark.1" > "$root/usr/share/man/man1/pixmark.1.gz"
install -m644 "$here/packaging/copyright" "$doc/copyright"
{
    printf 'pixmark (%s) unstable; urgency=medium\n\n  * Release %s.\n\n -- %s  %s\n' \
        "$version" "$version" "$maint" "$(date -R)"
} | gzip -9n > "$doc/changelog.gz"
chmod 644 "$root/usr/share/metainfo/"* "$root/usr/share/man/man1/"* "$doc/changelog.gz"

# Libraries: from the binary when dpkg-shlibdeps is installed. Debian 13 and
# Ubuntu 24.04 renamed GLib and GTK ("t64"); the old names are listed too so
# the package also installs on Debian 12, Ubuntu 22.04 and Mint 21.
if command -v dpkg-shlibdeps >/dev/null 2>&1; then
    mkdir -p "$work/debian"
    printf 'Source: pixmark\n\nPackage: pixmark\nArchitecture: any\n' > "$work/debian/control"
    deps=$(cd "$work" && dpkg-shlibdeps -O -eroot/usr/bin/pixmark 2>/dev/null | sed 's/^shlibs:Depends=//')
else
    deps='libc6 (>= 2.34), libgdk-pixbuf-2.0-0 (>= 2.22.0), libglib2.0-0t64 (>= 2.16.0), libgtk-3-0t64 (>= 3.21.4), libjavascriptcoregtk-4.1-0, libsoup-3.0-0, libwebkit2gtk-4.1-0 (>= 2.39.91)'
fi
deps=$(printf '%s' "$deps" | sed -E 's/(libglib2\.0-0|libgtk-3-0)t64( \([^)]*\))?/\1t64\2 | \1\2/g')

install -d "$root/DEBIAN"
cat > "$root/DEBIAN/control" <<CONTROL
Package: pixmark
Version: $version
Architecture: $arch
Maintainer: $maint
Installed-Size: $(du -sk "$root/usr" | cut -f1)
Depends: $deps
Recommends: gstreamer1.0-plugins-good, sane-utils
Section: graphics
Priority: optional
Description: edit pictures, design cards and posters, and sign documents
 Pixmark crops, turns and resizes pictures, adjusts light and colour,
 applies filters and effects, adds text, shapes, notes and watermarks, and
 saves PNG, JPG, WebP, AVIF or PDF, one file at a time or many at once.
 .
 Cards and posters start from 60 ready-made designs or an empty page and are
 kept as .pixmark work files, layers and all. Stamps hold your text,
 signature and the date, to sign documents and certify copies.
 .
 Pixmark opens originals in their own folders and caches thumbnails locally.
CONTROL

dpkg-deb --root-owner-group -Zxz --build "$root" "$out" >/dev/null
echo "$out"
