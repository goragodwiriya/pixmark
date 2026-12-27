# Pixmark
#
#   make            build build/bin/pixmark for this machine (Linux)
#   make deb        build/pixmark_<version>_<arch>.deb for Debian, Ubuntu and Mint
#   make windows    cross-compile build/bin/pixmark.exe (no C toolchain needed)
#   make macos      build build/Pixmark.app (on a Mac)
#   make test       go vet + go test
#   make run        build and start it
#   make serve      build and run it in the browser (127.0.0.1:8765)
#   make icons      render packaging/icons/*.png from the SVG icon
#   make install-user  install into ~/.local with a menu entry and "Open with"
#
# The version comes from the VERSION file.

BIN := pixmark
VERSION := $(shell cat VERSION)
LDFLAGS := -s -w -X main.Version=$(VERSION)
# WebKitGTK 4.1 is what Debian 12, Ubuntu 22.04+ and Mint 21+ ship.
LINUX_TAGS := desktop,production,webkit2_41
export GOTOOLCHAIN ?= auto

.PHONY: all build deb test windows macos run serve icons install-user uninstall-user clean

all: build

build:
	go build -tags $(LINUX_TAGS) -trimpath -buildmode=pie -ldflags "$(LDFLAGS)" -o build/bin/$(BIN) .

deb: build
	sh scripts/package-deb.sh $(VERSION)

windows:
	GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -tags desktop,production -trimpath \
		-ldflags "$(LDFLAGS) -H windowsgui" -o build/bin/$(BIN).exe .

macos:
	sh scripts/package-macos.sh $(VERSION)

test:
	go vet -tags $(LINUX_TAGS) ./...
	go test -tags $(LINUX_TAGS) ./...

run: build
	./build/bin/$(BIN)

serve: build
	./build/bin/$(BIN) --serve 127.0.0.1:8765

icons:
	sh scripts/render-icons.sh

# The menu entry calls the binary by its full path: the desktop may not have
# ~/.local/bin on its PATH.
PREFIX ?= $(HOME)/.local
ICON_SIZES := 16 22 24 32 48 64 128 256 512
install-user: build
	install -Dm755 build/bin/$(BIN) $(PREFIX)/bin/$(BIN)
	for s in $(ICON_SIZES); do \
		install -Dm644 packaging/icons/$$s.png $(PREFIX)/share/icons/hicolor/$${s}x$${s}/apps/$(BIN).png; \
	done
	install -Dm644 frontend/assets/icons/app-icon.svg $(PREFIX)/share/icons/hicolor/scalable/apps/$(BIN).svg
	install -Dm644 packaging/pixmark-mime.xml $(PREFIX)/share/mime/packages/pixmark.xml
	-update-mime-database $(PREFIX)/share/mime 2>/dev/null
	mkdir -p $(PREFIX)/share/applications
	sed -e 's|^Exec=$(BIN)|Exec=$(PREFIX)/bin/$(BIN)|' \
		packaging/$(BIN).desktop > $(PREFIX)/share/applications/$(BIN).desktop
	-update-desktop-database $(PREFIX)/share/applications 2>/dev/null
	-gtk-update-icon-cache -q $(PREFIX)/share/icons/hicolor 2>/dev/null

uninstall-user:
	rm -f $(PREFIX)/bin/$(BIN) $(PREFIX)/share/applications/$(BIN).desktop \
		$(PREFIX)/share/icons/hicolor/scalable/apps/$(BIN).svg $(PREFIX)/share/mime/packages/pixmark.xml
	-update-mime-database $(PREFIX)/share/mime 2>/dev/null
	for s in $(ICON_SIZES); do rm -f $(PREFIX)/share/icons/hicolor/$${s}x$${s}/apps/$(BIN).png; done

clean:
	rm -rf build
