# Editor (img-editor)
#
#   make            build build/bin/img-editor for this machine (Linux)
#   make windows    cross-compile build/bin/img-editor.exe (no C toolchain needed)
#   make macos      build build/Editor.app (on a Mac)
#   make test       go vet + go test
#   make run        build and start it
#   make serve      build and run it in the browser (127.0.0.1:8765)
#   make install-user  install into ~/.local with a menu entry and "Open with"
#
# The version comes from the VERSION file.

VERSION ?= $(shell cat VERSION)
LDFLAGS := -s -w -X main.Version=$(VERSION)
# WebKitGTK 4.1 is what Debian 12, Ubuntu 22.04+ and Mint 21+ ship.
LINUX_TAGS := desktop,production,webkit2_41
export GOTOOLCHAIN ?= auto

.PHONY: all build test windows macos run serve install-user uninstall-user clean

all: build

build:
	go build -tags $(LINUX_TAGS) -trimpath -buildmode=pie -ldflags "$(LDFLAGS)" -o build/bin/img-editor .

windows:
	GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -tags desktop,production -trimpath \
		-ldflags "$(LDFLAGS) -H windowsgui" -o build/bin/img-editor.exe .

macos:
	sh scripts/package-macos.sh $(VERSION)

test:
	go vet -tags $(LINUX_TAGS) ./...
	go test -tags $(LINUX_TAGS) ./...

run: build
	./build/bin/img-editor

serve: build
	./build/bin/img-editor --serve 127.0.0.1:8765

# The menu entry calls the binary by its full path: the desktop may not have
# ~/.local/bin on its PATH.
PREFIX ?= $(HOME)/.local
install-user: build
	install -Dm755 build/bin/img-editor $(PREFIX)/bin/img-editor
	install -Dm644 frontend/assets/icons/icon-512.png $(PREFIX)/share/icons/hicolor/512x512/apps/img-editor.png
	install -Dm644 frontend/assets/icons/app-icon.svg $(PREFIX)/share/icons/hicolor/scalable/apps/img-editor.svg
	mkdir -p $(PREFIX)/share/applications
	sed -e 's|^Exec=img-editor|Exec=$(PREFIX)/bin/img-editor|' \
		packaging/img-editor.desktop > $(PREFIX)/share/applications/img-editor.desktop
	-update-desktop-database $(PREFIX)/share/applications 2>/dev/null

uninstall-user:
	rm -f $(PREFIX)/bin/img-editor $(PREFIX)/share/applications/img-editor.desktop \
		$(PREFIX)/share/icons/hicolor/512x512/apps/img-editor.png \
		$(PREFIX)/share/icons/hicolor/scalable/apps/img-editor.svg

clean:
	rm -rf build
