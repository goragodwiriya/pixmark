package clip

import (
	"bytes"
	"net/url"
	"os"
	"os/exec"
	"strings"
)

// Content is what the clipboard holds that Pixmark can use: a picture
// (as PNG) or, when files were copied in a file manager, their paths.
type Content struct {
	PNG   []byte
	Paths []string
}

// output runs a command and returns its stdout.
func output(name string, args ...string) ([]byte, error) {
	var out bytes.Buffer
	cmd := exec.Command(name, args...)
	cmd.Stdout = &out
	err := cmd.Run()
	return out.Bytes(), err
}

// pathsFromURIs turns a text/uri-list into local paths.
func pathsFromURIs(list string) []string {
	var paths []string
	for _, line := range strings.Split(list, "\n") {
		line = strings.TrimSpace(line)
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		u, err := url.Parse(line)
		if err != nil || u.Scheme != "file" || u.Path == "" {
			continue
		}
		paths = append(paths, u.Path)
	}
	return paths
}

// isPNG checks the signature, so a tool printing an error is not taken for a picture.
func isPNG(b []byte) bool {
	return len(b) > 8 && bytes.HasPrefix(b, []byte("\x89PNG\r\n\x1a\n"))
}

// commandLineRead is the fallback for Linux without a GTK main loop:
// wl-paste on Wayland, xclip on X11.
func commandLineRead() (Content, error) {
	if os.Getenv("WAYLAND_DISPLAY") != "" {
		if path, err := exec.LookPath("wl-paste"); err == nil {
			if b, err := output(path, "--no-newline", "--type", "image/png"); err == nil && isPNG(b) {
				return Content{PNG: b}, nil
			}
			if b, err := output(path, "--no-newline", "--type", "text/uri-list"); err == nil {
				return Content{Paths: pathsFromURIs(string(b))}, nil
			}
			return Content{}, nil
		}
	}
	if path, err := exec.LookPath("xclip"); err == nil {
		if b, err := output(path, "-selection", "clipboard", "-t", "image/png", "-o"); err == nil && isPNG(b) {
			return Content{PNG: b}, nil
		}
		if b, err := output(path, "-selection", "clipboard", "-t", "text/uri-list", "-o"); err == nil {
			return Content{Paths: pathsFromURIs(string(b))}, nil
		}
		return Content{}, nil
	}
	return Content{}, ErrUnavailable
}
